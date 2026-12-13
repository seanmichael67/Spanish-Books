// Node's built-in runner. All requests are intercepted before any provider can be reached.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { makeAuthToken, readToken } = require('../api/_lib/util');

const originalEnv = process.env;
const originalFetch = global.fetch;
let requests, failMail, failStorage;
const order = {
  id: 'cs_example', created: 1700000000, status: 'complete', payment_status: 'paid',
  customer_details: { email: 'teacher@example.com' }, metadata: { product: 'pack-animales' },
};

beforeEach(() => {
  const random = () => crypto.randomBytes(32).toString('hex');
  process.env = {
    STRIPE_WEBHOOK_SECRET: random(), STRIPE_SECRET_KEY: random(), ACCESS_TOKEN_SECRET: random(),
    RESEND_API_KEY: random(), RESEND_FROM: 'books@example.com', SITE_URL: 'https://books.example.com',
    SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: random(), CRON_SECRET: random(),
    STRIPE_API_BASE: 'https://stripe.invalid', RESEND_API_BASE: 'https://mail.invalid',
  };
  requests = [];
  failMail = failStorage = false;
  global.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    requests.push({ path, key: options.headers['Idempotency-Key'], body: options.body && JSON.parse(options.body) });
    if (path === '/v1/checkout/sessions/' + order.id) return Response.json(order);
    if (path === '/emails') return Response.json({ id: 'mail' }, { status: failMail ? 503 : 200 });
    if (path === '/rest/v1/bl_families') return Response.json([{ id: 'family' }]);
    if (path === '/rest/v1/bl_entitlements') return Response.json([], { status: failStorage ? 500 : 200 });
    throw new Error('Unexpected provider call');
  };
});
afterEach(() => { process.env = originalEnv; global.fetch = originalFetch; });

async function call(endpoint, req) {
  const res = { setHeader() {}, end(data) { this.body = JSON.parse(data); } };
  await require('../api/' + endpoint)({ method: 'POST', headers: {}, ...req }, res);
  return { status: res.statusCode, ...res.body };
}
function callback(session, type = 'checkout.session.completed', tamper = false) {
  const rawBody = JSON.stringify({ type, data: { object: session } });
  const time = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${time}.${rawBody}`).digest('hex');
  return call('webhook', { rawBody, headers: { 'stripe-signature': `t=${time},v1=${tamper ? 'z'.repeat(64) : sig}` } });
}
const mail = () => requests.filter((r) => r.path === '/emails');

test('signed payment delivers the purchased pack without a return visit; retries use identical email and key', async () => {
  assert.equal((await callback(order)).status, 200);
  assert.equal(mail().length, 1);
  assert.equal(requests.find((r) => r.path.endsWith('entitlements')).body.product_id, 'pack-animales');
  const first = mail()[0];
  assert.equal(first.key, `purchase-${order.id}`);
  assert.deepEqual(first.body.to, [order.customer_details.email]);
  const link = new URL(first.body.html.match(/href="([^"]+)"/)[1]);
  assert.equal(link.origin + link.pathname, process.env.SITE_URL + '/mis-compras/');
  const token = link.searchParams.get('t');
  assert.deepEqual(readToken(token).products, ['pack-animales']);
  assert.equal((await callback(order)).status, 200);
  const access = await call('access', { method: 'GET', query: { session_id: order.id } });
  assert.equal(access.token, token);
  assert.deepEqual(mail(), [first, first, first]); // provider deduplicates the identical requests
});

test('pending, expired, malformed, unknown or unsigned orders never grant or send', async () => {
  for (const change of [{ payment_status: 'unpaid' }, { status: 'expired' }, { status: 'open', payment_status: 'no_payment_required' },
    { metadata: { product: 'unknown' } }, { id: '' }, { metadata: { product: 'club' } }]) {
    await callback({ ...order, ...change });
  }
  assert.equal((await callback(order, undefined, true)).status, 400);
  assert.deepEqual(requests, []);
});

test('delayed settlement, completed discounts and subscriptions deliver without optional database', async () => {
  delete process.env.SUPABASE_URL;
  await callback({ ...order, payment_status: 'unpaid' });
  assert.equal(mail().length, 0);
  await callback(order, 'checkout.session.async_payment_succeeded');
  await callback({ ...order, id: 'cs_promo', payment_status: 'no_payment_required' });
  await callback({ ...order, id: 'cs_member', metadata: { product: 'club' }, subscription: 'sub_member' });
  assert.deepEqual(mail().map((m) => m.key), ['purchase-cs_example', 'purchase-cs_promo', 'purchase-cs_member']);
  const url = new URL(mail()[2].body.html.match(/href="([^"]+)"/)[1]);
  assert.equal(readToken(url.searchParams.get('t')).subscription, 'sub_member');
});

test('storage and email failures request retries; return page still unlocks paid access during mail outage', async () => {
  failStorage = true;
  assert.ok((await callback(order)).status >= 500);
  assert.equal(mail().length, 0);
  failStorage = false;
  failMail = true;
  assert.ok((await callback(order)).status >= 500);
  const access = await call('access', { method: 'GET', query: { session_id: order.id } });
  assert.ok(access.token && !access.emailed);
  failMail = false;
  assert.equal((await callback(order)).status, 200);
  assert.equal(mail().length, 3);
});

test('checkout fails closed before calling Stripe if delivery settings are missing', async () => {
  for (const setting of ['RESEND_FROM', 'RESEND_API_KEY', 'ACCESS_TOKEN_SECRET', 'STRIPE_WEBHOOK_SECRET', 'SITE_URL']) {
    const value = process.env[setting];
    delete process.env[setting];
    assert.equal((await call('checkout', { body: { product: 'pack-animales' } })).status, 503, setting);
    process.env[setting] = value;
  }
  assert.deepEqual(requests, []);
});

test('sign-in and restore cannot send private links without a trusted site address', async () => {
  const site = process.env.SITE_URL;
  try {
    for (const url of ['', 'http://example.com', 'https://example.com/unexpected']) {
      process.env.SITE_URL = url;
      for (const endpoint of ['auth', 'restore']) {
        const reply = await call(endpoint, { headers: { host: 'other.invalid' }, body: { email: 'parent@example.com' } });
        assert.equal(reply.status, 503, endpoint);
      }
    }
    assert.deepEqual(requests, []);
  } finally { process.env.SITE_URL = site; }
});

test('the preschool pilot rejects open coaching and new AI sales at the server', async () => {
  assert.equal((await call('sofia', { body: { slug: 'el-gato', message: 'hola' } })).status, 403);
  assert.equal((await call('checkout', { body: { product: 'club-sofia' } })).status, 403);
  assert.deepEqual(requests, []);
});

test('old and new passport clients cannot upload or retrieve child data; a digest never reads it', async () => {
  const session = makeAuthToken('adult@example.com', 'session');
  assert.equal((await call('sync', {})).status, 401);
  for (const method of ['GET', 'POST']) {
    const response = await call('sync', { method, body: { session, childName: 'Private', read: ['el-gato'], streak: { count: 3 } } });
    assert.deepEqual(response, { status: 200, ok: true, email: 'adult@example.com', localOnly: true, synced: false });
  }
  const digest = await call('cron-digest', { method: 'GET', headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal(digest.sent, 0);
  assert.deepEqual(requests, []);
});
