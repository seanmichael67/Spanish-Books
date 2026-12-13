// Offline print proof: use the same HTML as the paid endpoint, without a customer token.
// Run npm run build first, then node site/scripts/proof-animales.js <output-directory>.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { booksByTheme } = require('../../api/_lib/catalog');
const { renderPrintable } = require('../../api/_lib/print');
const output = process.argv[2];
if (!output) throw new Error('Choose a local directory for the review PDFs');
const site = path.resolve(__dirname, '..');
const books = booksByTheme('animales');
const fonts = [['Andika', 'Regular', 400], ['Fredoka', 'SemiBold', 600], ['Fredoka', 'Bold', 700]];
const css = fonts.map(([family, face, weight]) => {
  const font = fs.readFileSync(path.join(site, 'marketing/fonts', `${family}-${face}.ttf`));
  return `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/ttf;base64,${font.toString('base64')})}`;
}).join('');

// Chromium expands WebP to uncompressed pixels in PDFs. As in make-pdfs.js,
// use JPEG copies for the proof only; never touch the original reader images.
const jpegs = new Map();
function jpeg(file) {
  if (!jpegs.has(file)) {
    jpegs.set(file, execFileSync('python3', ['-c', `
from PIL import Image
import sys
im = Image.open(sys.argv[1]).convert('RGB')
im.thumbnail((1400, 1400))
im.save(sys.stdout.buffer, 'JPEG', quality=85, optimize=True)
`, file]));
  }
  return jpegs.get(file);
}

async function proof() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let html;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://proof.invalid') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (/^\/media\/[a-z0-9-]+\/[a-z0-9-]+\.webp$/.test(url.pathname)) {
        return route.fulfill({ contentType: 'image/jpeg', body: jpeg(path.join(site, 'dist', url.pathname)) });
      }
      return route.abort();
    });
    async function open(source, count) {
      html = source.replace(/<link [^>]+>/g, '').replace('</head>', `<style>${css}</style></head>`);
      await page.goto('https://proof.invalid/');
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator('.sheet').count(), count);
      assert.ok(await page.evaluate(() => Array.from(document.images).every((im) => im.complete && im.naturalWidth)));
    }
    async function pdf(file, count) {
      await page.emulateMedia({ media: 'print' });
      assert.equal(await page.locator('.sheet:visible').count(), count);
      const bad = await page.locator('.lesson:visible,.start:visible').evaluateAll((sheets) => sheets.filter((sheet) => {
        const foot = sheet.querySelector('.foot').getBoundingClientRect();
        return sheet.scrollWidth > sheet.clientWidth || [...sheet.children].some((child) =>
          !child.classList.contains('foot') && child.getBoundingClientRect().bottom > foot.top);
      }).map((sheet) => sheet.dataset.lesson || 'quick start'));
      assert.deepEqual(bad, [], 'Content overlaps footer: ' + bad.join(', '));
      await page.pdf({ path: path.join(output, file), printBackground: true, preferCSSPageSize: true });
      console.log(file, count, 'sheets');
      await page.emulateMedia({ media: 'screen' });
    }
    await open(fs.readFileSync(path.join(site, 'dist/muestra/el-gato/index.html'), 'utf8'), 1);
    assert.match(await page.textContent('.lesson'), /¿Cuál juega\?/);
    await pdf('El-Gato.pdf', 1);
    const title = 'Animales · Beibei Libros';
    await open(renderPrintable({ title, books, lessonsOnly: true }), 9);
    await pdf('Animales-lessons.pdf', 9);
    await open(renderPrintable({ title, books }), 90);
    assert.equal(await page.locator('.cut .card img').count(), 48);
    await pdf('Animales-pack.pdf', 90);
    await page.click('button[aria-pressed]');
    await pdf('Animales-low-ink.pdf', 9);
  } finally { await browser.close(); }
}
proof().catch((err) => { console.error(err); process.exitCode = 1; });
