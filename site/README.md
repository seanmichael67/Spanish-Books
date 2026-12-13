# Beibei Libros: the Spanish books website

Start with the [master build plan](../docs/plans/beibei-libros-master-build-plan.md) for the Animales standard, launch blockers and production approval rules.

This folder builds the modern site. WordPress and GitHub Pages still have
separate legacy editions. The capabilities below are not proof of live sales.

**What it does**

- Shows every finished book as a real web page (good for Google), with audio.
- Lights up each word as the voice reads it, and has a full-screen "Leer en grande" mode for children.
- Ends every book with a picture vocabulary page, a word game and a badge.
- Has one page per theme (`/temas/…`) with its books, word list and pack.
- Has a page for schools (`/escuelas/`) that sells the school licence, and a library search box.
- Collects parent emails (book club) and gives a free printable book.
- Sells printable packs and a school licence through Stripe and unlocks them after payment.

## How it is organised

| Path | What it is |
|---|---|
| `site/data/books.json` | Every book's words, pictures and vocabulary. **The source of truth.** |
| `site/data/text-fixes.json` | Spanish corrections applied on top of the original books. |
| `site/data/themes.json` | The themes (Animals, Food, …) and their colours. |
| `site/site.config.json` | Site name, prices, contact email, Google Analytics ID. |
| `site/build.js` | Turns the data into the website (`site/dist`). |
| `site/src/` | The look (CSS) and behaviour (JavaScript) of the site. |
| `api/` | Small server functions: checkout, email sign-up, unlocking packs. |
| `api/_lib/print.js` | The layout of the printable books. |
| `books/` | The original books. Pictures and audio are copied from here. |

## Try it on your computer

```bash
npm run dev
```

Then open http://localhost:3000. Reading works right away. Buying and email
sign-up answer "not open yet" until you add the keys below.

To run the automatic test (it uses a pretend Stripe, so no real money):

```bash
npm install --no-save playwright
```

```bash
npm test
```

## Review a book without publishing

Run from the repository root in an isolated checkout without provider keys. Use
Node 20+, Playwright with Chromium, and Python 3 with Pillow for PDF proofs. Use
a fresh, private output directory outside the public repository for each review.

```bash
export SITE_URL=https://spanish-books.vercel.app
npm run test:launch
npm run build
node site/scripts/check-lessons.js
node site/scripts/review-lessons.js animales "$HOME/Reports/libros-review"
node site/scripts/proof-animales.js "$HOME/Reports/libros-review"
```

`animales-review.html` contains the actual pictures and recordings. Open locally;
do not upload it. The listening tool also accepts another theme with authored
lessons. `proof-animales.js` uses local fonts and JPEG copies for PDF size; it
checks loaded pictures, card counts and footer overlap. Check each QR against
the intended public reader and print in color and grayscale before approval.

For **every new title**, add its lesson using `site/data/lessons.json` as the
model. Don't add to `legacy-review-queue.json`. Remove an existing exception
when upgrading it. `check-lessons.js` prints an edition fingerprint, a code that
changes when reviewed inputs change. Only after real review, record the slug in
`site/data/editorial-signoffs.json` with `version`, `educator`, `rightsReviewer`,
`date` (YYYY-MM-DD), `evidence` (private record ID only), and affirmative
`language`, `pictures`, `listening`, `rights` and `print` checks. Use approved
reviewer identifiers, not contact information. Test examples are not approvals.

## Production is gated (Vercel)

`node site/scripts/check-lessons.js --release` must exit successfully at the
intended `SITE_URL`; `VERCEL_ENV=production` enforces review in the builder.
This intentionally blocks publishing while reviews are pending. Do not bypass
the check by promoting a preview. Even a passing build needs Sean's explicit
approval for release. `configure-commerce.js` can change live services and deploy.

### Environment variables

| Name | Where it comes from | Needed for |
|---|---|---|
| `SITE_URL` | Your address, e.g. `https://libros.beibeiamigos.com` | Trusted checkout and email origin, lesson QR links, sitemap |
| `ACCESS_TOKEN_SECRET` | Make up a long random password (40+ characters). Never change it afterwards or old purchase links stop working. | Unlocking packs |
| `STRIPE_SECRET_KEY` | Stripe dashboard → Developers → API keys (`sk_test_…` first, `sk_live_…` when ready) | Selling |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for this environment’s `/api/webhook` | Checkout and signed payment notifications |
| `RESEND_API_KEY` | resend.com → API Keys | Email |
| `RESEND_AUDIENCE_ID` | resend.com → Audiences → your list | Book club sign-up |
| `RESEND_FROM` | e.g. `Beibei Libros <hola@yourdomain.com>` (the domain must be verified in Resend) | Purchase and restore emails |

Never put these keys in a file in this repository. Keep live and test credentials separate.
Checkout also requires transactional mail. Both `checkout.session.completed` and
`checkout.session.async_payment_succeeded` must reach the signed endpoint. Recheck
existing endpoints separately; a configured variable is not delivery proof.
`ENABLE_SOFIA` defaults off at build time and on the server. Do not enable it
without a separate privacy and product review. Passport progress stays local;
adult sign-in restores purchases only. Scheduled child digests are inactive.

### The monthly membership

The Club de Lectura is a Stripe subscription. One extra step: in Stripe go to
**Settings → Billing → Customer portal** and press Save once. That switches on the
page where members update their card or cancel (the "Manage or cancel membership"
button in My purchases opens it).

### Test a purchase before going live

Use simulated providers for local tests. A separately approved Stripe test-mode
exercise must also verify delivery when the buyer closes the tab, restoration
on another device, cancellation, refunds and access to unrelated purchases.
Never use test cards in live mode. Production credentials, real purchases, email
and refunds require separate approval, not just a successful test.

## Everyday jobs

- **Fix a typo in a book:** add it to `site/data/text-fixes.json`, then run `npm run import-books`.
- **Change a price or the site name:** edit `site/site.config.json`.
- **Add a new book:** add it to the `BOOKS` list in `server.js` (as before). Save its pictures with
  `python3 site/scripts/save-image.py <folder> <page> <picture-url>`, record its audio with
  `python3 site/scripts/make-audio.py`, then run `npm run import-books` and
  `python3 site/scripts/make-thumbs.py`. Import is not release approval. Add the
  teaching lesson, check recorded audio and finish the reviews above.
- **After changing any book text:** also run `python3 site/scripts/make-timings.py` so the word
  highlighting matches the new words, then `npm run import-books`.
- **Re-record audio after fixing text:** run `python3 site/scripts/make-audio.py` (it only makes what is missing).
- A theme becomes a printable pack automatically once it has 8 books.

See `site/LAUNCH-CHECKLIST.md` for what is still missing before launch.
