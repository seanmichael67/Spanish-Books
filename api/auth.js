/*
 * Magic-link parent sign-in (COPPA-safe: parent email only).
 * POST /api/auth { "email": "..." } -> emails a 30-min sign-in link via Resend
 * GET  /api/auth?token=...         -> verifies link, restores any Stripe access, redirects to /progreso/
 */
const { getProduct, config } = require('./_lib/catalog');
const { stripe, configured: stripeConfigured } = require('./_lib/stripe');
const { sendEmail, canSend } = require('./_lib/email');
const { upsertFamily } = require('./_lib/supabase');
const { siteUrl, send, body, isEmail, makeToken, makeAuthToken, readAuthToken } = require('./_lib/util');
const { esc } = require('./_lib/text');

module.exports = async (req, res) => {
  if (req.method === 'POST') {
    const email = String(body(req).email || '').trim().toLowerCase();
    if (!isEmail(email)) return send(res, 400, { error: 'Please enter a valid email address.' });
    if (!process.env.ACCESS_TOKEN_SECRET) return send(res, 503, { error: 'Sign-in is not configured yet.' });
    if (!canSend()) return send(res, 503, { error: `Email sign-in is not set up yet. Write to ${config.contactEmail}.` });

    try {
      const magic = makeAuthToken(email, 'magic', 1800);
      const link = `${siteUrl(req)}/api/auth?token=${encodeURIComponent(magic)}`;
      await sendEmail({
        to: email,
        subject: `Sign in to ${config.name} · Sync your reading passport`,
        html: `<p>¡Hola!</p>
               <p>Click below to sign in to ${esc(config.name)} and sync your child's reading progress and any packs or memberships on this device:</p>
               <p><a href="${link}"><strong>Sign in to ${esc(config.name)}</strong></a></p>
               <p>This link expires in 30 minutes. If you did not request it, you can ignore this email.</p>`,
      });
      return send(res, 200, { ok: true });
    } catch (err) {
      console.error('auth email failed:', err.message);
      return send(res, 502, { error: 'Could not send sign-in email. Please try again.' });
    }
  }

  if (req.method === 'GET') {
    const token = String((req.query && req.query.token) || '');
    const parsed = readAuthToken(token, 'magic');
    if (!parsed) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end('<!doctype html><meta charset="utf-8"><title>Sign-in expired</title><body style="font-family:system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem"><h1>That sign-in link has expired.</h1><p><a href="/progreso/">Request a fresh sign-in link</a></p></body>');
    }

    try { await upsertFamily(parsed.email); } catch (err) { console.error('upsertFamily skipped:', err.message); }

    let accessToken = '';
    if (stripeConfigured() && process.env.ACCESS_TOKEN_SECRET) {
      try {
        const found = await stripe('GET', '/v1/checkout/sessions', { 'customer_details[email]': parsed.email, status: 'complete', limit: '100' });
        const paid = (found.data || []).filter((s) => (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') && getProduct(s.metadata && s.metadata.product));
        const bought = paid.map((s) => s.metadata.product);
        if (bought.length) {
          const membership = paid.find((s) => s.subscription);
          accessToken = makeToken(bought, parsed.email, membership ? String(membership.subscription) : '');
        }
      } catch (err) { console.error('stripe lookup during auth skipped:', err.message); }
    }

    const sessionToken = makeAuthToken(parsed.email, 'session', 60 * 60 * 24 * 30);
    const dest = `/progreso/?session=${encodeURIComponent(sessionToken)}${accessToken ? '&t=' + encodeURIComponent(accessToken) : ''}`;
    res.statusCode = 302;
    res.setHeader('Location', dest);
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }

  return send(res, 405, { error: 'Use GET or POST' });
};
