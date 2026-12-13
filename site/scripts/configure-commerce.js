#!/usr/bin/env node
/*
 * One-shot Stripe + Resend + Vercel production configurator for Beibei Libros.
 *
 * Reads credentials from environment variables (never hardcoded or printed):
 *   STRIPE_SECRET_KEY   (sk_live_... or sk_test_...)
 *   RESEND_API_KEY      (re_...)
 *   RESEND_FROM         (e.g. "Beibei Libros <hola@beibeiamigos.com>")
 *   SITE_URL            (defaults to https://spanish-books.vercel.app)
 *   RESEND_AUDIENCE_ID  (optional; created automatically if omitted)
 *
 * Usage:
 *   node site/scripts/configure-commerce.js --check
 *   STRIPE_SECRET_KEY=sk_... RESEND_API_KEY=re_... RESEND_FROM="Beibei Libros <hola@...>" node site/scripts/configure-commerce.js
 */
const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const checkOnly = process.argv.includes('--check');
const SITE_URL = (process.env.SITE_URL || 'https://spanish-books.vercel.app').replace(/\/+$/, '');
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY || '';
const RESEND_KEY = process.env.RESEND_API_KEY || '';
const RESEND_FROM = process.env.RESEND_FROM || '';
let RESEND_AUDIENCE_ID = process.env.RESEND_AUDIENCE_ID || '';

if (checkOnly) {
  console.log('Configuration readiness check:');
  console.log('  SITE_URL:', SITE_URL);
  console.log('  STRIPE_SECRET_KEY:', STRIPE_KEY ? 'present' : 'MISSING');
  console.log('  RESEND_API_KEY:', RESEND_KEY ? 'present' : 'MISSING');
  console.log('  RESEND_FROM:', RESEND_FROM ? 'present' : 'MISSING');
  console.log('  RESEND_AUDIENCE_ID:', RESEND_AUDIENCE_ID ? 'present' : 'will auto-create if RESEND_API_KEY set');
  process.exit(0);
}

if (!STRIPE_KEY || !RESEND_KEY || !RESEND_FROM) {
  console.error('Missing required env vars: STRIPE_SECRET_KEY, RESEND_API_KEY, RESEND_FROM');
  process.exit(1);
}

async function stripeApi(method, apiPath, params) {
  const qs = params ? new URLSearchParams(params).toString() : '';
  const url = `https://api.stripe.com${apiPath}` + (method === 'GET' && qs ? `?${qs}` : '');
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${STRIPE_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: method === 'GET' ? undefined : qs,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe ${res.status}`);
  return data;
}

async function resendApi(method, apiPath, body) {
  const res = await fetch(`https://api.resend.com${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${RESEND_KEY}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Resend ${res.status}`);
  return data;
}

function setVercelEnv(name, value) {
  const res = spawnSync('vercel', ['env', 'add', name, 'production', '--force'], {
    cwd: ROOT,
    input: value,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`vercel env add ${name} failed: ${res.stderr || res.stdout}`);
  }
  console.log(`  ✓ Vercel env set: ${name}`);
}

async function main() {
  // This older helper provisions external services and deploys production.
  // A test-only ledger must never be cut over by the pre-pilot provisioner.
  if (require('../../api/_lib/orders').releaseReady !== true) {
    throw new Error('Production provisioning is on hold. Follow the approved cutover plan.');
  }
  console.log(`Configuring Beibei Libros commerce for ${SITE_URL}...`);

  // 1. Ensure Stripe Billing Portal default config is active
  const portals = await stripeApi('GET', '/v1/billing_portal/configurations', { active: 'true', limit: '5' });
  if (!portals.data || !portals.data.length) {
    await stripeApi('POST', '/v1/billing_portal/configurations', {
      'business_profile[headline]': 'Manage your Beibei Libros membership',
      'features[subscription_cancel][enabled]': 'true',
      'features[payment_method_update][enabled]': 'true',
      'features[invoice_history][enabled]': 'true',
    });
    console.log('  ✓ Created default Stripe Customer Portal configuration');
  } else {
    console.log('  ✓ Stripe Customer Portal already configured');
  }

  // 2. Ensure BEIBEIFAMILY promo code exists (100% off for enrolled preschool families)
  const promos = await stripeApi('GET', '/v1/promotion_codes', { code: 'BEIBEIFAMILY', limit: '5' });
  if (!promos.data || !promos.data.length) {
    const coupon = await stripeApi('POST', '/v1/coupons', {
      percent_off: '100',
      duration: 'once',
      name: 'Beibei Amigos School Family Complimentary Access',
    });
    await stripeApi('POST', '/v1/promotion_codes', {
      coupon: coupon.id,
      code: 'BEIBEIFAMILY',
    });
    console.log('  ✓ Created Stripe promo code BEIBEIFAMILY (100% off)');
  } else {
    console.log('  ✓ Stripe promo code BEIBEIFAMILY already exists');
  }

  // All subscriptions, refunds and disputes used by the order reconciler.
  const { events } = require('../../api/_lib/fulfillment');
  const webhookUrl = `${SITE_URL}/api/webhook`;
  const existingHooks = await stripeApi('GET', '/v1/webhook_endpoints', {limit:'100'});
  if (existingHooks.has_more) throw new Error('Review all webhook pages before proceeding.');
  let whSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
  const match = (existingHooks.data || []).find(h => h.url === webhookUrl && h.status === 'enabled');
  if (!match) {
    const hook = await stripeApi('POST', '/v1/webhook_endpoints', {
      url:webhookUrl,
      ...Object.fromEntries(events.map((e,i)=>['enabled_events[' + i + ']',e])),
    });
    whSecret = hook.secret || '';
  } else if (!whSecret || !events.every(e=>match.enabled_events?.some(value=>value==='*' || value===e))) {
    throw new Error('Existing webhook needs a reviewed signing secret and all order events.');
  }

  // 4. Ensure Resend Audience exists
  if (!RESEND_AUDIENCE_ID) {
    const audiences = await resendApi('GET', '/audiences');
    const found = (audiences.data || []).find((a) => /beibei/i.test(a.name));
    if (found) {
      RESEND_AUDIENCE_ID = found.id;
      console.log(`  ✓ Found Resend audience "${found.name}"`);
    } else {
      const created = await resendApi('POST', '/audiences', { name: 'Beibei Libros Book Club' });
      RESEND_AUDIENCE_ID = created.id;
      console.log('  ✓ Created Resend audience "Beibei Libros Book Club"');
    }
  }

  // 5. Push env vars into Vercel Production (no secret output)
  setVercelEnv('SITE_URL', SITE_URL);
  setVercelEnv('STRIPE_SECRET_KEY', STRIPE_KEY);
  if (whSecret) setVercelEnv('STRIPE_WEBHOOK_SECRET', whSecret);
  setVercelEnv('RESEND_API_KEY', RESEND_KEY);
  setVercelEnv('RESEND_AUDIENCE_ID', RESEND_AUDIENCE_ID);
  setVercelEnv('RESEND_FROM', RESEND_FROM);

  // 6. Redeploy production
  console.log('Deploying production to Vercel...');
  const dep = spawnSync('vercel', ['--prod', '--yes'], { cwd: ROOT, stdio: 'inherit' });
  if (dep.status !== 0) process.exit(dep.status || 1);
  console.log('Done! Commerce & email automation are live.');
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});
