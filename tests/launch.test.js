// Node's built-in runner. All requests are intercepted before any provider can be reached.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { makeAuthToken, readToken, makeToken } = require('../api/_lib/util');

const originalEnv = process.env;
const originalFetch = global.fetch;
const { purchase } = require('../api/_lib/orders');
let requests, failMail, failStorage;
const order = {
  id: 'cs_example',
  created: 1700000000,
  status: 'complete',
  payment_status: 'paid',
  customer_details: { email: 'teacher@example.com' },
  metadata: { product: 'pack-animales', app: 'beibei-libros', unit_cents: '900' },
  currency: 'usd',
  livemode: false,
  mode: 'payment',
  amount_total: 900,
  amount_subtotal: 900,
  total_details: { amount_discount: 0, amount_tax: 0, amount_shipping: 0 },
  payment_intent: 'pi_example',
};

beforeEach(() => {
  const random = () => crypto.randomBytes(32).toString('hex');
  process.env = {
    STRIPE_WEBHOOK_SECRET: random(),
    LIBROS_CHECKOUT: 'test',
    LIBROS_COMMERCE: 'test',
    STRIPE_SECRET_KEY: 'sk_test_' + random(),
    ACCESS_TOKEN_SECRET: random(),
    RESEND_API_KEY: random(),
    RESEND_FROM: 'books@example.com',
    SITE_URL: 'https://books.example.com',
    LIBROS_TEST_SUPABASE_URL: 'https://db.invalid',
    LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY: random(),
    CRON_SECRET: random(),
    STRIPE_API_BASE: 'https://stripe.invalid',
    RESEND_API_BASE: 'https://mail.invalid',
  };
  requests = [];
  failMail = failStorage = false;
  let accepted = false,
    row;
  global.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    requests.push({
      path,
      key: options.headers['Idempotency-Key'],
      body: options.body && JSON.parse(options.body),
    });
    if (path === '/v1/checkout/sessions/' + order.id) return Response.json(order);
    if (path === '/emails') {
      assert.equal(options.headers['Idempotency-Key'], 'purchase-test-id-0');
      return Response.json({ id: 'mail' }, { status: failMail ? 503 : 200 });
    }
    if (path === '/v1/payment_intents/pi_example')
      return Response.json({
        id: 'pi_example',
        amount_received: 900,
        status: 'succeeded',
        currency: 'usd',
        livemode: false,
        latest_charge: {
          id: 'ch_example',
          currency: 'usd',
          amount_captured: 900,
          paid: true,
          disputed: false,
          refunded: false,
          amount_refunded: 0,
          payment_intent: 'pi_example',
        },
      });
    if (path === '/rest/v1/rpc/bl_orders') {
      if (failStorage) return Response.json({}, { status: 503 });
      const { op, arg } = JSON.parse(options.body);
      if (op === 'record') {
        row = {
          ...arg,
          id: 'test-id',
          state: 'active',
          refunded: 0,
          refund_ids: [],
          current_payment: null,
          invoice: null,
          invoice_created: null,
        };
        return Response.json(row);
      }
      if (op === 'lookup') return Response.json([row]);
      if (op === 'delivery') return Response.json({ status: accepted ? 'accepted' : 'pending', generation: 0 });
      if (op === 'claim') return Response.json({ lease: 'lease' });
      if (op === 'finish') {
        accepted = !!arg.receipt;
        return Response.json({ status: accepted ? 'accepted' : 'pending' });
      }
    }
    throw new Error('Unexpected provider call');
  };
});
afterEach(() => {
  process.env = originalEnv;
  global.fetch = originalFetch;
});

async function call(endpoint, req) {
  const res = {
    setHeader() {},
    end(data) {
      this.body = JSON.parse(data);
    },
  };
  await require('../api/' + endpoint)({ method: 'POST', headers: {}, ...req }, res);
  return { status: res.statusCode, ...res.body };
}
function callback(session, type = 'checkout.session.completed', tamper = false) {
  const rawBody = JSON.stringify({ livemode: false, type, data: { object: session } });
  const time = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
    .update(`${time}.${rawBody}`)
    .digest('hex');
  return call('webhook', {
    rawBody,
    headers: { 'stripe-signature': `t=${time},v1=${tamper ? 'z'.repeat(64) : sig}` },
  });
}
const mail = () => requests.filter((r) => r.path === '/emails');

test('webhook authenticates the original bytes before any lazy JSON getter, even on a replayed stream', async () => {
  const data = { livemode: false, type: 'checkout.session.completed', data: { object: order }, locale: '¡Sí!' };
  const compact = Buffer.from(JSON.stringify(data));
  const raw = Buffer.from(JSON.stringify(data, null, 2) + '\n');
  const split = raw.indexOf('í') + 1;
  const run = async (signed, source) => {
    const t = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
      .update(t + '.')
      .update(signed)
      .digest('hex');
    const req = { method: 'POST', headers: { 'stripe-signature': 't=' + t + ',v1=' + sig } };
    let parsed = false;
    if (source === 'stream' || source === 'replay') {
      const stream = Readable.from([raw.subarray(0, split), raw.subarray(split)]);
      // Vercel's Node helper can restore .on('data'/'end') after exhausting the original request.
      req.on = stream.on.bind(stream);
      req.readable = source === 'stream';
      req.readableEnded = !req.readable;
      Object.defineProperty(req, 'body', {
        get() {
          parsed = true;
          return data;
        },
      });
    } else Object.assign(req, source);
    const res = { setHeader() {}, end() {} };
    await require('../api/webhook')(req, res);
    assert.equal(parsed, false, 'do not read the parsed-body getter');
    return res.statusCode;
  };
  assert.equal(await run(compact, 'stream'), 400);
  assert.equal(await run(compact, { body: data }), 400);
  assert.equal(mail().length, 0);
  for (const source of ['stream', 'replay', { rawBody: raw }, { body: raw }, { body: raw.toString() }]) {
    assert.equal(await run(raw, source), 200);
  }
  assert.equal(mail().length, 1);
});

test('signed payment delivers the purchased pack without a return visit; retries use identical email and key', async () => {
  assert.equal((await callback(order)).status, 200);
  assert.equal(mail().length, 1);
  assert.equal(requests.find((r) => r.body?.op === 'record').body.arg.product, 'pack-animales');
  const first = mail()[0];
  assert.equal(first.key, 'purchase-test-id-0');
  assert.deepEqual(first.body.to, [order.customer_details.email]);
  const link = new URL(first.body.html.match(/href="([^"]+)"/)[1]);
  assert.equal(link.origin + link.pathname, process.env.SITE_URL + '/mis-compras/');
  const token = link.searchParams.get('t');
  assert.deepEqual(readToken(token).products, ['pack-animales']);
  assert.equal((await callback(order)).status, 200);
  const access = await call('access', { method: 'GET', query: { session_id: order.id } });
  assert.equal(access.token, token);
  assert.deepEqual(mail(), [first]); // accepted once, even after a new return visit
});

test('pending, expired, malformed, unknown or unsigned orders never grant or send', async () => {
  for (const change of [
    { payment_status: 'unpaid' },
    { status: 'expired' },
    { status: 'open', payment_status: 'no_payment_required' },
    { metadata: { product: 'unknown' } },
    { id: '' },
    { metadata: { product: 'club' } },
  ]) {
    await callback({ ...order, ...change });
  }
  assert.equal((await callback(order, undefined, true)).status, 400);
  assert.deepEqual(requests, []);
});

test('delayed settlement waits for payment, storage is mandatory and approved coupons balance', async () => {
  await callback({ ...order, payment_status: 'unpaid' });
  assert.equal(mail().length, 0);
  delete process.env.LIBROS_TEST_SUPABASE_URL;
  assert.equal((await callback(order)).status, 503);
  assert.equal(mail().length, 0);
  process.env.LIBROS_TEST_SUPABASE_URL = 'https://db.invalid';
  assert.equal((await callback(order, 'checkout.session.async_payment_succeeded')).status, 200);
  assert.equal(mail().length, 1);
  const promo = {
    ...order,
    payment_status: 'no_payment_required',
    amount_total: 0,
    payment_intent: null,
    total_details: { ...order.total_details, amount_discount: 900 },
    metadata: { ...order.metadata, promo: 'approved' },
  };
  assert.equal(purchase({ ...promo, metadata: order.metadata }), null);
  process.env.LIBROS_TEST_PROMOS = 'true';
  assert.equal(purchase(promo).total, 0);
  assert.equal(purchase({ ...promo, amount_total: 1 }), null);
  const taxed = { ...order, amount_total: 975, total_details: { ...order.total_details, amount_tax: 75 } };
  assert.equal(purchase(taxed).tax, 75);
  assert.equal(purchase({ ...taxed, amount_total: 900 }), null);
  const member = purchase({
    ...order,
    mode: 'subscription',
    payment_intent: null,
    subscription: 'sub_member',
    customer: 'cus_member',
    metadata: { ...order.metadata, product: 'club' },
  });
  assert.equal(member.subscription, 'sub_member');
  const token = makeToken([member.product], member.email, member.subscription);
  assert.equal(readToken(token).subscription, 'sub_member');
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
  assert.deepEqual(mail()[0], mail()[2]);
});

test('checkout fails closed before calling Stripe if delivery settings are missing', async () => {
  for (const setting of [
    'RESEND_FROM',
    'RESEND_API_KEY',
    'ACCESS_TOKEN_SECRET',
    'STRIPE_WEBHOOK_SECRET',
    'SITE_URL',
  ]) {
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
        const reply = await call(endpoint, {
          headers: { host: 'other.invalid' },
          body: { email: 'parent@example.com' },
        });
        assert.equal(reply.status, 503, endpoint);
      }
    }
    assert.deepEqual(requests, []);
  } finally {
    process.env.SITE_URL = site;
  }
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
    const response = await call('sync', {
      method,
      body: { session, childName: 'Private', read: ['el-gato'], streak: { count: 3 } },
    });
    assert.deepEqual(response, {
      status: 200,
      ok: true,
      email: 'adult@example.com',
      localOnly: true,
      synced: false,
    });
  }
  const digest = await call('cron-digest', {
    method: 'GET',
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  assert.equal(digest.sent, 0);
  assert.deepEqual(requests, []);
});

test('no inherited database, external audience or arbitrary real recipient in sandbox mode', async () => {
  const { enabled } = require('../api/_lib/orders');
  const { deliveryReady } = require('../api/_lib/fulfillment');
  process.env.SUPABASE_URL = process.env.LIBROS_TEST_SUPABASE_URL + '/';
  assert.equal(enabled(), false);
  delete process.env.SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY;
  assert.equal(enabled(), false);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.equal(enabled(), true);
  process.env.RESEND_API_BASE = 'https://api.resend.com';
  process.env.RESEND_AUDIENCE_ID = 'fixture';
  process.env.LIBROS_TEST_MAIL = 'true';
  assert.equal(deliveryReady(), false);
  process.env.LIBROS_TEST_RECIPIENT = 'allowed@example.com';
  assert.equal(deliveryReady('allowed@example.com'), true);
  for (const endpoint of ['auth', 'restore', 'subscribe']) {
    assert.equal((await call(endpoint, { body: { email: 'outsider@example.com' } })).status, 503);
  }
  assert.equal((await call('subscribe', { body: { email: 'allowed@example.com' } })).status, 503);
  await assert.rejects(async () => require('../api/_lib/email').sendEmail({ to: 'outsider@example.com' }));
  process.env.VERCEL_ENV = 'production';
  assert.equal(deliveryReady('allowed@example.com'), false);
  assert.deepEqual(requests, []);
});
