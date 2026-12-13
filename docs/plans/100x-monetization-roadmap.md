# Beibei Libros: 100x Monetization Roadmap & Launch Playbook

> Historical feature inventory, not proof of launch readiness. Follow the [master build plan](beibei-libros-master-build-plan.md) for the Animales pilot and approval gates.

This document accompanies the Phase 1–3 build shipped on branch `main` in `/home/cryptonovado/Projects/Spanish-Books` and deployed to Vercel (`spanish-books.vercel.app`).

---

## Everything Built & Ready

### 1. 164-Book Interactive Library (0 Waiting Books)
- Generated all 49 Montessori photos (`1264x848` WebP via Higgsfield) for the 7 waiting books (`silabas-f`, `silabas-j`, `silabas-v`, `cuento-vamos-a-la-playa`, `cuento-donde-esta-mi-zapato`, `cuento-el-cumpleanos-de-tomas`, `cuento-el-globo-rojo`).
- Rebuilt thumbnails, Pinterest pins, TpT square covers, and `site/data/books.json` (**164 live books** across 19 packs).

### 2. Upgraded Nightly Book Writer (`spanish_books_nightly.py`) + Promoter
- Upgraded `/home/cryptonovado/.hermes/scripts/spanish_books_nightly.py` (cron job `178883d92bd4`) so Luna:
  - Pulls from 36+ missing Spanish phonics & 48-week Montessori curriculum topics instead of repeating 12 titles.
  - Deduplicates against both `Spanish-Books` (`books.json`, `extra-books.json`) and non-fallback `preschool-books` drafts.
  - Enforces a strict quality gate (`validate_book_quality`: 7 unique pages, clean Mexican Spanish + English translations, 6 in-story vocab words, Montessori real-photo prompts with zero cartoons/watercolors, collectible badge).
  - Emits `beibei-libros-candidate.json` ready for one-command promotion into `Spanish-Books` via `node site/scripts/promote-nightly-book.js <candidate-folder>`.
- Publication remains held (`"publication": "held"`) until owner review.

### 3. Freemium Monetization Ladder (Phase 1)
- **Free Starter Shelf**: 25 full books across all 19 themes + 2-page audio preview on every remaining book.
- **Club Monthly (`club`)**: **$9/month** — all 164 interactive books, word games, audio helpers, and all 19 printable packs.
- **Club Annual (`club-anual`)**: **\$79/year** (~27% savings, featured tier).
- **Club + Sofia AI Tutor (`club-sofia`)**: **\$24/month** — everything in Club plus unlimited conversational Spanish practice with Maestra Sofía after every book.
- **Lifetime Family Library (`biblioteca`)**: **\$129 one-time**.
- **Single Theme Packs (`pack-*`)**: **\$9 one-time** (digital + printables).
- **School Licence (`escuela`)**: **\$249/year** recurring per-campus licence.
- Supports 100%-off promo codes (`no_payment_required`), `returnPath` preservation back to `/gracias/?next=/libros/...`, and real-time subscription revocation via `POST /api/verify`.

### 4. SaaS Accounts, Retention & Offline PWA (Phase 2)
- **Supabase Schema**: `supabase/migrations/20261205_beibei_libros_saas.sql` (`bl_families`, `bl_children`, `bl_entitlements`, `bl_reading_progress`, `bl_word_mastery`, `bl_schools`) + zero-dep `api/_lib/supabase.js`.
- **Magic-Link Auth & Sync**: `api/auth.js` + `api/sync.js` (syncs Reading Passport & purchases across devices when `SUPABASE_URL` / `RESEND_API_KEY` are set; works offline/locally in `localStorage` even without Supabase).
- **Stripe Webhooks & Sunday Digest**: `api/webhook.js` (HMAC-SHA256 signature verification) + `api/cron-digest.js` scheduled every Sunday at `16:00 UTC` in `vercel.json`.
- **Interactive Syllable Builder Mini-Game**: `🧩 Arma la palabra` on every *Sílabas* book's vocabulary page.
- **Offline PWA**: `manifest.webmanifest` + `site/src/sw.js` caching visited books, images, and audio for offline reading.

### 5. AI Tutor, B2B School Portal & Amazon KDP (Phase 3)
- **Talk with Sofia (`api/sofia.js`)**: Embedded on every book's badge screen with 2 free demo turns per book and seamless upgrade to `club-sofia` (`$24/mo`). Routes to `TUTTI_SOPHIA_URL` or `ANTHROPIC_API_KEY` when configured, with a reliable book-scoped fallback coach.
- **Co-Branded School QR Portal (`/escuelas/portal/`)**: Lets schools generate and print a custom take-home QR poster (`site/src/qr.js`) for any theme or book.
- **KDP Paperback Exporter (`site/scripts/make-kdp.js`)**: Exports `8.75" × 8.75"` bleed-ready paperback interiors into `site/marketing/kdp/`.
- **TpT & Pinterest Marketing Kit**: 19 printable pack PDFs (`site/marketing/pdfs/`), 41 pin/TpT covers, `site/marketing/tpt-listings.md`, `site/marketing/pinterest-pins.csv`, and `site/old-site-redirects.csv` (115 301 redirects).

---

## Remaining Owner Actions (Outside This Machine)

1. **Rotate the old Google API key** from git history (`IMPROVED-BOOK-CODE.html`) in Google Cloud Console.
2. **Add your live keys in Vercel (`spanish-books` → Settings → Environment Variables)** and redeploy:
   - `STRIPE_SECRET_KEY` (`sk_live_...` or `sk_test_...`) & `STRIPE_WEBHOOK_SECRET` (pointing Stripe webhook to `https://<your-domain>/api/webhook`)
   - `RESEND_API_KEY`, `RESEND_AUDIENCE_ID`, `RESEND_FROM`
   - Optional Phase 2/3 enhancements: `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (after applying `supabase/migrations/20261205_beibei_libros_saas.sql`), `TUTTI_SOPHIA_URL` / `ANTHROPIC_API_KEY`
   - `SITE_URL` once your custom domain (e.g. `https://beibeilibros.com`) is attached.
3. **Stripe Dashboard setup**:
   - Click **Save** once in **Settings → Billing → Customer portal** so members can self-cancel via `/api/portal`.
   - Create promo code **`BEIBEIFAMILY`** for current Beibei Amigos preschool parents.
4. **Upload & Go-Live**:
   - Upload `site/marketing/pdfs/*.pdf` + `site/marketing/tpt/*.jpg` using `site/marketing/tpt-listings.md` to **Teachers Pay Teachers**.
   - Upload `site/marketing/pinterest-pins.csv` to **Pinterest Bulk Create**.
   - Import `site/old-site-redirects.csv` into WordPress 301 redirects once your custom domain is live.
