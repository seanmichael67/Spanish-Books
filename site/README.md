# Beibei Libros: the Spanish books website

Start with the [master build plan](../docs/plans/beibei-libros-master-build-plan.md) for the Animales standard, launch blockers and production approval rules.

This folder builds the modern site. WordPress and GitHub Pages still have
separate legacy editions. The capabilities below are not proof of live sales.

**What it does**

- Shows every finished book as a real web page (good for Google), with audio.
- Lights up each word as the voice reads it, and has a full-screen "Leer en grande" mode for children.
- Ends every book with a picture vocabulary page, a word game and a badge.
- Has one page per theme (`/temas/…`) with its books, word list and pack.
- Shows the school licence offer at `/escuelas/` and provides a library search box.
- Provides a free printable book. Marketing sign-up is limited to local simulations.
- Rehearses pack and membership checkout against test orders. Live sales are disabled.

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

Then open http://localhost:3000. Use a clean environment without live credentials.

Run tests from the root with Node 20+, Docker, Playwright and Chromium. The
database wrapper only uses local images. It creates an isolated throwaway
PostgreSQL server with a loopback PostgREST port and removes both on exit.
Payment and mail requests go to test doubles. The database suites do not
accept a production connection string.

```bash
npm ci --ignore-scripts
npx playwright install chromium
docker pull postgres:17
docker pull public.ecr.aws/supabase/postgrest:v14.10
npm test
node --check server.js
for file in tests/verify_*.py; do python3 "$file" || exit 1; done
python3 tools/complete_book_metadata.py --check
python3 tools/hide_sophia_book_promo.py --check
```

The [order rehearsal](../docs/plans/libros-orders.md) describes the restricted
operator commands. Keep new checkout and test refund switches off outside the
authorized test environment. Creating credentials is a separate decision.

## Review a book without publishing

Use a clean isolated checkout. Install Pillow, ReportLab, PyMuPDF and zxing-cpp
in a private Python environment. Keep proofs outside the public repository.
Use new directories on every run. The technical proof contains public URLs.
Only the teacher copy is intended for private educator review after approval.

```bash
export SITE_URL=https://spanish-books.vercel.app
umask 077
mkdir -p "$HOME/Reports"
root=$(mktemp -d "$HOME/Reports/libros-review-XXXXXXXX")
sha256sum site/data/books{,-waiting}.json > "$root/before.sha256"
npm run import-books && sha256sum -c "$root/before.sha256"
npm run build
node site/scripts/check-lessons.js
node site/scripts/proof-animales.js "$root/technical"
python3 site/scripts/verify-proofs.py "$root/technical"
node site/scripts/proof-animales.js "$root/teacher" --teacher
node site/scripts/review-lessons.js animales "$root/teacher"
node site/scripts/verify-review.js "$root/teacher"
python3 site/scripts/teacher-review.py "$root/teacher"
python3 site/scripts/verify-proofs.py "$root/teacher" --teacher
```

Open the listening HTML locally. All 56 pictures and 104 recordings are embedded.
Choose **Try the two pictures** in any title, switch sides and reveal the captions. This rehearsal never records a child response.
Teachers can save draft notes as a local JSON file and open it in a fresh tab of the same edition. No notes are uploaded or treated as approval. Keep the rights checklist with the internal reviewer. Do a physical
grayscale and color print check. See the [teacher procedure](../docs/plans/animales-review.md).

Check the photograph and recording manifests in `site/data/animales-credits.json` and `site/data/animales-audio.json` against selected files. A source record is separate from human clearance.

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
approval for release. The legacy production configurator is blocked in this test-only revision.

### Environment variables

| Name | Where it comes from | Needed for |
|---|---|---|
| `SITE_URL` | Your address, e.g. `https://libros.beibeiamigos.com` | Trusted checkout and email origin, lesson QR links, sitemap |
| `ACCESS_TOKEN_SECRET` | Make up a long random password (40+ characters). Never change it afterwards or old purchase links stop working. | Unlocking packs |
| `STRIPE_SECRET_KEY` | Dedicated test environment only | Rehearsal. Live keys are rejected |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for this environment’s `/api/webhook` | Checkout and signed payment notifications |
| `RESEND_API_KEY` | resend.com → API Keys | Email |
| `LIBROS_TEST_SUPABASE_URL`, `LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY` | Dedicated test instance only | Order and delivery records |
| `RESEND_FROM` | e.g. `Beibei Libros <hola@yourdomain.com>` (the domain must be verified in Resend) | Purchase and restore emails |

Never put these keys in a file in this repository. Keep live and test credentials separate.
Checkout requires transactional mail and the order service. Read the [test-only gates and full event list](../docs/plans/libros-orders.md) before any setup. Both `checkout.session.completed` and
`checkout.session.async_payment_succeeded` must reach the signed endpoint. Recheck
existing endpoints separately; a configured variable is not delivery proof.
`ENABLE_SOFIA` defaults off at build time and on the server. Do not enable it
without a separate privacy and product review. Passport progress stays local;
adult sign-in restores purchases only. Scheduled child digests are inactive.

### The monthly membership

The Club de Lectura is a Stripe subscription. Verify the portal configuration during an approved sandbox rehearsal. Members sign in from their purchase email to manage billing in the same tab for 15 minutes. Reading or print links alone do not authorize cancellation. Use the shared-device control to remove saved purchases after a rehearsal.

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
