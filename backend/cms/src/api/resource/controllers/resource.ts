import { factories } from '@strapi/strapi';
import { isPaidSubscriber, normalizeEmail } from '../../../utils/substack';
import { sendBookEmail } from '../../../utils/resource-mailer';
import { notifyTelegram } from '../../../utils/telegram';
import { createCheckout, getStripe } from '../../../utils/book-orders';

export default factories.createCoreController('api::resource.resource', ({ strapi }) => ({
  // Emails the book to the address given (which proves the address is real).
  // Free books go to anyone; paid books go free to paid Substack subscribers.
  // The file field is private and its URL is never returned to the browser.
  async download(ctx) {
    const { documentId } = ctx.params;
    const email = normalizeEmail((ctx.request.body as any)?.email);
    if (!email) return ctx.badRequest('Please enter a valid email address.');

    const resource: any = await strapi
      .documents('api::resource.resource')
      .findOne({ documentId, populate: ['file', 'cover'] });
    if (!resource || !resource.file?.url) {
      return ctx.notFound('This book is not available yet.');
    }

    const viaSubscription = resource.access !== 'free';
    if (viaSubscription && !(await isPaidSubscriber(strapi, email))) {
      return ctx.forbidden('This book is free for paid Substack subscribers.');
    }

    try {
      await sendBookEmail(strapi, email, resource, resource.file, viaSubscription ? 'subscription' : 'free');
    } catch (err: any) {
      strapi.log.error(`[resource-download] Email to ${email} failed: ${err.message}`);
      // The visitor only sees a generic error, so tell the admins the real reason.
      await notifyTelegram(`[resource-download] Could not email "${resource.title}" to ${email}: ${err.message}`);
      ctx.status = 502;
      ctx.body = {
        error: { status: 502, name: 'EmailError', message: "We couldn't send the email. Try again in a minute." },
      };
      return;
    }

    await strapi.documents('api::resource-download.resource-download').create({
      data: { email, resource: documentId, resourceTitle: resource.title, viaSubscription } as any,
    });
    strapi.log.info(`[resource-download] Sent "${resource.title}" to ${email}${viaSubscription ? ' (subscriber)' : ''}`);

    ctx.body = { sent: true };
  },

  // Starts a Stripe Checkout for a paid book with a USD price, and returns the
  // Checkout URL to send the buyer to. The book is emailed once Stripe
  // confirms the payment (see utils/book-orders.ts).
  async checkout(ctx) {
    const { documentId } = ctx.params;
    const given = (ctx.request.body as any)?.email;
    const email = given ? normalizeEmail(given) : null;
    if (given && !email) return ctx.badRequest('Please enter a valid email address.');

    const resource: any = await strapi
      .documents('api::resource.resource')
      .findOne({ documentId, populate: ['file', 'cover'] });
    const price = Number(resource?.priceUsd);
    if (!resource || resource.access === 'free' || !(price >= 0.5)) {
      return ctx.notFound('This book is not for sale online.');
    }
    // Never take money for a book we can't deliver.
    if (!resource.file?.url) return ctx.notFound('This book is not available yet.');
    if (!getStripe()) {
      strapi.log.error('[book-order] Checkout requested but STRIPE_SECRET_KEY is not set');
      ctx.status = 503;
      ctx.body = { error: { status: 503, name: 'PaymentsUnavailable', message: "Card payments aren't available right now. Please try again later." } };
      return;
    }

    try {
      ctx.body = await createCheckout(strapi, resource, email);
    } catch (err: any) {
      strapi.log.error(`[book-order] Could not start Checkout for "${resource.title}": ${err.message}`);
      await notifyTelegram(`[book-order] Could not start Stripe Checkout for "${resource.title}": ${err.message}`);
      ctx.status = 502;
      ctx.body = { error: { status: 502, name: 'PaymentsError', message: "We couldn't open the payment page. Try again in a minute." } };
    }
  },
}));
