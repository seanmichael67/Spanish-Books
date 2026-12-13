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
  for (const dir of ['site/data', 'site/scripts', 'books', 'draft']) fs.mkdirSync(path.join(root, dir), { recursive: true });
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
  const ok = { quality_passed: true, quality_issues: [], fallback: false, status: 'approved', publication: 'approved',
    reviewer: 'Fixture reviewer', candidate_sha256: digest() };
  for (const change of [null, { quality_passed: false }, { fallback: true }, { status: 'candidate' }, { publication: 'held' },
    { quality_issues: ['duplicate'] }, { reviewer: '' }, { candidate_sha256: 'stale' }]) {
    if (change) put('draft/review-required.json', { ...ok, ...change });
    assert.notEqual(run().status, 0);
    assert.equal(read('extra-books'), '{"books":[]}');
    assert.equal(read('image-prompts'), '{"books":{}}');
    assert.deepEqual(fs.readdirSync(path.join(root, 'books')), []);
  }
  for (const change of [{ folder: '../outside' }, { slug: 'el-oso' }, { folder: 'week-01-el-oso' }, { pages: book.pages.slice(1) }]) {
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
  assert.deepEqual(animals.map((b) => b.slug), expected);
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
  const example = { educator: 'Test', rightsReviewer: 'Test', evidence: 'Test only', date: '2026-01-01',
    language: true, pictures: true, listening: true, rights: true, print: true, version };
  assert.ok(signedOff(example, version));
  assert.ok(!signedOff(undefined, version));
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
  assert.throws(() => validateCatalog([...books, { ...animals[1], theme: 'agua', slug: 'brand-new' }]), /brand-new/);
  assert.throws(() => validateCatalog([...books, animals[1]]), /Duplicate.*el-gato/);
  for (const change of [b => b.title = 'Other', b => b.vocab[1].audio = b.vocab[0].audio,
    b => b.pages[3].audio = b.pages[1].audio, b => b.pages[0].image = b.pages[1].image,
    b => b.vocab.pop(), b => b.pages[3].timing = [], b => b.pages[4].image = 'missing.webp',
    b => b.vocab[3].es = 'unmapped', b => b.pages[5].es = 'El gato mira.', b => b.vocab[1].audio = null,
    (b, l) => l.days.pop(), (b, l) => l.targets[0] = l.targets[1], (b, l) => l.home = '']) {
    const book = structuredClone(getBook('el-gato'));
    const lesson = structuredClone(lessons[book.slug]);
    change(book, lesson);
    assert.throws(() => validateBook(book, lesson), /el-gato/);
  }
});

test('release preflight requires current human evidence for each modeled title', () => {
  const { validateCatalog } = require('../site/scripts/check-lessons');
  assert.throws(() => validateCatalog(books, { release: true, reviews: {} }), /Editorial review required: .*el-gato/);
});
