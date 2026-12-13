// Build a private, self-contained listening proof outside the checkout. Never sign off from this script.
// node site/scripts/review-lessons.js animales /path/to/review-directory
const fs = require('node:fs');
const path = require('node:path');
const { booksByTheme, isFreeBook } = require('../../api/_lib/catalog');
const { esc, vocabImages } = require('../../api/_lib/text');
const { lessons } = require('../../api/_lib/lessons');
const { validateBook } = require('./check-lessons');

const [theme, directory] = process.argv.slice(2);
if (!directory || !/^[a-z0-9-]+$/.test(theme)) throw new Error('Supply a theme and a private output directory');
const books = booksByTheme(theme).filter((book) => lessons[book.slug]);
if (!books.length) throw new Error('No modeled lessons for this theme');
const root = path.resolve(__dirname, '../..');
if (path.resolve(directory, `${theme}-review.html`).startsWith(root + path.sep)) throw new Error('Keep review copies outside the repository');
fs.mkdirSync(directory, { recursive: true });
const dest = path.join(fs.realpathSync(directory), `${theme}-review.html`);
if (dest.startsWith(root + path.sep)) throw new Error('Keep review copies outside the repository');

function section(book) {
  const lesson = lessons[book.slug];
  const version = validateBook(book, lesson);
  const pictures = vocabImages(book);
  function embed(dir, name, type) {
    const file = path.join(root, 'books', book.folder, dir, name);
    return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  function play(item, label) {
    return `<div><small>${label}</small><h3 lang="es">${esc(item.es)}</h3><p>${esc(item.en)}</p>
      <audio controls preload="none" aria-label="${label}: ${esc(item.es)}" src="${embed('audio', item.audio, 'audio/mpeg')}"></audio></div>`;
  }
  const rows = book.pages.map((page, i) => {
    const word = book.vocab.find((w) => pictures[w.es] === page.image);
    const target = lesson.targets.some(([, index]) => index === i);
    return `<article><a download="${book.slug}-${page.image}" title="Save original picture"><img src="${embed('images', page.image, 'image/webp')}" alt="${esc(page.en)}"></a>
      ${play(page, i ? `Page ${i}` : 'Cover')}
      ${word ? play(word, target ? 'Word card · lesson target' : 'Word card') : `<div><small>Teaching goal</small><p>${esc(lesson.goal)}</p></div>`}</article>`;
  });
  return `<section id="${book.slug}"><h2 lang="es">${esc(book.title)}</h2><p>${isFreeBook(book) ? 'Free reader' : 'Reader preview without purchase'} · Select any picture to save the original for inspection.</p>
    ${rows.join('')}<details><summary>Edition fingerprint for ${esc(book.title)}</summary><code>${version}</code></details></section>`;
}

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Beibei Libros · Listening proof · ${esc(theme)}</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#18384b;font:17px/1.5 system-ui,sans-serif}main{max-width:1120px;margin:auto;padding:24px}header{border-top:7px solid #116550;padding:22px 0}header p{max-width:76ch}h1,h2,h3,p{margin:0 0 8px}h1,h2{line-height:1.12;letter-spacing:-.03em;font-size:clamp(32px,4vw,48px)}small{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#116550;font-weight:700}h3{font-size:22px;line-height:1.25}nav{background:#eaf4ef;display:flex;gap:10px 20px;flex-wrap:wrap;padding:16px}a,summary{color:#105c4b;font-weight:650;cursor:pointer;text-underline-offset:4px}section{padding:34px 0 12px}article{padding:20px 0;display:grid;grid-template-columns:1.15fr 1fr 1fr;align-items:center;gap:24px;border-top:1px solid #bdcec7}article>*{min-width:0}img{display:block;width:100%;height:228px;object-fit:contain;background:#f5f6f4}audio{width:100%;max-width:320px}details{padding:12px 0;border-bottom:4px solid #e8bd60;overflow-wrap:anywhere}section:target h2{color:#116550}@media(max-width:850px){article{grid-template-columns:1fr 1fr}article>a{grid-column:1/-1}}@media(max-width:580px){main{padding:16px}article{grid-template-columns:1fr;gap:14px}audio{max-width:none}}
</style><main><header><small>Beibei Libros · Private review · Not for distribution</small><h1>Listen with the picture in view</h1>
<p>Play the page, then its word card. Does the recording say what is printed? Could a child see what the word means? Note the title, page and correction. Check both languages, pacing and picture accuracy. Do not record child information.</p>
<p>This offline copy is for review only. It does not grant approval. Check print and usage rights separately.</p></header>
<nav aria-label="Jump to a book">${books.map((book) => `<a lang="es" href="#${book.slug}">${esc(book.title)}</a>`).join('')}</nav>
${books.map(section).join('')}</main>
<script>
for (const img of document.images) img.parentElement.href = img.src;
document.addEventListener('play', (event) => {
  for (const clip of document.querySelectorAll('audio')) if (clip !== event.target && !clip.paused) clip.pause();
}, true);
</script></html>`;
fs.writeFileSync(dest, html, { mode: 0o600, flag: 'wx' });
console.log(`${books.length} titles → ${dest}`);
