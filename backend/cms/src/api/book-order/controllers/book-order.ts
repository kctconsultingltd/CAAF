import { factories } from '@strapi/strapi';
import { fulfilOrder, getStripe, maskEmail } from '../../../utils/book-orders';
import { handleBounce, parseBounces, verifyZeptoWebhook, zeptoWebhookConfigured } from '../../../utils/email-bounces';

const UNPARSED = Symbol.for('unparsedBody');
const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]+$/;

export default factories.createCoreController('api::book-order.book-order', ({ strapi }) => ({
  // Stripe calls this when a Checkout payment completes. The signature is
  // checked against the raw body (kept by strapi::body, see config/middlewares).
  // Replying 500 when the email fails makes Stripe retry for up to three days.
  async webhook(ctx) {
    const stripe = getStripe();
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!stripe || !secret) {
      strapi.log.error('[book-order] Webhook called but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is not set');
      ctx.status = 503;
      ctx.body = { received: false };
      return;
    }
    const raw = (ctx.request.body as any)?.[UNPARSED];
    let event;
    try {
      event = stripe.webhooks.constructEvent(raw, ctx.get('stripe-signature'), secret);
    } catch (err: any) {
      strapi.log.warn(`[book-order] Webhook signature rejected: ${err.message}`);
      return ctx.badRequest('Invalid signature');
    }

    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const session = event.data.object;
      try {
        await fulfilOrder(strapi, session.id, session);
      } catch {
        ctx.status = 500;
        ctx.body = { received: true, delivered: false };
        return;
      }
    }
    ctx.body = { received: true };
  },

  // ZeptoMail calls this when a sent email bounces. Only verified requests
  // change anything; the reply is 200 either way, so ZeptoMail's "verify
  // endpoint" check passes and it doesn't retry what we chose to ignore.
  async emailWebhook(ctx) {
    if (!zeptoWebhookConfigured()) {
      strapi.log.error('[email-bounce] Webhook called but ZEPTO_WEBHOOK_KEY or ZEPTO_WEBHOOK_TOKEN is not set');
      ctx.body = { received: true, ignored: 'not configured' };
      return;
    }
    const bounces = parseBounces(ctx.request.body);
    if (!bounces.length) {
      ctx.body = { received: true };
      return;
    }
    const raw = (ctx.request.body as any)?.[UNPARSED];
    const ok = verifyZeptoWebhook(raw, {
      signature: ctx.get('producer-signature') || undefined,
      authorization: ctx.get('authorization') || undefined,
    });
    if (!ok) {
      strapi.log.warn('[email-bounce] Webhook ignored: signature or Authorization header did not match');
      ctx.body = { received: true, ignored: 'unverified' };
      return;
    }
    for (const b of bounces) {
      try {
        await handleBounce(strapi, b);
      } catch (err: any) {
        strapi.log.error(`[email-bounce] Could not record bounce: ${err.message}`);
      }
    }
    ctx.body = { received: true };
  },

  // Polled by the Resources page after the buyer returns from Checkout. If the
  // webhook hasn't arrived yet, it asks Stripe directly and sends the book.
  async status(ctx) {
    const sessionId = String(ctx.query.session_id || '');
    if (!SESSION_RE.test(sessionId)) return ctx.badRequest('Unknown order.');
    const order: any = await strapi.db.query('api::book-order.book-order').findOne({ where: { stripeSessionId: sessionId } });
    if (!order) return ctx.notFound('Unknown order.');

    let status = order.status;
    let email = order.email;
    if (status === 'pending' && getStripe()) {
      try {
        const r = await fulfilOrder(strapi, sessionId);
        status = r.status;
        email = r.email || email;
      } catch {
        // The email failed (now recorded on the order) or Stripe was unreachable.
        const latest: any = await strapi.db.query('api::book-order.book-order').findOne({ where: { id: order.id } });
        status = latest?.status || status;
      }
    }
    // The page knows "sent" and "send_failed"; a bounce is a failed delivery.
    if (status === 'bounced') status = 'send_failed';
    ctx.body = { status, title: order.resourceTitle, email: maskEmail(email) };
  },
}));
