/*
 * Minimal zero-dependency Supabase REST client using native fetch.
 * Gracefully reports configured() === false when SUPABASE_URL or
 * SUPABASE_SERVICE_ROLE_KEY are not yet configured.
 */
const urlBase = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const configured = () => Boolean(urlBase() && serviceKey());

async function sb(method, path, bodyData, extraHeaders = {}, db = { url: urlBase(), key: serviceKey() }) {
  if (!db.url || !db.key) return null;
  const res = await fetch(`${db.url}/rest/v1/${path}`, {
    redirect: 'error',
    method,
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: db.key,
      Authorization: `Bearer ${db.key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: bodyData !== undefined ? JSON.stringify(bodyData) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {
    json = null;
  }
  if (!res.ok) {
    const msg = (json && (json.message || json.error)) || `Supabase ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

async function upsertFamily(email, stripeCustomerId) {
  if (!configured()) return null;
  const payload = { email: email.toLowerCase(), updated_at: new Date().toISOString() };
  if (stripeCustomerId) payload.stripe_customer_id = stripeCustomerId;
  const rows = await sb('POST', 'bl_families?on_conflict=email', payload, {
    Prefer: 'resolution=merge-duplicates,return=representation',
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

async function getOrCreateChild(familyId, displayName) {
  if (!configured() || !familyId) return null;
  const existing = await sb(
    'GET',
    `bl_children?family_id=eq.${encodeURIComponent(familyId)}&order=created_at.asc&limit=1`,
  );
  if (Array.isArray(existing) && existing.length) {
    if (displayName && existing[0].display_name !== displayName) {
      const updated = await sb('PATCH', `bl_children?id=eq.${encodeURIComponent(existing[0].id)}`, {
        display_name: displayName,
        updated_at: new Date().toISOString(),
      });
      return Array.isArray(updated) ? updated[0] : existing[0];
    }
    return existing[0];
  }
  const created = await sb('POST', 'bl_children', {
    family_id: familyId,
    display_name: displayName || 'Little Reader',
  });
  return Array.isArray(created) ? created[0] : created;
}

module.exports = { configured, sb, upsertFamily, getOrCreateChild };
