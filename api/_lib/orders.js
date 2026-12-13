// The checkout return, webhook, recovery, print and browser all use the same
// order state. A signature authenticates the link, never its current access.
const { getProduct } = require('./catalog');
const { stripe } = require('./stripe');
const { sb } = require('./supabase');
const { isEmail, readToken, makeToken } = require('./util');

const app = 'beibei-libros';
const validId = (id, prefix) => typeof id === 'string' && new RegExp('^' + prefix + '_[A-Za-z0-9_]+$').test(id);
const cents = (n) => Number.isSafeInteger(n) && n >= 0;
const normalize = (email) => email.trim().toLowerCase();

// Never inherit a deployment's ordinary Supabase instance for a test order.
function sandboxStorage() {
  const url = (process.env.LIBROS_TEST_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !url) return null;
  try {
    const host = new URL(url);
    if (
      host.origin !== url ||
      (host.protocol !== 'https:' &&
        !(host.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(host.hostname)))
    )
      return null;
    if (process.env.SUPABASE_URL && new URL(process.env.SUPABASE_URL).origin === host.origin) return null;
    if (key === process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
    return { url, key };
  } catch {
    return null;
  }
}

// No live switch in this revision. Keep fulfillment available while new checkouts are closed.
function enabled() {
  return (
    !!sandboxStorage() &&
    process.env.LIBROS_COMMERCE === 'test' &&
    process.env.VERCEL_ENV !== 'production' &&
    /^sk_test_/.test(process.env.STRIPE_SECRET_KEY || '')
  );
}

async function rpc(op, arg = {}) {
  if (!enabled()) throw new Error('Orders disabled');
  const response = await sb('POST', 'rpc/bl_orders', { op, arg }, {}, sandboxStorage());
  if (!response || (['lookup', 'pending'].includes(op) && !Array.isArray(response)))
    throw new Error('Orders unavailable');
  return response;
}

function purchase(s, { imported = false } = {}) {
  if (
    !s ||
    !validId(s.id, 'cs') ||
    s.livemode !== false ||
    s.status !== 'complete' ||
    !Number.isSafeInteger(s.created) ||
    s.created < 1
  )
    return null;
  const product = getProduct(s.metadata?.product);
  const email = s.customer_details?.email || s.customer_email;
  if (!product || !isEmail(email) || s.mode !== (product.recurring ? 'subscription' : 'payment')) return null;
  // Earlier sessions may be imported explicitly after an operator verifies their origin.
  if (s.metadata.app !== app && !(imported && !s.metadata.app)) return null;
  const subtotal = s.amount_subtotal,
    total = s.amount_total;
  const { amount_discount: discount, amount_tax: tax, amount_shipping: shipping } = s.total_details || {};
  if (
    s.currency !== 'usd' ||
    ![subtotal, total, discount, tax].every(cents) ||
    (shipping !== 0 && shipping !== null) ||
    !subtotal ||
    discount > subtotal ||
    total !== subtotal + tax - discount
  )
    return null;
  if (s.metadata.app === app && s.metadata.unit_cents !== String(subtotal)) return null;
  if ((!imported && subtotal !== product.priceCents) || (s.customer && !validId(s.customer, 'cus'))) return null;
  if (discount && !(imported || s.metadata.promo === 'approved')) return null;
  if (s.payment_status !== (total ? 'paid' : 'no_payment_required')) return null;
  if (product.recurring && (!validId(s.subscription, 'sub') || !validId(s.customer, 'cus'))) return null;
  if (!product.recurring && (s.subscription || (total ? !validId(s.payment_intent, 'pi') : s.payment_intent)))
    return null;
  return {
    session_id: s.id,
    email: normalize(email),
    product: product.id,
    purchased: s.created,
    customer: s.customer || null,
    subscription: s.subscription || null,
    payment: product.recurring ? null : s.payment_intent || null,
    subtotal,
    discount,
    tax,
    total,
    imported,
  };
}

async function list(path, params) {
  const rows = [];
  const pages = new Set();
  let cursor;
  do {
    const result = await stripe('GET', path, {
      ...params,
      limit: '100',
      ...(cursor ? { starting_after: cursor } : {}),
    });
    if (!Array.isArray(result.data) || typeof result.has_more !== 'boolean') throw new Error('Incomplete list');
    rows.push(...result.data);
    if (!result.has_more) return rows;
    const next = result.data.at(-1)?.id;
    if (!next || pages.has(next)) throw new Error('Invalid page');
    pages.add(next);
    cursor = next;
  } while (cursor);
}

// Verify refunds against the same payment each time. A refund can already
// have succeeded when the bank reports it failed. A missing row or an old
// checkout payload is never proof of that reversal.
function refundSummary(rows, payment, amount, prior = []) {
  const byId = new Map();
  const refund_ids = [];
  const failed = [];
  let refunded = 0;
  let pending = 0;
  for (const row of rows) {
    if (
      !validId(row.id, 're') ||
      row.payment_intent !== payment ||
      !cents(row.amount) ||
      row.amount > amount ||
      !row.amount ||
      !['failed', 'canceled', 'succeeded', 'pending', 'requires_action'].includes(row.status)
    )
      throw new Error('Invalid refund');
    if (byId.has(row.id)) {
      const seen = byId.get(row.id);
      if (seen.amount !== row.amount || seen.status !== row.status) throw new Error('Conflicting refund');
      continue;
    }
    byId.set(row.id, row);
    if (row.status === 'succeeded') {
      refunded += row.amount;
      refund_ids.push(row.id);
    } else if (row.status === 'failed') failed.push(row.id);
    else if (row.status === 'pending' || row.status === 'requires_action') pending += row.amount;
  }
  // In-flight amounts can appear on the charge before a refund succeeds.
  // A failed or canceled attempt cannot explain any part of that balance.
  const reported = refunded + pending;
  if (reported > amount || prior.some((id) => !refund_ids.includes(id) && !failed.includes(id))) {
    throw new Error('Unconfirmed refunds');
  }
  return { refunded, reported, refund_ids: refund_ids.sort(), failed: failed.sort() };
}

async function paymentState(order, payment, amount) {
  if (!validId(payment, 'pi') || !cents(amount) || !amount) throw new Error('Missing payment');
  const intent = await stripe('GET', '/v1/payment_intents/' + payment, { 'expand[]': 'latest_charge' });
  const charge = intent.latest_charge;
  if (
    intent.id !== payment ||
    intent.livemode !== false ||
    intent.currency !== 'usd' ||
    (intent.customer || null) !== order.customer ||
    intent.status !== 'succeeded' ||
    intent.amount_received !== amount ||
    !charge?.paid ||
    charge.payment_intent !== payment ||
    !validId(charge.id, 'ch') ||
    charge.currency !== 'usd' ||
    charge.amount_captured !== amount ||
    !cents(charge.amount_refunded) ||
    charge.amount_refunded > amount ||
    typeof charge.refunded !== 'boolean' ||
    typeof charge.disputed !== 'boolean'
  )
    throw new Error('Payment mismatch');
  const prior = payment === (order.current_payment || order.payment) ? order.refund_ids : [];
  let refunds = { refunded: 0, refund_ids: [] };
  if (prior.length || charge.amount_refunded || charge.refunded) {
    const rows = await list('/v1/refunds', { payment_intent: payment });
    const { refunded, reported, refund_ids, failed } = refundSummary(rows, payment, amount, prior);
    if (
      !rows.length ||
      refunded > charge.amount_refunded ||
      reported < charge.amount_refunded ||
      (charge.refunded && charge.amount_refunded !== amount)
    )
      throw new Error('Unconfirmed refunds');
    refunds = { refunded, refund_ids };
    if (refunded < order.refunded && prior.length) {
      const reversed = prior.filter((id) => failed.includes(id));
      if (!reversed.length) throw new Error('Unconfirmed refund reversal');
      refunds.reversed = reversed;
    }
  }
  if (refunds.refunded === amount) return { state: 'refunded', ...refunds };
  if (charge.disputed) {
    const disputes = await list('/v1/disputes', { payment_intent: payment });
    if (
      !disputes.length ||
      disputes.some((d) => d.payment_intent !== payment || !['won', 'warning_closed'].includes(d.status))
    ) {
      return { state: 'disputed', ...refunds };
    }
  }
  return { state: 'active', ...refunds };
}

async function snapshot(order) {
  if (!order.subscription)
    return order.payment
      ? paymentState(order, order.payment, order.total)
      : { state: 'active', refunded: 0, refund_ids: [] };
  const sub = await stripe('GET', '/v1/subscriptions/' + order.subscription, { 'expand[]': 'latest_invoice' });
  if (sub.id !== order.subscription || sub.livemode !== false || sub.customer !== order.customer)
    throw new Error('Subscription mismatch');
  const canceled = order.state === 'canceled' || ['canceled', 'incomplete_expired'].includes(sub.status);
  const inactive = !['active', 'trialing'].includes(sub.status) || sub.pause_collection;
  const last = {
    invoice: order.invoice,
    invoice_created: order.invoice_created,
    current_payment: order.current_payment,
    refunded: order.refunded,
    refund_ids: order.refund_ids,
  };
  const bill = sub.latest_invoice;
  if (!bill || bill.status !== 'paid') return { ...last, state: canceled ? 'canceled' : 'inactive' };
  if (
    !validId(bill.id, 'in') ||
    !Number.isSafeInteger(bill.created) ||
    bill.created < order.purchased ||
    !cents(bill.amount_paid) ||
    bill.currency !== 'usd' ||
    bill.customer !== order.customer ||
    bill.parent?.subscription_details?.subscription !== order.subscription ||
    !['subscription_create', 'subscription_cycle'].includes(bill.billing_reason) ||
    (bill.billing_reason === 'subscription_create' && bill.amount_paid !== order.total)
  )
    throw new Error('Mismatched subscription invoice');
  // A provider read can lag a notification. An old paid renewal must never
  // replace the invoice against which a refund was already verified.
  if (
    order.invoice &&
    (order.invoice === bill.id ? bill.created !== order.invoice_created : bill.created <= order.invoice_created)
  ) {
    if (canceled) return { ...last, state: 'canceled' };
    throw new Error('Unconfirmed invoice order');
  }
  // "paid" can mean a zero balance, including a credit or write-off. Only the
  // first Checkout invoice may use the authorized offer discount. This pilot
  // supports one full-price payment per renewal. A different schedule needs
  // reconciliation, with billing access and the last refund evidence intact.
  const renewal = bill.billing_reason === 'subscription_cycle';
  if (
    (renewal &&
      (!bill.amount_paid ||
        bill.subtotal !== order.subtotal ||
        bill.total !== order.subtotal ||
        bill.amount_paid !== bill.total)) ||
    (!renewal && order.invoice && order.invoice !== bill.id)
  ) {
    return { ...last, state: canceled ? 'canceled' : order.state === 'refunded' ? 'refunded' : 'inactive' };
  }
  const result = {
    invoice: bill.id,
    invoice_created: bill.created,
    current_payment: null,
    refunded: 0,
    refund_ids: [],
    state: 'active',
  };
  if (bill.amount_paid) {
    const paid = (await list('/v1/invoice_payments', { invoice: bill.id })).filter((p) => p.status === 'paid');
    // This checkout sells one item with one payment. Split or offline payments need reconciliation.
    if (
      paid.length !== 1 ||
      paid[0].invoice !== bill.id ||
      paid[0].amount_paid !== bill.amount_paid ||
      paid[0].payment?.type !== 'payment_intent'
    )
      throw new Error('Unsupported invoice');
    result.current_payment = paid[0].payment.payment_intent;
    Object.assign(result, await paymentState(order, result.current_payment, bill.amount_paid));
  }
  // Keep tracking money returned after cancellation, without reopening access.
  if (canceled) result.state = 'canceled';
  else if (inactive) result.state = 'inactive';
  return result;
}

async function reconcile(order) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const next = { invoice: null, invoice_created: null, current_payment: null, ...(await snapshot(order)) };
    if (Object.entries(next).every(([key, value]) => JSON.stringify(order[key]) === JSON.stringify(value))) {
      // A refund notification may have committed while the provider read was in flight.
      const [current] = await rpc('lookup', { id: order.id });
      if (current.revision === order.revision) return current;
      order = current;
      continue;
    }
    const saved = await rpc('sync', { id: order.id, revision: order.revision, ...next });
    if (!saved.retry) return saved;
    [order] = await rpc('lookup', { id: order.id });
  }
  throw new Error('Concurrent change');
}

async function record(session, options) {
  const data = purchase(session, options);
  if (!data) return null;
  return reconcile(await rpc('record', data));
}

function tokenFor(orders, timestamp) {
  if (!orders.length) return '';
  const active = orders.filter((o) => o.state === 'active');
  return makeToken(
    active.map((o) => o.product),
    orders[0].email,
    active.find((o) => o.subscription)?.subscription,
    timestamp,
    orders.map((o) => o.id).sort(),
  );
}

async function resolveOrders(email, link) {
  if (!isEmail(email)) return { orders: [], incomplete: false };
  const rows = await rpc('lookup', { email: normalize(email) });
  const eligible = rows.filter(
    (o) =>
      o.email === normalize(email) &&
      (!link ||
        (link.ids
          ? link.ids.includes(o.id)
          : link.products.includes(o.product) &&
            o.purchased <= link.issued &&
            (!o.subscription || link.subscription === o.subscription))),
  );
  const accessible = [];
  let failed = false;
  // Bounded parallelism avoids serial provider round trips on a multi-pack restore.
  async function check(order) {
    try {
      const current = await reconcile(order);
      // A billing issue must not prevent cancellation. Billing references confer no book access.
      if (current.state === 'active' || (current.subscription && current.state !== 'canceled')) return current;
    } catch {
      failed = true;
    }
  }
  for (let i = 0; i < eligible.length; i += 4) {
    const batch = await Promise.all(eligible.slice(i, i + 4).map(check));
    accessible.push(...batch.filter(Boolean));
  }
  // Preserve independent purchases. A fresh link includes only verified IDs
  // and cannot silently grow when the unavailable record becomes readable.
  if (failed && !accessible.length) throw new Error('Verification unavailable');
  return { orders: accessible, incomplete: failed };
}

async function resolveToken(token) {
  const link = readToken(token);
  if (!link) return null;
  const { orders: accessible, incomplete } = await resolveOrders(link.email, link);
  const billing = accessible.filter((o) => o.subscription);
  const orders = accessible.filter((o) => o.state === 'active');
  return {
    ...link,
    billing,
    incomplete,
    products: [...new Set(orders.map((o) => o.product))].sort(),
    orders,
    subscription: orders.find((o) => o.subscription)?.subscription || '',
  };
}

module.exports = {
  releaseReady: false,
  refundSummary,
  app,
  enabled,
  rpc,
  validId,
  purchase,
  record,
  reconcile,
  tokenFor,
  resolveOrders,
  resolveToken,
  list,
};
