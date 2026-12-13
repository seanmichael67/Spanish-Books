// Operator-only tools. Never mounted as a public HTTP endpoint. Test mode only.
const { createHash } = require('node:crypto');
const { enabled, validId, list, refundSummary, reconcile, record, rpc } = require('./orders');
const { stripe } = require('./stripe');
const { retryPending, reissue } = require('./fulfillment');

function inWindow(charged, requested, now = Math.floor(Date.now() / 1000)) {
  return (
    [charged, requested, now].every(Number.isSafeInteger) &&
    charged > 0 &&
    requested >= charged &&
    requested <= now &&
    requested - charged <= 14 * 86400
  );
}

async function find(id) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid order reference');
  const [row] = await rpc('lookup', { id });
  if (!row) throw new Error('No order');
  return reconcile(row);
}

// Bind the confirmation to this invoice and exact remaining amount. Never
// apply yesterday's preview to a new renewal, even on the same subscription.
async function preview(id, requested) {
  const row = await find(id);
  const payment = row.current_payment || row.payment;
  if (!payment || !validId(payment, 'pi')) throw new Error('No refundable charge');
  if (row.subscription) {
    const sub = await stripe('GET', '/v1/subscriptions/' + row.subscription);
    const invoice = sub.latest_invoice?.id || sub.latest_invoice;
    if (sub.customer !== row.customer || sub.id !== row.subscription || invoice !== row.invoice)
      throw new Error('Review latest invoice');
  }
  const intent = await stripe('GET', '/v1/payment_intents/' + payment, { 'expand[]': 'latest_charge' });
  const charge = intent.latest_charge;
  if (
    intent.id !== payment ||
    intent.livemode !== false ||
    intent.currency !== 'usd' ||
    intent.status !== 'succeeded' ||
    !charge?.paid ||
    charge.payment_intent !== payment ||
    charge.disputed ||
    charge.refunded ||
    (intent.customer || null) !== row.customer ||
    !validId(charge.id, 'ch') ||
    charge.currency !== 'usd' ||
    charge.amount_captured !== intent.amount_received ||
    !Number.isSafeInteger(intent.amount_received)
  )
    throw new Error('Review payment');
  const refunds = await list('/v1/refunds', { payment_intent: payment });
  if (refunds.some((r) => !['succeeded', 'failed', 'canceled'].includes(r.status)))
    throw new Error('Review pending refund');
  const { refunded } = refundSummary(refunds, payment, intent.amount_received, row.refund_ids);
  const amount = intent.amount_received - refunded;
  if (refunded !== charge.amount_refunded || !Number.isSafeInteger(amount) || amount <= 0)
    throw new Error('Review refund balance');
  const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  // A changed request timestamp cannot produce a second money movement.
  const previous = refunds.map((r) => [r.id, r.status]).sort((a, b) => a[0].localeCompare(b[0]));
  const operation = hash([id, payment, charge.id, amount, previous]);
  const reference = hash([operation, requested]);
  return {
    product: row.product,
    amount,
    currency: 'usd',
    payment,
    reference,
    charged: charge.created,
    revision: row.revision,
    operation,
    eligible: inWindow(charge.created, requested),
    membership: !!row.subscription,
  };
}

async function observe(id, attempt, result) {
  if (
    result.payment_intent !== attempt.payment ||
    result.amount !== attempt.amount ||
    !validId(result.id, 're') ||
    result.metadata?.libros_refund !== attempt.operation ||
    !['succeeded', 'pending', 'failed', 'canceled', 'requires_action'].includes(result.status)
  )
    throw new Error('Review refund response');
  await rpc('refund_observed', { id, operation: attempt.operation, refund: result.id, status: result.status });
  return result.status;
}

// A lost HTTP response is not a failed refund. Recover the provider's actual
// answer from its metadata, without submitting the transaction again.
async function refundAttempts(id) {
  const attempts = await rpc('refund_attempts', { id });
  const results = [];
  for (const attempt of attempts) {
    const refunds = await list('/v1/refunds', { payment_intent: attempt.payment });
    const matching = refunds.filter((r) => r.metadata?.libros_refund === attempt.operation);
    const status = matching.length === 1 ? await observe(id, attempt, matching[0]) : 'check_provider';
    results.push({ requested: attempt.requested, amount: attempt.amount, status });
  }
  return results;
}

async function support(input) {
  if (!enabled()) throw new Error('Test orders disabled');
  const { action, id, requested, reference } = input;
  if (action === 'status') {
    const row = await find(id);
    const { status, attempts, generation } = await rpc('delivery', { id });
    return {
      order: row.state,
      product: row.product,
      refunded: row.refunded,
      status,
      attempts,
      generation,
      refundAttempts: await refundAttempts(id),
    };
  }
  if (action === 'preview') {
    const { payment, operation, revision, ...result } = await preview(id, requested);
    return result;
  }
  if (input.confirm !== 'test-only') throw new Error('Explicit test confirmation required');
  if (action === 'retry') return retryPending();
  if (action === 'reissue' && input.checkedPriorDelivery === true && Number.isSafeInteger(input.generation)) {
    return { accepted: await reissue(id, input.generation) };
  }
  if (action === 'import' && input.verifiedSource === true && validId(input.session, 'cs')) {
    const session = await stripe('GET', '/v1/checkout/sessions/' + input.session);
    if (session.id !== input.session) throw new Error('Invalid session');
    const row = await record(session, { imported: true });
    if (!row) throw new Error('Unverified session');
    return { id: row.id, order: row.state };
  }
  if (action !== 'refund' || process.env.LIBROS_TEST_REFUNDS !== 'true') throw new Error('Test refunds disabled');
  const plan = await preview(id, requested);
  if (!plan.eligible || plan.reference !== reference) throw new Error('Review changed or out-of-window payment');
  const { operation, revision, payment, amount } = plan;
  const claim = await rpc('refund_request', { id, operation, revision, payment, amount, requested });
  if (!claim.claimed) throw new Error('Check previous attempt');
  const result = await stripe(
    'POST',
    '/v1/refunds',
    {
      payment_intent: payment,
      amount: String(amount),
      reason: 'requested_by_customer',
      'metadata[libros_refund]': operation,
    },
    'libros-refund-' + operation,
  );
  await observe(id, plan, result);
  const updated = await find(id);
  return { providerStatus: result.status, order: updated.state, membership: plan.membership };
}

module.exports = { support, inWindow };
