#!/usr/bin/env node
/*
 * End-to-end test. Starts the site with a PRETEND Stripe and a PRETEND Resend
 * (no real money, no real emails) and clicks through it in a real browser:
 * reading a free book, hitting the freemium paywall on a Club book, checking
 * the Reading Passport, joining the email list, buying single packs, Club Annual,
 * School Licence, promo codes, and printing packs.
 *
 *   node site/build.js && node site/scripts/test-e2e.js
 *
 * Needs Playwright (npm i -D playwright). Screenshots go to SHOTS_DIR if set.
 */
const crypto = require('crypto');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const assert = require('assert');
const { chromium } = require('playwright');
const catalog = require('../../api/_lib/catalog');
const BOOKS = catalog.books.length;
const PACKS = catalog.packs.length;
const FREE_COUNT = catalog.FREE_BOOK_SLUGS.length;
assert.strictEqual(BOOKS, 164, 'expected 164 books after waiting photos');

const SITE_PORT = Number(process.env.TEST_PORT || 3210);
const SITE = `http://localhost:${SITE_PORT}`;
const SHOTS = process.env.SHOTS_DIR;
const db = process.env.LIBROS_TEST_REST;
assert.match(db || '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Use the disposable database test wrapper');
const sessions = {};
const refunded = new Set();
const subscriptions = {};
const emails = [];
const contacts = [];

const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    const json = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (url.pathname === '/rest/v1/rpc/bl_orders') {
      if (req.headers.authorization !== 'Bearer ' + process.env.LIBROS_TEST_JWT) return json(401, {});
      fetch(db + '/rpc/bl_orders', { method:'POST', headers:{ authorization:req.headers.authorization, 'Content-Type':'application/json' }, body:raw })
        .then(async r => json(r.status, await r.json())).catch(() => json(503,{}));
      return;
    }
    if (req.headers.authorization !== 'Bearer sk_test_fake' && req.headers.authorization !== 'Bearer re_fake') return json(401, { error: { message: 'bad key' } });
    if (req.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
      const p = new URLSearchParams(raw);
      const id = 'cs_test_' + Object.keys(sessions).length;
      sessions[id] = {
        id,
        payment_status: 'paid',
        status: 'complete',
        created: Math.floor(Date.now()/1000), livemode:false, mode:p.get('mode'), currency:'usd',
        amount_total: Number(p.get('line_items[0][price_data][unit_amount]')),
        amount_subtotal: Number(p.get('line_items[0][price_data][unit_amount]')),
        total_details: { amount_discount:0, amount_tax:0, amount_shipping:0 },
        metadata: { product:p.get('metadata[product]'), app:p.get('metadata[app]'), unit_cents:p.get('metadata[unit_cents]') },
        payment_intent:p.get('mode') === 'payment' ? 'pi_' + id : null, customer:'cus_test_1',
        customer_details: { email: p.get('metadata[product]') === 'club-anual' ? 'member@example.com' : 'parent@example.com' },
        amount: p.get('line_items[0][price_data][unit_amount]'),
        cancel_url: p.get('cancel_url'),
        success_url: p.get('success_url'),
      };
      if (p.get('mode') === 'subscription') {
        const interval = p.get('line_items[0][price_data][recurring][interval]');
        assert.ok(['month', 'year'].includes(interval), `unexpected interval: ${interval}`);
        const subId = 'sub_test_' + (Object.keys(subscriptions).length + 1);
        sessions[id].subscription = subId;
        subscriptions[subId] = { id: subId, status: 'active', customer: 'cus_test_1', interval,livemode:false,
          latest_invoice:{ id:'in_'+id, created:sessions[id].created, customer:'cus_test_1',parent:{subscription_details:{subscription:subId}},billing_reason:'subscription_create',currency:'usd', amount_paid:sessions[id].amount_total, status:'paid' } };
      }
      return json(200, { id, url: p.get('success_url').replace('{CHECKOUT_SESSION_ID}', id) });
    }
    if (url.pathname.startsWith('/v1/payment_intents/')) {
      const pi = url.pathname.split('/').pop();
      const amount = sessions[pi.slice(3)].amount_total;
      return json(200,{id:pi,customer:'cus_test_1',livemode:false,currency:'usd',amount_received:amount,status:'succeeded',
        latest_charge:{id:'ch_'+pi,amount_captured:amount,currency:'usd',paid:true,disputed:false,payment_intent:pi,refunded:refunded.has(pi),amount_refunded:refunded.has(pi) ? amount : 0}});
    }
    if (url.pathname === '/v1/refunds') {
      const payment_intent = url.searchParams.get('payment_intent');
      return json(200,{has_more:false,data:[{id:'re_'+payment_intent,status:'succeeded',payment_intent,amount:sessions[payment_intent.slice(3)].amount_total}]});
    }
    if (url.pathname === '/v1/invoice_payments') {
      const invoice = url.searchParams.get('invoice');
      return json(200,{has_more:false,data:[{status:'paid',invoice,amount_paid:sessions[invoice.slice(3)].amount_total,
        payment:{type:'payment_intent',payment_intent:'pi_'+invoice.slice(3)}}]});
    }
    if (req.method === 'GET' && url.pathname === '/v1/checkout/sessions') {
      const email = url.searchParams.get('customer_details[email]');
      return json(200, { data: Object.values(sessions).filter((s) => s.customer_details.email === email) });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/v1/checkout/sessions/')) {
      const s = sessions[url.pathname.split('/').pop()];
      return s ? json(200, s) : json(404, { error: { message: 'No such session' } });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/v1/subscriptions/')) {
      const s = subscriptions[url.pathname.split('/').pop()];
      return s ? json(200, s) : json(404, { error: { message: 'No such subscription' } });
    }
    if (req.method === 'POST' && url.pathname === '/v1/billing_portal/sessions') {
      assert.strictEqual(new URLSearchParams(raw).get('customer'), 'cus_test_1');
      return json(200, { url: SITE + '/packs/?portal=1' });
    }
    if (url.pathname === '/emails') { emails.push({ ...JSON.parse(raw), key: req.headers['idempotency-key'] }); return json(200, { id: 'em_1' }); }
    if (url.pathname === '/audiences/aud_1/contacts') { contacts.push(JSON.parse(raw)); return json(200, { id: 'c_1' }); }
    json(404, {});
  });
});

async function main() {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const MOCK = `http://127.0.0.1:${mock.address().port}`;
  const server = spawn('node', [path.join(__dirname, 'dev-server.js')], {
    env: { PATH:process.env.PATH, HOME:process.env.HOME, PORT: String(SITE_PORT), STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_BASE: MOCK, STRIPE_WEBHOOK_SECRET: 'whsec_test_secret', CRON_SECRET: 'cron_test_secret', RESEND_API_KEY: 're_fake', RESEND_API_BASE: MOCK, RESEND_AUDIENCE_ID: 'aud_1', RESEND_FROM: 'Test <t@example.com>', ACCESS_TOKEN_SECRET: 'test-secret', SITE_URL: SITE, LIBROS_TEST_SUPABASE_URL: MOCK, LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY: process.env.LIBROS_TEST_JWT, LIBROS_COMMERCE:'test', LIBROS_CHECKOUT:'test', LIBROS_TEST_PROMOS:'true' },
    stdio: 'inherit',
  });
  await new Promise((r) => setTimeout(r, 700));
  const browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const errors = [];
  const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: full }); };
  let passed = 0;
  const step = async (name, fn) => { await fn(); passed++; console.log('  ✓ ' + name); };

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await ctx.newPage();
    await ctx.route(/^https?:\/\//, route => new URL(route.request().url()).origin === SITE ? route.continue() : route.abort());
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(SITE) && !r.url().includes('/api/')) errors.push(`${r.status()} ${r.url()}`); });

    await step('home page shows books, packs and sign-up', async () => {
      await page.goto(SITE + '/');
      assert.match(await page.textContent('h1'), /first books in Spanish/);
      assert.ok(await page.locator('[data-consent]').isVisible());
      await page.click('[data-consent-no]');
      await page.reload();
      assert.ok(await page.locator('[data-consent]').isHidden());
      assert.ok((await page.locator('.book').count()) >= 8);
      assert.strictEqual(await page.locator('.pack').count(), 3);
      await page.waitForLoadState('networkidle');
      await shot(page, 'home', true);
    });

    await step('library filters by free, theme, level and search', async () => {
      await page.goto(SITE + '/libros/');
      assert.strictEqual(await page.locator('.book:visible').count(), BOOKS);
      await page.click('button[data-filter="access"][value="free"]');
      assert.strictEqual(await page.locator('.book:visible').count(), FREE_COUNT);
      await page.click('button[data-filter="access"][value="all"]');
      await page.click('button[value="oceano"]');
      assert.strictEqual(await page.locator('.book:visible').count(), 8);
      await page.click('button[data-filter="level"][value="1"]');
      assert.ok((await page.locator('.book:visible').count()) < 8);
      await page.goto(SITE + '/libros/?gratis=1');
      assert.strictEqual(await page.locator('.book:visible').count(), FREE_COUNT);
      await page.goto(SITE + '/libros/');
      await page.fill('[data-search]', 'arbol');
      assert.ok((await page.locator('.book:visible').count()) >= 2);
      assert.ok((await page.locator('.book:visible').count()) < 20);
      await page.fill('[data-search]', 'zzzz');
      assert.ok(await page.locator('.empty-note').isVisible());
      await page.goto(SITE + '/libros/?tema=animales');
      assert.strictEqual(await page.locator('.book:visible').count(), 8);
      await page.waitForLoadState('networkidle');
      await shot(page, 'library');
    });

    await step('free reader turns pages, plays audio, ends with vocabulary & badge', async () => {
      await page.goto(SITE + '/libros/el-oso/');
      assert.strictEqual(await page.locator('.pg').count(), 9);
      assert.strictEqual(await page.locator('.pg:visible').count(), 1);
      const audio = page.waitForResponse((r) => r.url().endsWith('/media/el-oso/page-01.mp3'));
      await page.click('[data-next]');
      assert.match(await page.textContent('.pg.on .es'), /El oso es grande\./);
      assert.ok((await audio).ok());
      assert.strictEqual(await page.locator('.pg.on .es .w').count(), 4);
      await page.waitForSelector('.pg.on .es .w.now', { timeout: 8000 });
      await page.waitForLoadState('networkidle');
      await shot(page, 'reader');
      await page.click('[data-listen]');
      await page.click('.pg.on .es .w:text-is("es")');
      await page.waitForSelector('.pg.on .es .w.now:text-is("es")', { timeout: 4000 });
      await page.click('[data-slow]');
      await page.click('[data-turn]');
      assert.strictEqual(await page.getAttribute('[data-slow]', 'aria-pressed'), 'true');
      await page.click('[data-listen]');
      await page.waitForSelector('[data-turn-note]:not([hidden])', { timeout: 9000 });
      assert.strictEqual(await page.evaluate(() => localStorage.getItem('beibei-libros-turn')), '1');
      await shot(page, 'reader-turn');
      await page.click('[data-listen]');
      await page.click('[data-slow]');
      await page.click('[data-turn]');
      await page.click('[data-full]');
      assert.ok(await page.locator('.reader.full').isVisible());
      await page.waitForTimeout(400);
      await shot(page, 'reader-full');
      await page.click('[data-next]');
      assert.match(await page.textContent('.pg.on .es'), /El oso es café\./);
      await page.click('[data-prev]');
      await page.click('[data-close]');
      assert.strictEqual(await page.locator('.reader.full').count(), 0);
      const word = page.waitForResponse((r) => r.url().endsWith('/media/el-oso/word-grande.mp3'));
      assert.ok(await page.locator('[data-listen].playing').count(), 'listen button shows it is playing');
      await page.click('.pg.on .kw[data-word="grande"]');
      assert.ok((await word).ok());
      for (let i = 0; i < 6; i++) await page.click('[data-next]');
      assert.strictEqual(await page.locator('.pg.vocab.on .vcard').count(), 6);
      await shot(page, 'vocab');
      await page.click('[data-game]');
      for (let i = 0; i < 6; i++) {
        const word = (await page.textContent('[data-ask]')).match(/«(.+)»/)[1];
        const wrong = page.locator(`.vcard:not(.found):not([data-word="${word}"])`).first();
        if (await wrong.count()) await wrong.click();
        await page.click(`.vcard[data-word="${word}"]`);
        await page.waitForTimeout(800);
      }
      assert.match(await page.textContent('[data-ask]'), /Muy bien/);
      assert.strictEqual((await page.textContent('[data-stars]')).length, 6);
      await page.click('[data-next]');
      assert.match(await page.textContent('[data-read-count]'), /1 book read/);
      assert.ok(await page.locator('.pg.badge.on').isVisible());
      assert.ok(await page.locator('[data-next]').isDisabled());
      await shot(page, 'badge');

      if (!catalog.sofiaEnabled) {
        assert.equal(await page.locator('[data-sofia], [data-sofia-mic]').count(), 0);
      } else {
        // Talk with Sofia on Badge page: 2 free turns work, turn 3 prompts Club + Sofia AI upgrade.
        await page.click('[data-sofia-say="oso"]');
        await page.waitForSelector('.s-msg.bot >> nth=1');
        await page.click('[data-sofia-say="grande"]');
        await page.waitForSelector('.s-msg.bot >> nth=2');
        await page.fill('[data-sofia-form] input', 'fuerte');
        await page.click('[data-sofia-form] button[type="submit"]');
        await page.waitForSelector('[data-sofia-upgrade]:not([hidden])');
      }
    });

    await step('finished books get a star and appear in reading passport', async () => {
      await page.goto(SITE + '/libros/');
      assert.strictEqual(await page.locator('.book.done').count(), 1);
      assert.ok(await page.locator('[data-progress]').isVisible());
      await page.goto(SITE + '/progreso/');
      assert.strictEqual(await page.textContent('[data-stat-books]'), '1');
      assert.strictEqual(await page.textContent('[data-stat-words]'), '6');
      assert.match(await page.textContent('[data-cert-stats]'), /1 Spanish read-along/);
      assert.doesNotMatch(await page.textContent('[data-passport]'), /Words Practiced|Yo puedo leer/i);
      assert.strictEqual(await page.textContent('[data-stat-streak]'), '1');
      await page.fill('[data-child-name]', 'Sofía');
      assert.strictEqual(await page.textContent('[data-cert-name]'), 'Sofía');
      await page.reload();
      assert.strictEqual(await page.textContent('[data-cert-name]'), 'Sofía');
    });

    await step('syllable book and free story book work cleanly', async () => {
      await page.goto(SITE + '/temas/silabas/');
      assert.strictEqual(await page.locator('.book').count(), catalog.booksByTheme('silabas').length);
      await page.goto(SITE + '/libros/silabas-m/');
      const clip = page.waitForResponse((r) => r.url().endsWith('/media/silabas-m/page-01.mp3'));
      await page.click('[data-next]');
      assert.strictEqual(await page.textContent('.pg.on .syl'), 'ma');
      assert.strictEqual(await page.textContent('.pg.on .kw'), 'mano');
      assert.strictEqual(await page.textContent('.pg.on .kw b'), 'ma');
      assert.ok((await clip).ok());
      // Test Syllable Builder mini-game on silabas-m vocab page.
      for (let i = 0; i < 6; i++) await page.click('[data-next]');
      assert.ok(await page.locator('[data-syl-game]').isVisible());
      await page.click('[data-syl-game]');
      assert.ok(await page.locator('[data-syl-stage]').isVisible());
      await page.click('[data-syl-pick="ma"]');
      await page.goto(SITE + '/libros/silabas-vocales/');
      for (let i = 0; i < 7; i++) await page.click('[data-next]');
      await page.click('[data-syl-game]');
      assert.deepEqual((await page.locator('[data-syl-pick]').allTextContents()).sort(), ['a', 'e', 'i', 'o', 'u']);
      await page.click('[data-syl-pick="a"]');
      assert.equal(await page.textContent('.syl-word'), 'avión');

      // Newly illustrated books (silabas-f & cuento-el-globo-rojo) load with real images.
      await page.goto(SITE + '/libros/silabas-f/');
      assert.ok(await page.locator('.pg.on .fg').isVisible());
      await page.goto(SITE + '/libros/cuento-el-globo-rojo/');
      assert.ok(await page.locator('.pg.on .fg').isVisible());

      await page.goto(SITE + '/libros/cuento-vamos-a-la-playa/');
      assert.match(await page.textContent('.reader-head'), /Nivel 3/);
      for (let i = 0; i < 6; i++) await page.click('[data-next]');
      assert.ok(await page.locator('.pg.on .es').isVisible());
    });

    await step('locked book allows preview pages then displays freemium paywall', async () => {
      await page.goto(SITE + '/libros/cuento-el-gatito-tiene-hambre/');
      assert.ok(await page.locator('[data-paywall]').isHidden());
      await page.click('[data-next]'); // page 1
      await page.click('[data-next]'); // page 2 (within previewLimit=2)
      assert.ok(await page.locator('[data-paywall]').isHidden());
      await page.click('[data-next]'); // page 3 -> triggers paywall
      assert.ok(await page.locator('[data-paywall]').isVisible());
      assert.match(await page.textContent('[data-paywall] h2'), /El gatito tiene hambre/);
      await page.click('[data-prev]');
      assert.ok(await page.locator('[data-paywall]').isHidden());
    });

    await step('email sign-up adds the parent and schedules drip', async () => {
      await page.goto(SITE + '/#club-signup');
      await page.fill('#su-email', 'not-an-email');
      await page.click('form[data-signup] button');
      await page.waitForSelector('.msg.bad');
      await page.fill('#su-name', 'Ana');
      await page.fill('#su-email', 'Ana@Example.com');
      await page.click('form[data-signup] button');
      await page.waitForSelector('.msg.ok');
      assert.deepStrictEqual(contacts, [{ email: 'ana@example.com', first_name: 'Ana', unsubscribed: false }]);
      assert.strictEqual(emails.length, 3, 'welcome email plus two scheduled follow-ups');
      assert.match(emails[0].html, /\/muestra\//);
      assert.strictEqual(emails[0].scheduled_at, undefined);
      assert.ok(Date.parse(emails[1].scheduled_at) > Date.now() + 23 * 3600e3);
      assert.ok(Date.parse(emails[2].scheduled_at) > Date.now() + 69 * 3600e3);
      emails.length = 0;
    });

    await step('free sample printable has two books, a guide, a plan and a certificate', async () => {
      await page.goto(SITE + '/muestra/');
      assert.strictEqual(await page.locator('.sheet').count(), 2 * 10 + 4);
      assert.strictEqual(await page.locator('.sheet .plan tr').count(), 5);
      assert.equal(await page.locator('.lesson').count(), 1);
      await page.goto(SITE + '/muestra/el-gato/');
      assert.equal(await page.locator('.sheet').count(), 1);
      assert.match(await page.textContent('.lesson'), /¿Cuál juega\?/);
      assert.equal(await page.locator('.lesson img').count(), 2);
      await page.goto(SITE + '/muestra/el-oso/');
      assert.equal(await page.locator('.story img[src$="page-03-fws.webp"]').count(), 1);
    });

    await step('all Animales lesson links match signed-out reader access and vocabulary', async () => {
      const visitors = await browser.newContext();
      const reader = await visitors.newPage();
      try {
        for (const book of catalog.booksByTheme('animales')) {
          await reader.goto(`${SITE}/libros/${book.slug}/`);
          assert.equal(await reader.locator('meta[name="keywords"]').getAttribute('content'), book.vocab.map(w => w.es).join(', '));
          assert.equal(await reader.locator('.vcard img').count(), 6, book.slug);
          assert.equal(await reader.locator('[data-analytics]').count(), 0, book.slug);
          if (!catalog.sofiaEnabled) assert.equal(await reader.locator('[data-sofia-log]').count(), 0, book.slug);
          const free = ['el-oso', 'el-gato'].includes(book.slug);
          for (let i = 0; i < (free ? 7 : 3); i++) await reader.click('[data-next]');
          assert.equal(await reader.locator('[data-paywall]').isVisible(), !free, book.slug);
          if (free) assert.equal(await reader.locator('.vcard:visible').count(), 6, book.slug);
        }
      } finally { await visitors.close(); }
    });

    await step('paid pack is locked without a purchase', async () => {
      const r = await page.goto(SITE + '/api/pack?product=pack-animales');
      assert.strictEqual(r.status(), 403);
      const forged = Buffer.from(JSON.stringify({ p: ['biblioteca'], e: '', t: 1 })).toString('base64url') + '.AAAA';
      assert.strictEqual((await page.goto(SITE + '/api/pack?product=pack-animales&t=' + forged)).status(), 403);
    });

    await step('buying a single pack unlocks its printables and digital books only', async () => {
      await page.goto(SITE + '/packs/');
      await page.click('#pack-animales [data-buy]');
      await page.waitForSelector('[data-status].ok');
      assert.strictEqual(sessions.cs_test_0.amount, '900');
      assert.ok(!page.url().includes('session_id'));
      assert.strictEqual(emails.length, 1);
      const href = await page.getAttribute('[data-owned] a.btn', 'href');
      assert.strictEqual((await page.goto(SITE + href)).status(), 200);
      assert.strictEqual(await page.locator('.sheet').count(), 8 * 11 + 2);
      assert.equal(await page.locator('.lesson').count(), 8);
      assert.equal(await page.locator('.lesson tr').count(), 40);
      assert.equal(await page.locator('.lesson svg').count(), 8);
      assert.equal(await page.locator('.cut .card img').count(), 48);
      assert.strictEqual((await page.goto(SITE + href.replace('pack-animales', 'pack-oceano'))).status(), 403);
      assert.strictEqual((await page.goto(SITE + href + '&book=el-gato')).status(), 200);
      assert.strictEqual(await page.locator('.sheet').count(), 11);
      assert.equal(await page.locator('.lesson').count(), 1);

      // Digital unlock scope: animales locked book (el-perro) is unlocked, other theme (el-almuerzo) stays gated.
      await page.goto(SITE + '/libros/el-perro/');
      for (let i = 0; i < 4; i++) await page.click('[data-next]');
      assert.ok(await page.locator('[data-paywall]').isHidden());
      await page.goto(SITE + '/libros/el-almuerzo/');
      for (let i = 0; i < 3; i++) await page.click('[data-next]');
      assert.ok(await page.locator('[data-paywall]').isVisible());
    });

    await step('100%-off promo code checkout (no_payment_required) unlocks access', async () => {
      sessions.cs_test_promo = {
        id: 'cs_test_promo',
        payment_status: 'no_payment_required',
        status: 'complete',
        created:1700000000, livemode:false, mode:'payment', currency:'usd', amount_subtotal:900, amount_total:0,
        total_details:{amount_discount:900,amount_tax:0,amount_shipping:0},
        metadata: { product:'pack-colores', app:'beibei-libros', unit_cents:'900', promo:'approved' },
        customer_details: { email: 'family@beibeiamigos.com' },
      };
      const promoCtx = await browser.newContext();
      const promoPage = await promoCtx.newPage();
      await promoPage.goto(SITE + '/gracias/?session_id=cs_test_promo');
      await promoPage.waitForSelector('[data-status].ok');
      assert.strictEqual(await promoPage.locator('[data-owned] .box').count(), 1);
      await promoCtx.close();
    });

    await step('my purchases remembers the pack and can email a restore link', async () => {
      await page.goto(SITE + '/mis-compras/');
      await page.waitForSelector('[data-verify-note]', {state:'attached'});
      assert.strictEqual(await page.locator('[data-owned] .box').count(), 1);
      await page.fill('#re-email', 'parent@example.com');
      await page.click('form[data-restore] button');
      await page.waitForSelector('form[data-restore] .msg.ok');
      const link = emails[emails.length - 1].html.match(/href="([^"]+)"/)[1];
      const fresh = await (await browser.newContext()).newPage();
      await fresh.goto(link);
      await fresh.waitForSelector('[data-verify-note]', {state:'attached'});
      assert.strictEqual(await fresh.locator('[data-owned] .box').count(), 1);
      const beforeCount = emails.length;
      await page.fill('#re-email', 'stranger@example.com');
      await page.click('form[data-restore] button');
      await page.waitForTimeout(400);
      assert.strictEqual(emails.length, beforeCount);
    });

    await step('adult sign-in on a fresh device restores only the purchased pack, not child progress', async () => {
      const second = await browser.newContext();
      try {
        const adult = await second.newPage();
        await adult.goto(SITE + '/progreso/');
        await adult.fill('#auth-email', 'parent@example.com');
        await adult.click('form[data-auth-form] button');
        await adult.waitForSelector('form[data-auth-form] .msg.ok');
        const link = emails.at(-1).html.match(/href="([^"]+)"/)[1];
        await adult.goto(link);
        await adult.waitForSelector('[data-sync-status]:not([hidden])');
        assert.equal(adult.url(), SITE + '/progreso/');
        assert.equal(await adult.inputValue('[data-child-name]'), '');
        assert.equal(await adult.textContent('[data-stat-books]'), '0');
        await adult.goto(SITE + '/mis-compras/');
        await adult.waitForSelector('[data-verify-note]', {state:'attached'});
        assert.equal(await adult.locator('[data-owned] .box').count(), 1);
        assert.match(await adult.getAttribute('[data-owned] a.btn', 'href'), /product=pack-animales/);
        const cached = await adult.evaluate(async () => {
          await navigator.serviceWorker.ready;
          const all = await Promise.all((await caches.keys()).map(async (k) => (await caches.open(k)).keys()));
          return all.flat().map((r) => new URL(r.url).search);
        });
        assert.ok(cached.length && cached.every((query) => !query), 'private URLs must not be saved for offline reading');
        await adult.evaluate(()=>localStorage.setItem('beibei-libros-read','["el-gato"]'));
        const sibling = await second.newPage();
        await sibling.goto(SITE + '/mis-compras/');
        await sibling.waitForSelector('[data-owned] a.btn');
        await adult.click('[data-forget]');
        for (const view of [adult,sibling]) {
          await view.waitForSelector('[data-none]:not([hidden])');
          assert.equal(await view.locator('[data-owned] .box').count(),0);
          assert.deepEqual(await view.evaluate(()=>['access','session','read'].map(k=>localStorage.getItem('beibei-libros-'+k))),[null,null,'["el-gato"]']);
        }
      } finally { await second.close(); }
    });

    await step('a refund locks the saved browser link and the corresponding printable', async () => {
      const old = emails.find(m => m.key?.startsWith('purchase-')).html.match(/href="([^"]+)"/)[1];
      const t = new URL(old).searchParams.get('t');
      refunded.add('pi_cs_test_0');
      await page.goto(SITE + '/mis-compras/');
      await page.waitForSelector('[data-verify-note]', {state:'attached'});
      assert.equal(await page.locator('[data-owned] .box').count(),0);
      assert.equal((await page.request.get(SITE+'/api/pack?product=pack-animales&t='+encodeURIComponent(t))).status(),403);
      await page.goto(SITE+'/libros/el-perro/');
      for (let i=0;i<3;i++) await page.click('[data-next]');
      assert.ok(await page.locator('[data-paywall]').isVisible());
    });

    await step('lifetime biblioteca unlocks every pack', async () => {
      await page.goto(SITE + '/packs/');
      await page.click('#biblioteca [data-buy]');
      await page.waitForSelector('[data-status].ok');
      assert.strictEqual(await page.locator('[data-owned] .box').count(), PACKS);
    });

    await step('annual school licence unlocks every pack and portal', async () => {
      const schoolCtx = await browser.newContext();
      const school = await schoolCtx.newPage();
      await school.goto(SITE + '/packs/');
      await school.click('#escuela [data-buy]');
      await school.waitForSelector('[data-status].ok');
      assert.strictEqual(await school.locator('[data-owned] .box').count(), PACKS);
      const r = await school.goto(SITE + (await school.getAttribute('[data-owned] a.btn', 'href')));
      assert.match(await school.textContent('.toolbar'), /School licence/);
      assert.strictEqual(r.status(), 200);
      await schoolCtx.close();
    });

    await step('club annual checkout from locked book unlocks reader, printables, and revokes on cancel', async () => {
      const memberCtx = await browser.newContext();
      const member = await memberCtx.newPage();
      await member.goto(SITE + '/libros/cuento-el-gatito-tiene-hambre/');
      for (let i = 0; i < 3; i++) await member.click('[data-next]');
      assert.ok(await member.locator('[data-paywall]').isVisible());
      await member.click('[data-paywall] [data-buy="club-anual"]');
      await member.waitForSelector('[data-status].ok');
      assert.ok(await member.locator('[data-next-cta] a').isVisible());
      const returnHref = await member.getAttribute('[data-next-cta] a', 'href');
      assert.strictEqual(returnHref, '/libros/cuento-el-gatito-tiene-hambre/');
      const packHref = await member.getAttribute('[data-owned] a.btn', 'href');
      assert.strictEqual((await member.goto(SITE + packHref)).status(), 200);

      // Reader is now unlocked past page 2 all the way to the end!
      await member.goto(SITE + returnHref);
      for (let i = 0; i < 6; i++) await member.click('[data-next]');
      assert.ok(await member.locator('[data-paywall]').isHidden());
      assert.match(await member.textContent('.pg.on .es'), /el gatito está feliz/);

      // Member reaches Stripe portal.
      await member.goto(SITE + '/mis-compras/');
      await member.click('[data-portal]');
      await member.waitForSelector('[data-portal-msg].bad');
      await member.click('[data-billing-login]');
      await member.fill('#auth-email','member@example.com');
      await member.click('form[data-auth-form] button');
      await member.waitForSelector('form[data-auth-form] .msg.ok');
      await member.goto(emails.at(-1).html.match(/href="([^"]+)"/)[1]);
      await member.click('[data-signed-in] a');
      await member.click('[data-portal]');
      await member.waitForURL(/portal=1/);

      // After cancelling, /api/pack returns 402, /api/verify returns expired, and reader re-gates.
      const subId = Object.keys(subscriptions).pop();
      subscriptions[subId].status = 'canceled';
      assert.strictEqual((await member.goto(SITE + packHref)).status(), 402);

      // Simulate new browser session verifying token on load
      await member.evaluate(() => sessionStorage.clear());
      await member.goto(SITE + returnHref);
      await member.waitForTimeout(300);
      for (let i = 0; i < 3; i++) await member.click('[data-next]');
      assert.ok(await member.locator('[data-paywall]').isVisible());

      subscriptions[subId].status = 'active';
      await memberCtx.close();
    });

    await step('schools page, QR portal, and theme page work', async () => {
      await page.goto(SITE + '/escuelas/');
      assert.strictEqual(await page.locator('[data-buy="escuela"]').count(), 2);
      await page.goto(SITE + '/escuelas/portal/');
      await page.fill('[data-portal-school]', 'Sol y Luna Preschool');
      assert.strictEqual(await page.textContent('[data-poster-school]'), 'Sol y Luna Preschool');
      assert.ok(await page.locator('[data-qr-box] svg').isVisible());
      await page.goto(SITE + '/temas/animales/');
      assert.strictEqual(await page.locator('.book').count(), 8);
      assert.ok((await page.locator('.wordlist li').count()) > 20);
      assert.strictEqual(await page.locator('[data-buy="pack-animales"]').count(), 1);
    });

    await step('Phase 2 & 3 APIs (auth, webhook, digest cron, sw.js, club-sofia)', async () => {
      // Service Worker file loads
      const swResp = await page.goto(SITE + '/sw.js');
      assert.strictEqual(swResp.status(), 200);

      // Magic-link email auth sends email and redirects back to /progreso/?session=...
      await page.goto(SITE + '/progreso/');
      const beforeAuthEmails = emails.length;
      await page.fill('#auth-email', 'mama@example.com');
      await page.click('form[data-auth-form] button');
      await page.waitForSelector('form[data-auth-form] .msg.ok');
      assert.strictEqual(emails.length, beforeAuthEmails + 1);
      const authLink = emails[emails.length - 1].html.match(/href="([^"]+)"/)[1];
      const sync = page.waitForRequest((r) => r.url() === SITE + '/api/sync');
      await page.goto(authLink);
      assert.deepStrictEqual(Object.keys((await sync).postDataJSON()), ['session']);
      assert.equal(await page.locator('script[src*="googletagmanager"]').count(), 0);
      assert.equal(await page.inputValue('[data-child-name]'), 'Sofía');
      await page.waitForSelector('[data-sync-status]:not([hidden])');
      assert.match(await page.textContent('[data-sync-status]'), /mama@example\.com/);

      // Webhook rejects invalid sig (400) and accepts valid HMAC-SHA256 sig (200)
      const badWh = await fetch(SITE + '/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' }, body: '{}' });
      assert.strictEqual(badWh.status, 400);
      const ts = Math.floor(Date.now() / 1000);
      const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } });
      const sig = crypto.createHmac('sha256', 'whsec_test_secret').update(`${ts}.${payload}`).digest('hex');
      const goodWh = await fetch(SITE + '/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${ts},v1=${sig}` }, body: payload });
      assert.strictEqual(goodWh.status, 200);

      // Cron digest requires bearer CRON_SECRET
      assert.strictEqual((await fetch(SITE + '/api/cron-digest')).status, 401);
      assert.strictEqual((await fetch(SITE + '/api/cron-digest', { headers: { Authorization: 'Bearer cron_test_secret' } })).status, 200);

      if (!catalog.sofiaEnabled) {
        await page.goto(SITE + '/packs/');
        assert.equal(await page.locator('[data-buy="club-sofia"]').count(), 0);
      } else {
        // Buying club-sofia unlocks turn 3+ with Sofia
        const sofiaCtx = await browser.newContext();
        const sp = await sofiaCtx.newPage();
        await sp.goto(SITE + '/packs/');
        await sp.click('#club-sofia [data-buy]');
        await sp.waitForSelector('[data-status].ok');
        await sp.goto(SITE + '/libros/el-oso/');
        for (let i = 0; i < 8; i++) await sp.click('[data-next]');
        await sp.click('[data-sofia-say="oso"]');
        await sp.waitForSelector('.s-msg.bot >> nth=1');
        await sp.click('[data-sofia-say="grande"]');
        await sp.waitForSelector('.s-msg.bot >> nth=2');
        await sp.click('[data-sofia-say="fuerte"]');
        await sp.waitForSelector('.s-msg.bot >> nth=3');
        assert.ok(await sp.locator('[data-sofia-upgrade]').isHidden());
        await sofiaCtx.close();
      }
    });

    await step('phone layout has zero horizontal overflow', async () => {
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const m = await phone.newPage();
      await m.goto(SITE + '/libros/la-mariposa/');
      await m.click('[data-next]');
      assert.strictEqual(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      await m.click('[data-full]');
      await m.waitForTimeout(500);
      assert.strictEqual(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      await m.click('[data-close]');
      await m.goto(SITE + '/packs/');
      assert.strictEqual(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      await m.goto(SITE + '/');
      assert.strictEqual(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      await m.goto(SITE + '/muestra/el-gato/');
      assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= 390), 'lesson must fit without zoom');
      assert.equal(await m.locator('.lesson tr:visible').count(), 5);
      await phone.close();
    });

    assert.deepStrictEqual(errors, [], 'no page errors or broken files');
    console.log(`\nAll ${passed} checks passed.`);
  } finally {
    await browser.close();
    server.kill();
    mock.close();
  }
}

main().catch((e) => { console.error('\nFAILED:', e.message); process.exit(1); });
