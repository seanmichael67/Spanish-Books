/* Helpers shared by the /api functions. */
const crypto = require('crypto');

/** The public address of the site, e.g. https://libros.example.com (no trailing slash). */
function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (String(host).startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

const isEmail = (s) => typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

/** Vercel parses JSON bodies for us; this also copes with a raw string. */
function body(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  try {
    return JSON.parse(String(req.body || '{}')) || {};
  } catch (e) {
    return {};
  }
}

function rawBody(req) {
  if (typeof req.rawBody === 'string') return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  return '';
}

/* ---- Access tokens & Magic-link auth tokens ---- */
const b64 = (s) => Buffer.from(s).toString('base64url');
const secret = () => process.env.ACCESS_TOKEN_SECRET || '';
const sign = (payload) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');

function makeToken(products, email, subscriptionId, issuedAt = Math.floor(Date.now() / 1000), orderIds) {
  if (!secret()) throw new Error('ACCESS_TOKEN_SECRET is not set');
  const data = { p: [...new Set(products)].sort(), e: email || '', t: issuedAt };
  if (orderIds) data.o = orderIds;
  if (subscriptionId) data.s = subscriptionId;
  const payload = b64(JSON.stringify(data));
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!secret() || typeof token !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, sig] = token.split('.');
  const good = sign(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (
      data.k ||
      !Array.isArray(data.p) ||
      (!data.p.length && !data.o?.length) ||
      !isEmail(data.e) ||
      !Number.isSafeInteger(data.t) ||
      (data.o !== undefined && !Array.isArray(data.o))
    )
      return null;
    return { products: data.p, email: data.e, subscription: data.s || '', ids: data.o, issued: data.t };
  } catch (e) {
    return null;
  }
}

function makeAuthToken(email, kind = 'magic', ttlSeconds = 1800) {
  if (!secret()) throw new Error('ACCESS_TOKEN_SECRET is not set');
  const data = {
    k: kind,
    e: String(email || '')
      .trim()
      .toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payload = b64(JSON.stringify(data));
  return `${payload}.${sign(payload)}`;
}

function readAuthToken(token, expectedKind) {
  if (!secret() || typeof token !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, sig] = token.split('.');
  const good = sign(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!isEmail(data.e) || !Number.isSafeInteger(data.exp) || data.exp <= Math.floor(Date.now() / 1000))
      return null;
    if (expectedKind && data.k !== expectedKind) return null;
    return { email: data.e, kind: data.k, exp: data.exp };
  } catch (e) {
    return null;
  }
}

module.exports = { siteUrl, isEmail, send, body, rawBody, makeToken, readToken, makeAuthToken, readAuthToken };
