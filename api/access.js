/*
 * GET /api/access?session_id=cs_...
 * Called by the thank-you page. Asks Stripe "was this really paid?" and, if
 * yes, returns a signed access token that unlocks the digital library and printable packs.
 * Also emails the parent a link so they can restore access on any device.
 */
const { stripe, configured } = require('./_lib/stripe');
const { enabled, tokenFor } = require('./_lib/orders');
const { settle } = require('./_lib/fulfillment');
const { send } = require('./_lib/util');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET' });
  const id = String((req.query && req.query.session_id) || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return send(res, 400, { error: 'Missing or invalid session_id' });
  if (!enabled() || !configured()) return send(res, 503, { error: 'The shop is not configured yet.' });

  try {
    const session = await stripe('GET', `/v1/checkout/sessions/${id}`);
    if (session.id !== id) throw new Error('Mismatched checkout');
    const { order, emailed } = await settle(session);
    if (order?.state !== 'active')
      return send(res, 402, { error: 'This order is not active. Try My purchases or contact support.' });
    return send(res, 200, {
      token: tokenFor([order], order.purchased),
      product: order.product,
      name: require('./_lib/catalog').getProduct(order.product).name,
      email: order.email,
      emailed,
    });
  } catch (err) {
    return send(res, err.status === 404 ? 404 : 502, {
      error: 'We could not confirm this payment. Please contact us and we will sort it out.',
    });
  }
};
