#!/usr/bin/env node
/*
 * Exports an 8.75" x 8.75" (8.5x8.5 trim + 0.125" bleed) print-ready
 * Amazon KDP paperback interior PDF for any theme pack.
 *
 *   node site/scripts/make-kdp.js pack-animales
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { getProduct, getBook, getTheme, config } = require('../../api/_lib/catalog');
const { esc, highlight, vocabImages } = require('../../api/_lib/text');

const packId = process.argv[2] || 'pack-animales';
const product = getProduct(packId);
if (!product || product.kind !== 'pack') {
  console.error('Unknown pack id:', packId);
  process.exit(1);
}

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..', 'marketing', 'kdp');
const CACHE = path.join(__dirname, '..', 'marketing', 'pdfs', '.jpeg-cache');
fs.mkdirSync(OUT, { recursive: true });

// Ensure JPEG cache exists for compact PDFs
execFileSync('python3', ['-c', `
import os, sys
from PIL import Image
root, cache = sys.argv[1], sys.argv[2]
for folder in os.listdir(os.path.join(root, 'books')):
    src = os.path.join(root, 'books', folder, 'images')
    if not os.path.isdir(src): continue
    for name in os.listdir(src):
        if not name.endswith('.webp'): continue
        out = os.path.join(cache, folder, name[:-5] + '.jpg')
        if os.path.exists(out): continue
        os.makedirs(os.path.dirname(out), exist_ok=True)
        img = Image.open(os.path.join(src, name)).convert('RGB')
        img.thumbnail((1600, 1600))
        img.save(out, 'JPEG', quality=85, optimize=True, progressive=True)
`, ROOT, CACHE], { stdio: 'inherit' });

const theme = getTheme(product.theme);
const books = product.books.map(getBook);

function imgDataUri(book, image) {
  if (!image) return '';
  const jpg = path.join(CACHE, book.folder, image.replace(/\.webp$/, '.jpg'));
  if (!fs.existsSync(jpg)) return '';
  return 'data:image/jpeg;base64,' + fs.readFileSync(jpg).toString('base64');
}

const pagesHtml = [];

// Title page
pagesHtml.push(`<section class="kdp-page title">
  <div class="em">${theme.emoji}</div>
  <h1>${esc(theme.es)} · ${esc(theme.en)}</h1>
  <p class="sub">${books.length} Montessori Spanish Read-Along Books for Ages 2–6</p>
  <p class="pub">${esc(config.name)} · ${esc(config.school)}<br>Phoenix, Arizona</p>
</section>`);

// Copyright & Parent Note
pagesHtml.push(`<section class="kdp-page note">
  <h2>How to Use This Book</h2>
  <p>Welcome to <strong>${esc(config.name)}</strong>, created by teachers at ${esc(config.school)}.</p>
  <ul>
    <li><strong>Look first:</strong> Ask «¿Qué ves?» (What do you see?) before reading the sentence.</li>
    <li><strong>Read slowly:</strong> Point under each Spanish word. Coloured words are the 6 target words.</li>
    <li><strong>Hear native audio:</strong> Scan or visit <strong>${esc(config.schoolUrl)}</strong> / Beibei Libros to hear every page read aloud by a native Spanish voice.</li>
  </ul>
  <p class="copy">© ${new Date().getFullYear()} ${esc(config.school)}. All rights reserved. Trim size 8.5" × 8.5" (with 0.125" bleed).</p>
</section>`);

// Each book
for (const b of books) {
  const coverUri = imgDataUri(b, b.pages[0].image);
  pagesHtml.push(`<section class="kdp-page book-cover">
    ${coverUri ? `<img class="pic" src="${coverUri}" alt="">` : ''}
    <h2>${esc(b.title)}</h2>
    <p class="en">${esc(b.titleEn)}</p>
  </section>`);
  for (const p of b.pages.slice(1)) {
    const uri = imgDataUri(b, p.image);
    pagesHtml.push(`<section class="kdp-page story">
      ${uri ? `<img class="pic" src="${uri}" alt="">` : ''}
      <div class="es">${highlight(p.es, b.vocab, (w) => `<b>${w}</b>`)}</div>
      <div class="en">${esc(p.en)}</div>
    </section>`);
  }
  const imgs = vocabImages(b);
  pagesHtml.push(`<section class="kdp-page vocab">
    <h3>Mis palabras · ${esc(b.title)}</h3>
    <div class="vgrid">${b.vocab.map((w) => {
      const u = imgs[w.es] ? imgDataUri(b, imgs[w.es]) : '';
      return `<div class="vc">${u ? `<img src="${u}" alt="">` : `<div class="em">${esc(w.emoji || '⭐')}</div>`}<b>${esc(w.es)}</b><span>${esc(w.en)}</span></div>`;
    }).join('')}</div>
  </section>`);
}

// Back page CTA
pagesHtml.push(`<section class="kdp-page back">
  <h2>🎧 Hear Every Page Read Aloud!</h2>
  <p>Unlock native Spanish audio, word games, printable flashcards, and 150+ interactive books at Beibei Libros.</p>
  <p class="url">Club de Lectura · ${esc(config.school)}</p>
</section>`);

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@page { size: 8.75in 8.75in; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; font-family: 'Trebuchet MS', Verdana, sans-serif; color: #1f2a44; }
.kdp-page { width: 8.75in; height: 8.75in; padding: 0.65in; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; break-after: page; background: #fffdf8; }
.kdp-page:last-child { page-break-after: auto; break-after: auto; }
.title .em { font-size: 72pt; margin-bottom: .2in; }
.title h1 { font-size: 36pt; margin: 0 0 .15in; }
.title .sub { font-size: 16pt; color: #55607d; }
.title .pub { margin-top: 1in; font-size: 12pt; color: #55607d; }
.note { align-items: flex-start; text-align: left; }
.note h2 { font-size: 24pt; }
.note li { margin-bottom: .15in; font-size: 13pt; line-height: 1.5; }
.note .copy { margin-top: auto; font-size: 9.5pt; color: #7a8196; }
.pic { max-width: 7.2in; max-height: 5.2in; width: auto; height: auto; border-radius: .2in; object-fit: cover; margin-bottom: .25in; }
.book-cover h2 { font-size: 34pt; margin: 0; }
.book-cover .en { font-size: 16pt; color: #55607d; }
.story .es { font-size: 30pt; font-weight: 700; margin-bottom: .1in; }
.story .es b { color: ${theme.color}; }
.story .en { font-size: 14pt; color: #55607d; }
.vocab h3 { font-size: 20pt; margin: 0 0 .25in; }
.vgrid { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: .2in; }
.vc { border: 2px solid #e6dfd2; border-radius: .15in; padding: .12in; background: #fff; }
.vc img { width: 100%; height: 1.4in; object-fit: cover; border-radius: .1in; margin-bottom: .08in; }
.vc .em { font-size: 36pt; line-height: 1.4in; }
.vc b { display: block; font-size: 15pt; }
.vc span { font-size: 10.5pt; color: #55607d; }
.back h2 { font-size: 26pt; }
.back p { font-size: 14pt; max-width: 6in; color: #55607d; }
.back .url { font-size: 13pt; font-weight: 700; color: #1f2a44; margin-top: .3in; }
</style></head><body>${pagesHtml.join('\n')}</body></html>`;

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const outFile = path.join(OUT, `${packId}-kdp.pdf`);
    await page.pdf({ path: outFile, preferCSSPageSize: true, printBackground: true });
    console.log(`Saved KDP interior: ${path.relative(ROOT, outFile)} (${(fs.statSync(outFile).size / 1024 / 1024).toFixed(1)} MB)`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
