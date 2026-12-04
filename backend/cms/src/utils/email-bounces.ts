import { createHmac, timingSafeEqual } from 'crypto';
import { formatUsd } from './book-orders';
import { notifyTelegram } from './telegram';

// ZeptoMail accepts a book email, then the buyer's mail server may still
// refuse it (usually a mistyped address). ZeptoMail reports that to
// POST /api/zeptomail/webhook; this marks the order "bounced" and alerts
// Telegram, so a paid book never silently fails to arrive.

const ORDER = 'api::book-order.book-order';

/**
 * True when the request really comes from ZeptoMail. Two options, set either
 * or both on Railway:
 * - ZEPTO_WEBHOOK_KEY: the Agent's webhook Authentication Key. ZeptoMail signs
 *   the body with HMAC-SHA256 in the producer-signature header.
 * - ZEPTO_WEBHOOK_TOKEN: a value you choose, sent by ZeptoMail in the
 *   webhook's Authorization header.
 */
export function zeptoWebhookConfigured(): boolean {
  return Boolean(process.env.ZEPTO_WEBHOOK_KEY || process.env.ZEPTO_WEBHOOK_TOKEN);
}

export function verifyZeptoWebhook(raw: string | Buffer | undefined, headers: { signature?: string; authorization?: string }): boolean {
  const token = process.env.ZEPTO_WEBHOOK_TOKEN;
  if (token && headers.authorization) {
    const got = headers.authorization.replace(/^Bearer\s+/i, '').trim();
    if (safeEqual(got, token)) return true;
  }
  const key = process.env.ZEPTO_WEBHOOK_KEY;
  if (key && headers.signature && raw != null) {
    // ts=1596109465823;s=<url-encoded base64>;s-algorithm=HmacSHA256
    const parts: Record<string, string> = {};
    for (const piece of headers.signature.split(';')) {
      const i = piece.indexOf('=');
      if (i > 0) parts[piece.slice(0, i).trim()] = piece.slice(i + 1).trim();
    }
    if (parts['s-algorithm'] && parts['s-algorithm'] !== 'HmacSHA256') return false;
    if (!parts.s) return false;
    let given: string;
    try {
      given = decodeURIComponent(parts.s);
    } catch {
      return false;
    }
    const expected = createHmac('sha256', key).update(raw).digest('base64');
    if (safeEqual(given, expected)) return true;
  }
  return false;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface Bounce {
  kind: 'hard' | 'soft';
  requestId?: string;
  recipients: string[];
  subject?: string;
  reason: string;
}

const list = (v: any): any[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Pulls the bounces out of a ZeptoMail webhook body; anything else is ignored. */
export function parseBounces(body: any): Bounce[] {
  const eventName = list(body?.event_name).join(' ');
  const out: Bounce[] = [];
  for (const msg of list(body?.event_message)) {
    const info = msg?.email_info || {};
    const data = list(msg?.event_data);
    const label = `${eventName} ${data.map((d) => d?.object).join(' ')}`.toLowerCase().replace(/[\s_-]/g, '');
    const kind = label.includes('hardbounce') ? 'hard' : label.includes('softbounce') ? 'soft' : null;
    if (!kind) continue;

    const recipients = list(info?.to)
      .flatMap((t: any) => list(t?.email_address))
      .map((e: any) => (typeof e === 'string' ? e : e?.address))
      .filter((a: any): a is string => typeof a === 'string' && a.includes('@'));
    const details = data.flatMap((d) => list(d?.details));
    for (const d of details) {
      if (typeof d?.bounced_recipient === 'string' && !recipients.includes(d.bounced_recipient)) {
        recipients.push(d.bounced_recipient);
      }
    }
    const reason =
      details
        .map((d: any) => [d?.reason, d?.diagnostic_message].filter(Boolean).join(': '))
        .filter(Boolean)
        .join('; ') || 'No reason given.';

    out.push({
      kind,
      requestId: msg?.request_id || info?.request_id || undefined,
      recipients,
      subject: info?.subject,
      reason: reason.slice(0, 500),
    });
  }
  return out;
}

/**
 * Finds the order a bounce belongs to: by ZeptoMail's message id, else the
 * latest sent order to that address in the last week. Free and subscriber
 * copies have no order and are only logged.
 */
async function findOrder(strapi: any, b: Bounce): Promise<any | null> {
  if (b.requestId) {
    const byId = await strapi.db.query(ORDER).findOne({ where: { emailRequestId: b.requestId } });
    if (byId) return byId;
  }
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  for (const to of b.recipients) {
    const byEmail = await strapi.db.query(ORDER).findOne({
      where: { email: { $eqi: to }, status: 'sent', sentAt: { $gte: since } },
      orderBy: { sentAt: 'desc' },
    });
    if (byEmail) return byEmail;
  }
  return null;
}

export async function handleBounce(strapi: any, b: Bounce): Promise<void> {
  const to = b.recipients.join(', ') || 'unknown address';
  const order = await findOrder(strapi, b);
  if (!order) {
    strapi.log.info(`[email-bounce] ${b.kind} bounce for "${b.subject || 'an email'}" to ${to} (no book order): ${b.reason}`);
    return;
  }

  const amount = order.amount != null ? formatUsd(Number(order.amount)) : 'paid';
  if (b.kind === 'soft') {
    // Temporary (full mailbox, server busy). Noted, not counted as a failure.
    strapi.log.warn(`[email-bounce] Soft bounce on order ${order.stripeSessionId} to ${to}: ${b.reason}`);
    await notifyTelegram(
      `[book-order] Delivery delayed: "${order.resourceTitle}" (${amount}) to ${to}. ` +
        `Temporary problem at the buyer's mail server: ${b.reason}`
    );
    return;
  }

  if (order.status === 'bounced') return; // already reported
  await strapi.db.query(ORDER).update({
    where: { id: order.id },
    data: { status: 'bounced', lastError: `Bounced: ${b.reason}` },
  });
  strapi.log.warn(`[email-bounce] Hard bounce on order ${order.stripeSessionId} to ${to}: ${b.reason}`);
  await notifyTelegram(
    `[book-order] BOUNCED, book not delivered: "${order.resourceTitle}" (${amount}) to ${to}. ` +
      `${b.reason} The address is probably mistyped: find the buyer in Stripe (session ${order.stripeSessionId}) ` +
      `and send the book by hand.`
  );
}
