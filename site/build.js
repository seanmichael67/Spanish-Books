#!/usr/bin/env node
/*
 * Builds the whole website into site/dist.
 *
 *   node site/build.js
 *
 * It reads the books (site/data/books.json), makes one fast, plain web page
 * per book, plus the home page, library, shop, passport and help pages, and
 * copies the pictures and audio next to them. Vercel runs this automatically.
 */
const fs = require('fs');
const path = require('path');
const {
  books,
  themes,
  config,
  packs,
  library,
  school,
  club,
  clubAnnual,
  clubSofia,
  sofiaEnabled,
  LIBRARY_ID,
  SCHOOL_ID,
  CLUB_ID,
  CLUB_ANNUAL_ID,
  CLUB_SOFIA_ID,
  FREE_BOOK_SLUGS,
  isFreeBook,
  getTheme,
  booksByTheme,
} = require('../api/_lib/catalog');
const { esc, norm, vocabImages, highlight, syllableWord } = require('../api/_lib/text');
const { attribution } = require('../api/_lib/photo-credits');
const { renderPrintable } = require('../api/_lib/print');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(__dirname, 'dist');
const SITE_URL = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/+$/, '');
const YEAR = new Date().getFullYear();
const money = (cents) => '$' + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const freeCount = FREE_BOOK_SLUGS.length;
const sitemap = [];

/* ---------- helpers ---------- */
function write(file, html) {
  const full = path.join(DIST, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, html);
}

function copyMedia() {
  let files = 0;
  for (const book of books) {
    const from = path.join(ROOT, 'books', book.folder);
    const to = path.join(DIST, 'media', book.slug);
    fs.mkdirSync(to, { recursive: true });
    const wanted = new Set([book.thumbnail || 'thumb.webp']);
    book.pages.forEach((p) => { if (p.image) wanted.add(p.image); if (p.audio) wanted.add(p.audio); });
    book.vocab.forEach((w) => { if (w.audio) wanted.add(w.audio); });
    for (const name of wanted) {
      const src = path.join(from, name.endsWith('.mp3') ? 'audio' : 'images', name);
      if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(to, name)); files++; }
    }
  }
  return files;
}

// Analytics are opt-in and excluded from the reader, passport and access pages.

const LEVELS = { 1: 'Nivel 1 · First words', 2: 'Nivel 2 · Short sentences', 3: 'Nivel 3 · Longer sentences' };
const media = (book, file) => `/media/${book.slug}/${file}`;
const hasThumb = (book) => fs.existsSync(path.join(ROOT, 'books', book.folder, 'images', book.thumbnail || 'thumb.webp'));

function bookCard(book) {
  const theme = getTheme(book.theme);
  const free = isFreeBook(book);
  const pack = packs.find((p) => p.theme === book.theme);
  const cover = hasThumb(book)
    ? `<img src="${media(book, book.thumbnail || 'thumb.webp')}" alt="" width="480" height="360" loading="lazy" decoding="async">`
    : esc(book.emoji);
  const words = norm([book.title, book.titleEn, ...book.vocab.map((w) => `${w.es} ${w.en}`)].join(' '));
  return `<a class="book" href="/libros/${book.slug}/" data-theme="${book.theme}" data-level="${book.level}" data-free="${free ? '1' : '0'}" data-pack="${pack ? pack.id : ''}" data-words="${esc(words)}" style="--c:${theme.color}">
    <div class="cov">${cover}</div>
    <div class="meta"><b>${esc(book.title)}</b><small>${esc(book.titleEn)}</small>
      <div class="tags"><span class="lvl">Nivel ${book.level}</span>${free ? '<span class="tag free">Free</span>' : '<span class="tag club" data-lock-tag>Club</span>'}</div>
    </div></a>`;
}

function signup(heading, text) {
  return `<div class="signup" id="club-signup">
    <div><h2>${heading}</h2><p>${text}</p></div>
    <form data-signup novalidate>
      <label class="sr" for="su-name">Your first name</label>
      <input id="su-name" type="text" name="name" placeholder="Your first name (optional)" autocomplete="given-name">
      <label class="sr" for="su-email">Your email</label>
      <input id="su-email" type="email" name="email" placeholder="Your email" autocomplete="email" required>
      <input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn" type="submit">Send me the free book</button>
      <div class="msg" role="status" aria-live="polite"></div>
      <p class="note">For parents and teachers. One short email a week. Unsubscribe any time. <a href="/privacidad/" style="color:inherit">Privacy</a></p>
    </form></div>`;
}

function layout({ title, description, urlPath, body, head = '', scripts = '', active = '', noindex = false }) {
  const canonical = SITE_URL ? `<link rel="canonical" href="${SITE_URL}${urlPath}">` : '';
  if (!noindex) sitemap.push(urlPath);
  const nav = [
    ['/libros/', 'Books'],
    ['/packs/', 'Club & Packs'],
    ['/progreso/', 'My Progress'],
    ['/padres/', 'For Parents'],
    ['/escuelas/', 'For Schools'],
    ['/mis-compras/', 'My Purchases'],
  ].map(([href, label]) => `<a href="${href}"${active === href ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const analytics = config.analyticsId && !noindex && !urlPath.startsWith('/libros/') && urlPath !== '/progreso/';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : ''}
${canonical}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
${SITE_URL ? `<meta property="og:url" content="${SITE_URL}${urlPath}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#1f2a44">
<link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>📖</text></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Andika:wght@400;700&family=Fredoka:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/styles.css">
${head}
<meta name="referrer" content="no-referrer">
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="/"><i>📖</i>${esc(config.name)}</a>
  <button class="menu-btn" aria-label="Menu" aria-expanded="false">☰</button>
  <nav class="nav" aria-label="Main">${nav}</nav>
</div></header>
<main>
${body}
</main>
<footer class="site"><div class="wrap">
  <div class="cols">
    <div><h3>📖 ${esc(config.name)}</h3><p>${esc(config.tagline)}. Created by <a href="${config.schoolUrl}">${esc(config.school)}</a>, a trilingual Montessori-inspired preschool in Phoenix, Arizona.</p></div>
    <div><h3>Read</h3><ul><li><a href="/libros/?gratis=1">Free starter books</a></li><li><a href="/libros/">All ${books.length} books</a></li><li><a href="/packs/">Club de Lectura &amp; packs</a></li><li><a href="/progreso/">Reading passport</a></li><li><a href="/muestra/">Free printable book</a></li></ul></div>
    <div><h3>Help</h3><ul><li><a href="/padres/">How to read together</a></li><li><a href="/escuelas/">For schools</a></li><li><a href="/mis-compras/">My purchases</a></li><li><a href="mailto:${config.contactEmail}">${config.contactEmail}</a></li><li><a href="/privacidad/">Privacy</a> · <a href="/terminos/">Terms</a></li></ul></div>
  </div>
  <div class="fine">© ${YEAR} ${esc(config.school)}. Made with cariño for bilingual families.</div>
</div></footer>
${analytics ? `<div class="consent" data-analytics="${esc(config.analyticsId)}" data-consent hidden role="region" aria-label="Cookies">
  <p>May we use Google Analytics to count visits to public pages? No ads. <a href="/privacidad/">Privacy</a></p>
  <div><button class="btn small" type="button" data-consent-yes>OK</button><button class="btn small alt" type="button" data-consent-no>No thanks</button></div>
</div>` : ''}
<script src="/assets/site.js" defer></script>
${scripts}
</body>
</html>`;
}

/* ---------- Home ---------- */
function home() {
  const pick = (slug) => books.find((b) => b.slug === slug) || books[0];
  const fan = ['la-mariposa', 'el-pulpo', config.freeSampleBook].map(pick);
  const featured = themes.map((t) => booksByTheme(t.id)[0]).filter(Boolean).slice(0, 10);
  const faq = [
    ['Do I need to speak Spanish?', 'No. Every page has a recording by a native-sounding Spanish voice and a small English translation. You and your child can learn the words together.'],
    ['What ages are the books for?', 'Ages 2 to 6. Sílabas and Nivel 1 books use two or three word sentences for toddlers. Nivel 3 books use longer sentences for children who are starting to read.'],
    ['Which books are free?', `${freeCount} full books (including at least one from every theme) are free to read anytime with audio, plus a two-page preview of every other book. Club de Lectura (${money(club.priceCents)}/month or ${money(clubAnnual.priceCents)}/year) unlocks all ${books.length} interactive books, word games, and all ${packs.length} printable packs.`],
    ['What is in a printable pack?', 'A whole theme of books (eight or more), ready to print at home: one big sentence per page, a picture vocabulary page, cut-out flashcards, and a trace-and-write page for each book, plus a parent guide, a five-day plan, and a reading certificate.'],
    ['Can teachers use them in class?', 'Yes. Single packs and Club de Lectura cover one family or one classroom. Schools that want a licence for every classroom and enrolled family can get an annual School Licence.'],
  ];
  const body = `
<section class="hero"><div class="wrap">
  <div>
    <span class="kicker">🇲🇽 ${books.length} read-along books · ${freeCount} free today · ages 2–6</span>
    <h1>Your child's first books in Spanish.</h1>
    <p class="lead">Picture books, short sentences and a warm Spanish voice that reads along. Made by Montessori preschool teachers so any family can read in Spanish, even if you are learning too.</p>
    <div class="cta"><a class="btn" href="/libros/?gratis=1">Start reading free</a><a class="btn alt" href="/muestra/el-gato/">Try the free El Gato lesson</a></div>
    <ul class="ticks"><li>${freeCount} free books with audio</li><li>Word-by-word highlighting</li><li>Printable flashcards &amp; tracing</li></ul>
  </div>
  <div class="fan">${fan.map((b) => `<a href="/libros/${b.slug}/"><img src="${media(b, b.thumbnail || 'thumb.webp')}" alt="Cover of ${esc(b.title)}" width="480" height="360"><span>${esc(b.title)}</span></a>`).join('')}</div>
</div></section>

<section class="block tint"><div class="wrap center">
  <h2>Reading that actually teaches</h2>
  <p class="sub">Each book follows the same gentle pattern, so children know what to expect and can focus on the new words.</p>
  <div class="steps" style="text-align:left">
    <div class="step"><span class="n">👀</span><h3>See it</h3><p>One clear picture and one short sentence per page. Nothing else competes for attention.</p></div>
    <div class="step"><span class="n">👂</span><h3>Hear it</h3><p>Tap Escuchar to hear the page in Spanish. Tap any word to hear it on its own, or slow it down.</p></div>
    <div class="step"><span class="n">🗣️</span><h3>Say it</h3><p>Six key words come back at the end in a picture game, so your child says and finds them.</p></div>
    <div class="step"><span class="n">✏️</span><h3>Keep it</h3><p>Print the book, cut out the flashcards and trace the words. Track badges in your Reading Passport.</p></div>
  </div>
</div></section>

<section class="block"><div class="wrap">
  <h2>A path from first sounds to first sentences</h2>
  <p class="sub">Start where your child is. Every step starts with free books with audio, and children move up when a step feels easy.</p>
  <div class="path">
    ${[
      booksByTheme('silabas').length ? ['/temas/silabas/', '🔤', 'Sílabas', 'Syllables', 'Vowels, then ma-me-mi-mo-mu. How reading starts in Spanish.', booksByTheme('silabas').length] : null,
      ['/libros/?nivel=1', '🌱', 'Nivel 1', 'First words', 'Two and three word sentences. Ages 2–3.', books.filter((b) => b.level === 1 && b.theme !== 'silabas').length],
      ['/libros/?nivel=2', '🌿', 'Nivel 2', 'Short sentences', 'Four words, with colours, sizes and actions. Ages 3–5.', books.filter((b) => b.level === 2).length],
      ['/libros/?nivel=3', '🌳', 'Nivel 3', 'Longer sentences', 'Five words and more, with places and people. Ages 4–6.', books.filter((b) => b.level === 3).length],
    ].filter(Boolean).map(([href, em, es, en, text, n], i) => `<a href="${href}"><span class="n">${i + 1}</span><span class="em">${em}</span><b lang="es">${es}</b><i>${en}</i><p>${text}</p><small>${n} books</small></a>`).join('')}
  </div>
</div></section>

<section class="block tint"><div class="wrap">
  <h2>Start with one of these free books</h2>
  <p class="sub">A full free read-along book from each theme, with audio and word games.</p>
  <div class="books">${featured.map(bookCard).join('')}</div>
  <p style="margin-top:26px"><a class="btn alt" href="/libros/">Browse all ${books.length} books</a></p>
</div></section>

<section class="block"><div class="wrap">
  <h2>Unlock all ${books.length} books &amp; printable packs</h2>
  <p class="sub">Join Club de Lectura from ${money(club.priceCents)}/month (${money(clubAnnual.priceCents)}/year) for every interactive book and printable pack, buy the Lifetime Library for ${money(config.libraryPriceCents)}, or grab any single theme pack for ${money(config.packPriceCents)}.</p>
  <div class="packs">${packs.slice(0, 3).map(packCard).join('')}</div>
  <p style="margin-top:26px"><a class="btn" href="/packs/">See membership &amp; all ${packs.length} packs</a></p>
</div></section>

<section class="block tint"><div class="wrap">
  ${signup('Get a free printable book', `Join the Beibei book club and we will send you <b>${esc(pick(config.freeSampleBook).title)}</b> to print today, plus a new book and a simple Spanish tip each week.`)}
</div></section>

<section class="block"><div class="narrow">
  <h2 class="center">Questions parents ask</h2>
  <div style="margin-top:22px">${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
</div></section>`;

  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: config.name, description: config.tagline, ...(SITE_URL ? { url: SITE_URL } : {}) },
      { '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    ],
  };
  write('index.html', layout({
    title: `${config.name}: Spanish read-along books for kids ages 2–6`,
    description: `${books.length} Spanish read-along books for toddlers and preschoolers (${freeCount} free today) with pictures, read-aloud audio and vocabulary games. Club membership and printable packs for parents and teachers.`,
    urlPath: '/',
    body,
    head: `<script type="application/ld+json">${JSON.stringify(ld)}</script>${pinMeta('library')}`,
  }));
}

/* ---------- Library ---------- */
function libraryPage() {
  const body = `
<div class="wrap page-head">
  <h1>Spanish books for little readers</h1>
  <p class="sub">${freeCount} free to read right now · ${books.length} total books with <a href="/packs/">Club de Lectura</a>. Showing <b data-count>${books.length}</b> books.</p>
  <p class="progress" data-progress hidden></p>
  <label class="sr" for="book-search">Search books</label>
  <input class="field search" id="book-search" type="search" data-search placeholder="Search a book or a Spanish word, like oso or rojo" autocomplete="off">
  <div class="filters" role="group" aria-label="Filter books">
    <button data-filter="access" value="all" aria-pressed="true">📖 All ${books.length} books</button>
    <button data-filter="access" value="free" aria-pressed="false">✨ Free to read (${freeCount})</button>
    <span class="sep"></span>
    <button data-filter="theme" value="all" aria-pressed="true">📚 All themes</button>
    ${themes.filter((t) => booksByTheme(t.id).length).map((t) => `<button data-filter="theme" value="${t.id}" aria-pressed="false">${t.emoji} ${esc(t.en)}</button>`).join('')}
    <span class="sep"></span>
    <button data-filter="level" value="all" aria-pressed="true">All levels</button>
    ${[1, 2, 3].map((n) => `<button data-filter="level" value="${n}" aria-pressed="false">${LEVELS[n]}</button>`).join('')}
  </div>
</div>
<div class="wrap" data-library>
  <div class="books">${books.map(bookCard).join('')}</div>
  <p class="empty-note">No books match yet. Try another theme, level, or search word.</p>
</div>
<section class="block"><div class="wrap">${signup('A new book every week', 'Join the book club for a free printable book today and a short email each week with a new book to read together.')}</div></section>`;
  write('libros/index.html', layout({
    title: `Spanish books for kids (${freeCount} free · ${books.length} total) · ${config.name}`,
    description: `Browse ${books.length} Spanish read-along books for ages 2–6 by theme and reading level: animals, food, family, colors, numbers and more.`,
    urlPath: '/libros/',
    body,
    active: '/libros/',
  }));
}

/* ---------- One book ---------- */
function bookPage(book) {
  const theme = getTheme(book.theme);
  const siblings = booksByTheme(book.theme);
  const nextBook = siblings[(siblings.indexOf(book) + 1) % siblings.length];
  const pack = packs.find((p) => p.theme === book.theme);
  const sampleUrl = book.slug === 'el-oso' ? '/muestra/el-oso/'
    : book.slug === config.freeSampleBook || book.slug === config.freeSyllableSample ? '/muestra/' : '';
  const isFree = isFreeBook(book);
  const previewPages = config.freePreviewPages || 2;

  const kw = (word, v) => `<button type="button" class="kw" data-word="${esc(v.es)}"${v.audio ? ` data-word-audio="${media(book, v.audio)}"` : ''}>${word}</button>`;

  const story = book.pages.map((p, i) => {
    const art = p.image
      ? `<img class="bg" src="${media(book, p.image)}" alt="" aria-hidden="true" ${i ? 'loading="lazy"' : ''}><img class="fg" src="${media(book, p.image)}" alt="${esc(p.en)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>`
      : `<span class="ph" aria-hidden="true">${esc(book.emoji)}</span>`;
    const text = p.syllable
      ? `<span class="syl">${esc(p.syllable)}</span>${(() => { const v = book.vocab.find((w) => w.es === p.es); return v ? kw(syllableWord(p), v) : syllableWord(p); })()}`
      : i === 0 ? esc(p.es) : highlight(p.es, book.vocab, kw);
    const timing = p.timing ? ` data-t="${p.timing.map((w) => w.join('-')).join(',')}"` : '';
    return `<section class="pg${i === 0 ? ' on' : ''}" data-say="${esc(p.say || p.es)}"${p.audio ? ` data-audio="${media(book, p.audio)}"` : ''}${timing}>
      <figure class="frame">${art}</figure>
      <div class="txt"><p class="es" lang="es">${text}</p><p class="en">${esc(p.en)}</p></div></section>`;
  }).join('\n');

  const sylBtn = book.theme === 'silabas' ? `<button type="button" class="btn small" data-syl-game>🧩 Arma la palabra</button>` : '';
  const vocab = `<section class="pg vocab"><h2 lang="es">Mis palabras</h2><p data-vocab-help>My words. Tap a card to hear it, then say it together.</p>
    <div class="game-bar"><button type="button" class="btn small sun" data-game>🎮 Jugar: ¿Dónde está…?</button>${sylBtn}<span class="ask" data-ask lang="es" aria-live="polite"></span><span class="stars" data-stars aria-hidden="true"></span></div>
    ${book.theme === 'silabas' ? '<div class="syl-stage" data-syl-stage hidden></div>' : ''}
    <div class="vgrid">${book.vocab.map((w) => {
      const img = vocabImages(book)[w.es];
      const model = book.pages.find((p) => p.syllable && p.es === w.es);
      // Use the authored length, preserving the actual spelling in lápiz, búho and fútbol.
      const prefix = model && norm(w.es).startsWith(norm(model.syllable)) ? w.es.slice(0, model.syllable.length) : '';
      return `<button type="button" class="vcard" data-word="${esc(w.es)}"${prefix ? ` data-prefix="${esc(prefix)}"` : ''}${w.audio ? ` data-word-audio="${media(book, w.audio)}"` : ''}>
        <span class="vp">${img ? `<img src="${media(book, img)}" alt="" loading="lazy">` : esc(w.emoji || '⭐')}</span>
        <span class="w" lang="es">${esc(w.es)}</span><span class="t">${esc(w.en)}</span></button>`;
    }).join('')}</div></section>`;

  const printLink = sampleUrl
    ? `<a href="${sampleUrl}"><b>🖨 Print this book free</b><span>With flashcards and tracing page.</span></a>`
    : pack ? `<a href="/packs/#${pack.id}"><b>🖨 Print this book</b><span>In the ${esc(theme.en)} pack: ${siblings.length} books, flashcards and tracing.</span></a>` : '';
  const badge = `<section class="pg badge"><div class="medal">${esc(book.badge.emoji)}</div>
    <h2 lang="es">¡Lo lograste!</h2><p>You did it! You earned the <b lang="es">${esc(book.badge.es)}</b> badge (${esc(book.badge.en)}).</p>
    <p class="progress" data-read-count></p>
    ${sofiaEnabled ? `<div class="sofia-box" data-sofia>
      <div class="sofia-head"><b>🎤 Practice these 6 words with Maestra Sofía</b><span>2 free turns per book</span></div>
      <div class="sofia-log" data-sofia-log aria-live="polite"><p class="s-msg bot">¡Hola! Soy Sofía. Tap a Spanish word below or say it out loud to practice «${esc(book.title)}».</p></div>
      <div class="sofia-chips">${book.vocab.map((w) => `<button type="button" class="sofia-chip" data-sofia-say="${esc(w.es)}">${esc(w.es)}</button>`).join('')}</div>
      <form class="sofia-form" data-sofia-form>
        <label class="sr" for="sf-${book.slug}">Reply to Sofia</label>
        <input id="sf-${book.slug}" class="field" type="text" name="message" placeholder="Type a Spanish word or sentence…" autocomplete="off">
        <button type="button" class="btn small alt" data-sofia-mic hidden aria-label="Speak">🎙️</button>
        <button type="submit" class="btn small">Send</button>
      </form>
      <div class="sofia-upgrade" data-sofia-upgrade hidden>
        <p>Keep practicing every book with Sofia AI voice coaching!</p>
        <button type="button" class="btn small sun" data-buy="${CLUB_SOFIA_ID}">Unlock Club + Sofia AI · ${money(clubSofia.priceCents)}/mo</button>
      </div>
    </div>` : ''}
    <div class="next">
      <a href="/libros/${nextBook.slug}/"><b>📖 Next: ${esc(nextBook.title)}</b><span>${esc(nextBook.titleEn)} · ${esc(theme.en)}</span></a>
      <a href="/progreso/"><b>🏅 My reading passport</b><span>See your badges, word count &amp; printable certificate.</span></a>
      ${printLink}
      <a href="/temas/${book.theme}/"><b>${theme.emoji} More ${esc(theme.en)}</b><span>All ${siblings.length} books in this theme.</span></a>
    </div></section>`;

  const paywall = isFree ? '' : `<div class="paywall" data-paywall hidden role="dialog" aria-label="Unlock this book">
    <div class="pw-card">
      <span class="pw-eyebrow">📖 Preview complete · Unlock all ${books.length} books</span>
      <h2>Keep reading «${esc(book.title)}»</h2>
      <p>Join <b>Club de Lectura</b> for unlimited interactive Spanish books, word games, audio helpers, and all ${packs.length} printable packs.</p>
      <div class="pw-actions">
        <button type="button" class="btn" data-buy="${CLUB_ANNUAL_ID}">Join Club Annual · ${money(clubAnnual.priceCents)}/yr <small>Save 27%</small></button>
        <button type="button" class="btn sun" data-buy="${CLUB_ID}">Monthly · ${money(club.priceCents)}/mo</button>
      </div>
      ${pack ? `<p class="pw-single">Or unlock just the ${esc(theme.en)} pack (${siblings.length} books + printables) for <button type="button" class="link-btn" data-buy="${pack.id}">${money(pack.priceCents)} once</button>.</p>` : ''}
      <p class="pw-links"><a href="/mis-compras/">Already a member? Restore access</a> · <a href="/libros/?gratis=1">Browse ${freeCount} free books</a></p>
    </div>
  </div>`;

  const body = `
<div class="wrap">
  <p class="crumbs"><a href="/libros/">Books</a> › <a href="/temas/${book.theme}/">${esc(theme.en)}</a> › ${esc(book.title)}</p>
  <article class="reader" data-book="${book.slug}" data-theme="${book.theme}" data-pack="${pack ? pack.id : ''}" data-free="${isFree ? '1' : '0'}" data-preview-pages="${previewPages}" style="--c:${theme.color}">
    <div class="reader-head"><h1><span lang="es">${esc(book.title)}</span></h1><span class="lvl">${LEVELS[book.level]}</span>
      ${isFree ? '<span class="tag free">Free</span>' : '<span class="tag club" data-lock-tag>Preview</span>'}
      <button type="button" class="btn small sun big-btn" data-full>📖 Leer en grande <span>· Full screen</span></button>
      <button type="button" class="close-btn" data-close aria-label="Close full screen" hidden>✕</button></div>
    <div class="stage">${story}\n${vocab}\n${badge}<div class="turn-note" data-turn-note hidden>🎤 ¡Tu turno! <span>Your turn</span></div>${paywall}</div>
    <div class="controls">
      <button class="round" data-prev aria-label="Previous page">←</button>
      <button class="round listen" data-listen>🔊 Escuchar</button>
      <button class="round helper" data-slow aria-pressed="false" aria-label="Slower voice" title="Despacio · Slower voice">🐢</button>
      <button class="round helper" data-turn aria-pressed="false" aria-label="My turn: pause so I can repeat" title="Mi turno · Pause so I can repeat">🎤</button>
      <div class="dots" aria-hidden="true"></div>
      <button class="round" data-next aria-label="Next page">→</button>
    </div>
    <div class="toggles">
      <label><input type="checkbox" data-auto checked> Read each page aloud when I turn it</label>
      <label><input type="checkbox" data-english checked> Show English</label>
    </div>
  </article>

  <div class="under">
    <div class="box"><h2>Read it together</h2>
      <ol>
        <li><b>Look first.</b> Before reading, ask <span lang="es">«¿Qué ves?»</span> <i>(What do you see?)</i></li>
        <li><b>Listen and point.</b> Tap Escuchar and point to each word as it is read.</li>
        <li><b>Use the helpers.</b> 🐢 slows the voice down. 🎤 pauses after each sentence so your child can repeat it. Tap any word to hear it alone.</li>
        <li><b>Find the coloured words.</b> Can your child say <span lang="es">«${esc(book.vocab[0].es)}»</span> and <span lang="es">«${esc(book.vocab[1].es)}»</span>?</li>
        <li><b>Read it again tomorrow.</b> Repetition is how young children learn to read.</li>
      </ol>
    </div>
    <div class="box"><h2>Words in this book</h2>
      <ul>${book.vocab.map((w) => `<li><b lang="es">${esc(w.es)}</b> <i>· ${esc(w.en)}</i></li>`).join('')}</ul>
      ${book.pages.some(p => attribution(book, p.image)) ? `<details><summary>Photo credits</summary>${book.pages.map(p => attribution(book, p.image)).join('')}</details>` : ''}
      <p style="margin:14px 0 0"><a class="btn small sun" href="${sampleUrl || (pack ? `/packs/#${pack.id}` : '/packs/')}">🖨 ${sampleUrl ? 'Print this book free' : 'Get the printable'}</a></p>
    </div>
  </div>
</div>`;

  const ld = {
    '@context': 'https://schema.org', '@type': 'Book', name: book.title, alternateName: book.titleEn, inLanguage: 'es',
    bookFormat: 'https://schema.org/EBook', isAccessibleForFree: isFree, typicalAgeRange: '2-6', genre: `Children's Spanish reader: ${theme.en}`,
    abstract: book.pages.slice(1).map((p) => p.es).join(' '),
    publisher: { '@type': 'Organization', name: config.school, url: config.schoolUrl },
    ...(SITE_URL ? { url: `${SITE_URL}/libros/${book.slug}/`, image: `${SITE_URL}${media(book, book.pages[0].image || 'thumb.webp')}` } : {}),
  };
  write(`libros/${book.slug}/index.html`, layout({
    title: `${book.title} (${book.titleEn}): Spanish read-along book with audio · ${config.name}`,
    description: `Read “${book.title}” online: a Spanish read-along book for ages 2–6 about ${book.titleEn.toLowerCase().replace(/^the /, '')}. Audio on every page. Words: ${book.vocab.map((w) => w.es).join(', ')}.`,
    urlPath: `/libros/${book.slug}/`,
    body,
    active: '/libros/',
    head: `<meta name="keywords" content="${esc(book.vocab.map((w) => w.es).join(', '))}"><script type="application/ld+json">${JSON.stringify(ld)}</script>${SITE_URL && book.pages[0].image ? `<meta property="og:image" content="${SITE_URL}${media(book, book.pages[0].image)}">` : ''}`,
    scripts: '<script src="/assets/reader.js" defer></script>',
  }));
}

/* ---------- One page per theme (good for Google, and it sells the matching pack) ---------- */
function themePages() {
  themes.filter((t) => booksByTheme(t.id).length).forEach((t) => {
    const list = booksByTheme(t.id);
    const pack = packs.find((p) => p.theme === t.id);
    const words = [];
    list.forEach((b) => b.vocab.forEach((w) => { if (!words.some((x) => x.es === w.es)) words.push(w); }));
    const body = `
<div class="wrap page-head" style="--c:${t.color}">
  <p class="crumbs" style="padding-top:0"><a href="/libros/">Books</a> › ${esc(t.en)}</p>
  <h1>${t.emoji} Spanish books about ${esc(t.en.toLowerCase())}</h1>
  <p class="sub"><span lang="es">${esc(t.es)}</span>: ${list.length} read-along books for ages 2–6, with audio on every page and ${words.length} Spanish words to learn. The first book is free to read in full.</p>
  <div class="books">${list.map(bookCard).join('')}</div>
</div>
<section class="block"><div class="wrap">
  ${pack ? `<div class="bundle"><div><h2>Unlock &amp; print the ${esc(t.en)} pack</h2><p>Read all ${list.length} books online anytime and print them on paper with picture vocabulary, ${list.length * 6} cut-out flashcards, tracing pages, ${t.id === 'animales' ? 'eight five-day lessons with home activities, a low-ink option' : 'a parent guide'} and a reading certificate.</p></div>
    <div style="text-align:center"><div class="price">${money(pack.priceCents)} <small>one time</small></div><button class="btn sun" data-buy="${pack.id}" style="margin-top:10px">Buy this pack</button><p style="margin-top:10px"><a href="/packs/#${clubAnnual.id}" style="color:#fff">Or unlock all ${packs.length} packs in Club de Lectura</a></p></div></div>` : ''}
</div></section>
<section class="block tint"><div class="wrap">
  <h2>${words.length} Spanish words in this theme</h2>
  <p class="sub">Every word below is taught in one of the books above, with its picture and sound.</p>
  <ul class="wordlist">${words.map((w) => `<li><b lang="es">${esc(w.es)}</b> <span>${esc(w.en)}</span></li>`).join('')}</ul>
</div></section>`;
    write(`temas/${t.id}/index.html`, layout({
      title: `Spanish books about ${t.en.toLowerCase()} for kids (${t.es}) · ${config.name}`,
      description: `${list.length} Spanish read-along books about ${t.en.toLowerCase()} for ages 2–6, with audio. Learn ${words.slice(0, 6).map((w) => w.es).join(', ')} and more. Interactive access & printable pack available.`,
      urlPath: `/temas/${t.id}/`,
      body,
      active: '/libros/',
      head: pinMeta(`pack-${t.id}`),
    }));
  });
}

/* ---------- Shop ---------- */
function packCard(p) {
  const theme = getTheme(p.theme);
  return `<div class="pack" id="${p.id}" style="--c:${theme.color}">
    <div class="em">${theme.emoji}</div><h3>${esc(theme.en)}</h3><div class="es" lang="es">${esc(theme.es)}</div>
    ${p.theme === 'animales' ? '<p>Eight five-day lessons with picture pairs and home practice. <a href="/muestra/el-gato/">Try El Gato free</a></p>' : ''}
    <ul lang="es">${booksByTheme(p.theme).map((b) => `<li>${esc(b.title)}</li>`).join('')}</ul>
    <div class="buy"><span class="price">${money(p.priceCents)} <small>one time</small></span><button class="btn small" data-buy="${p.id}">Buy pack</button></div></div>`;
}

function packsPage() {
  const full = packs.length * config.packPriceCents;
  const annualSavings = club.priceCents * 12 - clubAnnual.priceCents;
  const monthlyEq = (clubAnnual.priceCents / 1200).toFixed(2);
  const body = `
<div class="wrap page-head">
  <h1>Club de Lectura &amp; Printable Packs</h1>
  <p class="sub">Unlock all ${books.length} interactive read-along books, word games, audio helpers, and all ${packs.length} printable packs for home or classroom.</p>
  <div class="inside">
    <div><span>🎧</span><b>${books.length} interactive books</b><p>Full-screen reader, word-by-word highlighting, slower voice and “Mi turno” echo mode.</p></div>
    <div><span>📖</span><b>8 or more books per pack</b><p>Large print and picture cues on US Letter paper.</p></div>
    <div><span>✂️</span><b>Cut-out flashcards</b><p>Six picture cards per book for memory games and word hunts.</p></div>
    <div><span>✏️</span><b>Trace and write</b><p>A writing page for each book, plus talk-together questions.</p></div>
    <div><span>🏅</span><b>Guides &amp; certificates</b><p>A parent guide, a five-day classroom plan, and a reading certificate.</p></div>
  </div>
  <p style="margin-top:22px"><a class="btn alt small" href="/muestra/el-gato/">Try a five-day El Gato lesson</a> <a class="btn alt small" href="/libros/?gratis=1">✨ Read ${freeCount} free books online</a></p>

  <div class="pricing-grid">
    <div class="tier" id="${club.id}">
      <span class="tier-badge">Flexible</span>
      <h2>Club Monthly</h2>
      <div class="price">${money(club.priceCents)} <small>/ month</small></div>
      <p class="tier-note">All ${books.length} interactive books + all ${packs.length} printable packs + new releases. Cancel anytime in two clicks.</p>
      <ul>
        <li>All ${books.length} digital read-along books</li>
        <li>Word games, slow voice &amp; echo mode</li>
        <li>All ${packs.length} printable PDF packs</li>
      </ul>
      <button class="btn alt" data-buy="${club.id}">Start monthly · ${money(club.priceCents)}/mo</button>
    </div>

    <div class="tier featured" id="${clubAnnual.id}">
      <span class="tier-badge best">Best Value · Save ${money(annualSavings)}/yr</span>
      <h2>Club Annual</h2>
      <div class="price">${money(clubAnnual.priceCents)} <small>/ year</small></div>
      <p class="tier-note">Just $${monthlyEq}/month billed yearly. Full family access to every book, game, and printable pack all year.</p>
      <ul>
        <li>Everything in Club Monthly</li>
        <li>27% off vs. paying monthly</li>
        <li>Every new book &amp; pack added this year</li>
      </ul>
      <button class="btn" data-buy="${clubAnnual.id}">Join Club Annual · ${money(clubAnnual.priceCents)}/yr</button>
    </div>

    <div class="tier bundle" id="${library.id}">
      <span class="tier-badge">Pay Once</span>
      <h2>Biblioteca Completa</h2>
      <div class="price"><s>${money(full)}</s> ${money(library.priceCents)} <small>lifetime</small></div>
      <p class="tier-note">Lifetime family &amp; single-teacher access. Never pay a renewal fee — keep all ${library.books.length} books forever.</p>
      <ul>
        <li>Permanent access to all ${books.length} digital books</li>
        <li>Permanent access to all ${packs.length} printable packs</li>
        <li>All future packs at no extra cost</li>
      </ul>
      <button class="btn sun" data-buy="${library.id}">Get lifetime access · ${money(library.priceCents)}</button>
    </div>
  </div>

  <div class="trust-bar">
    <span>🛡️ <b>14-day money-back guarantee</b> — email ${config.contactEmail} if it's not a fit</span>
    <span>🏫 <b>Created by</b> ${esc(config.school)} (Phoenix, AZ)</span>
    <span>⚡ <b>Instant access</b> on iPad, phone, laptop &amp; printable PDF</span>
  </div>

  ${sofiaEnabled ? `<div class="bundle club" id="${clubSofia.id}">
    <div><h2>🤖 Club + Sofia AI Tutor</h2><p>Everything in Club de Lectura <b>plus unlimited conversational Spanish practice with Maestra Sofía</b> after every book — gentle prompts scoped to the 6 words your child just read.</p></div>
    <div style="text-align:center"><div class="price">${money(clubSofia.priceCents)} <small>per month</small></div><button class="btn" data-buy="${clubSofia.id}" style="margin-top:10px">Start Club + Sofia AI</button></div>
  </div>` : ''}

  <div class="bundle school" id="${school.id}">
    <div><h2>🏫 For schools &amp; preschools</h2><p><a href="/escuelas/">See what schools get</a> or <a href="/escuelas/portal/">preview the Classroom QR Poster tool</a>. One annual licence for every classroom and teacher at one school site: all ${books.length} interactive books, ${library.books.length} printable books, ${sofiaEnabled ? 'Sofia AI, ' : ''}flashcards, five-day plans, and take-home copies for enrolled families.</p></div>
    <div style="text-align:center"><div class="price">${money(school.priceCents)} <small>per year</small></div><button class="btn" data-buy="${school.id}" style="margin-top:10px">Get the school licence</button></div>
  </div>
</div>
<div class="wrap">
  <h2 style="margin-top:40px">Or buy a single theme pack (${money(config.packPriceCents)} once)</h2>
  <p class="sub">Each pack unlocks both the interactive online books and the printable PDF sheets for that theme.</p>
  <div class="packs">${packs.map(packCard).join('')}</div>
  <p class="note" style="margin-top:24px">Secure checkout by Stripe. Digital product: read online on any device and print on US Letter paper. Not happy? Email ${config.contactEmail} within 14 days for a refund.</p>
</div>`;
  const ld = {
    '@context': 'https://schema.org', '@graph': [...packs, library, school, club, clubAnnual, ...(sofiaEnabled ? [clubSofia] : [])].map((p) => ({
      '@type': 'Product', name: p.name, description: p.description, brand: { '@type': 'Brand', name: config.name },
      offers: { '@type': 'Offer', price: (p.priceCents / 100).toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/InStock', ...(SITE_URL ? { url: `${SITE_URL}/packs/#${p.id}` } : {}) },
    })),
  };
  write('packs/index.html', layout({
    title: `Club de Lectura & Printable Spanish Books · ${config.name}`,
    description: `Unlock all ${books.length} interactive Spanish read-along books and ${packs.length} printable packs with flashcards and tracing pages. Monthly (${money(club.priceCents)}), Annual (${money(clubAnnual.priceCents)}), or ${money(config.packPriceCents)} per pack.`,
    urlPath: '/packs/',
    body,
    active: '/packs/',
    head: `<script type="application/ld+json">${JSON.stringify(ld)}</script>${pinMeta('library')}`,
  }));
}

/* ---------- Reading Passport & Certificate ---------- */
function passportPage() {
  const passportBooks = books.map((b) => ({
    slug: b.slug,
    title: b.title,
    titleEn: b.titleEn,
    theme: b.theme,
    emoji: b.emoji,
    level: b.level,
    free: isFreeBook(b),
    vocabCount: b.vocab.length,
  }));
  const passportThemes = themes.filter((t) => booksByTheme(t.id).length).map((t) => ({
    id: t.id,
    es: t.es,
    en: t.en,
    emoji: t.emoji,
    color: t.color,
    total: booksByTheme(t.id).length,
  }));
  const payload = JSON.stringify({ themes: passportThemes, books: passportBooks }).replace(/</g, '\\u003c');

  const body = `
<div class="wrap page-head" data-passport>
  <h1>🏅 My Reading Passport</h1>
  <p class="sub">Track every Spanish book your child finishes, celebrate themes unlocked, and print a custom reading certificate.</p>

  <div class="passport-stats">
    <div class="pstat"><b data-stat-books>0</b><span>Books Read</span></div>
    <div class="pstat"><b data-stat-words>0</b><span>Word Cards in Finished Books</span></div>
    <div class="pstat"><b data-stat-streak>0</b><span>Day Streak</span></div>
    <div class="pstat"><b data-stat-themes>0 / ${passportThemes.length}</b><span>Themes Started</span></div>
  </div>

  <div class="passport-cert-box">
    <div class="cert-controls">
      <div>
        <h2>Custom Reading Certificate</h2>
        <p class="note">Child's name is saved only in this browser — nothing is uploaded or shared.</p>
      </div>
      <div class="cert-form">
        <label class="sr" for="child-name">Child's first name</label>
        <input class="field" id="child-name" type="text" data-child-name placeholder="Child's first name (e.g. Sofía)" maxlength="40">
        <button type="button" class="btn sun" data-cert-print>🖨 Print Certificate</button>
      </div>
    </div>
    <div class="passport-cert" aria-label="Printable Reading Certificate">
      <div class="cert-medal">🏅</div>
      <h3>¡Disfruto los cuentos en español!</h3>
      <p class="cert-sub">Beibei Libros Read-Along Certificate</p>
      <div class="cert-who" data-cert-name>Little Reader</div>
      <p class="cert-stats" data-cert-stats>has finished 0 Spanish read-alongs.</p>
      <div class="cert-foot"><span data-cert-date></span><span>${esc(config.school)}</span></div>
    </div>
  </div>

  <div id="adult-sign-in" class="box" data-magic-login style="margin-top:28px">
    <h2>Parent sign-in</h2>
    <p class="sub" style="margin-bottom:12px">Use the adult purchase email to restore that library and manage billing. Signing in replaces the links saved in this browser. Reading history, streaks and certificate names stay in this browser. Clearing browser data removes them.</p>
    <p class="note" data-sync-status hidden></p>
    <p data-signed-in hidden><a class="btn small" href="/mis-compras/">Go to My purchases</a></p>
    <form data-auth-form style="display:flex;gap:10px;flex-wrap:wrap;max-width:520px">
      <label class="sr" for="auth-email">Parent email</label>
      <input class="field" id="auth-email" type="email" name="email" placeholder="parent@example.com" required style="flex:1;min-width:220px">
      <button class="btn small" type="submit">Email sign-in link</button>
      <div class="msg" role="status" aria-live="polite" style="flex-basis:100%"></div>
    </form>
    ${forgetPurchases()}
  </div>

  <h2 style="margin-top:36px">Theme Badge Shelf</h2>
  <p class="sub">Finish any book in a theme to light up its badge; finish all books in a theme to master it.</p>
  <div class="badge-shelf" data-badge-shelf></div>

  <h2 style="margin-top:36px">Suggested Next Reads</h2>
  <div class="books" data-next-books></div>
  <script type="application/json" id="passport-data">${payload}</script>
</div>`;

  write('progreso/index.html', layout({
    title: `My Reading Passport & Certificate · ${config.name}`,
    description: `Track finished Spanish read-alongs, see word cards and theme badges, and print a custom reading certificate.`,
    urlPath: '/progreso/',
    body,
    active: '/progreso/',
  }));
}

/* ---------- For schools ---------- */
function schoolsPage() {
  const total = library.books.length;
  const body = `
<div class="narrow page-head prose">
  <span class="kicker">🏫 For preschools, immersion schools and teachers</span>
  <h1>A ready-made Spanish reading shelf for your classrooms</h1>
  <p class="sub">${total} leveled Spanish readers with audio, picture vocabulary, flashcards and a five-day plan for each book. Made by ${esc(config.school)}, a trilingual Montessori-inspired preschool in Phoenix.</p>
  <p><button class="btn" data-buy="${school.id}">Get the school licence · ${money(school.priceCents)}/yr</button> <a class="btn sun" href="/escuelas/portal/">🖨 Open Classroom QR Poster Generator</a> <a class="btn alt" href="/muestra/">See two free sample books</a></p>

  <h2>What your teachers get</h2>
  <ul>
    <li><b>${total} interactive &amp; printable books in ${packs.length} themes</b>, from syllables (ma-me-mi-mo-mu) to short stories. Print as many copies as you need.</li>
    <li><b>A projector-ready version of every book</b> with word-by-word audio highlighting, slower voice, and echo pause. No accounts for children.</li>
    <li><b>Picture vocabulary, cut-out flashcards and tracing pages</b> for every book: ${total * 6} word cards in all.</li>
    <li><b>A five-day plan</b> that works with any book, so a teacher who is still learning Spanish can run the lesson.</li>
    <li><b>Every new pack we publish</b> during your licence year, at no extra cost.</li>
  </ul>

  <h2>One week with one book</h2>
  <table class="plan">
    <tr><th>Monday</th><td><b>Meet the book.</b> Picture walk, then one slow read with the audio.</td></tr>
    <tr><th>Tuesday</th><td><b>Echo reading.</b> Children repeat each page and tap the coloured words.</td></tr>
    <tr><th>Wednesday</th><td><b>Word play.</b> Memory and word hunts with the flashcards.</td></tr>
    <tr><th>Thursday</th><td><b>Write and draw.</b> Trace the six words and draw a favourite.</td></tr>
    <tr><th>Friday</th><td><b>I can read it.</b> Children read to a friend and take the book home.</td></tr>
  </table>

  <h2>How the books are built</h2>
  <ul>
    <li><b>A clear path.</b> Sílabas, then Nivel 1 (two or three words), Nivel 2 (four words) and Nivel 3 (longer sentences and stories).</li>
    <li><b>Picture cues.</b> Animales uses photographs. Other collections include illustrations and AI-generated pictures.</li>
    <li><b>Six key words per book</b>, shown in colour in the story and reviewed with pictures at the end.</li>
    <li><b>English on every page</b>, small, so families and new teachers can follow along.</li>
  </ul>

  <h2>The licence</h2>
  <p>An annual licence of ${money(school.priceCents)}/year covers every classroom and teacher at one school site, for classroom use and for sending copies home with enrolled families. Cancel renewal anytime. For a district or several sites, write to <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>.</p>
  <p>A single teacher? The <a href="/packs/#${clubAnnual.id}">Club Annual</a> (${money(clubAnnual.priceCents)}/yr) or <a href="/packs/#${library.id}">Biblioteca Completa</a> (${money(library.priceCents)} lifetime) covers one classroom.</p>
  <p><button class="btn" data-buy="${school.id}">Get the school licence · ${money(school.priceCents)}/yr</button></p>
  <p class="note">Secure checkout by Stripe. Need an invoice or a purchase order? Email us and we will send one.</p>
</div>`;
  write('escuelas/index.html', layout({
    title: `Spanish readers for preschool classrooms: school licence · ${config.name}`,
    description: `${total} leveled Spanish readers for preschool and kindergarten classrooms with audio, flashcards and a five-day plan. One annual school licence covers every classroom.`,
    urlPath: '/escuelas/',
    body,
    active: '/escuelas/',
  }));
}

/* ---------- B2B School QR Poster & Classroom Portal ---------- */
function schoolPortalPage() {
  const options = [
    ...themes.filter((t) => booksByTheme(t.id).length).map((t) => `<option value="/temas/${t.id}/">${t.emoji} Theme: ${esc(t.en)} (${esc(t.es)})</option>`),
    ...books.slice(0, 30).map((b) => `<option value="/libros/${b.slug}/">📖 Book: ${esc(b.title)} (${esc(b.titleEn)})</option>`),
  ].join('');
  const body = `
<div class="wrap page-head" data-school-portal>
  <p class="crumbs" style="padding-top:0"><a href="/escuelas/">For Schools</a> › Classroom QR Portal</p>
  <h1>🏫 Classroom QR Poster Generator</h1>
  <p class="sub">Generate a co-branded take-home or classroom-door QR poster in seconds so enrolled families can scan and listen at home.</p>

  <div class="portal-grid">
    <div class="box portal-controls">
      <h2>Poster Settings</h2>
      <label for="sp-school">School name</label>
      <input id="sp-school" class="field" type="text" data-portal-school value="${esc(config.school)}" maxlength="64">
      <label for="sp-campus" style="margin-top:12px;display:block">Classroom or week label</label>
      <input id="sp-campus" class="field" type="text" data-portal-campus value="Preschool Spanish · Take-Home Reading" maxlength="64">
      <label for="sp-target" style="margin-top:12px;display:block">Theme or book to link</label>
      <select id="sp-target" class="field" data-portal-target>${options}</select>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px">
        <button type="button" class="btn" data-portal-print>🖨 Print Classroom Poster</button>
        <a class="btn alt" href="/escuelas/">View School Licence</a>
      </div>
    </div>

    <div class="qr-poster" aria-label="Printable Classroom QR Poster">
      <div class="qr-top" data-poster-school>${esc(config.school)}</div>
      <div class="qr-sub" data-poster-campus>Preschool Spanish · Take-Home Reading</div>
      <h2>📖 Read &amp; Listen in Spanish at Home!</h2>
      <p class="qr-target-label" data-poster-target-label></p>
      <div class="qr-box" data-qr-box></div>
      <p class="qr-url" data-poster-url></p>
      <ol class="qr-steps">
        <li>Point your phone camera at the QR code above.</li>
        <li>Tap <b>🔊 Escuchar</b> so your child hears native Mexican Spanish.</li>
        <li>Ask <b>«¿Qué ves?»</b> and play the word game at the end!</li>
      </ol>
      <div class="qr-foot">Powered by ${esc(config.name)} · Montessori Spanish Readers</div>
    </div>
  </div>
</div>`;

  write('escuelas/portal/index.html', layout({
    title: `School Classroom QR Poster Generator · ${config.name}`,
    description: `Create co-branded take-home Spanish reading QR posters for your preschool classrooms.`,
    urlPath: '/escuelas/portal/',
    body,
    active: '/escuelas/',
    scripts: '<script src="/assets/qr.js" defer></script>',
  }));
}

/* ---------- Purchases ---------- */
function catalogJson() {
  const data = packs.map((p) => {
    const t = getTheme(p.theme);
    return { id: p.id, name: `${t.en} pack`, emoji: t.emoji, books: booksByTheme(p.theme).map((b) => ({ slug: b.slug, title: b.title })) };
  });
  return `<script type="application/json" id="catalog">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

function purchasePages() {
  write('gracias/index.html', layout({
    title: `Thank you · ${config.name}`, description: 'Your interactive books and printables are ready.', urlPath: '/gracias/', noindex: true,
    body: `<div class="narrow page-head" data-thanks><h1>¡Gracias!</h1>
      <p class="msg" data-status role="status">Confirming your payment…</p>
      <p data-next-cta hidden style="margin:14px 0 20px"></p>
      <div class="owned" data-owned></div>
      <div class="callout"><b>Printing tips:</b> choose US Letter paper, landscape, and turn on “background graphics”. To keep a PDF, choose “Save as PDF” as the printer. You can come back any time from <a href="/mis-compras/">My purchases</a>.</div>
      ${catalogJson()}</div>`,
  }));
  write('mis-compras/index.html', layout({
    title: `My purchases · ${config.name}`, description: 'Open your unlocked books and printable packs.', urlPath: '/mis-compras/', noindex: true, active: '/mis-compras/',
    body: `<div class="narrow page-head" data-mine><h1>My purchases</h1>
      <div class="owned" data-owned></div>
      <div class="callout" data-member hidden><b>Your billing plans</b> You can manage a plan even when access is paused. <a href="/progreso/#adult-sign-in" data-billing-login>Sign in with the purchase email</a> to manage billing for 15 minutes in this tab.
        <p><label>Plan <select data-billing></select></label></p>
        <button class="btn small alt" type="button" data-portal style="margin-left:8px">Manage or cancel plan</button> <span class="msg" data-portal-msg></span>
        <p style="margin:8px 0 0"><a href="/escuelas/portal/">🏫 Open Classroom QR Poster Generator</a></p></div>
      ${forgetPurchases()}
      <div data-none><p class="sub">No purchases are saved in this browser yet.</p><p><a class="btn" href="/packs/">See Club de Lectura &amp; packs</a></p></div>
      <p>For help or a refund within 14 days, email <a href="mailto:${esc(config.contactEmail)}">${esc(config.contactEmail)}</a> from your purchase address. Include the title and date. To stop a renewal, cancel the plan separately.</p>
      <div class="box" style="margin-top:30px"><h2>Bought on another device?</h2>
        <p>Enter the email you paid with and we will send you a link to unlock your books and printables.</p>
        <form data-restore style="display:grid;gap:10px;max-width:420px">
          <label class="sr" for="re-email">Email</label><input class="field" id="re-email" type="email" name="email" placeholder="Email you used at checkout" required>
          <button class="btn small" type="submit">Email me my link</button><div class="msg" role="status" aria-live="polite"></div>
        </form></div>
      ${catalogJson()}</div>`,
  }));
}

/* ---------- Simple text pages ---------- */
function forgetPurchases() {
  return `<div data-forget-box hidden style="margin-top:18px">
    <p>Sharing this device? Remove the saved sign-in and book links when you finish. Reading progress and certificate names stay here.</p>
    <button class="btn small alt" type="button" data-forget>Forget my purchases on this device</button>
  </div>`;
}

function textPages() {
  const page = (file, urlPath, title, description, html, active = '') => write(file, layout({ title: `${title} · ${config.name}`, description, urlPath, active, body: `<div class="narrow page-head prose"><h1>${title}</h1>${html}</div>` }));

  page('padres/index.html', '/padres/', 'How to read in Spanish with your child', 'A simple guide for parents: how to use short Spanish read-along books with children ages 2 to 6, even if you do not speak Spanish.', `
    <p class="sub">You do not need to be fluent. You need ten minutes, one book, and a child on your lap.</p>
    <h2>Why these books look the way they do</h2>
    <ul>
      <li><b>Look together.</b> Animales uses photographs of different animals. Find a bear’s raised paw and try walking like <span lang="es">el oso</span>. Other collections include illustrations and AI-generated pictures.</li>
      <li><b>One sentence per page.</b> A short, repeated pattern (<span lang="es">«El oso es grande. El oso es fuerte.»</span>) lets children predict the next word. Predicting is the first step of reading.</li>
      <li><b>Six key words.</b> Every book teaches six words, shows them in colour in the story, and brings them back at the end with pictures.</li>
      <li><b>Sound first.</b> Spanish is read almost exactly as it is written. Hearing each page read slowly helps children connect letters to sounds.</li>
    </ul>
    <h2>A ten-minute routine</h2>
    <ol>
      <li><b>Picture walk (2 minutes).</b> Turn the pages without reading. Ask <span lang="es">«¿Qué ves?»</span> and accept answers in any language.</li>
      <li><b>Listen (3 minutes).</b> Press <span lang="es">«Leer en grande»</span> to fill the screen, then play each page. Each word lights up as it is spoken; point to it together.</li>
      <li><b>Echo (3 minutes).</b> Read again. You say the sentence, your child repeats it. Tap the coloured words to hear them alone.</li>
      <li><b>Play (2 minutes).</b> On the <span lang="es">«Mis palabras»</span> page, say a word and let your child tap the right picture.</li>
    </ol>
    <div class="callout"><b>Read the same book for several days.</b> Children ask for the same story again because repetition feels good and builds memory. By day three, pause before the last word and let your child finish the sentence.</div>
    <h2>Reading levels</h2>
    <ul>
      <li><b>Nivel 1 · First words.</b> Two or three word sentences. For ages 2–3 and children new to Spanish.</li>
      <li><b>Nivel 2 · Short sentences.</b> Four word sentences with describing words. For ages 3–5.</li>
      <li><b>Nivel 3 · Longer sentences.</b> Five words and more, with places and actions. For ages 4–6 and early readers.</li>
    </ul>
    <h2>Away from the screen</h2>
    <p>Screens are a good way to hear the language. Paper is where children slow down, point, trace and remember. Our <a href="/packs/">Club de Lectura &amp; printable packs</a> unlock all ${books.length} books online and turn every theme into paper books with flashcards and tracing pages. You can try one free: <a href="/muestra/">print the sample book</a>.</p>
    <p><a class="btn" href="/libros/?gratis=1">Start with free books</a></p>`, '/padres/');

  page('privacidad/index.html', '/privacidad/', 'Privacy', `How ${config.name} handles your information.`, `
    <p><i>Last updated ${new Date().toISOString().slice(0, 10)}. Plain-language summary; please have this reviewed before you rely on it.</i></p>
    <h2>What we collect</h2>
    <ul>
      <li><b>Email sign-up:</b> if a parent or teacher joins the book club we store their email address and optional first name with our email provider (Resend) to send book emails. Contact us to stop these emails.</li>
      <li><b>Purchases:</b> payments are handled by Stripe. We never see or store card numbers. Stripe shares the buyer's email and what was bought so we can deliver your books and printables.</li>
      <li><b>Reading Passport:</b> this version keeps finished books, streaks and the optional certificate name in this browser. Other people using the same browser can see them. Sign-in checks an adult session and restores purchases, not progress. Clear site data to remove the local copy; ask us about any older records.</li>
      <li><b>Visits:</b> Google Analytics loads only after you choose OK on public pages, not in the reader, passport or purchase recovery pages. No advertising. Clear site data to reset your choice.</li>
      ${sofiaEnabled ? '<li><b>Optional coaching:</b> speech recognition may send audio to your browser provider. Typed or transcribed messages and conversation history can go to a coaching service. Adults only; never enter personal information.</li>' : ''}
    </ul>
    <h2>Children</h2>
    <p>This site is for parents and teachers to use with children. Children do not need an account. Only adults should sign in or buy books. Reading a book does not require entering any information.</p>
    <h2>Your choices</h2>
    <p>To see, correct or delete your information, email <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>.</p>`);

  page('terminos/index.html', '/terminos/', 'Terms', `Terms for using ${config.name}.`, `
    <p><i>Last updated ${new Date().toISOString().slice(0, 10)}. Plain-language summary; please have this reviewed before you rely on it.</i></p>
    <h2>Free books</h2><p>You may read the free books online at home or in class. Please link to them rather than copying them to other websites.</p>
    <h2>Club de Lectura &amp; printable packs</h2><p>Memberships and printable packs are digital products for one family or one classroom. You may print packs as many times as you need for your family or students. Please do not resell or publicly redistribute the files. Schools that need multiple classrooms can use our annual School Licence.</p>
    <h2>Refunds</h2><p>If a pack or membership is not what you expected, email <a href="mailto:${config.contactEmail}">${config.contactEmail}</a> within 14 days and we will refund you.</p>
    <h2>Who we are</h2><p>${esc(config.name)} is published by ${esc(config.school)}, Phoenix, Arizona.</p>`);

  write('404.html', layout({ title: `Page not found · ${config.name}`, description: 'Page not found.', urlPath: '/404', noindex: true, body: `<div class="narrow page-head center"><h1>¡Ay! Page not found</h1><p class="sub">That page ran away like <span lang="es">el conejo</span>.</p><p><a class="btn" href="/libros/">Go to the books</a></p></div>` }));
}

/* ---------- Run ---------- */
// Preview PDFs are needed for review. Stop a production build before touching dist.
require('./scripts/check-lessons').validateCatalog(books, { release: process.env.VERCEL_ENV === 'production' });
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
for (const f of ['styles.css', 'site.js', 'reader.js', 'qr.js']) fs.copyFileSync(path.join(__dirname, 'src', f), path.join(DIST, 'assets', f));
fs.copyFileSync(path.join(__dirname, 'src', 'sw.js'), path.join(DIST, 'sw.js'));
// Pinterest pins (made by make-pins.py) are served at /pins/ and used as share images.
const PINS = path.join(__dirname, 'marketing', 'pins');
if (fs.existsSync(PINS)) fs.cpSync(PINS, path.join(DIST, 'pins'), { recursive: true });
const pinMeta = (name) => (SITE_URL && fs.existsSync(path.join(PINS, `${name}.jpg`)) ? `<meta property="og:image" content="${SITE_URL}/pins/${name}.jpg">` : '');

write('manifest.webmanifest', JSON.stringify({
  name: config.name,
  short_name: config.name,
  description: config.tagline,
  start_url: '/libros/',
  display: 'standalone',
  background_color: '#fff9f0',
  theme_color: '#1f2a44',
}, null, 2));

const files = copyMedia();
home();
libraryPage();
themePages();
books.forEach(bookPage);
packsPage();
passportPage();
schoolsPage();
schoolPortalPage();
purchasePages();
textPages();

// The free sample printable (static, no purchase needed).
const sample = books.find((b) => b.slug === config.freeSampleBook) || books[0];
const samples = [sample, books.find((b) => b.slug === config.freeSyllableSample)].filter(Boolean);
write('muestra/index.html', renderPrintable({ title: samples.length > 1 ? 'Free sample: two printable books' : `${sample.title} · free printable book`, books: samples, backUrl: '/packs/' }));
// Preserve the previous no-purchase printable when the featured lesson changes.
write('muestra/el-oso/index.html', renderPrintable({ title: 'El Oso · Free printable book',
  books: [books.find((b) => b.slug === 'el-oso')], backUrl: '/libros/el-oso/' }));
write('muestra/el-gato/index.html', renderPrintable({ title: 'El Gato · Free five-day lesson',
  books: [books.find((b) => b.slug === 'el-gato')], backUrl: '/muestra/', lessonsOnly: true }));

write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /gracias/\nDisallow: /mis-compras/\n${SITE_URL ? `Sitemap: ${SITE_URL}/sitemap.xml\n` : ''}`);
if (SITE_URL) {
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map((u) => `<url><loc>${SITE_URL}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
}

console.log(`Built ${books.length} book pages (${freeCount} free), ${packs.length} packs, ${files} media files → site/dist`);
if (!SITE_URL) console.log('Note: SITE_URL is not set, so canonical links and sitemap.xml were skipped.');
