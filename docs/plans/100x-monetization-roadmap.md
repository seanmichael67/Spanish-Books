# Beibei Libros: 100x Monetization Roadmap & Launch Playbook

This document accompanies the Phase 1 freemium upgrade implemented on branch `feat/freemium-100x-monetization` in `/home/cryptonovado/Projects/Spanish-Books`.

---

## What Phase 1 Just Shipped (Ready to Monetize Now)

- **Optimized Recurring Pricing Ladder** (`site/site.config.json`, `api/_lib/catalog.js`):
  - **Free Starter Shelf**: 25 full interactive books across all 19 themes + a 2-page audio preview of every remaining book.
  - **Club Monthly (`club`)**: **$9/month** — all 157+ interactive books, word games, audio helpers, and all 19 printable packs.
  - **Club Annual (`club-anual`)**: **$79/year** (~$6.58/mo, 27% savings — featured best value).
  - **Lifetime Family Library (`biblioteca`)**: **$129 one-time** (eliminates the old $39 cannibalization of monthly/annual subscriptions).
  - **Single Theme Packs (`pack-*`)**: **$9 one-time** (unlocks both the interactive books and printable PDF sheets for that theme).
  - **School Licence (`escuela`)**: **$249/year** (recurring annual per-campus licence covering classrooms + enrolled family take-home copies).
- **Freemium Reader & In-Context Paywall** (`site/src/reader.js`, `site/build.js`):
  - Locked books play cover + first 2 story pages with full audio & word-by-word highlighting, then present an inline upgrade card that preserves `returnPath` through Stripe Checkout back to `/gracias/?next=/libros/...`.
- **Subscription & Promo Code Verification** (`api/verify.js`, `api/access.js`, `api/checkout.js`, `api/pack.js`, `api/restore.js`):
  - Supports 100%-off Stripe promotion codes (`payment_status: 'no_payment_required'`), annual/monthly subscriptions, and real-time session verification on `/api/verify` so cancelled memberships re-gate cleanly.
- **Reading Passport & Printable Certificate** (`/progreso/`):
  - Tracks books read, Spanish words practiced, daily streaks, 19 theme mastery badges, and generates a printable custom certificate (COPPA-safe, stored locally in `localStorage` only).
- **PWA Manifest & Updated Funnel** (`manifest.webmanifest`, `api/subscribe.js`, `api/_lib/print.js`, `site/scripts/make-marketing.js`):
  - Installable standalone web app shell, updated 3-email Resend drip, Pinterest CSV, TpT listings, and print-to-web loop.

---

## 1. Owner Launch Checklist (Go-Live in ~1 Hour)

1. **Rotate the exposed Google API key (Security P0):**
   - An older Google API key sat in git history (`IMPROVED-BOOK-CODE.html` prior to PR #6). Delete and re-create that key in Google Cloud Console before announcing publicly.
2. **Attach your standalone brand domain in Vercel:**
   - Register your chosen brand domain (e.g., `beibeilibros.com`) and attach it to the `spanish-books` Vercel project (`Settings -> Domains`).
3. **Set the 6 required Vercel Environment Variables** (never commit to git):
   - `SITE_URL`: `https://beibeilibros.com`
   - `ACCESS_TOKEN_SECRET`: 40+ char random string (do not rotate once live or old restore links expire)
   - `STRIPE_SECRET_KEY`: `sk_test_...` for one end-to-end test, then `sk_live_...`
   - `RESEND_API_KEY`: from Resend
   - `RESEND_AUDIENCE_ID`: your Resend Audience ID
   - `RESEND_FROM`: verified sender, e.g. `Beibei Libros <hola@beibeilibros.com>`
4. **Enable Stripe Customer Portal & Promo Codes:**
   - In Stripe Dashboard -> **Settings -> Billing -> Customer portal**, click **Save** once so `/api/portal` works for self-serve cancellations/card updates.
   - Create promo code **`BEIBEIFAMILY`** (e.g., 100% off first year or 50% off for enrolled Beibei Amigos families) to seed parent testimonials and reviews.
5. **Run one live verification purchase & cancel test:**
   - Buy a pack or Club Annual with a 100%-off or real test card, verify the welcome email, `/gracias/` "Continue reading" link, `/api/pack` PDF print view, and `/mis-compras/` portal cancellation.
6. **Generate PDFs & upload multi-channel listings:**
   - Run `node site/build.js && node site/scripts/make-marketing.js https://beibeilibros.com && node site/scripts/make-pdfs.js`.
   - Upload `site/marketing/pinterest-pins.csv` to Pinterest Bulk Create.
   - Upload the generated PDFs + covers (`site/marketing/tpt/*.jpg`) + copy (`site/marketing/tpt-listings.md`) to Teachers Pay Teachers.
7. **Finish the 7 waiting books (49 photos):**
   - `site/data/books-waiting.json` already has text, audio, and word timings for `silabas-f`, `silabas-j`, `silabas-v`, and 4 stories (`image-prompts.json` holds the photo prompts). Generating those 49 photos pushes the live catalog from 157 to **164 books**.
8. **Pause the runaway `preschool-books` nightly loop & redirect legacy WordPress pages:**
   - Stop the `preschool-books` auto-publisher that has been repeating ~12 titles (salvage its ~25-36 unique stories as raw material for Nivel 3).
   - Run `node site/scripts/make-redirects.js https://beibeilibros.com` and import `site/old-site-redirects.csv` into WordPress 301 redirects so existing `beibeiamigos.com/spanish-books/...` SEO traffic flows into your freemium funnel, keeping one school landing page linking to the new store.

---

## 2. Phase 2 Spec — Digital SaaS, Accounts & Automated Retention

### 2.1 Passwordless Parent Accounts & Cloud Sync (Supabase + Postgres)
Replace browser-only `localStorage` tokens & progress with cross-device cloud sync while keeping children account-free (COPPA-compliant):
- **Auth**: Magic-link email login for parents (`supabase.auth.signInWithOtp`), zero child accounts or PII.
- **Core Schema**:
  - `families (id, email, stripe_customer_id, created_at)`
  - `children (id, family_id, display_name, avatar_emoji, target_level, created_at)`
  - `entitlements (id, family_id, product_id, stripe_subscription_id, status, current_period_end)`
  - `reading_progress (id, child_id, book_slug, completed_at, read_count)`
  - `word_mastery (id, child_id, word_es, exposures, game_correct, mastered_at)`
- **Stripe Webhooks (`api/webhooks/stripe.js`)**:
  - Verify `stripe-signature` on `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed` to keep `entitlements` real-time without polling Stripe on every page view.

### 2.2 Weekly Parent Progress Digest & Retention Loop
- **Automated Sunday Cron / Vercel Schedule**:
  - Query `reading_progress` + `word_mastery` for the past 7 days per family and send a personalized Resend email:
    - *"This week Mateo read 4 books, practiced 18 Spanish words (oso, rojo, agua...), and kept a 3-day streak!"*
    - One-click link to next week's recommended theme + printable flashcard review sheet.

### 2.3 Interactive Phonics & Offline PWA Mode
- **Syllable Builder Mini-Game**: Drag-and-drop / tap syllable tiles (`ma + no -> mano`) at the end of every *Sílabas* book.
- **Service Worker (`site/src/sw.js`)**: Cache visited book HTML, `.webp` photos, and `.mp3` audio files for airplane/car-ride offline reading (major Club Annual conversion driver for traveling parents).

---

## 3. Phase 3 Spec — Unfair Moat, B2B Scale & Multi-Language

### 3.1 "Talk with Sofia" AI Book Companion (`$19–$29/mo` Tutor Tier)
Bridge `Tutti-Sophia` (`/home/cryptonovado/Projects/Tutti-Sophia`) directly into Beibei Libros:
- **Post-Book Button on Badge Screen**: *"🎤 Practice these 6 words with Sofia!"*
- **Scoped Session Context**: Pass `{ bookSlug, title, vocab: [...6 words], childLevel }` to Sofia's voice session + safety turn arbiter (`Tutti-Sophia-safety-turn-arbiter`).
- **Pedagogical Design**: 2-minute playful conversational prompts strictly anchored to the book just read (e.g., *"¿De qué color es el oso?"*), celebrating attempts and nudging gently in English + Spanish.
- **Monetization**: Launch **Club + Sofia AI** at **$24/month** or **$199/year** (3x ARPU over core membership).

### 3.2 B2B Preschool & Microschool Portal (`$299–$599/yr` per Campus)
Upgrade `/escuelas/` from a static checkout into a recurring B2B SaaS wedge:
- **School Admin Dashboard**: Upload school logo, set campus name, generate **classroom QR posters** (`"Scan to read this week's Spanish book at home — brought to you by [School Name]"`).
- **40-Week Curriculum Pacing**: Map each of the 40 school-year weeks (`beibei-curriculum/YEAR_AT_A_GLANCE.md`) to a curated Beibei Libros reader, classroom 5-day plan, and parent take-home sheet.
- **Local Enrollment Bridge**: On Beibei Amigos co-branded pages in Phoenix, include a subtle *"Want full Spanish & Mandarin immersion? Book a tour at Beibei Amigos"* link.

### 3.3 Amazon KDP & Personalized Print-on-Demand Box Sets
- **Photo Resolution Upgrade**: Upgrade the first 106 books from 1024px to 1600px+ Montessori photography and replace ~30 legacy watercolor books so 100% of the library meets commercial print DPI and the "real photos" promise.
- **KDP Pipeline**: Script `site/scripts/make-kdp.js` to export 8.5"x8.5" bleed-ready interiors + wraparound covers for 8-book theme anthologies ($12.99–$16.99 paperback) with QR codes inside linking to the free digital audio -> Club funnel.
- **Personalized Gift Box Sets**: Allow grandparents/parents to order *"[Child's Name]'s First Spanish Box Set"* ($39–$49) via Lulu / Prodigi / Printful API with custom dedication page.

### 3.4 Mandarin Track (`zh` + Pinyin)
Clone the exact `books.json` + `site/build.js` + `timings.json` architecture for **Mandarin** (`YEAR_AT_A_GLANCE.md` progression: `人 口 大 小 ...`):
- Separate adult read-aloud Mandarin audio (`zh-CN-XiaoxiaoNeural`), simplified characters, toggleable teacher/parent pinyin, and character-stroke tracing sheets.
- Cross-sell as a **Trilingual Bundle (Spanish + Mandarin)** for immersion schools and ambitious bilingual families.
