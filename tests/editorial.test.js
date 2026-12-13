const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { books, getBook, config } = require('../api/_lib/catalog');
const { renderPrintable } = require('../api/_lib/print');
const animals = books.filter((b) => b.theme === 'animales');
const expected = ['el-oso', 'el-gato', 'el-perro', 'el-conejo', 'el-caballo', 'la-vaca', 'el-pato', 'la-oveja'];

test('a held or failed draft cannot change either input or create media directories', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'libros-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['site/data', 'site/scripts', 'books', 'draft'])
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  const script = 'site/scripts/promote-nightly-book.js';
  fs.copyFileSync(path.resolve(__dirname, '..', script), path.join(root, script));
  const put = (name, data) => fs.writeFileSync(path.join(root, name), JSON.stringify(data));
  const read = (name) => fs.readFileSync(path.join(root, 'site/data', name + '.json'), 'utf8');
  put('site/data/books.json', books);
  put('site/data/extra-books.json', { books: [] });
  put('site/data/image-prompts.json', { books: {} });
  const book = { ...getBook('el-gato'), slug: 'example', folder: 'week-999-example' };
  const candidate = { book, image_prompts: book.pages.map((p) => p.es) };
  put('draft/beibei-libros-candidate.json', candidate);
  const run = () => spawnSync(process.execPath, [script, 'draft'], { cwd: root, encoding: 'utf8' });
  const digest = () => crypto.createHash('sha256').update(JSON.stringify(candidate)).digest('hex');
  const ok = {
    quality_passed: true,
    quality_issues: [],
    fallback: false,
    status: 'approved',
    publication: 'approved',
    reviewer: 'Fixture reviewer',
    candidate_sha256: digest(),
  };
  for (const change of [
    null,
    { quality_passed: false },
    { fallback: true },
    { status: 'candidate' },
    { publication: 'held' },
    { quality_issues: ['duplicate'] },
    { reviewer: '' },
    { candidate_sha256: 'stale' },
  ]) {
    if (change) put('draft/review-required.json', { ...ok, ...change });
    assert.notEqual(run().status, 0);
    assert.equal(read('extra-books'), '{"books":[]}');
    assert.equal(read('image-prompts'), '{"books":{}}');
    assert.deepEqual(fs.readdirSync(path.join(root, 'books')), []);
  }
  for (const change of [
    { folder: '../outside' },
    { slug: 'el-oso' },
    { folder: 'week-01-el-oso' },
    { pages: book.pages.slice(1) },
  ]) {
    candidate.book = { ...book, ...change };
    put('draft/beibei-libros-candidate.json', candidate);
    put('draft/review-required.json', { ...ok, candidate_sha256: digest() });
    assert.notEqual(run().status, 0);
    assert.equal(read('extra-books'), '{"books":[]}');
    assert.equal(read('image-prompts'), '{"books":{}}');
  }
  candidate.book = book;
  put('draft/beibei-libros-candidate.json', candidate);
  put('draft/review-required.json', ok);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(read('extra-books')).books[0].slug, book.slug);
  assert.notEqual(run().status, 0);
});

test('El Gato opens the sample; each of the eight teachers’ sheets uses two real pages and five daily cues', () => {
  assert.equal(config.freeSampleBook, 'el-gato');
  assert.deepEqual(
    animals.map((b) => b.slug),
    expected,
  );
  for (const book of animals) {
    const html = renderPrintable({ title: book.title, books: [book], lessonsOnly: true });
    assert.equal((html.match(/<section class="sheet /g) || []).length, 1, book.slug);
    assert.equal((html.match(/<img /g) || []).length, 2);
    assert.equal((html.match(/<tr>/g) || []).length, 5);
    assert.match(html, /<svg /);
    assert.ok(html.includes('/libros/' + book.slug + '/'));
    assert.ok(html.includes('At home') && html.includes('Next week'));
    if (book.slug === 'el-gato') assert.ok(html.includes('¿Cuál juega?') && html.includes('El gato duerme.'));
  }
});

test('a preschool pack celebrates participation without requiring speech or independent reading', () => {
  const html = renderPrintable({ title: 'Animales', books: animals });
  assert.ok(html.includes('¡Disfruto los cuentos en español!'));
  assert.equal((html.match(/Optional: trace/g) || []).length, animals.length);
  assert.ok(!html.includes('Say each word out loud'));
});

test('human sign-off must match the reviewed version and all disciplines', () => {
  const { validateBook, signedOff } = require('../site/scripts/check-lessons');
  const lesson = require('../site/data/lessons.json')['el-gato'];
  const book = getBook('el-gato');
  const version = validateBook(book, lesson);
  const example = {
    educator: 'Test',
    rightsReviewer: 'Test Rights',
    evidence: 'Test only',
    date: '2026-01-01',
    language: true,
    pictures: true,
    listening: true,
    rights: true,
    print: true,
    version,
  };
  assert.ok(signedOff(example, version));
  assert.ok(!signedOff(undefined, version));
  assert.ok(!signedOff({ ...example, educator: ' TEST RIGHTS ' }, version));
  assert.ok(!signedOff({ ...example, date: '2999-01-01' }, version));
  assert.ok(!signedOff({ ...example, version: undefined }, undefined));
  assert.ok(!signedOff({ ...example, rights: false }, version));
  assert.ok(!signedOff({ ...example, date: '2026-02-31' }, version));
  assert.ok(!signedOff(example, validateBook(book, { ...lesson, goal: 'Different goal' })));
  const original = process.env.SITE_URL;
  try {
    process.env.SITE_URL = 'https://another-edition.invalid';
    assert.ok(!signedOff(example, validateBook(book, lesson)), 'a changed QR destination needs review');
  } finally {
    if (original === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = original;
  }
  assert.equal(getBook('el-oso').pages[3].image, 'page-03-fws.webp');
});

test('all preschool builds have aligned lesson assets; new, unmapped and drifted titles fail closed', () => {
  const { validateBook, validateCatalog } = require('../site/scripts/check-lessons');
  const lessons = require('../site/data/lessons.json');
  validateCatalog(books);
  assert.throws(
    () => validateCatalog([...books, { ...animals[1], theme: 'agua', slug: 'brand-new' }]),
    /brand-new/,
  );
  assert.throws(() => validateCatalog([...books, animals[1]]), /Duplicate.*el-gato/);
  for (const change of [
    (b) => (b.title = 'Other'),
    (b) => (b.vocab[1].audio = b.vocab[0].audio),
    (b) => (b.pages[3].audio = b.pages[1].audio),
    (b) => (b.pages[0].image = b.pages[1].image),
    (b) => b.vocab.pop(),
    (b) => (b.pages[3].timing = []),
    (b) => (b.pages[4].image = 'missing.webp'),
    (b) => (b.vocab[3].es = 'unmapped'),
    (b) => (b.pages[5].es = 'El gato mira.'),
    (b) => (b.vocab[1].audio = null),
    (b, l) => l.days.pop(),
    (b, l) => (l.targets[0] = l.targets[1]),
    (b, l) => (l.home = ''),
  ]) {
    const book = structuredClone(getBook('el-gato'));
    const lesson = structuredClone(lessons[book.slug]);
    change(book, lesson);
    assert.throws(() => validateBook(book, lesson), /el-gato/);
  }
});

test('release preflight requires current human evidence for each modeled title', () => {
  const { validateCatalog } = require('../site/scripts/check-lessons');
  assert.throws(
    () => validateCatalog(books, { release: true, reviews: {} }),
    /Editorial review required: .*el-gato/,
  );
});

test('Animales keeps the corrected feeding example, wildlife plates, captions and cover readings together', () => {
  const { vocabImages } = require('../api/_lib/text');
  const duck = getBook('el-pato');
  const page = duck.pages[4];
  assert.equal(page.es, 'El pato come pasto.');
  assert.equal(page.en, 'The duck eats grass.');
  assert.equal(page.audio, 'page-04-fix.mp3');
  assert.equal(page.image, 'page-04-grass.webp');
  assert.equal(vocabImages(duck).pasto, page.image);
  assert.deepEqual(
    duck.vocab.find((w) => w.es === 'pasto'),
    { es: 'pasto', en: 'grass', emoji: '🌱', audio: 'word-pasto.mp3' },
  );
  assert.ok(!duck.vocab.some((w) => w.es === 'pan'));
  assert.deepEqual(page.timing.at(-1), [1017, 1503]);
  const proof = renderPrintable({ title: 'El Pato', books: [duck] });
  assert.ok((proof.match(/Bernard DUPONT/g) || []).length >= 3);
  assert.match(proof, /creativecommons.org\/licenses\/by-sa\/2.0/);
  for (const book of animals) assert.equal(book.pages[0].audio, 'page-00-bilingual.mp3');
  const bear = getBook('el-oso');
  assert.equal(bear.thumbnail, 'thumb-wild.webp');
  assert.equal(bear.pages[4].image, 'page-04-wild.webp');
});

test('all selected photographs, thumbnails and recordings match their sources and printed credits', () => {
  const credits = require('../site/data/animales-credits.json');
  const audio = require('../site/data/animales-audio.json');
  const { lessons } = require('../api/_lib/lessons');
  const { validateBook } = require('../site/scripts/check-lessons');
  const originals = new Set();
  for (const b of animals) {
    const images = credits[b.slug];
    assert.equal(Object.keys(images).length, 8);
    assert.equal(Object.keys(audio.books[b.slug]).length, 13);
    assert.equal(images[b.thumbnail].originalSha256, images[b.pages[0].image].originalSha256);
    const html = renderPrintable({ title: b.title, books: [b] });
    for (const [i, page] of b.pages.entries()) {
      const entry = images[page.image];
      assert.ok(entry.credit && entry.source.startsWith('https://') && entry.license);
      originals.add(entry.originalSha256);
      if (!entry.license.startsWith('CC BY')) continue;
      const copies = 3 + Number(lessons[b.slug].targets.some(([, p]) => p === i));
      assert.equal(html.split('commons.wikimedia.org/?curid=' + entry.commonsId).length - 1, copies);
      assert.ok(html.includes(entry.licenseUrl));
    }
    // Falling back to a real file from a retired edition must still stop this build.
    const book = structuredClone(b);
    book.pages[1].image = 'page-01.webp';
    assert.throws(() => validateBook(book, lessons[b.slug]), /missing photograph source/);
    book.pages[1].image = b.pages[1].image;
    book.pages[0].audio = 'page-00.mp3';
    assert.throws(() => validateBook(book, lessons[b.slug]), /recording needs a source review/);
  }
  assert.equal(originals.size, 56);
});

test('review requires two different reviewers and a nonfuture date', () => {
  const { signedOff } = require('../site/scripts/check-lessons');
  const approval = {
    educator: 'A',
    rightsReviewer: 'B',
    date: '2026-01-01',
    evidence: 'sample',
    version: 'only-for-test',
    language: true,
    pictures: true,
    listening: true,
    rights: true,
    print: true,
  };
  assert.ok(!signedOff({ ...approval, rightsReviewer: ' a ' }, approval.version));
  assert.ok(!signedOff({ ...approval, date: '2999-12-31' }, approval.version));
});

test('timings cannot be missing, negative, inverted or overlapping even when both inputs agree', () => {
  const { validateBook } = require('../site/scripts/check-lessons');
  const book = structuredClone(getBook('el-gato'));
  const lesson = require('../site/data/lessons.json')['el-gato'];
  const source = require('../site/data/timings.json')[book.folder + '/0'];
  const original = source.w;
  try {
    for (const w of [
      [[1, 2]],
      [
        [-1, 1],
        [2, 3],
      ],
      [
        [1, 2],
        [3, 3],
      ],
      [
        [1, 3],
        [2, 4],
      ],
    ]) {
      source.w = book.pages[0].timing = w;
      assert.throws(() => validateBook(book, lesson), /one ordered time range/);
    }
  } finally {
    source.w = original;
  }
});
