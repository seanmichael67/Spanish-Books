// Run with bash tests/commerce/disposable.sh node --test tests/commerce/orders.js
// Only the throwaway database is real. No Stripe or Resend network calls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { readToken, makeAuthToken, makeToken } = require('../../api/_lib/util');
const { support, inWindow } = require('../../api/_lib/support');
const { rpc } = require('../../api/_lib/orders');
const container = process.env.LIBROS_TEST_CONTAINER;
assert.match(container, /^libros-proof-\d+-\d+-postgres$/);
const db = process.env.LIBROS_TEST_REST;
const key = process.env.LIBROS_TEST_JWT;
assert.match(db, /^http:\/\/127\.0\.0\.1:\d+$/);
const random = () => crypto.randomBytes(32).toString('hex');
process.env = {
  NODE_TEST_CONTEXT: process.env.NODE_TEST_CONTEXT,
  LIBROS_COMMERCE: 'test',
  LIBROS_CHECKOUT: 'test',
  SITE_URL: 'http://localhost:3210',
  ACCESS_TOKEN_SECRET: random(),
  STRIPE_WEBHOOK_SECRET: random(),
  STRIPE_SECRET_KEY: 'sk_test_' + random(),
  STRIPE_API_BASE: 'https://payments.invalid',
  RESEND_API_KEY: random(),
  RESEND_API_BASE: 'https://mail.invalid',
  RESEND_FROM: 'books@example.com',
  LIBROS_TEST_SUPABASE_URL: 'https://orders.invalid',
  LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY: key,
};
const disputes = {},
  refundCalls = [],
  sessions = {},
  subscriptions = {},
  intents = {},
  refunds = {},
  messages = [];
const fetchLocal = global.fetch;
let mailDown = false,
  dbDown = false,
  stripeDown = false;
global.fetch = async (url, options) => {
  const { origin, pathname, searchParams } = new URL(url);
  if (origin === process.env.LIBROS_TEST_SUPABASE_URL) {
    assert.ok(pathname.startsWith('/rest/v1/'));
    if (dbDown) return Response.json({}, { status: 503 });
    const response = await fetchLocal(db + pathname.slice(8) + new URL(url).search, options);
    return response;
  }
  if (origin === process.env.RESEND_API_BASE && pathname === '/emails') {
    messages.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] });
    return Response.json({ id: 'mail-' + messages.length }, { status: mailDown ? 503 : 200 });
  }
  assert.equal(origin, process.env.STRIPE_API_BASE);
  if (pathname === '/v1/billing_portal/sessions' && options.method === 'POST') {
    return Response.json({ url: 'https://portal.invalid/' + new URLSearchParams(options.body).get('customer') });
  }
  if (pathname === '/v1/refunds' && options.method === 'POST') {
    const params = new URLSearchParams(options.body);
    const pi = params.get('payment_intent');
    const amount = Number(params.get('amount'));
    refundCalls.push({ pi, amount, key: options.headers['Idempotency-Key'] });
    const receipt = {
      id: 're_' + pi + '_received',
      payment_intent: pi,
      amount,
      status: 'succeeded',
      metadata: { libros_refund: params.get('metadata[libros_refund]') },
    };
    if (pi === 'pi_unknown' || (pi === 'pi_deferred' && refundCalls.filter((r) => r.pi === pi).length === 1))
      throw new Error('Unknown provider result');
    (refunds[pi] ||= []).push(receipt);
    intents[pi].latest_charge.refunded = true;
    intents[pi].latest_charge.amount_refunded += amount;
    if (pi === 'pi_lost') throw new Error('Lost refund response');
    return Response.json(receipt);
  }
  assert.equal(options.method, 'GET');
  if (stripeDown) return Response.json({}, { status: 503 });
  const id = pathname.split('/').pop();
  const list = (data) => Response.json({ data, has_more: false });
  if (pathname.startsWith('/v1/checkout/sessions/')) return Response.json(sessions[id]);
  if (pathname.startsWith('/v1/subscriptions/')) return Response.json(subscriptions[id]);
  if (pathname.startsWith('/v1/payment_intents/')) return Response.json(intents[id]);
  if (pathname === '/v1/disputes') return list(disputes[searchParams.get('payment_intent')] || []);
  if (pathname === '/v1/refunds') return list(refunds[searchParams.get('payment_intent')] || []);
  if (pathname === '/v1/invoice_payments') {
    const invoice = searchParams.get('invoice');
    return list([
      {
        invoice,
        status: 'paid',
        amount_paid: 900,
        payment: { type: 'payment_intent', payment_intent: 'pi_' + invoice.slice(3) },
      },
    ]);
  }
  throw new Error('Unexpected provider path ' + pathname);
};

function fixture(name, product, email = 'Teacher@Example.com') {
  const id = 'cs_test_' + name;
  const member = product === 'club';
  const pi = 'pi_' + name;
  const sub = 'sub_' + name;
  intents[pi] = {
    id: pi,
    customer: 'cus_' + name,
    livemode: false,
    status: 'succeeded',
    amount_received: 900,
    currency: 'usd',
    latest_charge: {
      id: 'ch_' + name,
      paid: true,
      currency: 'usd',
      amount_captured: 900,
      payment_intent: pi,
      amount: 900,
      amount_refunded: 0,
      refunded: false,
      disputed: false,
    },
  };
  if (member)
    subscriptions[sub] = {
      id: sub,
      status: 'active',
      customer: 'cus_' + name,
      livemode: false,
      latest_invoice: {
        id: 'in_' + name,
        created: 1700000000,
        customer: 'cus_' + name,
        parent: { subscription_details: { subscription: sub } },
        billing_reason: 'subscription_create',
        status: 'paid',
        amount_paid: 900,
        currency: 'usd',
      },
    };
  return (sessions[id] = {
    id,
    livemode: false,
    created: 1700000000,
    status: 'complete',
    payment_status: 'paid',
    customer: 'cus_' + name,
    customer_details: { email },
    currency: 'usd',
    amount_subtotal: 900,
    amount_total: 900,
    total_details: { amount_discount: 0, amount_tax: 0, amount_shipping: 0 },
    metadata: { product, app: 'beibei-libros', unit_cents: '900' },
    ...(member ? { mode: 'subscription', subscription: sub } : { mode: 'payment', payment_intent: pi }),
  });
}
async function call(endpoint, body, query) {
  const res = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(data) {
      this.data = this.headers['Content-Type']?.includes('application/json') ? JSON.parse(data) : data;
    },
  };
  await require('../../api/' + endpoint)(
    { method: query ? 'GET' : 'POST', headers: {}, query, body, ...body?.request },
    res,
  );
  return { status: res.statusCode, data: res.data, headers: res.headers };
}
const webhook = (obj, type = 'checkout.session.completed', eventId = 'evt_' + obj.id, livemode = false) => {
  const rawBody = JSON.stringify({ id: eventId, livemode, type, data: { object: obj } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
    .update(t + '.' + rawBody)
    .digest('hex');
  return call('webhook', { request: { rawBody, headers: { 'stripe-signature': 't=' + t + ',v1=' + sig } } });
};
function refund(name, amount = 900) {
  const payment_intent = 'pi_' + name;
  const charge = intents[payment_intent].latest_charge;
  charge.amount_refunded = amount;
  charge.refunded = amount === 900;
  refunds[payment_intent] = [{ id: 're_' + name, status: 'succeeded', payment_intent, amount }];
  return charge;
}
const returnPage = (s) => call('access', null, { session_id: s.id });
const verify = async (t) => (await call('verify', { t })).data.products;
const print = async (t, product) => (await call('pack', null, { t, product })).status;
const link = () => new URL(messages.at(-1).html.match(/href="([^"]+)"/)[1]).searchParams.get('t');

test('two packs plus membership, reverse replay, clean device and old links', async () => {
  const a = fixture('first', 'pack-animales'),
    b = fixture('second', 'pack-colores'),
    c = fixture('third', 'club');
  for (const order of [a, b, c]) assert.equal((await webhook(order)).status, 200);
  assert.equal(messages.length, 3);
  const first = (await returnPage(a)).data.token;
  assert.equal(messages.length, 3, 'return visit cannot re-send');
  const email = 'teacher@example.com';
  await call('restore', { email });
  const combined = link();
  assert.deepEqual(await verify(combined), ['club', 'pack-animales', 'pack-colores']);
  const charge = refund('first');
  subscriptions.sub_third.status = 'canceled';
  const deleted = () => webhook(subscriptions.sub_third, 'customer.subscription.deleted');
  const refunded = () => webhook(charge, 'charge.refunded');
  for (const f of [
    deleted,
    refunded,
    refunded,
    deleted,
    () => webhook(c),
    () => webhook(b),
    () => webhook(a),
    () => webhook(a, 'checkout.session.async_payment_succeeded', 'evt_late'),
    () => webhook({ id: 'sub_third', status: 'active' }, 'customer.subscription.updated', 'evt_stale'),
  ]) {
    assert.equal((await f()).status, 200);
  }
  assert.equal(messages.length, 4);
  assert.equal((await returnPage(a)).status, 402);
  assert.deepEqual(await verify(first), []);
  assert.deepEqual(await verify(combined), ['pack-colores']);
  assert.equal(await print(first, 'pack-animales'), 403);
  assert.equal(await print(combined, 'pack-colores'), 200);
  assert.deepEqual(await verify(makeToken(['pack-animales', 'pack-colores', 'club'], email, 'sub_third')), [
    'pack-colores',
  ]);
  await call('restore', { email });
  assert.deepEqual(readToken(link()).products, ['pack-colores']);
  const login = await call('auth', null, { token: makeAuthToken(email) });
  const token = new URLSearchParams(new URL(login.headers.Location, process.env.SITE_URL).hash.slice(1)).get('t');
  assert.deepEqual(readToken(token).products, ['pack-colores']);
  assert.equal(messages.length, 5);
});

test('concurrent return and signed callbacks, repurchase after refund, no reactivation of old link', async () => {
  const email = 'repeat@example.com';
  const order = fixture('repeat', 'pack-animales', email);
  const before = messages.length;
  const results = await Promise.all([returnPage(order), webhook(order), webhook(order), returnPage(order)]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200, 200, 200],
  );
  assert.equal(messages.length, before + 1);
  const old = results[0].data.token;
  const partial = refund('repeat', 450);
  await webhook(partial, 'charge.refunded', 'evt_partial');
  assert.deepEqual(await verify(old), ['pack-animales']);
  const full = refund('repeat');
  refunds.pi_repeat = [450, 450].map((amount, i) => ({
    id: i ? 're_another' : 're_repeat',
    status: 'succeeded',
    payment_intent: 'pi_repeat',
    amount,
  }));
  await webhook(full, 'charge.refunded', 'evt_full');
  const newer = fixture('newer', 'pack-animales', email);
  const current = (await returnPage(newer)).data.token;
  await webhook(full, 'charge.refunded', 'evt_resent');
  assert.deepEqual(await verify(old), []);
  assert.deepEqual(await verify(current), ['pack-animales']);
  assert.equal(messages.length, before + 2);
  await call('restore', { email });
  assert.deepEqual(await verify(link()), ['pack-animales']);
});

test('refund and deletion before checkout suppress delivery, active sibling remains accessible', async () => {
  const email = 'mixed@example.com';
  const cancelled = fixture('cancel', 'club', email);
  const active = fixture('stay', 'club', email);
  const pack = fixture('early', 'pack-colores', email);
  const before = messages.length;
  subscriptions.sub_cancel.status = 'canceled';
  await webhook(subscriptions.sub_cancel, 'customer.subscription.deleted');
  await webhook(refund('early'), 'charge.refunded');
  for (const order of [active, cancelled, pack]) assert.equal((await webhook(order)).status, 200);
  assert.equal(messages.length, before + 1);
  await call('restore', { email });
  assert.equal(readToken(link()).subscription, 'sub_stay');
  assert.equal(await print(link(), 'pack-colores'), 200);
  const membership = link();
  await webhook(refund('stay'), 'charge.refunded');
  assert.deepEqual(await verify(membership), []);
  Object.assign(subscriptions.sub_stay.latest_invoice, {
    id: 'in_renewal',
    created: 1702592000,
    billing_reason: 'subscription_cycle',
    subtotal: 900,
    total: 900,
  });
  fixture('renewal', 'pack-animales', 'other@example.com');
  intents.pi_renewal.customer = active.customer;
  await webhook(
    { id: 'in_renewal', parent: { subscription_details: { subscription: 'sub_stay' } } },
    'invoice.paid',
  );
  assert.deepEqual(await verify(membership), ['club']);
});

test('database and provider failures do not mint access. A retry has the same body and key', async () => {
  const order = fixture('outage', 'pack-animales', 'outage@example.com');
  const before = messages.length;
  dbDown = true;
  try {
    assert.equal((await webhook(order)).status, 503);
    assert.equal((await call('checkout', { product: 'pack-animales' })).status, 503);
    assert.ok(!(await returnPage(order)).data.token);
    assert.equal(messages.length, before);
  } finally {
    dbDown = false;
  }
  mailDown = true;
  let receipt;
  try {
    receipt = await returnPage(order);
    assert.ok(receipt.data.token);
    assert.equal(receipt.data.emailed, false);
    assert.equal(messages.length, before + 1);
    assert.deepEqual(await verify(receipt.data.token), ['pack-animales']);
  } finally {
    mailDown = false;
  }
  stripeDown = true;
  try {
    assert.equal((await call('verify', { t: receipt.data.token })).status, 503);
    assert.equal(await print(receipt.data.token, 'pack-animales'), 503);
  } finally {
    stripeDown = false;
  }
  const { retryPending } = require('../../api/_lib/fulfillment');
  await retryPending();
  assert.equal(messages.length, before + 2);
  assert.deepEqual(messages.at(-1), messages.at(-2));
  await retryPending();
  await webhook(order);
  assert.equal(messages.length, before + 2);
});

test('unknown result during mail outage followed by refund suppresses all retries', async () => {
  const order = fixture('suppressed', 'pack-colores', 'suppressed@example.com');
  mailDown = true;
  try {
    await webhook(order);
  } finally {
    mailDown = false;
  }
  const before = messages.length;
  await webhook(refund('suppressed'), 'charge.refunded');
  await require('../../api/_lib/fulfillment').retryPending();
  await webhook(order);
  assert.equal(messages.length, before);
});

test('anonymous API has neither order table access nor RPC execution', async () => {
  const r = await fetchLocal(db + '/rpc/bl_orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'lookup', arg: { email: 'teacher@example.com' } }),
  });
  assert.ok([401, 403, 404].includes(r.status));
  const table = await fetchLocal(db + '/bl_orders');
  assert.ok([401, 403, 404].includes(table.status));
});

test('checkout is closed by default, in production, on live keys and without the order store', async () => {
  for (const changes of [
    { LIBROS_COMMERCE: '' },
    { VERCEL_ENV: 'production' },
    { STRIPE_SECRET_KEY: 'sk_live_not_a_key' },
    { LIBROS_TEST_SUPABASE_URL: '' },
    { LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY: '' },
  ]) {
    const saved = process.env;
    process.env = { ...saved, ...changes };
    try {
      assert.equal((await call('checkout', { product: 'pack-animales' })).status, 503);
    } finally {
      process.env = saved;
    }
  }
});

test('conflicting environment, untrusted metadata, bad totals and missing proof do not unlock', async () => {
  const before = messages.length;
  const changes = [
    { livemode: true },
    { mode: 'subscription' },
    { payment_intent: null },
    { amount_total: 1 },
    { amount_total: 0, payment_status: 'no_payment_required' },
    { metadata: { product: 'pack-animales', app: 'another-site', unit_cents: '900' } },
    { currency: 'eur' },
    { customer_details: { email: 'no-address' } },
    { status: 'expired' },
    { payment_status: 'unpaid' },
  ];
  for (const [index, change] of changes.entries()) {
    const order = Object.assign(fixture('invalid' + index, 'pack-animales'), change);
    assert.ok(!(await returnPage(order)).data.token);
    await webhook(order);
  }
  assert.equal(messages.length, before);
});

test('no purchase credential can be substituted with a sign-in or session token', async () => {
  for (const kind of ['session', 'magic']) {
    const t = makeAuthToken('teacher@example.com', kind);
    assert.equal(readToken(t), null);
    assert.deepEqual(await verify(t), []);
    assert.equal(await print(t, 'pack-colores'), 403);
  }
});

test('14-day support boundary, preview, changing amount and exactly one test refund', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.ok(inWindow(now - 14 * 86400, now, now));
  assert.ok(!inWindow(now - 14 * 86400 - 1, now, now));
  assert.ok(!inWindow(now, now + 1, now));
  assert.ok(!inWindow(now, now - 1, now));
  const order = fixture('support', 'pack-colores', 'help@example.com');
  const receipt = await returnPage(order);
  const [id] = readToken(receipt.data.token).ids;
  const request = { action: 'preview', id, requested: now };
  const charge = intents.pi_support.latest_charge;
  charge.created = now - 15 * 86400;
  const late = await support(request);
  assert.equal(late.eligible, false);
  const refundRequest = { ...request, action: 'refund', confirm: 'test-only', reference: late.reference };
  await assert.rejects(support(refundRequest), /disabled/);
  process.env.LIBROS_TEST_REFUNDS = 'true';
  try {
    await assert.rejects(support(refundRequest), /out-of-window/);
    charge.created = now - 86400;
    const full = await support(request);
    assert.equal(full.amount, 900);
    refund('support', 300);
    await assert.rejects(support(refundRequest), /changed/);
    assert.equal(refundCalls.length, 0);
    const revised = await support(request);
    assert.equal(revised.amount, 600);
    const approved = { ...refundRequest, reference: revised.reference };
    const reply = await support(approved);
    assert.deepEqual(reply, { providerStatus: 'succeeded', order: 'refunded', membership: false });
    await assert.rejects(support(approved));
    assert.equal(refundCalls.length, 1);
    assert.deepEqual(refundCalls, [
      { pi: 'pi_support', amount: 600, key: 'libros-refund-' + refunds.pi_support.at(-1).metadata.libros_refund },
    ]);
    assert.deepEqual((await support({ action: 'status', id })).refundAttempts, [
      { requested: now, amount: 600, status: 'succeeded' },
    ]);
    assert.equal(await print(receipt.data.token, 'pack-colores'), 403);
    await assert.rejects(
      support({ action: 'reissue', id, checkedPriorDelivery: true, confirm: 'test-only', generation: 0 }),
    );
  } finally {
    delete process.env.LIBROS_TEST_REFUNDS;
  }
});

test('pending and failed refunds keep access, a dispute holds it until won', async () => {
  const order = fixture('dispute', 'pack-animales', 'dispute@example.com');
  const { token } = (await returnPage(order)).data;
  const charge = refund('dispute');
  refunds.pi_dispute[0].status = 'pending';
  assert.deepEqual(await verify(token), ['pack-animales']);
  refunds.pi_dispute[0].status = 'requires_action';
  assert.deepEqual(await verify(token), ['pack-animales']);
  refunds.pi_dispute[0].status = 'failed';
  charge.amount_refunded = 0;
  charge.refunded = false;
  assert.deepEqual(await verify(token), ['pack-animales']);
  charge.disputed = true;
  disputes.pi_dispute = [{ payment_intent: 'pi_dispute', status: 'needs_response' }];
  await webhook(disputes.pi_dispute[0], 'charge.dispute.created');
  assert.deepEqual(await verify(token), []);
  disputes.pi_dispute[0].status = 'won';
  await webhook(disputes.pi_dispute[0], 'charge.dispute.closed', 'evt_won');
  assert.deepEqual(await verify(token), ['pack-animales']);
  disputes.pi_dispute[0].status = 'lost';
  assert.deepEqual(await verify(token), []);
});

test('a failed or canceled request cannot account for money missing from the charge', async () => {
  for (const status of ['failed', 'canceled']) {
    const name = 'conflict_' + status;
    const s = fixture(name, 'pack-animales', name + '@example.com');
    const { token } = (await returnPage(s)).data;
    const { payment_intent: payment } = s;
    const charge = refund(name);
    refunds[payment][0].status = status;
    const before = messages.length;
    assert.equal((await webhook(charge, 'charge.refunded')).status, 503);
    assert.equal((await call('verify', { t: token })).status, 503);
    assert.equal(await print(token, 'pack-animales'), 503);
    assert.ok(!(await returnPage(s)).data.token);
    assert.equal(messages.length, before);
    // Once the charge also confirms a failure, an unsuccessful attempt
    // cannot remove the purchase. A later successful refund still can.
    charge.amount_refunded = 0;
    charge.refunded = false;
    assert.deepEqual(await verify(token), ['pack-animales']);
    refunds[payment].push({ id: 're_final_' + name, amount: 900, payment_intent: payment, status: 'succeeded' });
    charge.amount_refunded = 900;
    charge.refunded = true;
    assert.deepEqual(await verify(token), []);
    assert.equal(await print(token, 'pack-animales'), 403);
  }
});

test('an incomplete list of partial refunds cannot hide a fully refunded charge', async () => {
  const s = fixture('parts', 'pack-animales', 'parts@example.com');
  const { token } = (await returnPage(s)).data;
  const charge = refund('parts', 300);
  assert.deepEqual(await verify(token), ['pack-animales']);
  charge.amount_refunded = 900;
  charge.refunded = true;
  // An overlapping provider page repeats the first record but omits another 600.
  refunds.pi_parts.push({ ...refunds.pi_parts[0] });
  assert.equal((await webhook(charge, 'charge.refunded')).status, 503);
  assert.equal(await print(token, 'pack-animales'), 503);
  assert.ok(!(await returnPage(s)).data.token);
  // A failed attempt for the missing balance also cannot explain the charge.
  refunds.pi_parts.push({ id: 're_failedpart', amount: 600, payment_intent: 'pi_parts', status: 'failed' });
  assert.equal((await webhook(charge, 'charge.refunded')).status, 503);
  assert.equal(await print(token, 'pack-animales'), 503);
  refunds.pi_parts.push({ id: 're_lastpart', amount: 600, payment_intent: 'pi_parts', status: 'succeeded' });
  refunds.pi_parts.push({ id: 're_over', amount: 1, payment_intent: 'pi_parts', status: 'pending' });
  assert.equal((await webhook(charge, 'charge.refunded')).status, 503);
  refunds.pi_parts.pop();
  assert.equal((await webhook(charge, 'charge.refunded')).status, 200);
  assert.deepEqual(await verify(token), []);
  const [row] = await rpc('lookup', { payment: 'pi_parts' });
  assert.deepEqual(row.refund_ids, ['re_lastpart', 're_parts']);
  assert.equal(row.refunded, 900);
});

test('an unknown outcome older than the provider window cannot auto-send, reissue requires explicit reconciliation', async () => {
  const order = fixture('timeout', 'pack-animales', 'timeout@example.com');
  mailDown = true;
  let token;
  try {
    token = (await returnPage(order)).data.token;
  } finally {
    mailDown = false;
  }
  const [id] = readToken(token).ids;
  const count = messages.length;
  assert.match(id, /^[a-f0-9-]{36}$/);
  require('node:child_process').execFileSync(
    'docker',
    ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'],
    {
      input:
        "update libros_private.deliveries set first_attempt=now()-interval '25 hours' where order_id='" +
        id +
        "';",
    },
  );
  await support({ action: 'retry', confirm: 'test-only' });
  await webhook(order);
  assert.equal(messages.length, count);
  assert.equal((await support({ action: 'status', id })).status, 'review');
  const request = { action: 'reissue', id, generation: 0, confirm: 'test-only' };
  await assert.rejects(support(request));
  request.checkedPriorDelivery = true;
  assert.equal((await support(request)).accepted, true);
  await assert.rejects(support(request));
  assert.equal(messages.length, count + 1);
  assert.notEqual(messages.at(-1).key, messages.at(-2).key);
  assert.equal((await rpc('delivery', { id })).status, 'accepted');
});

test('legacy reconciliation never re-mails, cannot leak another family or regrant a refunded order', async () => {
  const old = fixture('legacy', 'pack-animales', 'Archive@example.com');
  old.metadata = { product: 'pack-animales' };
  const before = messages.length;
  assert.ok(!(await returnPage(old)).data.token);
  const request = { action: 'import', session: old.id, confirm: 'test-only' };
  await assert.rejects(support(request));
  const row = await support({ ...request, verifiedSource: true });
  assert.equal(row.order, 'active');
  const token = makeToken(['pack-animales'], 'archive@example.com');
  assert.deepEqual(await verify(token), ['pack-animales']);
  assert.deepEqual(await verify(makeToken(['pack-animales'], 'stranger@example.com')), []);
  assert.deepEqual(await verify(makeToken(['pack-animales'], 'archive@example.com', '', old.created - 1)), []);
  await webhook(refund('legacy'), 'charge.refunded');
  assert.deepEqual(await verify(token), []);
  assert.equal(messages.length, before);
});

test('multiple plans and past-due billing stay manageable without cross-account access', async () => {
  const email = 'plans@example.com';
  const one = fixture('plan1', 'club', email),
    two = fixture('plan2', 'club', email);
  const other = fixture('foreign', 'club', 'otherplans@example.com');
  for (const order of [one, two, other]) await webhook(order);
  subscriptions.sub_plan1.cancel_at_period_end = true;
  subscriptions.sub_plan2.status = 'past_due';
  await call('restore', { email });
  const t = link();
  const { billing, products } = (await call('verify', { t })).data;
  assert.deepEqual(products, ['club']);
  assert.equal(billing.length, 2);
  const paused = billing.find((o) => !o.active);
  const login = await call('auth', null, { token: makeAuthToken(email) });
  const proof = new URLSearchParams(login.headers.Location.split('#')[1]).get('billing');
  assert.ok(proof);
  assert.equal((await call('portal', { t })).status, 401);
  for (const kind of ['session', 'magic']) {
    assert.equal((await call('portal', { t, billing: makeAuthToken(email, kind) })).status, 401);
  }
  assert.equal((await call('portal', { t, billing: makeAuthToken(email, 'billing', 0) })).status, 401);
  assert.equal(
    (await call('portal', { t, billing: makeAuthToken('otherplans@example.com', 'billing') })).status,
    403,
  );
  assert.equal(
    (await call('portal', { t, billing: proof, order: paused.id })).data.url,
    'https://portal.invalid/cus_plan2',
  );
  const foreign = (await rpc('lookup', { subscription: 'sub_foreign' }))[0];
  assert.equal((await call('portal', { t, billing: proof, order: foreign.id })).status, 403);
  subscriptions.sub_plan1.status = 'canceled';
  assert.deepEqual(await verify(t), []);
  assert.equal(await print(t, 'pack-animales'), 402);
  assert.equal((await call('portal', { t, billing: proof, order: paused.id })).status, 200);
  subscriptions.sub_plan2.status = 'active';
  await webhook({ id: 'in_plan2', subscription: 'sub_plan2' }, 'invoice.payment_failed');
  assert.deepEqual(await verify(t), ['club']);
});

test('an immutable order cannot be reassigned to a different customer or product on replay', async () => {
  const order = fixture('unchanged', 'pack-colores', 'original@example.com');
  const old = (await returnPage(order)).data.token;
  const count = messages.length;
  const reassigned = { ...order, customer_details: { email: 'other@example.com' } };
  assert.equal((await webhook(reassigned)).status, 503);
  assert.equal(
    (await webhook({ ...order, metadata: { ...order.metadata, product: 'pack-animales' } })).status,
    503,
  );
  assert.equal(messages.length, count);
  assert.deepEqual(await verify(old), ['pack-colores']);
});

test('an old invoice refund leaves the next paid renewal intact', async () => {
  const s = fixture('prior', 'club', 'renew@example.com');
  const t = (await returnPage(s)).data.token;
  fixture('nextbill', 'pack-animales');
  intents.pi_nextbill.customer = s.customer;
  Object.assign(subscriptions.sub_prior.latest_invoice, {
    id: 'in_nextbill',
    created: 1702592000,
    billing_reason: 'subscription_cycle',
    subtotal: 900,
    total: 900,
  });
  await webhook(refund('prior'), 'charge.refunded');
  assert.deepEqual(await verify(t), ['club']);
  assert.equal((await rpc('lookup', { subscription: 'sub_prior' }))[0].current_payment, 'pi_nextbill');
});

test('a zero-dollar or mismatched cycle cannot erase a refund or revive access', async () => {
  const s = fixture('refundedplan', 'club', 'renewal-check@example.com');
  const membership = (await returnPage(s)).data.token;
  assert.deepEqual(await verify(membership), ['club']);
  await webhook(refund('refundedplan'), 'charge.refunded');
  assert.deepEqual(await verify(membership), []);
  const sub = subscriptions.sub_refundedplan;
  const cycle = {
    ...sub.latest_invoice,
    id: 'in_newcycle',
    created: 1702592000,
    billing_reason: 'subscription_cycle',
    subtotal: 900,
    total: 900,
  };
  fixture('newcycle', 'pack-animales');
  intents.pi_newcycle.customer = s.customer;
  const before = messages.length;
  for (const change of [
    { amount_paid: 0, total: 0 },
    { amount_paid: 0 },
    { amount_paid: 900, subtotal: 1200 },
    { amount_paid: 900, total: 1200 },
    { amount_paid: 900, billing_reason: 'subscription_create' },
  ]) {
    sub.latest_invoice = { ...cycle, ...change };
    assert.equal((await webhook(sub.latest_invoice, 'invoice.paid')).status, 200);
    assert.deepEqual(await verify(membership), [], JSON.stringify(change));
    assert.equal(await print(membership, 'pack-animales'), 402);
    assert.equal((await returnPage(s)).data.token, undefined);
    const [row] = await rpc('lookup', { subscription: sub.id });
    assert.equal(row.current_payment, 'pi_refundedplan');
    assert.deepEqual(row.refund_ids, ['re_refundedplan']);
    assert.equal(row.refunded, 900);
  }
  assert.equal(messages.length, before);
  sub.latest_invoice = cycle;
  await webhook(cycle, 'invoice.paid');
  assert.deepEqual(await verify(membership), ['club']);
  assert.equal((await rpc('lookup', { subscription: sub.id }))[0].current_payment, 'pi_newcycle');
});

test('a stale full-price cycle cannot replace a later refunded invoice', async () => {
  const s = fixture('sequence', 'club', 'cycles@example.com');
  const sub = subscriptions.sub_sequence;
  const { token } = (await returnPage(s)).data;
  function next(name, month) {
    fixture(name, 'pack-animales');
    intents['pi_' + name].customer = s.customer;
    return {
      ...sub.latest_invoice,
      id: 'in_' + name,
      created: s.created + month * 2592000,
      billing_reason: 'subscription_cycle',
      subtotal: 900,
      total: 900,
    };
  }
  const first = next('cycle1', 1);
  const second = next('cycle2', 2);
  const third = next('cycle3', 3);
  sub.latest_invoice = first;
  assert.equal((await webhook(first, 'invoice.paid')).status, 200);
  sub.latest_invoice = second;
  assert.equal((await webhook(second, 'invoice.paid')).status, 200);
  await webhook(refund('cycle2'), 'charge.refunded');
  assert.deepEqual(await verify(token), []);
  const [prior] = await rpc('lookup', { subscription: sub.id });
  // A stale writer that bypasses the application check must also fail at
  // the database boundary, even with the correct current revision.
  const sync = {
    id: prior.id,
    revision: prior.revision,
    state: 'active',
    current_payment: 'pi_cycle1',
    refunded: 0,
    refund_ids: [],
  };
  await assert.rejects(rpc('sync', { ...sync, invoice: first.id, invoice_created: first.created }));
  await assert.rejects(rpc('sync', { ...sync, invoice: second.id, invoice_created: second.created }));
  // Even a freshly queried subscription snapshot can lag behind the callback.
  for (const stale of [first, { ...first, created: second.created }, { ...second, created: first.created }]) {
    sub.latest_invoice = stale;
    assert.equal((await webhook(first, 'invoice.paid')).status, 503);
    assert.equal(await print(token, 'pack-animales'), 503);
    assert.ok(!(await returnPage(s)).data.token);
    const [saved] = await rpc('lookup', { subscription: sub.id });
    assert.equal(saved.state, 'refunded');
    assert.equal(saved.invoice, second.id);
    assert.equal(saved.invoice_created, second.created);
    assert.deepEqual(saved.refund_ids, ['re_cycle2']);
  }
  sub.latest_invoice = third;
  assert.deepEqual(await verify(token), ['club']);
  assert.equal((await rpc('lookup', { subscription: sub.id }))[0].invoice, third.id);
});

test('one unverifiable payment cannot strand a separately verified pack on a new device', async () => {
  const email = 'separate@example.com';
  const first = fixture('independent', 'pack-animales', email);
  const other = fixture('unavailable', 'pack-colores', email);
  for (const session of [first, other]) await webhook(session);
  await call('restore', { email });
  const all = link();
  assert.deepEqual(await verify(all), ['pack-animales', 'pack-colores']);
  intents.pi_unavailable.amount_received = 1;
  const limited = (await call('verify', { t: all })).data;
  assert.deepEqual(limited.products, ['pack-animales']);
  assert.equal(limited.incomplete, true);
  const before = messages.length;
  await call('restore', { email });
  assert.equal(messages.length, before + 1);
  assert.ok(messages.at(-1).html.includes('could not verify every purchase'));
  const emailLink = link();
  const login = await call('auth', null, { token: makeAuthToken(email) });
  assert.equal(login.status, 302);
  const fragment = new URLSearchParams(login.headers.Location.split('#')[1]);
  assert.equal(fragment.get('incomplete'), '1');
  assert.equal(fragment.get('billing'), null);
  intents.pi_unavailable.amount_received = 900;
  for (const token of [emailLink, fragment.get('t')]) {
    assert.equal(readToken(token).ids.length, 1);
    assert.deepEqual(await verify(token), ['pack-animales']);
    assert.equal(await print(token, 'pack-colores'), 403);
  }
  assert.deepEqual(await verify(all), ['pack-animales', 'pack-colores']);
  await call('restore', { email });
  assert.deepEqual(await verify(link()), ['pack-animales', 'pack-colores']);
});

test('temporary billing-only recovery never embeds a paid grant, cancellation remains available', async () => {
  const email = 'paused@example.com';
  const s = fixture('paused', 'club', email);
  await webhook(s);
  subscriptions.sub_paused.status = 'past_due';
  await call('restore', { email });
  assert.ok(messages.at(-1).html.includes('Book access is paused'));
  const t = link();
  assert.deepEqual(readToken(t).products, []);
  assert.deepEqual(await verify(t), []);
  assert.equal((await call('portal', { t, billing: makeAuthToken(email, 'billing') })).status, 200);
  subscriptions.sub_paused.status = 'active';
  assert.deepEqual(await verify(t), ['club']);
});

test('public recovery throttles repeat sends and does not reveal whether an address owns books', async () => {
  const email = 'rate@example.com';
  await webhook(fixture('rate', 'pack-animales', email));
  const count = messages.length;
  for (let i = 0; i < 5; i++) {
    const known = await call('restore', { email: i % 2 ? email : email.toUpperCase() });
    const unknown = await call('restore', { email: 'unknown@example.com' });
    assert.equal(known.status, unknown.status);
    assert.deepEqual(known.data, unknown.data);
  }
  assert.equal(messages.length - count, 3);
});

test('a signed live notification cannot be consumed by the test endpoint', async () => {
  const order = fixture('wrongenv', 'pack-animales', 'wrongenv@example.com');
  const before = messages.length;
  assert.equal((await webhook(order, 'checkout.session.completed', 'evt_live', true)).status, 503);
  assert.equal((await webhook({ ...order, livemode: true })).status, 503);
  assert.deepEqual(await rpc('lookup', { session_id: order.id }), []);
  assert.equal(messages.length, before);
});

test('a paid amount must match the offer, customer, capture and subscription invoice', async () => {
  const order = fixture('price', 'pack-animales', 'price@example.com');
  const intent = intents.pi_price;
  order.amount_subtotal = order.amount_total = intent.amount_received = intent.latest_charge.amount_captured = 1;
  order.metadata.unit_cents = '1';
  assert.equal((await returnPage(order)).status, 402);
  const sub = fixture('mismatch', 'club', 'mismatch@example.com');
  const bill = subscriptions.sub_mismatch.latest_invoice;
  const initial = structuredClone(bill);
  for (const change of [
    { customer: 'cus_wrong' },
    { parent: { subscription_details: { subscription: 'sub_other' } } },
    { billing_reason: 'manual' },
    { amount_paid: 0 },
    { created: null },
    { created: sub.created - 1 },
  ]) {
    subscriptions.sub_mismatch.latest_invoice = { ...initial, ...change };
    assert.ok(!(await returnPage(sub)).data.token);
  }
  subscriptions.sub_mismatch.latest_invoice = initial;
  const charge = intents.pi_mismatch.latest_charge;
  for (const [record, key, bad] of [
    [intents.pi_mismatch, 'customer', 'cus_wrong'],
    [charge, 'currency', 'eur'],
    [charge, 'amount_captured', 1],
    [charge, 'refunded', undefined],
  ]) {
    const good = record[key];
    record[key] = bad;
    assert.ok(!(await returnPage(sub)).data.token);
    record[key] = good;
  }
  assert.ok((await returnPage(sub)).data.token);
});

test('only a confirmed failure of the original refund can restore a refunded order', async () => {
  const order = fixture('returned', 'pack-animales', 'returned@example.com');
  const { token } = (await returnPage(order)).data;
  const before = messages.length;
  const charge = refund('returned');
  await webhook(charge, 'charge.refunded');
  assert.deepEqual(await verify(token), []);
  // An incomplete provider response and a replayed paid session cannot regrant access.
  charge.amount_refunded = 0;
  charge.refunded = false;
  const original = refunds.pi_returned[0];
  refunds.pi_returned = [{ ...original, id: 're_unrelated', status: 'failed' }];
  assert.ok(!(await returnPage(order)).data.token);
  assert.equal((await rpc('lookup', { payment: 'pi_returned' }))[0].state, 'refunded');
  refunds.pi_returned = [{ ...original, status: 'failed' }];
  assert.equal((await webhook(refunds.pi_returned[0], 'refund.failed')).status, 200);
  assert.deepEqual(await verify(token), ['pack-animales']);
  assert.equal(messages.length, before);
  await webhook(refund('returned'), 'charge.refunded');
  assert.deepEqual(await verify(token), []);
});

test('refund accounting can change after cancellation without reopening membership', async () => {
  const s = fixture('closed', 'club', 'closed@example.com');
  const t = (await returnPage(s)).data.token;
  subscriptions.sub_closed.status = 'canceled';
  await webhook(subscriptions.sub_closed, 'customer.subscription.deleted');
  await webhook(refund('closed'), 'charge.refunded');
  const check = await support({ action: 'status', id: readToken(t).ids[0] });
  assert.equal(check.refunded, 900);
  assert.equal(check.order, 'canceled');
  assert.deepEqual(await verify(t), []);
});

test('30 independent purchases with eight simultaneous return and callback attempts each settle once', async () => {
  const failures = [];
  for (let i = 0; i < 30; i++) {
    const order = fixture('load' + i, i % 2 === 0 ? 'pack-animales' : 'club', 'load' + i + '@example.com');
    const before = messages.length;
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) => (index % 2 ? webhook(order) : returnPage(order))),
    );
    if (results.some((r) => r.status !== 200) || messages.length !== before + 1)
      failures.push([i, results.map((r) => r.status), messages.length - before]);
  }
  assert.deepEqual(failures, []);
});

test('same payment or plan with another session ID is never a new purchase', async () => {
  for (const product of ['club', 'pack-animales']) {
    const s = fixture('collision' + product.replace('-', ''), product, 'collision@example.com');
    const before = messages.length;
    assert.equal((await webhook(s)).status, 200);
    const conflicting = { ...s, id: s.id + 'other' };
    assert.equal((await webhook(conflicting)).status, 503);
    assert.equal(messages.length, before + 1);
    assert.deepEqual(await rpc('lookup', { session_id: conflicting.id }), []);
  }
});

test('a lost or uncertain refund result is recoverable without reposting even after a second preview', async () => {
  const now = Math.floor(Date.now() / 1000);
  process.env.LIBROS_TEST_REFUNDS = 'true';
  try {
    for (const name of ['lost', 'unknown', 'simultaneous']) {
      const order = fixture(name, 'pack-animales', name + '@example.com');
      const { token } = (await returnPage(order)).data;
      const [id] = readToken(token).ids;
      intents['pi_' + name].latest_charge.created = now - 86400;
      const request = { action: 'preview', id, requested: now - 30 };
      const { reference } = await support(request);
      const post = { ...request, reference, action: 'refund', confirm: 'test-only' };
      const before = refundCalls.length;
      const replies = await Promise.allSettled([support(post), support(post)]);
      assert.equal(replies.filter((r) => r.status === 'fulfilled').length, name === 'simultaneous' ? 1 : 0);
      const status = await support({ action: 'status', id });
      assert.equal(status.refundAttempts.length, 1);
      assert.equal(status.refundAttempts[0].status, name === 'unknown' ? 'check_provider' : 'succeeded');
      if (name === 'unknown') {
        const changed = { ...request, requested: now };
        const result = await support(changed);
        await assert.rejects(
          support({ ...post, requested: now, reference: result.reference }),
          /previous attempt/,
        );
        assert.deepEqual(await verify(token), ['pack-animales']);
      } else assert.deepEqual(await verify(token), []);
      assert.equal(refundCalls.length, before + 1);
    }
  } finally {
    delete process.env.LIBROS_TEST_REFUNDS;
  }
});

test('an unrelated refund cannot unlock an unresolved request on the same payment', async () => {
  const now = Math.floor(Date.now() / 1000);
  process.env.LIBROS_TEST_REFUNDS = 'true';
  try {
    const s = fixture('deferred', 'pack-animales', 'deferred@example.com');
    const { token } = (await returnPage(s)).data;
    const [id] = readToken(token).ids;
    intents.pi_deferred.latest_charge.created = now - 3600;
    const submit = async () => {
      const preview = await support({ action: 'preview', id, requested: now });
      return support({ action: 'refund', id, requested: now, reference: preview.reference, confirm: 'test-only' });
    };
    const calls = () => refundCalls.filter((r) => r.pi === 'pi_deferred');
    await assert.rejects(submit(), /Unknown provider result/);
    assert.equal(calls().length, 1);
    // A provider-side partial refund changes the balance and the idempotency
    // key. It tells us nothing about the first operator's missing receipt.
    refund('deferred', 300);
    assert.equal((await support({ action: 'status', id })).refundAttempts[0].status, 'check_provider');
    await assert.rejects(submit(), /previous attempt/);
    assert.equal(calls().length, 1);
    // Match the original operation before allowing another claim.
    const operation = calls()[0].key.slice('libros-refund-'.length);
    refunds.pi_deferred.push({
      id: 're_deferred_failed',
      payment_intent: 'pi_deferred',
      amount: 900,
      status: 'failed',
      metadata: { libros_refund: operation },
    });
    assert.equal((await support({ action: 'status', id })).refundAttempts[0].status, 'failed');
    assert.equal((await submit()).order, 'refunded');
    assert.deepEqual(
      calls().map((r) => r.amount),
      [900, 600],
    );
    assert.deepEqual(await verify(token), []);
  } finally {
    delete process.env.LIBROS_TEST_REFUNDS;
  }
});

test('an abandoned mail lease leaves a retryable webhook until delivery is acknowledged', async () => {
  const order = fixture('abandoned', 'pack-animales', 'abandoned@example.com');
  const row = await require('../../api/_lib/orders').record(order);
  const claim = await rpc('claim', { id: row.id, fingerprint: 'test', generation: 0 });
  assert.ok(claim.lease);
  assert.equal((await webhook(order)).status, 503);
  await rpc('finish', { id: row.id, lease: claim.lease, receipt: 'simulated' });
  assert.equal((await webhook(order)).status, 200);
});
