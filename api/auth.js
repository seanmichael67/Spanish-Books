/*
 * Magic-link parent sign-in (parent email only).
 * POST /api/auth { "email": "..." } -> emails a 30-min sign-in link via Resend
 * GET  /api/auth?token=...         -> verifies link, restores any Stripe access, redirects to /progreso/
 */
const { config } = require('./_lib/catalog');
const { deliveryReady, allowRecovery } = require('./_lib/fulfillment');
const { enabled, resolveOrders, tokenFor } = require('./_lib/orders');
const { sendEmail } = require('./_lib/email');
const { siteUrl, send, body, isEmail, makeAuthToken, readAuthToken } = require('./_lib/util');
const { esc } = require('./_lib/text');

module.exports = async (req, res) => {
  if (req.method === 'POST') {
    const email = String(body(req).email || '')
      .trim()
      .toLowerCase();
    if (!isEmail(email)) return send(res, 400, { error: 'Please enter a valid email address.' });
    if (!enabled() || !deliveryReady(email))
      return send(res, 503, { error: `Email sign-in is not set up yet. Write to ${config.contactEmail}.` });

    try {
      if (!(await allowRecovery(email, 'auth'))) return send(res, 200, { ok: true });
      const magic = makeAuthToken(email, 'magic', 1800);
      const link = `${siteUrl(req)}/api/auth?token=${encodeURIComponent(magic)}`;
      await sendEmail({
        to: email,
        subject: `Sign in to ${config.name} · Restore your purchases`,
        html: `<p>¡Hola!</p>
               <p>Click below to sign in to ${esc(config.name)} and restore your purchases on this device. Reading progress stays in your browser:</p>
               <p><a href="${link}"><strong>Sign in to ${esc(config.name)}</strong></a></p>
               <p>This link expires in 30 minutes. If you did not request it, you can ignore this email.</p>`,
      });
      return send(res, 200, { ok: true });
    } catch (err) {
      console.error('Sign-in mail unavailable');
      return send(res, 502, { error: 'Could not send sign-in email. Please try again.' });
    }
  }

  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const token = String((req.query && req.query.token) || '');
    const parsed = readAuthToken(token, 'magic');
    if (!parsed) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(
        '<!doctype html><meta charset="utf-8"><title>Sign-in expired</title><body style="font-family:system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem"><h1>That sign-in link has expired.</h1><p><a href="/progreso/">Request a fresh sign-in link</a></p></body>',
      );
    }

    if (!enabled()) return send(res, 503, { error: 'Purchases temporarily unavailable.' });
    let library;
    try {
      library = await resolveOrders(parsed.email);
    } catch {
      return send(res, 503, { error: 'Purchases temporarily unavailable. Please try this sign-in link again.' });
    }
    const { orders, incomplete } = library;
    const accessToken = tokenFor(orders);
    const billing = orders.some((o) => o.subscription) ? makeAuthToken(parsed.email, 'billing', 900) : '';

    const sessionToken = makeAuthToken(parsed.email, 'session', 60 * 60 * 24 * 30);
    const dest = `/progreso/#session=${encodeURIComponent(sessionToken)}${accessToken ? '&t=' + encodeURIComponent(accessToken) : ''}${billing ? '&billing=' + encodeURIComponent(billing) : ''}`;
    res.statusCode = 302;
    res.setHeader('Location', incomplete ? dest + '&incomplete=1' : dest);
    return res.end();
  }

  return send(res, 405, { error: 'Use GET or POST' });
};
