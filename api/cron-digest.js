/*
 * GET /api/cron-digest
 * Scheduled every Sunday at 16:00 UTC via Vercel Crons.
 * Sends a weekly "Words Your Child Learned" progress email via Resend.
 */
const { configured: sbConfigured, sb } = require('./_lib/supabase');
const { sendEmail, canSend } = require('./_lib/email');
const { books, config } = require('./_lib/catalog');
const { esc } = require('./_lib/text');
const { send, siteUrl } = require('./_lib/util');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  const auth = String(req.headers.authorization || '');
  if (!secret || auth !== `Bearer ${secret}`) {
    return send(res, 401, { error: 'Unauthorized' });
  }
  if (!sbConfigured() || !canSend()) {
    return send(res, 200, { ok: true, sent: 0, reason: sbConfigured() ? 'email_not_configured' : 'supabase_not_configured' });
  }

  try {
    const weekAgo = new Date(Date.now() - 7 * 86400e3).toISOString();
    const families = await sb('GET', 'bl_families?select=id,email,last_digest_at') || [];
    const site = siteUrl(req);
    const bySlug = Object.fromEntries(books.map((b) => [b.slug, b]));
    let sent = 0;

    for (const fam of families) {
      if (fam.last_digest_at && fam.last_digest_at > weekAgo) continue;
      const children = await sb('GET', `bl_children?family_id=eq.${encodeURIComponent(fam.id)}&select=id,display_name,streak_count`) || [];
      if (!children.length) continue;
      const child = children[0];
      const recent = await sb('GET', `bl_reading_progress?child_id=eq.${encodeURIComponent(child.id)}&last_read_at=gte.${encodeURIComponent(weekAgo)}&select=book_slug`) || [];
      if (!recent.length) continue;

      const words = [];
      const titles = [];
      for (const r of recent) {
        const b = bySlug[r.book_slug];
        if (!b) continue;
        titles.push(b.title);
        for (const w of b.vocab) {
          if (!words.includes(w.es)) words.push(w.es);
        }
      }
      await sendEmail({
        to: fam.email,
        key: `digest-${fam.id}-${new Date().toISOString().slice(0, 10)}`,
        subject: `${child.display_name} read ${titles.length} Spanish ${titles.length === 1 ? 'book' : 'books'} this week!`,
        html: `<p>¡Hola!</p>
               <p>This week <strong>${esc(child.display_name)}</strong> finished <strong>${titles.length}</strong> ${titles.length === 1 ? 'book' : 'books'}: ${esc(titles.join(', '))}.</p>
               <p><strong>Spanish words practiced:</strong> ${esc(words.slice(0, 12).join(', '))}</p>
               <p><a href="${site}/progreso/"><strong>Open ${esc(child.display_name)}'s Reading Passport &amp; Certificate</strong></a></p>
               <p>Con cariño,<br>${esc(config.school)}</p>`,
      });
      await sb('PATCH', `bl_families?id=eq.${encodeURIComponent(fam.id)}`, { last_digest_at: new Date().toISOString() });
      sent++;
    }
    return send(res, 200, { ok: true, sent });
  } catch (err) {
    console.error('cron-digest failed:', err.message);
    return send(res, 500, { error: err.message });
  }
};
