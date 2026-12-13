// Build a private, self-contained listening proof outside the checkout. Never sign off from this script.
// node site/scripts/review-lessons.js animales /path/to/review-directory
const fs = require('node:fs');
const path = require('node:path');
const { booksByTheme, isFreeBook } = require('../../api/_lib/catalog');
const { esc, vocabImages } = require('../../api/_lib/text');
const { lessons } = require('../../api/_lib/lessons');
const photos = require('../data/animales-credits.json');
const { validateBook, validateCatalog } = require('./check-lessons');

const [theme, directory] = process.argv.slice(2);
if (!directory || !/^[a-z0-9-]+$/.test(theme)) throw new Error('Supply a theme and a private output directory');
validateCatalog(require('../../api/_lib/catalog').books);
const books = booksByTheme(theme);
if (books.some((book) => !lessons[book.slug])) throw new Error('Incomplete theme');
books.sort((a, b) => Number(b.slug === 'el-gato') - Number(a.slug === 'el-gato'));
if (!books.length) throw new Error('No modeled lessons for this theme');
const root = path.resolve(__dirname, '../..');
if (path.resolve(directory, `${theme}-review.html`).startsWith(root + path.sep))
  throw new Error('Keep review copies outside the repository');
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
const dest = path.join(fs.realpathSync(directory), `${theme}-review.html`);
if (dest.startsWith(root + path.sep)) throw new Error('Keep review copies outside the repository');

function section(book) {
  const lesson = lessons[book.slug];
  const version = validateBook(book, lesson);
  const pictures = vocabImages(book);
  const sources = book.pages
    .map(({ image }, i) => {
      const photo = photos[book.slug][image];
      return `<p><b>${i ? 'Page ' + i : 'Cover'}</b> · ${photo.title ? esc(photo.title) + ' · ' : ''}${esc(photo.credit)} · ${esc(photo.license)}
    · ${esc(photo.changes || 'Resized to WebP')}<br>${esc(photo.source)}<br>${esc(photo.licenseUrl || '')}</p>`;
    })
    .join('');
  const [prompt, translation, move] = lesson.days[2];
  const pair = lesson.targets
    .map(([, index]) => {
      const page = book.pages[index];
      return `<figure data-photo="${index}"><figcaption hidden><b lang="es">${esc(page.es)}</b><br>${esc(page.en)}</figcaption></figure>`;
    })
    .join('');
  function embed(dir, name, type) {
    const file = path.join(root, 'books', book.folder, dir, name);
    return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  function play(item, label) {
    const words = item.es.split(/\s+/);
    const script =
      item.timing?.length === words.length
        ? words.map((word, i) => `<span data-time="${item.timing[i].join(',')}">${esc(word)}</span>`).join(' ')
        : esc(item.es);
    return `<div><small>${label}</small><h3 lang="es">${script}</h3><p>${esc(item.en)}</p>
      <audio controls preload="none" aria-label="${label}: ${esc(item.es)}" src="${embed('audio', item.audio, 'audio/mpeg')}"></audio></div>`;
  }
  const rows = book.pages.map((page, i) => {
    const word = book.vocab.find((w) => pictures[w.es] === page.image);
    const target = lesson.targets.some(([, index]) => index === i);
    return `<article data-page="${i}"><div class="plate"><img src="${embed('images', page.image, 'image/webp')}" alt="${esc(page.en)}"></div>
      ${play(page, i ? `Page ${i}` : 'Cover')}
      ${word ? play(word, target ? 'Word card · lesson target' : 'Word card') : `<div><small>Teaching goal</small><p>${esc(lesson.goal)}</p></div>`}
      <div class="response"><label>${i ? 'Page ' + i : 'Cover'} · ${esc(book.title)}
        <select><option>Unchecked</option><option>Clear</option><option>Needs a change</option><option>Unsure</option></select>
      </label><input maxlength="400" aria-label="Correction for ${esc(book.title)}, page ${i}" placeholder="Word, sound or picture to revisit"></div></article>`;
  });
  return `<section data-version="${version}" id="${book.slug}"><h2 lang="es">${esc(book.title)}</h2><p>${isFreeBook(book) ? 'Free reader' : 'Reader preview without purchase'} · Check both the page and the word.</p>
    <button class="rehearse" type="button" aria-haspopup="dialog">Try the two pictures</button>
    <dialog aria-labelledby="${book.slug}-cue">
      <div class="controls"><small>${esc(book.title)} · Day 3</small><button type="button" class="done" autofocus>Close</button></div>
      <h2 lang="es" id="${book.slug}-cue">${esc(prompt)}</h2><p>${esc(translation)}</p>
      <div class="choices">${pair}</div>
      <div class="controls"><button type="button" class="switch">Switch sides</button>
        <button type="button" class="reveal" aria-pressed="false">Show captions</button></div>
      <p class="hint">${esc(move)}</p>
    </dialog>
    ${rows.join('')}<details class="sources"><summary>Photograph credits</summary>${sources}</details><details><summary>Edition fingerprint for ${esc(book.title)}</summary><code>${version}</code></details></section>`;
}

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src data:; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<meta name="robots" content="noindex"><title>Beibei Libros · Listening proof · ${esc(theme)}</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#18384b;font:17px/1.5 system-ui,sans-serif}main{max-width:1120px;margin:auto;padding:24px}header{border-top:7px solid #116550;padding:22px 0}header p{max-width:76ch}h1,h2,h3,p{margin:0 0 8px}h1,h2{line-height:1.12;letter-spacing:-.03em;font-size:clamp(32px,4vw,48px)}small{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#116550;font-weight:700}h3{font-size:22px;line-height:1.25}nav{background:#eaf4ef;display:flex;gap:10px 20px;flex-wrap:wrap;padding:16px}a,summary{color:#105c4b;font-weight:650;cursor:pointer;text-underline-offset:4px}section{padding:34px 0 12px}article{padding:20px 0;display:grid;grid-template-columns:1.15fr 1fr 1fr;align-items:center;gap:24px;border-top:1px solid #bdcec7}article>*{min-width:0}img{display:block;width:100%;height:228px;object-fit:contain;background:#f5f6f4}audio{width:100%;max-width:320px}details{padding:12px 0;border-bottom:4px solid #e8bd60;overflow-wrap:anywhere}section:target h2{color:#116550}@media(max-width:850px){article{grid-template-columns:1fr 1fr}article>.plate{grid-column:1/-1}}@media(max-width:580px){main{padding:16px}article{grid-template-columns:1fr;gap:14px}audio{max-width:none}}
.response{grid-column:1/-1;display:flex;gap:12px;align-items:center;flex-wrap:wrap}.response input{flex:1;min-width:min(245px,100%)}select,input,button{font:inherit;color:inherit;border:1px solid #7a9b93;border-radius:6px;padding:9px;background:white}button{cursor:pointer;background:#105c4b;color:white}.response label{font-weight:600;display:flex;align-items:center;flex-wrap:wrap;gap:10px}span.active{background:#ffe384;outline:2px solid #a17809;border-radius:2px}.actions{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;background:#fff;padding:9px 0;border-bottom:1px solid #bdcec7}input{max-width:100%}audio{display:block}.photo-credit{display:block;margin:10px 0;letter-spacing:0;text-transform:none}section{scroll-margin-top:80px}@media(max-width:580px){.actions{font-size:14px}.response label{font-size:15px}section{scroll-margin-top:120px}}
dialog{width:min(940px,96vw);max-width:96vw;max-height:94dvh;border:0;padding:clamp(12px,2vw,28px);color:inherit;border-radius:16px;overscroll-behavior:contain}
dialog::backdrop{background:#102f3de0}dialog h2{font-size:clamp(24px,4.6vw,40px);margin-top:12px}
.choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(6px,2vw,24px);margin:16px 0}
.choices figure{margin:0;min-width:0;text-align:center}.choices img{width:100%;height:min(34vh,34vw);object-fit:contain;display:block;background:#f3f4ed;border-radius:10px}
.choices figcaption{padding-top:8px;font-size:clamp(14px,1.6vw,19px);overflow-wrap:anywhere}
.controls{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.controls button{min-height:44px}
.controls .done,.controls .reveal{background:#edf6f2;color:#105c4b}.hint{margin:16px 0 0;color:#345461}
.rehearse{margin:6px 0 14px}button:focus-visible{outline:3px solid #cc8214;outline-offset:2px}
@media(max-width:420px){.controls button{font-size:14px;padding:8px}}
</style><main id="top"><header><small>Beibei Libros · Private review · Not for distribution</small><h1>Listen with the picture in view</h1>
<p>Play the page, then its word card. Does the recording say what is printed? Could a child see what the word means? Note the title, page and correction. Check both languages, pacing and picture accuracy. Do not record child information.</p>
<p>Start with El Gato. Try the two pictures with a partner. Switch sides before showing the captions. Animals can change from one page to the next. Then choose a response for each page. Save your notes before closing or reloading. Reopen them in a fresh tab to continue. Feedback stays on your device and never grants publication approval.</p>
<p><button id="resume" type="button">Open saved notes</button>
<input id="saved" type="file" hidden accept=".json,application/json">
<span id="result" role="status"></span></p></header>
<nav aria-label="Jump to a book">${books.map((book) => `<a lang="es" href="#${book.slug}">${esc(book.title)}</a>`).join('')}</nav>
<div class="actions"><a href="#top">Books ↑</a><output aria-live="polite">0 of ${books.length * 7} checked</output><button id="download">Save review notes</button></div>
${books.map(section).join('')}</main>
<script>
for (const dialog of document.querySelectorAll('dialog')) {
  const book = dialog.closest('section');
  const pair = dialog.querySelector('.choices');
  const cards = [...pair.children];
  const reveal = dialog.querySelector('.reveal');
  function captions(visible) {
    for (const card of cards) {
      card.querySelector('figcaption').hidden = !visible;
      const photo = card.querySelector('img');
      photo.alt = visible ? photo.dataset.caption : 'Picture ' + (card === pair.firstElementChild ? 'one' : 'two');
    }
    reveal.setAttribute('aria-pressed', String(visible));
    reveal.textContent = visible ? 'Hide captions' : 'Show captions';
  }
  book.querySelector('.rehearse').onclick = () => {
    for (const audio of document.querySelectorAll('audio')) if (!audio.paused) audio.pause();
    for (const card of cards) {
      if (card.querySelector('img')) continue;
      const photo = book.querySelector('article[data-page="' + card.dataset.photo + '"] img').cloneNode();
      photo.dataset.caption = photo.alt;
      card.prepend(photo);
    }
    pair.replaceChildren(...cards);
    captions(false);
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  dialog.querySelector('.switch').onclick = () => {
    pair.append(pair.firstElementChild);
    captions(false);
  };
  reveal.onclick = () => captions(reveal.getAttribute('aria-pressed') === 'false');
  dialog.querySelector('.done').onclick = () => dialog.close();
}
const rows = [...document.querySelectorAll('article')];
const notes = () => rows.map(row => {
  const section = row.closest('section');
  return {book: section.id, edition: section.dataset.version, page: Number(row.dataset.page),
    finding: row.querySelector('select').value, comment: row.querySelector('input').value.trim()};
});
function updateCount() {
  document.querySelector('output').textContent = notes().filter(n => n.finding !== 'Unchecked').length + ' of ' + rows.length + ' checked';
}
document.addEventListener('change', updateCount);
const input = document.getElementById('saved');
const result = document.getElementById('result');
document.getElementById('resume').onclick = () => input.click();
input.onchange = async () => {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new Error();
    const record = JSON.parse(await file.text());
    const current = notes();
    // Validate every row before updating the first control.
    if (record.purpose !== 'Feedback only' || !Array.isArray(record.notes) || record.notes.length !== rows.length ||
      !record.notes.every((n,i) => n.book === current[i].book && n.page === current[i].page &&
      n.edition === current[i].edition && typeof n.comment === 'string' && n.comment.length <= 400 &&
      ['Clear','Needs a change','Unchecked','Unsure'].includes(n.finding))) throw new Error();
    if (current.some(n=>n.finding !== 'Unchecked' || n.comment)) {
      result.textContent = 'Keep your current work. Open a fresh tab to load the saved file.';
      return;
    }
    record.notes.forEach((n,i) => {
      rows[i].querySelector('input').value = n.comment;
      rows[i].querySelector('select').value = n.finding;
    });
    updateCount();
    result.textContent = 'Notes restored. Continue with the next unchecked picture.';
  } catch {
    result.textContent = 'Choose the saved JSON file for this exact edition. Your notes are unchanged.';
  }
};
document.getElementById('download').onclick = () => {
  const file = new Blob([JSON.stringify({purpose:'Feedback only', notes:notes()}, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = '${theme}-feedback.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
for (const player of document.querySelectorAll('audio')) {
  const words = [...player.parentElement.querySelectorAll('[data-time]')];
  function mark() {
    const ms = player.currentTime * 1000;
    for (const word of words) {
      const [start,end] = word.dataset.time.split(',').map(Number);
      word.classList.toggle('active', !player.paused && start <= ms && ms < end);
    }
    if (!player.paused) requestAnimationFrame(mark);
  }
  player.addEventListener('play', mark);
  player.addEventListener('pause', () => words.forEach(w => w.classList.remove('active')));
}
document.addEventListener('play', (event) => {
  for (const clip of document.querySelectorAll('audio')) if (clip !== event.target && !clip.paused) clip.pause();
}, true);
</script></html>`;
fs.writeFileSync(dest, html, { mode: 0o600, flag: 'wx' });
console.log(`${books.length} titles → ${dest}`);
