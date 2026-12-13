// Keep the scheduled route authenticated, but never read or email historical child data.
const { send } = require('./_lib/util');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  const auth = String(req.headers.authorization || '');
  if (!secret || auth !== `Bearer ${secret}`) {
    return send(res, 401, { error: 'Unauthorized' });
  }
  return send(res, 200, { ok: true, sent: 0, reason: 'local_only' });
};
