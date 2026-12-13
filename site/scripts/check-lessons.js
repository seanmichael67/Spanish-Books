// The legacy queue only shrinks. New titles must pass the same checks as Animales.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const credits = require('../data/animales-credits.json');
const audio = require('../data/animales-audio.json');
const { books, isFreeBook, config, packs } = require('../../api/_lib/catalog');
const { readerUrl } = require('../../api/_lib/lessons');
const { vocabImages } = require('../../api/_lib/text');
const lessons = require('../data/lessons.json');
const legacy = new Set(require('../data/legacy-review-queue.json'));
const timings = require('../data/timings.json');
const signoffs = require('../data/editorial-signoffs.json');
// A change to shared teaching copy, picture selection or print layout reopens review.
const printVersion = crypto.createHash('sha256');
printVersion.update(fs.readFileSync(path.join(__dirname, '../src/qr.js')));
for (const file of ['lessons', 'print', 'print-css', 'text', 'photo-credits']) {
  printVersion.update(fs.readFileSync(path.join(__dirname, `../../api/_lib/${file}.js`)));
}
for (const file of [
  'build.js',
  'src/reader.js',
  'src/site.js',
  'src/styles.css',
  'scripts/proof-animales.js',
  'scripts/review-lessons.js',
  'scripts/teacher-review.py',
  'marketing/fonts/Andika-Regular.ttf',
  'marketing/fonts/Fredoka-SemiBold.ttf',
  'marketing/fonts/Fredoka-Bold.ttf',
  'scripts/import-books.js',
  'data/themes.json',
  'data/text-fixes.json',
]) {
  printVersion.update(fs.readFileSync(path.join(__dirname, '..', file)));
}
const template = printVersion.digest('hex');

const text = (s) => typeof s === 'string' && !!s.trim();
const words = (s) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .match(/[\p{L}\p{N}]+/gu) || [];
const contains = (s, w) => ` ${words(s).join(' ')} `.includes(` ${words(w).join(' ')} `);

function validateBook(book, lesson) {
  const check = (ok, why) => {
    if (!ok) throw new Error(`${book.slug}: ${why}`);
  };
  check(lesson && [lesson.goal, lesson.home, lesson.revisit].every(text), 'missing goal, home or follow-up');
  check(
    lesson.days?.length === 5 && lesson.days.every((d) => Array.isArray(d) && d.length === 3 && d.every(text)),
    'need five bilingual cues with teacher moves',
  );
  check(
    book.art === 'photo' && book.pages.length === 7 && book.vocab.length === 6,
    'need seven photo pages and six words',
  );
  check(
    [book.slug, book.folder].every((s) => text(s) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)),
    'invalid slug or folder',
  );
  check(book.title === book.pages[0].es && book.titleEn === book.pages[0].en, 'cover must match both titles');
  check(new Set(book.pages.map((p) => p.image)).size === 7, 'need seven different page pictures');
  check(
    new Set([...book.pages, ...book.vocab].map((p) => p.audio)).size === 13,
    'need separate page and word clips',
  );
  const hash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        template,
        readerUrl(book),
        isFreeBook(book),
        config,
        packs.find((p) => p.theme === book.theme),
        book,
        lesson,
        credits[book.slug],
        audio.books[book.slug] && [audio.books[book.slug], audio.voices, audio.method, audio.sources],
      ]),
    );
  function media(dir, name) {
    check(
      text(name) && path.basename(name) === name && name.endsWith(dir === 'audio' ? '.mp3' : '.webp'),
      `invalid ${dir} reference`,
    );
    const file = path.join(__dirname, '../../books', book.folder, dir, name);
    check(fs.existsSync(file) && fs.statSync(file).size > 0, `missing ${name}`);
    const bytes = fs.readFileSync(file);
    hash.update(bytes);
    if (dir === 'audio') {
      if (book.theme === 'animales') {
        const clip = audio.books[book.slug]?.[name];
        check(
          clip &&
            Object.hasOwn(audio.sources, clip.source) &&
            clip.sha256 === crypto.createHash('sha256').update(bytes).digest('hex'),
          'recording needs a source review: ' + name,
        );
      }
      return;
    }
    // A photographic style tag alone cannot establish where the picture came from.
    const proof = credits[book.slug]?.[name];
    check(
      proof &&
        [proof.credit, proof.license, proof.source].every(text) &&
        /^https:\/\//.test(proof.source) &&
        /^[a-f0-9]{64}$/.test(proof.originalSha256),
      'missing photograph source: ' + name,
    );
    check(
      proof.sha256 === crypto.createHash('sha256').update(bytes).digest('hex'),
      'picture changed since source review: ' + name,
    );
    if (/^CC BY/.test(proof.license)) {
      const licensePath = proof.license.toLowerCase().replace(/^cc /, '').replace(' ', '/');
      check(
        [proof.title, proof.changes].every(text) &&
          Number.isSafeInteger(proof.commonsId) &&
          proof.commonsId > 0 &&
          proof.licenseUrl === 'https://creativecommons.org/licenses/' + licensePath + '/',
        'incomplete attribution: ' + name,
      );
    } else {
      check(
        ['Public domain', 'Public domain (US)', 'CC0'].includes(proof.license),
        'review photograph terms: ' + name,
      );
    }
  }
  media('images', book.thumbnail || 'thumb.webp');
  book.pages.forEach((page, i) => {
    const source = timings[`${book.folder}/${i}`];
    check(text(page.es) && text(page.en), `page ${i} needs both languages`);
    check(
      page.timing?.length &&
        source?.text === (page.say || page.es) &&
        JSON.stringify(source.w) === JSON.stringify(page.timing),
      `page ${i} needs aligned timings`,
    );
    check(
      page.timing.length === words(page.say || page.es).length &&
        page.timing.every(
          (range, j) =>
            Array.isArray(range) &&
            range.length === 2 &&
            range.every(Number.isSafeInteger) &&
            range[0] >= (j ? page.timing[j - 1][1] : 0) &&
            range[1] > range[0],
        ),
      `page ${i} needs one ordered time range per spoken word`,
    );
    media('images', page.image);
    media('audio', page.audio);
  });
  for (const name of Object.keys(credits[book.slug] || {})) {
    check(
      name === (book.thumbnail || 'thumb.webp') || book.pages.some((p) => p.image === name),
      'credited picture no longer selected: ' + name,
    );
  }
  const images = vocabImages(book);
  const body = book.pages.slice(1);
  check(new Set(Object.values(images)).size === 6, 'need six distinct picture cards');
  for (const w of book.vocab) {
    check(
      text(w.es) && text(w.en) && body.some((p) => p.image === images[w.es] && contains(p.es, w.es)),
      `review word and picture: ${w.es}`,
    );
    media('audio', w.audio);
  }
  check(
    lesson.targets?.length === 2 &&
      lesson.targets[0][0] !== lesson.targets[1][0] &&
      lesson.targets[0][1] !== lesson.targets[1][1],
    'need two contrasting pictures',
  );
  for (const [word, index] of lesson.targets) {
    const page = book.pages[index];
    check(
      Number.isInteger(index) && index > 0 && page && images[word] === page.image && contains(page.es, word),
      `check contrast: ${word}`,
    );
  }
  return hash.digest('hex');
}

function validateCatalog(catalog, { release = false, reviews = signoffs } = {}) {
  const versions = {};
  const seen = new Set();
  for (const book of catalog) {
    if (seen.has(book.slug)) throw new Error(`Duplicate book: ${book.slug}`);
    seen.add(book.slug);
    if (legacy.has(book.slug) && book.theme !== 'animales' && !lessons[book.slug]) continue;
    versions[book.slug] = validateBook(book, lessons[book.slug]);
  }
  for (const key of Object.keys(lessons)) {
    if (!Object.hasOwn(versions, key)) throw new Error(`Orphan lesson: ${key}`);
  }
  if (release) {
    const pending = Object.keys(versions).filter((slug) => !signedOff(reviews[slug], versions[slug]));
    if (pending.length) throw new Error(`Editorial review required: ${pending.join(', ')}`);
  }
  return versions;
}

function signedOff(record, version) {
  return (
    typeof version === 'string' &&
    /^[a-f0-9]{64}$/.test(version) &&
    record?.version === version &&
    [record.educator, record.rightsReviewer, record.evidence].every(text) &&
    record.educator.trim().toLowerCase() !== record.rightsReviewer.trim().toLowerCase() &&
    record.date <= new Date().toISOString().slice(0, 10) &&
    /^\d{4}-\d{2}-\d{2}$/.test(record.date) &&
    Number.isFinite(Date.parse(record.date)) &&
    new Date(record.date).toISOString().slice(0, 10) === record.date &&
    ['language', 'pictures', 'listening', 'rights', 'print'].every((k) => record[k] === true)
  );
}

if (require.main === module) {
  const versions = validateCatalog(books);
  const pending = [];
  for (const [slug, version] of Object.entries(versions)) {
    const ready = signedOff(signoffs[slug], version);
    console.log(`${slug} ${version} ${ready ? 'review recorded' : 'review pending'}`);
    if (!ready) pending.push(slug);
  }
  console.log(
    `Structure checked: ${Object.keys(versions).length}; pending human review: ${pending.length}; legacy queue: ${legacy.size}`,
  );
  if (process.argv.includes('--release') && pending.length) process.exitCode = 1;
}
module.exports = { validateBook, validateCatalog, signedOff };
