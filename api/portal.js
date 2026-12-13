/*
 * POST /api/portal   { "t": "<access token>", "order": "...", "billing": "<fresh email proof>" }
 * For club members: opens Stripe's own "manage my subscription" page, where
 * they can update their card or cancel. Returns the address to send them to.
 * (Turn the customer portal on once in Stripe: Settings -> Billing -> Customer portal.)
 */
const { resolveToken } = require('./_lib/orders');
const { trustedSite } = require('./_lib/fulfillment');
const { stripe, configured } = require('./_lib/stripe');
const { siteUrl, send, body, readAuthToken } = require('./_lib/util');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  // A classroom print link must never be enough to manage a family's card.
  const buyer = readAuthToken(body(req).billing, 'billing');
  if (!buyer) return send(res, 401, { error: 'Sign in with your purchase email to manage billing.' });
  let access;
  try {
    access = await resolveToken(body(req).t);
  } catch {
    return send(res, 503, { error: 'Membership verification unavailable.' });
  }
  const choice = body(req).order;
  const selected = choice ? access?.billing.find((o) => o.id === choice) : access?.billing[0];
  if (!selected || selected.email !== buyer.email)
    return send(res, 403, { error: 'No membership found for this link.' });
  if (!configured() || !trustedSite()) return send(res, 503, { error: 'The shop is not configured yet.' });
  try {
    const portal = await stripe('POST', '/v1/billing_portal/sessions', {
      customer: selected.customer,
      return_url: `${siteUrl(req)}/mis-compras/`,
    });
    return send(res, 200, { url: portal.url });
  } catch {
    return send(res, 502, { error: 'We could not open the membership page. Please email us and we will help.' });
  }
};
