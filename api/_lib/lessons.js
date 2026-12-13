const { esc } = require('./text');
const { attribution } = require('./photo-credits');
const { isFreeBook, config } = require('./catalog');
const { makeQrSvg } = require('../../site/src/qr');
const lessons = require('../../site/data/lessons.json');

const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const moves = ['Notice', 'Act', 'Choose', 'Tell', 'Try it anew'];

function readerUrl(book) {
  // These are permanent reader links, never an API URL or a purchaser's private token.
  const base = new URL(process.env.SITE_URL || 'https://spanish-books.vercel.app').origin;
  const url = `${base}/libros/${book.slug}/`;
  if (Buffer.byteLength(url) > 106) throw new Error(`Reader URL too long for a printed QR: ${book.slug}`);
  return url;
}

function lessonSheet(book) {
  const lesson = lessons[book.slug];
  if (!lesson) return '';
  const url = readerUrl(book);
  const pictures = lesson.targets.map(([word, index]) => {
    const page = book.pages[index];
    return `<figure><img src="/media/${esc(book.slug)}/${esc(page.image)}" alt="${esc(page.en)}">
      <figcaption><small>p. ${index} · ${esc(word)}</small><b lang="es">${esc(page.es)}</b>${esc(page.en)}
        ${attribution(book, page.image, true)}</figcaption></figure>`;
  }).join('');
  const rows = lesson.days.map(([cue, translation, action], i) => `<tr>
    <th scope="row"><b lang="es">${days[i]}</b>${moves[i]}</th>
    <td><b lang="es">${esc(cue)}</b>${esc(translation)}</td><td>${esc(action)}</td></tr>`).join('');
  return `<section class="sheet lesson" lang="en" data-lesson="${esc(book.slug)}">
    <header><div><small>${esc(config.name)} &nbsp; / &nbsp; Five minutes a day &nbsp; / &nbsp; Ages 2–5</small>
      <h1 lang="es">${esc(book.title)}</h1><div>${esc(lesson.goal)}</div></div>
      <a href="${esc(url)}"><span><strong>${isFreeBook(book) ? 'Free read-aloud' : 'Preview · full audio with purchase'}</strong>${esc(url)}</span>${makeQrSvg(url, 92)}</a></header>
    <div class="pair">${pictures}</div>
    <table aria-label="Five days of shared reading"><tbody>${rows}</tbody></table>
    <div class="practice"><div><b>At home</b>${esc(lesson.home)}</div><div><b>Next week</b>${esc(lesson.revisit)}</div></div>
    <div class="foot">A look or gesture counts. Invite one word, then a phrase. Wait before helping. &nbsp; · &nbsp; ${esc(config.school)}</div>
  </section>`;
}

function quickStart(books) {
  const first = books.find((book) => book.slug === config.freeSampleBook) || books[0];
  return `<section class="sheet start" lang="en"><small>${esc(config.name)} &nbsp; / &nbsp; Teacher quick start</small>
    <h1>One book. Five minutes a day.</h1>
    <p>Try ${esc(first.title)} first. Cut out the picture pair or use the matching cards. Hide the labels and switch sides. The animals can change from page to page. Ask what looks different.</p>
    <ol>${books.map((book, i) => `<li><span>Sheet ${i + 2}</span><b lang="es">${esc(book.title)}</b>${esc(lessons[book.slug].goal)}</li>`).join('')}</ol>
    <div class="practice"><div><b>Read, pause, listen</b>Read the Spanish aloud or scan to listen. Use real objects for colors in grayscale. Use English for your own reference. Wait five seconds. Accept a look or gesture at 2–3, a word at 3–4 or a phrase at 4–5. Follow the child’s lead.</div>
    <div><b>Try it somewhere new</b>On Friday, try a different toy or picture. Notice: independently, with a cue, or not yet. Revisit next week. No names or scores needed. Share the home prompt, never a private purchase link.</div></div>
    <div class="foot">Codes open the reader, not a license. Use the printed cues offline. &nbsp; · &nbsp; ${esc(config.school)}</div></section>`;
}

module.exports = { lessons, lessonSheet, quickStart, readerUrl };
