# Beibei Libros — master build plan

**Goal:** An independent preschool teacher can try *El Gato* in five minutes, buy *Animales*, receive it without help, teach it again next week and want another unit. A child can show understanding with a new example, without an account or a spoken answer.

**Decision:** Pilot the lessons, not a bigger library. This is the current build list, superseding the launch assumptions in the 100x roadmap and old checklist. **No production approval.** Checking a box here means local evidence only. Keep editorial review, operational proof and real demand separate.

## Current position · 11 December 2026, Phoenix

**Ready for internal review, not sale.** Start with the one-page *El Gato* proof. Cover the words and ask “¿Cuál juega?” Wait five seconds. Switch sides and ask which cat sleeps. On Friday put the photos away and use a toy cat. A point is enough. Notice whether the response was independent, prompted or not yet seen. Repeat next week with a different cat, without collecting child data.

| Evidence | Local result | What it does not prove |
|---|---|---|
| Engineering | 14 Node tests, 20 browser scenarios, 4 legacy checks and 2 no-change checks passed. Reimport reproduced both catalog files. | No live payment, email, database, deployment or legal verification. |
| Each animal title | 7 pictures and 13 recordings decoded per title. All 56 page timing sequences fit their audio. All 48 vocabulary cards map to a picture. The offline review copy matches the source media. | A decodable clip can still say the wrong thing. Neither a photo tag nor a filename establishes accuracy or rights. |
| Classroom files | 1-page sample, 9-page color and low-ink guides, 90-page full proof. All 25 printed lesson codes decoded to the intended public readers. No missing text in 975 field comparisons across these copies after normalizing line wraps. | Not a physical print test. A reader code is not a buyer link. A scan opens the existing online edition until release. |
| Publication | All eight passed structure; **0 of 8 have human approval**. Local release check and simulated Vercel production build both stopped before changing existing output. | No change to the live builder, GitHub Pages, WordPress or nightly jobs. Other 156 catalog titles are on the legacy review list, not approved. |

**Next engineering work: 1D.** First write failing tests for two packs plus a membership on one account. Cancel the membership, refund one pack, restore on a clean device, and require exactly the other pack. Replay the original events in reverse order; neither access nor mail may be duplicated. Then design the order and pending-mail records, test the transaction in disposable storage, and have a second engineer review before requesting any database access. Until then, do not rely on a signed link alone to revoke a refunded order.

## What exists and what counts

Baseline: 11 December 2026 Phoenix audit, `df19d93` ([source](https://github.com/seanmichael67/Spanish-Books/commit/df19d93d03a92115f1aabff95aeb2dccc6aa89ca)). The audit bundle contains `Audit.md`, `Evidence.html`, `Editorial-review.xlsx` and the worked `El-Gato.pdf`; do not publish the internal review queue.

- The modern product is `site/build.js` + `api/`, not the legacy Express home page. 164 distinct readers, 25 free, 19 packs; 1,312 images and 2,132 recordings decoded. The 18 browser scenarios used simulated providers. No verified live checkout, delivered inbox message, retention or learning result.
- 78 of 984 word cards lacked mapped pictures across 58 titles. Review 64 nonliteral matches across 41 books as possible inflections, **not** automatic errors. The 30 illustration tags and 134 photo tags are hints, not proof of realism or rights. A completed badge is not a learning assessment.
- All 139 paid static readers contained the full story; 115 have prior HTML editions. The older school snapshot embeds 140 titles, including 90 that overlap paid slugs. These counts overlap. Do not call the reader secure, revoke promised free access or equate the 223 draft folders with sellable books.

## Build order and acceptance tests

### 1 · Protect the first family — engineering, before any sales

- [x] **1A · Delivery, simulated.** `api/_lib/fulfillment.js` shares a settlement check across payment notification, return, sign-in and recovery. Checkout requires a trusted site address, signing, mail and webhook settings. Tested delivery without a return visit, delayed settlement, completed discounts, invalid signatures, retries, service failures and sign-in from a clean browser. Repeat sends use the same purchase key and payload, not a permanent order ledger.
- [x] **1B · Privacy, local behavior.** Names, streaks and history stay in the browser. Verified the sign-in request contains only the session; older upload requests and digest calls do not access child records with simulated storage configured. Reader/passport analytics, signed URL caching, open coaching and new AI purchases are disabled for the pilot. Historical data and third-party requests still need 1E.
- [x] **1C · Draft import.** `site/scripts/promote-nightly-book.js` checks for a named approval bound to the exact candidate, quality pass, no fallback/issues and no duplicate **before writing**. Passing a machine check is not approval. Weeks 224–225 failed; other measured candidates are still drafts. This checks the modern importer only; no job or legacy publisher changes.
- [ ] **1D · Operational blockers.** Before enablement, persist an order and pending delivery keyed by session, retry through provider outages, reconcile late replays and out-of-order subscription updates. Prove refunds revoke the right purchase without removing other packs. Test multiple purchases, mixed/cancelled memberships, promo rules, tax, support, manual reissue and the stated refund window. A provider duplicate key alone is not permanent storage.
- [ ] **1E · Adult review.** Inventory any historical cloud records without disclosing them; agree retention, export, deletion, consent and school use with a qualified reviewer. Verify child-safe analytics, data processors, signed-link handling, unsubscribe and suppression on scheduled mail, and old exposed-key rotation. No compliance claim. Keep outreach, paid AI and cloud progress on hold.

### 2 · Animales benchmark — curriculum lead + bilingual reviewer, parallel with 1

- [x] **2A · Free start.** `/muestra/el-gato/` is the no-form, one-sheet lesson. `/muestra/` retains two books and `/muestra/el-oso/` preserves free bear printing. Checked the standalone lesson at phone width.
- [x] **2B · Pack proofs.** Eight five-day lessons, one-page quick start, a low-ink option and reusable cards. `site/data/lessons.json` drives the free lesson, pack and per-book print. Verified the codes contain no purchase credentials and tested all destinations locally signed out: El Gato and El Oso free, six previews. Printed prompts work without a connection; online narration needs one.
- [x] **2C · Mechanical checks.** `site/scripts/check-lessons.js` and `tests/editorial.test.js` reject missing lessons, cover mismatch, reused media references, missing files, timing drift, invalid targets and stale approvals. The syllable activity uses authored starts rather than two arbitrary characters. Certificates celebrate shared reading, not demonstrated decoding or vocabulary mastery.
- [ ] **2C follow-up · Literacy review.** Check *avión*, accented forms, *miel*, *vuelo*, *violín* and the alphabet ending at S. Do not label an initial sound a complete syllable without review.
- [ ] **2D · Human sign-off.** Inspect all 56 animal pages and 48 cards at print size; listen to 56 pages and 48 word clips against their scripts. Verify accent, pace, timing, translation, factual accuracy, image source and commercial license. Review cut margins and contrast in a grayscale classroom proof. Record reviewer, date, version and evidence for each book. Fix or withhold any failed book; do not advertise eight completed lessons on the strength of eight generated files.

### 3 · Prove one offer — owner + engineering, after 1 and 2

- [ ] **3A · Positioning.** Sell the teacher routine, cards, print rights and home practice, not exclusive ownership of stories. Preserve legacy URLs. Produce a slug-by-slug free/preview/retire map before any redirect, including WordPress, GitHub Pages, Render, school embeds and shared links. If digital exclusivity is required, move paid story content and media behind server checks and retest caches. Redirects alone cannot protect a public repo.
- [ ] **3B · Buyer experience.** Adult landing → free lesson → one family or one classroom license → checkout → email → print → restore on another device. No unavailable forms, tier confusion or unsupported promises. Keep existing entitlements. Align checkout, terms, QR destination, classroom copying and take-home permission. Do not give out a buyer link to students.
- [ ] **3C · Provider proof, separately approved.** Use isolated Stripe test mode, a test database and an owned inbox. Record redacted event/order IDs and delivery evidence with the exact build. Close the tab, repeat the callback, test decline, refund, recovery, cancellation and access scope. Test cards never go to live mode. After separate written authorization only: controlled real purchase, inbox, print on a fresh device and refund. Stop sales on any delivery failure.

### 4 · Pilot decisions, not forecasts

| Window | Proposed experiment, only after relevant approvals | Continue only if… |
|---|---|---|
| Days 1–30 | Three educators, at least one outside Beibei, try El Gato without a walkthrough. Note prep minutes, hesitation and next-week reuse. | Two run it in five minutes and use it again. Otherwise simplify before selling. |
| Days 31–60 | After 3C, ten independent sample users see one $9 Animales offer. Collect reasons for declining, support time and repeat teaching. | Three buy and two paying classrooms repeat next week. No buys: revisit value. No reuse: revise lessons. |
| Days 61–90 | Offer one follow-up theme to returning buyers. Observe an outside director, two teachers and one enrolled family on separate devices, including staff removal. | A second paid decision and repeat use precede expansion. Require independent invites, correct rights, renewal and revocation before selling a school plan. |

Review weekly adult counts: discovery → sample used → settled order → delivery → taught → week-two reuse → second purchase. Pair with one anonymous observation of transfer. No names, voices or child-level tracking. Compute net per order after refunds, processing, marketplace fees, support and delivery; account for production and acquisition separately. Current monthly $9, annual $79, lifetime $129, school $249/year and Sofía $24/month are not validated offers. Do not change prices or promote lifetime/AI during this test.

## The standard for every book

Use one **oral-language** goal and two observable targets. A 2–3-year-old may look, point or act; invite a word at 3–4 and a phrase or retelling at 4–5. These are options, not scores. Model, wait, expand a response and try later. Never require tracing or naming. Nightly generation makes a draft, not an edition.

| February curriculum connection | Book | Contrast or response | Specific check before sign-off |
|---|---|---|---|
| Week 3 · pets | El Gato | plays / sleeps | Keep both actions unmistakable; check with a different toy. |
| Week 3 · pets | El Perro | runs / tail | Point to the actual tail; avoid encouraging contact with unfamiliar dogs. |
| Week 3 extension | El Conejo | jumps / eats carrots | Different coat colors are examples, not a continuity claim. |
| Week 2 · farm | El Caballo | mane / grass | Show where a mane grows, not just the hair texture. |
| Week 2 · farm | La Vaca | spots / moo | Do not imply every cow has the same markings. |
| Week 2 · farm | El Pato | swims / quacks | **Hold page 4** (full proof p. 74). Replace “El pato come pan.” with a reviewed natural feeding example. Change both languages, photo, word card, page and word audio, and timings together. The home note is not a fix for the story. |
| Week 2 extension | La Oveja | wool / flock | Make the single-animal vs group contrast clear. |
| Week 4 · wild | El Oso | brown / walking | The modern p. 3 now shows a bear in moving water. Check whether it conveys strength. Review the stylized walking image on p. 4, and use real brown fabric for grayscale. |

Media record: `books/week-01-el-oso/images/page-03-fws.webp` is a WebP conversion of [Brown bear walking through the water, Big Game Alaska](https://www.fws.gov/sites/default/files/images/2005-07/4300.jpg), Steve Hillebrand/USFWS, 1 July 2005, marked public domain by USFWS. Original SHA-256 `6b6e63b0072f0a2190aaba322e384e8de222d4aea0ce438367ef82bfb34f0dc1`. Only the modern importer selects the replacement. Keep separate evidence for all other pictures and recordings.

Treat these as a menu, not eight required weeks squeezed into February. Reuse running vs jumping and grass with another animal next week. Map later packs to the 48-week curriculum by week, target, prior knowledge and review date. Maintain a **separate** cumulative decoding strand: taught sounds, permitted exceptions, explicit word splits and new readable text. `Nivel` based on sentence length is not that strand. Extend first to other free samples, then the picture and vocabulary queue, then the remaining packs. Distinguish the two *El Arcoíris* editions by slug.

**Definition of ready:** bilingual story and six grounded words; realistic, anatomically plausible images and no fallback symbols; aligned recorded narration, word audio and highlights; matched title/description/keywords; two captioned pictures; Spanish script with English help; five short daily moves, home cue, unseen example and a next-week check. Keep content fixes in durable importer inputs, not only `site/data/books.json`. A language educator and rights reviewer must sign off the exact final assets, including synthetic art/voice terms, fonts and promotional use. Reopen review after a change. A timer, a matching filename and a QR scan cannot certify meaning.

**Deferred:** only after rights, demand and classroom proof, try one marketplace listing. Amazon is a separate print product: resolve the 67-page color choice, square bleed mismatch and ~197 PPI sample; check the current trim template, 300 PPI, printer preview and physical proof. No mass generation, ad spend or AI rollout first.

## Local verification and release authority

**Repeat for each new book:** author a goal, two `[word, page]` pairs, five `[Spanish, English, teacher move]` rows, home cue and delayed check in `site/data/lessons.json`. Page 0 is the cover. Keep the 156-title exception list shrinking; never add new work to it. Follow the [local proof instructions](../../site/README.md#review-a-book-without-publishing). Give the educator the listening copy and the printed sheets. Review every page and word, not just the two targets. Require a separate rights check. Keep supporting records private and reference them by non-sensitive ID.

`node site/scripts/check-lessons.js --release` must pass on the exact proposed edition and destination. The edition fingerprint covers the book, lesson, media, shared print code, QR code, reader URL and free/preview status. Rebuild after any change; never copy an old approval forward. The production build check depends on `VERCEL_ENV=production`. Do not promote a preview instead, or treat a successful local build as authorization. The public repository, legacy pages and external publishing scripts are separate release paths.

Use a fresh checkout of `seanmichael67/Spanish-Books`, Node 20+ and Python 3. `npm run dev` serves the modern site; `npm start` serves legacy Express. `npm run build` replaces `site/dist`; isolate builds. Test without provider credentials. Run focused tests first, rebuild with `SITE_URL=https://spanish-books.vercel.app`, then `npm test` with Playwright and its Chromium available, `node --check server.js`, all `python3 tests/verify_*.py` scripts individually, and both `python3 tools/complete_book_metadata.py --check` and `python3 tools/hide_sophia_book_promo.py --check`. Reimport in the isolated checkout and compare both catalog files. Render and scan the PDFs, not just the HTML.

**Sean alone approves production.** No merge to `main` (Vercel + GitHub Pages), secrets, migrations, real charges/refunds, email, publishing, WordPress or school changes, external listings, spending or automated job changes by implication. `site/scripts/configure-commerce.js` is a production provisioner, not a test. Before a release present the reviewed revision, exact destinations, settings by name only, data impact, owner, smoke tests and rollback. Keep the previous deployment and URL map. If delivery, privacy or reading breaks, stop new sales, restore the last known safe build under the approved rollback procedure, preserve existing purchases and reconcile outstanding orders before reopening. No destructive rollback of buyer records.
