# Launch checklist: what is still missing

> Historical checklist. Use the [Beibei Libros master build plan](../docs/plans/beibei-libros-master-build-plan.md) for current priorities, counts and release gates. The steps below are not authorization to publish.

Written after building the new site. Items are in the order I would do them.
"You" means a job only a person can do; the rest can be done in code.

## 1. Before the site can take money (you)

- [ ] **Replace the Google API key.** A key sat in `IMPROVED-BOOK-CODE.html` in this public
      repository since March. It is now removed from the file, but it is still in the
      history, so it must be deleted and re-created in the Google Cloud console.
- [ ] **Choose the address.** A subdomain such as `libros.beibeiamigos.com` is the fastest;
      a new brand domain is better if you want to sell to other schools later.
- [ ] **Create the Vercel project** and add the environment variables (see `site/README.md`).
- [ ] **Stripe account:** finish business verification, set the public business name and
      support email, and switch on Stripe Tax if your accountant says you must collect
      sales tax on digital goods.
- [ ] **Resend account:** verify your sending domain and create one Audience for the book club.
- [ ] **Have the Privacy and Terms pages reviewed.** They are honest plain-language drafts, not legal advice.
- [ ] **Decide the prices** in `site/site.config.json` (now $7 per pack, $39 for everything, $6 a month for the club, $149 for a school).

## 2. Book quality (the product itself)

Done since the first version: audio for every page and word of every book, the six missing
pictures, photo pictures for all 30 unfinished books, a 13-book syllable series (vowels, M, P,
S, L, T, N, D, B, C, G, R, H) and 8 story books for Nivel 3. 157 books and 19 packs are live.

- [ ] **Pictures for 7 written books.** Syllables F, J and V, and four stories (El globo rojo,
      El cumpleaños de Tomás, ¿Dónde está mi zapato?, Vamos a la playa) have text, audio and word
      timings, and appear as soon as their 49 pictures exist (about 25 Higgsfield credits; the
      descriptions are in `site/data/image-prompts.json`).
- [ ] **Still to write:** syllables Ñ and Z and the harder pairs (que/qui, gue/gui, ce/ci, ge/gi, ll, ch).
- [ ] **Native-speaker review of every book.** I corrected the mistakes I found
      (see `site/data/text-fixes.json`), but a teacher should read each book once before it is sold.
- [ ] **Pick one art style.** The 30 newest books and most older ones are photos. About 30 older
      books (body, nature, numbers) are watercolour illustrations. Either is fine within a pack,
      but the brand promise says "real photos". New pictures cost about half a Higgsfield credit each.
- [ ] **Print quality of older books.** New pictures are 1600 pixels wide (good for printing).
      The first 106 books are 1024 pixels: fine at home, soft for a print shop or Amazon KDP.
- [ ] **Listen to the word highlighting on a few old books.** Words now light up as they are
      spoken. The timings were measured by asking the voice service to speak each page again, so on
      the first 106 books (recorded months ago) a word may light up a fraction early or late.
- [ ] **Redirect the old pages.** Run `node site/scripts/make-redirects.js https://your-new-address`
      and load `site/old-site-redirects.csv` into a WordPress redirect plugin, so each old book
      page forwards (301) to its new page and Google ranking carries over.
- [ ] **Keep one page on the school site** ("Free Spanish Books") that links to the new site.
- [ ] **Turn off the old hosts** (Render and GitHub Pages) once redirects work.
- [ ] **Stop the nightly agent in `preschool-books`.** It has republished the same 12 titles
      about 9 times each. Keep its 36 unique stories as raw material for Nivel 3.
- [ ] **Submit the sitemap** in Google Search Console after `SITE_URL` is set.

## 4. Making it profitable

The marketing kit is ready in `site/marketing/` (see its README): Pinterest pins and a bulk-upload
sheet, Teachers Pay Teachers covers and listings, PDFs of every pack, and four weekly emails.

- [ ] **Pinterest:** create the board and bulk-upload `site/marketing/pinterest-pins.csv` once the site is live.
- [ ] **Teachers Pay Teachers:** open a seller account, run `node site/scripts/make-pdfs.js`, and list
      each pack using `site/marketing/tpt-listings.md`.
- [ ] **Weekly emails:** send `site/marketing/emails/week-1.html` to week-4 as Resend Broadcasts, one a week.

- [ ] **Check the follow-up emails.** Sign-up sends a welcome email, then schedules two more
      (reading routine after 1 day, pack offer after 3 days) through Resend's scheduled sending.
      This was tested against a stand-in, so sign up once yourself and confirm all three arrive.
- [ ] **Launch to school families first.** Give current Beibei Amigos families a discount code
      (checkout already accepts Stripe promotion codes) and ask for honest reviews.
- [ ] **Reviews on the packs page.** There are none yet, so the page has no social proof.
- [ ] **Check the school licence wording.** The `/escuelas/` page says the licence covers one school
      site, allows copies to go home with enrolled families, does not expire, and that you can send
      an invoice or accept a purchase order. I wrote those terms; change anything you do not want to promise.
- [ ] **Sell the school licence.** It exists on the packs page ($149). Email it to preschool
      directors and Spanish-immersion schools you know.
- [ ] **Turn on the membership.** The Club de Lectura ($6 a month, every pack while a member) is
      built. In Stripe, open Settings → Billing → Customer portal and save it once, so members
      can cancel from "My purchases". Then do one test sign-up and one test cancel.
- [ ] **Mandarin track.** The same site can host a second language once Spanish is earning.

## 5. Known limits of this first version

- Purchases are remembered in the browser and by an emailed link, not by an account with a password.
- A buyer could share their link. This is normal for low-priced printables; the buyer's email is printed on each pack.
- The older reader accepted refunded links. The current [test order service](../docs/plans/libros-orders.md) checks each purchase. Live cutover remains on hold.
- A club member's link is checked with Stripe each time a pack is opened, so it stops working when they cancel.
- The Stripe and Resend connections were tested against stand-ins, not the real services.
  Do one real test purchase (see `site/README.md`) before announcing.
