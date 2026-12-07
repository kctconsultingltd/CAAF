import Stripe from 'stripe';
import { SITE } from './book-email-template';
import { sendBookEmail } from './resource-mailer';
import { notifyTelegram } from './telegram';

// Paid books are sold through Stripe Checkout (hosted page, card details never
// touch this server). A book is sent when Stripe confirms the payment: by the
// webhook, or by the buyer's return to the site if that arrives first. Both
// paths call fulfilOrder, which sends each order at most once.

const ORDER = 'api::book-order.book-order';

let client: Stripe | null = null;
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!client) {
    client = new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 2 });
  }
  return client;
}

/** "$25", "$24.99": the price as shown on the site and in Checkout. */
export function formatUsd(amount: number): string {
  return '$' + (Number.isInteger(amount) ? String(amount) : amount.toFixed(2));
}

/**
 * The line under the book's title on the Stripe Checkout page: the book's description from the
 * CMS (the same text as on the site's book card), then who wrote it and how it is delivered.
 */
export function checkoutDescription(resource: { description?: unknown; author?: unknown }): string {
  let about = typeof resource.description === 'string' ? resource.description : '';
  about = about.replace(/\s+/g, ' ').trim();
  if (about.length > 300) about = about.slice(0, 299).replace(/\s+\S*$/, '') + '…';
  if (about && !/[.!?…]$/.test(about)) about += '.';
  const author = typeof resource.author === 'string' ? resource.author.trim() : '';
  return [about, author ? `By ${author}.` : '', 'The PDF is emailed to you after payment.']
    .filter(Boolean)
    .join(' ');
}

export async function createCheckout(
  strapi: any,
  resource: any,
  email: string | null
): Promise<{ url: string }> {
  const stripe = getStripe();
  if (!stripe) throw new Error('STRIPE_SECRET_KEY is not set');
  const amount = Number(resource.priceUsd);
  const cover = resource.cover?.formats?.small?.url || resource.cover?.url;
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: Math.round(amount * 100),
          product_data: {
            name: resource.title,
            description: checkoutDescription(resource),
            ...(cover ? { images: [cover] } : {}),
          },
        },
      },
    ],
    ...(email ? { customer_email: email } : {}),
    success_url: `${SITE}/blog?order={CHECKOUT_SESSION_ID}#resources`,
    cancel_url: `${SITE}/blog?checkout=cancelled#resources`,
    metadata: { resourceDocumentId: resource.documentId },
    payment_intent_data: {
      description: `Book: ${resource.title}`,
      metadata: { resourceDocumentId: resource.documentId },
    },
  });

  await strapi.documents(ORDER).create({
    data: {
      email: email || null,
      resource: resource.documentId,
      resourceTitle: resource.title,
      amount,
      currency: 'usd',
      status: 'pending',
      stripeSessionId: session.id,
    } as any,
  });
  return { url: session.url! };
}

// One fulfilment at a time per session in this process, so a webhook and a
// return-page check arriving together don't send the book twice.
const inFlight = new Map<string, Promise<FulfilResult>>();

export type FulfilResult = { status: 'pending' | 'paid' | 'sent' | 'send_failed'; title?: string; email?: string };

/**
 * Sends the book for a paid Checkout session, once. `session` is the object
 * from the webhook; without it the session is fetched from Stripe. Throws only
 * when the email could not be sent, so the webhook can ask Stripe to retry.
 */
export function fulfilOrder(strapi: any, sessionId: string, session?: Stripe.Checkout.Session): Promise<FulfilResult> {
  const running = inFlight.get(sessionId);
  if (running) return running;
  const p = doFulfil(strapi, sessionId, session).finally(() => inFlight.delete(sessionId));
  inFlight.set(sessionId, p);
  return p;
}

async function doFulfil(strapi: any, sessionId: string, given?: Stripe.Checkout.Session): Promise<FulfilResult> {
  let order: any = await strapi.db.query(ORDER).findOne({ where: { stripeSessionId: sessionId }, populate: ['resource'] });
  if (order?.status === 'sent') return { status: 'sent', title: order.resourceTitle, email: order.email };
  // Bounced: resending to the same address would bounce again. Handled by hand.
  if (order?.status === 'bounced') return { status: 'send_failed', title: order.resourceTitle, email: order.email };

  let session = given;
  if (!session) {
    const stripe = getStripe();
    if (!stripe) throw new Error('STRIPE_SECRET_KEY is not set');
    session = await stripe.checkout.sessions.retrieve(sessionId);
  }
  if (session.payment_status !== 'paid') {
    return { status: 'pending', title: order?.resourceTitle, email: order?.email };
  }

  const email = session.customer_details?.email || session.customer_email || order?.email;
  const resourceId = session.metadata?.resourceDocumentId || order?.resource?.documentId;
  const resource: any = resourceId
    ? await strapi.documents('api::resource.resource').findOne({ documentId: resourceId, populate: ['file', 'cover'] })
    : null;
  const amount = (session.amount_total ?? 0) / 100;
  const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  const title = resource?.title || order?.resourceTitle || 'a book';

  // An order made outside this site's Checkout flow still gets recorded.
  if (!order) {
    order = await strapi.db.query(ORDER).create({
      data: {
        stripeSessionId: sessionId,
        status: 'paid',
        email,
        resourceTitle: title,
        amount,
        currency: session.currency || 'usd',
        stripePaymentIntentId: paymentIntent,
        ...(resource ? { resource: resource.id } : {}),
      },
    });
  } else {
    await strapi.db.query(ORDER).update({
      where: { id: order.id },
      data: { status: 'paid', email, amount, stripePaymentIntentId: paymentIntent },
    });
  }

  const fail = async (reason: string) => {
    await strapi.db.query(ORDER).update({ where: { id: order.id }, data: { status: 'send_failed', lastError: reason } });
    await notifyTelegram(
      `[book-order] PAID but not delivered: "${title}" (${formatUsd(amount)}) to ${email || 'no email'}. ` +
        `${reason} Stripe session ${sessionId}.`
    );
    return reason;
  };

  if (!email) {
    await fail('Stripe gave no email address.');
    return { status: 'send_failed', title };
  }
  if (!resource?.file?.url) {
    await fail('The book has no PDF uploaded.');
    return { status: 'send_failed', title, email };
  }

  let sent;
  try {
    sent = await sendBookEmail(strapi, email, resource, resource.file, 'purchase');
  } catch (err: any) {
    strapi.log.error(`[book-order] Email to ${email} failed: ${err.message}`);
    await fail(`Email error: ${err.message}.`);
    throw err;
  }

  await strapi.db.query(ORDER).update({
    where: { id: order.id },
    data: { status: 'sent', sentAt: new Date(), lastError: null, emailRequestId: sent.requestId ?? null },
  });
  strapi.log.info(`[book-order] Sold and sent "${title}" to ${email}`);
  await notifyTelegram(`[book-order] Sold "${title}" for ${formatUsd(amount)} to ${email}. PDF sent.`);
  return { status: 'sent', title, email };
}

/** a•••@example.com: enough for the buyer to recognise, not enough to leak. */
export function maskEmail(email?: string | null): string | undefined {
  if (!email) return undefined;
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}•••@${domain}`;
}
