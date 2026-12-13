// Compatibility endpoint for existing bookmarks and cached clients. Never persist a child's passport.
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

  if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'Use GET or POST' });
  return send(res, 200, { ok: true, synced: false, localOnly: true, email: session.email });
};
