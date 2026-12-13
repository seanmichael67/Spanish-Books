/*
 * POST /api/restore   { "email": "..." }
 * "I bought a pack or membership but lost my link." Looks up paid orders for
 * that adult in the order ledger and EMAILS a fresh link to that address. The link is
 * never shown on screen, so typing someone else's email does not unlock anything.
 */
const { config } = require('./_lib/catalog');
const { deliveryReady, allowRecovery } = require('./_lib/fulfillment');
const { enabled, resolveOrders, tokenFor } = require('./_lib/orders');
const { sendEmail } = require('./_lib/email');
const { siteUrl, send, body, isEmail } = require('./_lib/util');
const { esc } = require('./_lib/text');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const email = String(body(req).email || '')
    .trim()
    .toLowerCase();
  if (!isEmail(email)) return send(res, 400, { error: 'Please enter a valid email address.' });
  if (!enabled() || !deliveryReady(email))
    return send(res, 503, { error: `Email recovery is not set up yet. Please write to ${config.contactEmail}.` });

  // Same answer whether or not we find anything, so nobody can test which emails are customers.
  const done = () => send(res, 200, { ok: true });
  try {
    if (!(await allowRecovery(email, 'restore'))) return done();
    const { orders, incomplete } = await resolveOrders(email);
    const token = tokenFor(orders);
    if (!token) return done();
    const hasBooks = orders.some((o) => o.state === 'active');
    const link = siteUrl(req) + '/mis-compras/?t=' + encodeURIComponent(token);
    await sendEmail({
      to: email,
      subject: `Your ${config.name} purchases`,
      html: `<p>${hasBooks ? 'Open your available books and printables.' : 'Book access is paused. To manage billing, sign in with your purchase email.'}</p>
             ${incomplete ? '<p>We could not verify every purchase. Request a new link later for the missing items.</p>' : ''}
             <p><a href="${esc(link)}"><strong>Review my purchases</strong></a></p>
             <p>If you did not ask for this email you can ignore it.</p>`,
    });
  } catch (err) {
    console.error('Recovery unavailable');
  }
  return done();
};
