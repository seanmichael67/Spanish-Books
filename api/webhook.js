/*
 * POST /api/webhook
 * Verifies Stripe-Signature HMAC-SHA256 and syncs entitlements to Supabase.
 */
const crypto = require('crypto');
const { configured: sbConfigured, sb, upsertFamily } = require('./_lib/supabase');
const { send, rawBody } = require('./_lib/util');
const { purchase, deliver } = require('./_lib/fulfillment');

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
  try { event = JSON.parse(payload); } catch (e) { return send(res, 400, { error: 'Invalid JSON' }); }

  const obj = event?.data?.object || {};
  if (!event?.type) return send(res, 400, { error: 'Missing event type' });
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    const order = purchase(obj);
    // A delayed method can complete Checkout before the payment settles.
    if (!order) return send(res, 200, { received: true, handled: false });
    try {
      if (sbConfigured() && order.email) {
        const family = await upsertFamily(order.email, obj.customer || null);
        await sb('POST', 'bl_entitlements?on_conflict=family_id,product_id', {
          family_id: family.id,
          product_id: order.product.id,
          stripe_subscription_id: order.subscription || null,
          status: 'active',
          updated_at: new Date().toISOString(),
        }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      }
      await deliver(order);
    } catch {
      // Stripe retries non-2xx responses. Do not log the session, email or signed link.
      return send(res, 503, { error: 'Purchase delivery pending' });
    }
  } else if (sbConfigured()) {
    try {
      if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
        if (obj.id) {
          await sb('PATCH', `bl_entitlements?stripe_subscription_id=eq.${encodeURIComponent(obj.id)}`, {
            status: obj.status || (event.type === 'customer.subscription.deleted' ? 'canceled' : 'active'),
            current_period_end: obj.current_period_end ? new Date(obj.current_period_end * 1000).toISOString() : null,
            updated_at: new Date().toISOString(),
          });
        }
      } else if (event.type === 'invoice.payment_failed' && obj.subscription) {
        await sb('PATCH', `bl_entitlements?stripe_subscription_id=eq.${encodeURIComponent(obj.subscription)}`, {
          status: 'past_due',
          updated_at: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.error('webhook sync error:', err.message);
      return send(res, 500, { error: 'Database sync error' });
    }
  }

  return send(res, 200, { received: true, handled: event.type });
};

handler.config = { api: { bodyParser: false } };
module.exports = handler;
