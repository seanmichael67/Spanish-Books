const { hasSubscription } = require('./_lib/catalog');
const { resolveToken } = require('./_lib/orders');
const { send, body } = require('./_lib/util');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  let access;
  try {
    access = await resolveToken(body(req).t);
  } catch {
    return send(res, 503, { error: 'Purchases temporarily unavailable.' });
  }
  if (!access) return send(res, 200, { valid: false, active: false, products: [] });
  const { products, email } = access;
  return send(res, 200, {
    valid: true,
    incomplete: access.incomplete,
    active: !!products.length,
    products,
    email,
    billing: access.billing.map((o) => ({
      id: o.id,
      product: o.product,
      active: o.state === 'active',
      created: o.purchased,
    })),
    subscription: hasSubscription(products),
    expired: !products.length,
  });
};
