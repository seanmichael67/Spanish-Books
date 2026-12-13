const { createHash, createHmac } = require('node:crypto');
const { config, getProduct } = require('./catalog');
const { canSend, sendEmail, permittedRecipient } = require('./email');
const { esc } = require('./text');
const { rpc, tokenFor, reconcile, record, validId } = require('./orders');

// Never put a buyer token in a link based on an inbound Host header.
function deliveryReady(email) {
  return canSend() && permittedRecipient(email) && !!process.env.ACCESS_TOKEN_SECRET && trustedSite();
}

function trustedSite() {
  try {
    const url = new URL(process.env.SITE_URL);
    return (
      url.origin === process.env.SITE_URL.replace(/\/+$/, '') &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

// Bound public recovery requests without sending addresses to logs or storing
// new plaintext addresses for noncustomers. Purchase delivery is independent.
async function allowRecovery(email, kind) {
  const digest = createHmac('sha256', process.env.ACCESS_TOKEN_SECRET)
    .update(kind + ':' + email)
    .digest('hex');
  return (await rpc('permit', { digest })).allowed === true;
}

function envelope(order, generation) {
  const product = getProduct(order.product);
  const token = tokenFor([order], order.purchased);
  const link = process.env.SITE_URL.replace(/\/+$/, '') + '/mis-compras/?t=' + encodeURIComponent(token);
  return {
    to: order.email,
    key: 'purchase-' + order.id + '-' + generation,
    subject: 'Your Beibei Libros access is ready: ' + product.name,
    html: `<p>¡Gracias! Thank you for joining ${esc(config.name)}.</p>
      <p><a href="${esc(link)}"><strong>Open your interactive books &amp; printables: ${esc(product.name)}</strong></a></p>
      <p>Order reference: ${esc(order.id)}</p>
      <p>Keep this link private. For help or a refund within 14 days, contact ${esc(config.contactEmail)}.</p>
      <p>Happy reading,<br>${esc(config.school)}</p>`,
  };
}

async function deliver(order) {
  if (order.state !== 'active') return false;
  const id = order.id;
  const { status, generation } = await rpc('delivery', { id });
  if (status === 'accepted') return true;
  if (!deliveryReady(order.email) || status === 'review' || status === 'suppressed') return false;
  const message = envelope(order, generation);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([process.env.RESEND_FROM, message]))
    .digest('hex');
  const claim = await rpc('claim', { id, generation, fingerprint });
  if (!claim.lease) return claim.status === 'accepted';
  let receipt = null;
  try {
    receipt = (await sendEmail(message))?.id || null;
  } catch {
    /* stored for retry */
  }
  const result = await rpc('finish', { id, lease: claim.lease, receipt });
  return result.status === 'accepted';
}

async function settle(session) {
  const order = await record(session);
  if (order?.state !== 'active') return { order, emailed: false };
  let emailed = false;
  try {
    emailed = await deliver(order);
  } catch {
    /* transaction already committed */
  }
  return { order, emailed };
}

async function retryPending() {
  const pending = await rpc('pending');
  let accepted = 0;
  for (const row of pending) {
    try {
      if (await deliver(await reconcile(row))) accepted++;
    } catch {
      /* isolate provider errors */
    }
  }
  return { examined: pending.length, accepted, unresolved: pending.length - accepted };
}

// Operator-only, no HTTP route. Caller must first reconcile prior attempts.
async function reissue(id, generation) {
  const [row] = await rpc('lookup', { id });
  if (!row || (await reconcile(row)).state !== 'active') throw new Error('Order is not active');
  await rpc('reissue', { id, generation });
  return deliver(await reconcile(row));
}

const events = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_failed',
  'invoice.paid',
  'charge.refunded',
  'refund.created',
  'refund.updated',
  'refund.failed',
  'charge.dispute.created',
  'charge.dispute.closed',
];

// A notification is a reason to re-read current provider state. Never turn an
// old payload into an unconditional grant. A pre-order refund is also checked
// by the first settlement, every access check and the retry worker.
async function syncEvent(type, obj) {
  let query;
  if (type.startsWith('customer.subscription.')) query = { subscription: obj.id };
  else if (type.startsWith('invoice.'))
    query = { subscription: obj.parent?.subscription_details?.subscription || obj.subscription };
  else query = { payment: obj.payment_intent };
  if (!validId(query.subscription, 'sub') && !validId(query.payment, 'pi')) return;
  for (const row of await rpc('lookup', query)) await reconcile(row);
}

module.exports = {
  trustedSite,
  allowRecovery,
  deliveryReady,
  deliver,
  settle,
  retryPending,
  reissue,
  events,
  syncEvent,
};
