#!/usr/bin/env node
/*
 * Promotes an approved nightly book candidate from preschool-books into
 * Spanish-Books (extra-books.json + image-prompts.json + books/<folder>/).
 *
 * Usage:
 *   node site/scripts/promote-nightly-book.js /home/cryptonovado/Projects/preschool-books/daily/week-222-...
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const EXTRA_PATH = path.join(ROOT, 'site', 'data', 'extra-books.json');
const PROMPTS_PATH = path.join(ROOT, 'site', 'data', 'image-prompts.json');

const targetDir = process.argv[2];
if (!targetDir) {
  console.error('Usage: node site/scripts/promote-nightly-book.js <candidate-folder>');
  process.exit(1);
}

const candidateFile = path.join(targetDir, 'beibei-libros-candidate.json');
if (!fs.existsSync(candidateFile)) {
  console.error('Missing beibei-libros-candidate.json in', targetDir);
  process.exit(1);
}

const raw = fs.readFileSync(candidateFile);
const reviewFile = path.join(targetDir, 'review-required.json');
if (!fs.existsSync(reviewFile)) throw new Error('Missing editorial review');
const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
const digest = require('crypto').createHash('sha256').update(raw).digest('hex');
if (review.quality_passed !== true || review.fallback !== false || !Array.isArray(review.quality_issues) ||
    review.quality_issues.length || review.status !== 'approved' || review.publication !== 'approved' ||
    typeof review.reviewer !== 'string' || !review.reviewer.trim() || review.candidate_sha256 !== digest) {
  throw new Error('Held: quality, named approval and candidate SHA-256 must match before import');
}
const candidate = JSON.parse(raw);
const book = candidate.book;
const prompts = candidate.image_prompts;

const safeName = (s) => typeof s === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
if (!book || !safeName(book.slug) || !safeName(book.folder) || !Array.isArray(book.pages) || book.pages.length !== 7 ||
    !Array.isArray(book.vocab) || book.vocab.length !== 6 || book.art !== 'photo') {
  console.error('Invalid candidate book schema in', candidateFile);
  process.exit(1);
}
if (!Array.isArray(prompts) || prompts.length !== book.pages.length) {
  console.error('image_prompts length must match pages length');
  process.exit(1);
}

const extraDoc = JSON.parse(fs.readFileSync(EXTRA_PATH, 'utf8'));
const promptsDoc = JSON.parse(fs.readFileSync(PROMPTS_PATH, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/books.json'), 'utf8'));
if ([...catalog, ...extraDoc.books].some((b) => b.slug === book.slug || b.folder === book.folder) ||
    Object.hasOwn(promptsDoc.books, book.folder) || fs.existsSync(path.join(ROOT, 'books', book.folder))) {
  throw new Error(`Duplicate book or folder: ${book.slug} (${book.folder})`);
}

extraDoc.books.push(book);
promptsDoc.books[book.folder] = prompts;
fs.writeFileSync(EXTRA_PATH, JSON.stringify(extraDoc, null, 1) + '\n');
fs.writeFileSync(PROMPTS_PATH, JSON.stringify(promptsDoc, null, 1) + '\n');

fs.mkdirSync(path.join(ROOT, 'books', book.folder, 'images'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'books', book.folder, 'audio'), { recursive: true });

console.log(`Promoted "${book.title}" (${book.slug} -> ${book.folder})`);
console.log('Next steps:');
console.log('  1. node site/scripts/import-books.js');
console.log(`  2. python3 site/scripts/generate-waiting-images.py --only ... (or run all waiting)`);
console.log('  3. python3 site/scripts/make-audio.py && python3 site/scripts/make-timings.py');
console.log('  4. node site/scripts/import-books.js && python3 site/scripts/make-thumbs.py && npm run build');
