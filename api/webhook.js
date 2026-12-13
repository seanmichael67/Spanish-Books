/*
 * POST /api/webhook
 * Verifies Stripe-Signature HMAC-SHA256 and syncs entitlements to Supabase.
 */
const crypto = require('crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { enabled, app, rpc } = require('./_lib/orders');
const { send, rawBody } = require('./_lib/util');
const { settle, events, syncEvent } = require('./_lib/fulfillment');

function readStreamRaw(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

function verifyStripeSignature(payload, header, secret) {
  if (!header || !secret) return false;
  const parts = {};
  for (const seg of String(header).split(',')) {
    const [k, v] = seg.split('=');
    if (k && v) {
      if (k === 'v1') (parts.v1 = parts.v1 || []).push(v);
      else parts[k] = v;
    }
  }
  if (!parts.t || !parts.v1 || !parts.v1.length) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(parts.t));
  if (!Number.isFinite(age) || age > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${payload}`).digest('hex');
  return parts.v1.some((sig) => {
    if (!/^[a-f0-9]{64}$/i.test(sig)) return false;
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  });
}

const handler = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const secret = process.env.STRIPE_WEBHOOK_SECRET || '';
  if (!secret) return send(res, 503, { error: 'Webhook secret not configured.' });

  let payload = rawBody(req);
  if (!payload && req.readable) payload = await readStreamRaw(req);

  if (!verifyStripeSignature(payload, req.headers['stripe-signature'], secret)) {
    return send(res, 400, { error: 'Invalid signature' });
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch (e) {
    return send(res, 400, { error: 'Invalid JSON' });
  }

  const obj = event?.data?.object || {};
  if (!event?.type) return send(res, 400, { error: 'Missing event type' });
  if (!events.includes(event.type) || (event.type.startsWith('checkout.') && obj.metadata?.app !== app)) {
    return send(res, 200, { received: true, handled: false });
  }
  if (!enabled() || event.livemode !== false || obj.livemode === true)
    return send(res, 503, { error: 'Orders unavailable' });
  try {
    if (event.type.startsWith('checkout.')) {
      if (obj.payment_status === 'unpaid') return send(res, 200, { received: true, handled: false });
      const { order, emailed } = await settle(obj);
      if (!order) throw new Error('Unverified order');
      // Give a concurrent sender a short chance to finish. A crashed return
      // page must not consume the only retryable webhook for an unsent order.
      if (order.state === 'active' && !emailed) {
        let delivery = await rpc('delivery', { id: order.id });
        for (const delay of [30, 100, 300]) {
          if (delivery.status !== 'sending') break;
          await wait(delay);
          delivery = await rpc('delivery', { id: order.id });
        }
        if (!['accepted', 'suppressed', 'review'].includes(delivery.status)) throw new Error('Pending');
      }
    } else {
      await syncEvent(event.type, obj);
    }
  } catch {
    return send(res, 503, { error: 'Order reconciliation pending' });
  }
  return send(res, 200, { received: true, handled: event.type });
};

handler.config = { api: { bodyParser: false } };
module.exports = handler;
