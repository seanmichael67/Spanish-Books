/*
 * GET/POST /api/sync
 * Syncs child reading passport (books read, streak, child display label)
 * with Supabase when configured, or returns localOnly: true gracefully.
 */
const { configured, sb, upsertFamily, getOrCreateChild } = require('./_lib/supabase');
const { send, body, readAuthToken } = require('./_lib/util');

function getSession(req) {
  const auth = String(req.headers.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const tok = bearer || String((req.query && req.query.session) || body(req).session || '');
  return readAuthToken(tok, 'session');
}

module.exports = async (req, res) => {
  const session = getSession(req);
  if (!session) return send(res, 401, { error: 'Valid session required' });

  if (!configured()) {
    return send(res, 200, { ok: true, synced: false, localOnly: true, email: session.email });
  }

  try {
    const family = await upsertFamily(session.email);
    const child = await getOrCreateChild(family.id, req.method === 'POST' ? String(body(req).childName || '').trim().slice(0, 40) : '');

    if (req.method === 'GET') {
      const progress = await sb('GET', `bl_reading_progress?child_id=eq.${encodeURIComponent(child.id)}&select=book_slug,read_count,last_read_at`);
      return send(res, 200, {
        ok: true,
        synced: true,
        email: session.email,
        childName: child.display_name,
        streak: { count: child.streak_count || 0, lastDate: child.streak_last_date || '' },
        read: Array.isArray(progress) ? progress.map((r) => r.book_slug) : [],
      });
    }

    if (req.method === 'POST') {
      const data = body(req);
      const readSlugs = Array.isArray(data.read) ? data.read.filter((s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s)).slice(0, 500) : [];
      const streak = data.streak && typeof data.streak === 'object' ? data.streak : {};
      if (typeof streak.count === 'number') {
        await sb('PATCH', `bl_children?id=eq.${encodeURIComponent(child.id)}`, {
          streak_count: Math.max(0, Math.min(3650, Math.floor(streak.count))),
          streak_last_date: typeof streak.lastDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(streak.lastDate) ? streak.lastDate : null,
          updated_at: new Date().toISOString(),
        });
      }
      if (readSlugs.length) {
        const rows = readSlugs.map((slug) => ({ child_id: child.id, book_slug: slug, last_read_at: new Date().toISOString() }));
        await sb('POST', 'bl_reading_progress?on_conflict=child_id,book_slug', rows, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      }
      const latest = await sb('GET', `bl_reading_progress?child_id=eq.${encodeURIComponent(child.id)}&select=book_slug`);
      return send(res, 200, {
        ok: true,
        synced: true,
        email: session.email,
        childName: child.display_name,
        read: Array.isArray(latest) ? latest.map((r) => r.book_slug) : readSlugs,
      });
    }

    return send(res, 405, { error: 'Use GET or POST' });
  } catch (err) {
    console.error('sync failed:', err.message);
    if (/schema cache|relation .* does not exist|bl_families/i.test(err.message || '')) {
      return send(res, 200, { ok: true, synced: false, localOnly: true, email: session.email, reason: 'schema_pending' });
    }
    return send(res, 502, { error: 'Could not sync progress right now.' });
  }
};
