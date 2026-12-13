/*
 * POST /api/checkout   { "product": "pack-animales", "returnPath": "/libros/el-perro/" }
 * Creates a Stripe Checkout page for one product and returns its address.
 * The browser then sends the parent to Stripe to pay.
 */
const { getProduct, config, SCHOOL_ID, CLUB_SOFIA_ID, sofiaEnabled } = require('./_lib/catalog');
const { stripe, configured } = require('./_lib/stripe');
const { siteUrl, send, body } = require('./_lib/util');
const { app, enabled, rpc } = require('./_lib/orders');
const { simulatedMail, testRecipient } = require('./_lib/email');
const { deliveryReady } = require('./_lib/fulfillment');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const data = body(req);
  const product = getProduct(data.product);
  if (!product) return send(res, 400, { error: 'Unknown product' });
  if (!sofiaEnabled && product.id === CLUB_SOFIA_ID)
    return send(res, 403, { error: 'Coaching is not available.' });
  if (
    !enabled() ||
    process.env.LIBROS_CHECKOUT !== 'test' ||
    !configured() ||
    !process.env.STRIPE_WEBHOOK_SECRET ||
    !deliveryReady()
  ) {
    return send(res, 503, { error: 'The shop is not open yet. You can still try the free lesson.' });
  }

  try {
    if (!(await rpc('ready')).ready) throw new Error('Not ready');
  } catch {
    return send(res, 503, { error: 'Order storage is unavailable.' });
  }

  const rawReturn = String(data.returnPath || '');
  const safeReturn = /^\/[a-zA-Z0-9/_-]*$/.test(rawReturn) && !rawReturn.startsWith('//') ? rawReturn : '';

  const site = siteUrl(req);
  try {
    const submitMsg =
      product.id === SCHOOL_ID
        ? `${config.name} annual school licence. Manage billing any time from "My purchases".`
        : product.recurring
          ? `${config.name} membership — instant digital & printable access. Cancel any time from "My purchases".`
          : `${config.name} digital & printable pack — instant access right after paying.`;

    const params = {
      ...(!simulatedMail() ? { customer_email: testRecipient() } : {}),
      mode: product.recurring ? 'subscription' : 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(product.priceCents),
      'line_items[0][price_data][product_data][name]': product.name,
      'line_items[0][price_data][product_data][description]': product.description,
      'metadata[product]': product.id,
      'metadata[app]': app,
      'metadata[unit_cents]': String(product.priceCents),
      ...(process.env.LIBROS_TEST_PROMOS === 'true'
        ? { allow_promotion_codes: 'true', 'metadata[promo]': 'approved' }
        : {}),
      success_url: `${site}/gracias/?session_id={CHECKOUT_SESSION_ID}${safeReturn ? '&next=' + encodeURIComponent(safeReturn) : ''}`,
      cancel_url: `${site}${safeReturn || '/packs/'}`,
      'custom_text[submit][message]': submitMsg,
    };
    if (product.recurring) params['line_items[0][price_data][recurring][interval]'] = product.recurring;
    const session = await stripe('POST', '/v1/checkout/sessions', params);
    return send(res, 200, { url: session.url });
  } catch (err) {
    return send(res, 502, { error: 'We could not start the checkout. Please try again.' });
  }
};
