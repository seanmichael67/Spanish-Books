/*
 * GET /api/access?session_id=cs_...
 * Called by the thank-you page. Asks Stripe "was this really paid?" and, if
 * yes, returns a signed access token that unlocks the digital library and printable packs.
 * Also emails the parent a link so they can restore access on any device.
 */
const { stripe, configured } = require('./_lib/stripe');
const { purchase, purchaseToken, deliver } = require('./_lib/fulfillment');
const { send } = require('./_lib/util');

module.exports = async (req, res) => {
  const id = String((req.query && req.query.session_id) || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return send(res, 400, { error: 'Missing or invalid session_id' });
  if (!configured()) return send(res, 503, { error: 'The shop is not configured yet.' });

  try {
    const session = await stripe('GET', `/v1/checkout/sessions/${id}`);
    const order = purchase(session);
    if (!order) return send(res, 402, { error: 'This payment is not complete yet.' });
    const token = purchaseToken(order);
    // Give immediate access even if mail is down. The signed callback retries independently.
    let emailed = false;
    try { await deliver(order); emailed = true; } catch { console.error('Purchase email pending'); }
    return send(res, 200, { token, product: order.product.id, name: order.product.name, email: order.email, emailed });
  } catch (err) {
    console.error('access failed:', err.message);
    return send(res, err.status === 404 ? 404 : 502, { error: 'We could not confirm this payment. Please contact us and we will sort it out.' });
  }
};
