// Both callers receive a Stripe session (signed webhook or server-side lookup).
const { config, getProduct } = require('./catalog');
const { canSend, sendEmail } = require('./email');
const { isEmail, makeToken } = require('./util');
const { esc } = require('./text');

function purchase(session) {
  if (!session || !/^cs_[A-Za-z0-9_]+$/.test(session.id) || session.status !== 'complete') return null;
  if (!['paid', 'no_payment_required'].includes(session.payment_status)) return null;
  const product = getProduct(session.metadata?.product);
  if (!product) return null;
  const subscription = product.recurring ? session.subscription : '';
  if (product.recurring && !/^sub_[A-Za-z0-9_]+$/.test(subscription)) return null;
  const email = session.customer_details?.email || session.customer_email || '';
  return { product, subscription, email, id: session.id, created: session.created };
}

// Never put a buyer token in a link based on an inbound Host header.
function deliveryReady() {
  if (!canSend() || !process.env.ACCESS_TOKEN_SECRET || !process.env.SITE_URL) return false;
  try {
    const url = new URL(process.env.SITE_URL);
    return url.origin === process.env.SITE_URL.replace(/\/+$/, '') &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
  } catch { return false; }
}

function purchaseToken(order) {
  // Resend expects the exact same payload for retries, including the signed timestamp.
  return makeToken([order.product.id], order.email, order.subscription, order.created ?? 0);
}

async function deliver(order) {
  if (!deliveryReady() || !isEmail(order.email)) throw new Error('Delivery unavailable');
  const link = `${process.env.SITE_URL.replace(/\/+$/, '')}/mis-compras/?t=${encodeURIComponent(purchaseToken(order))}`;
  const result = await sendEmail({
    to: order.email,
    key: `purchase-${order.id}`,
    subject: `Your Beibei Libros access is ready: ${order.product.name}`,
    html: `<p>¡Gracias! Thank you for joining ${esc(config.name)}.</p>
           <p><a href="${esc(link)}"><strong>Open your interactive books &amp; printables: ${esc(order.product.name)}</strong></a></p>
           <p>Keep this private link to open your purchase on another device${order.subscription ? ' while your plan is active' : ''}.</p>
           <p>Happy reading,<br>${esc(config.school)}</p>`,
  });
  if (!result?.id) throw new Error('Email not acknowledged');
}

module.exports = { purchase, purchaseToken, deliveryReady, deliver };
