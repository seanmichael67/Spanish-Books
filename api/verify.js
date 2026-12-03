/*
 * POST /api/verify   { "t": "<access token>" }
 * Verifies an access token's signature and, if it belongs to a subscription
 * (Club Monthly, Club Annual, or School Licence), confirms with Stripe that the
 * subscription is still active.
 */
const { LIBRARY_ID, hasSubscription } = require('./_lib/catalog');
const { configured, membershipActive } = require('./_lib/stripe');
const { send, body, readToken } = require('./_lib/util');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const access = readToken(String(body(req).t || ''));
  if (!access) return send(res, 200, { valid: false, active: false, products: [] });

  const permanent = access.products.includes(LIBRARY_ID) || access.products.some((p) => p.startsWith('pack-'));
  if (!hasSubscription(access.products)) {
    return send(res, 200, { valid: true, active: permanent, products: access.products, email: access.email, subscription: false, expired: false });
  }

  if (!configured()) {
    return send(res, 200, { valid: true, active: false, products: permanent ? access.products.filter((p) => p === LIBRARY_ID || p.startsWith('pack-')) : [], email: access.email, subscription: true, expired: false });
  }

  const active = await membershipActive(access.subscription);
  return send(res, 200, {
    valid: true,
    active: active || permanent,
    products: active ? access.products : access.products.filter((p) => p === LIBRARY_ID || p.startsWith('pack-')),
    email: access.email,
    subscription: true,
    expired: !active,
  });
};
