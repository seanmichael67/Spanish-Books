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

const candidate = JSON.parse(fs.readFileSync(candidateFile, 'utf8'));
const book = candidate.book;
const prompts = candidate.image_prompts;

if (!book || !book.slug || !book.folder || !Array.isArray(book.pages) || book.pages.length < 7) {
  console.error('Invalid candidate book schema in', candidateFile);
  process.exit(1);
}
if (!Array.isArray(prompts) || prompts.length !== book.pages.length) {
  console.error('image_prompts length must match pages length');
  process.exit(1);
}

const extraDoc = JSON.parse(fs.readFileSync(EXTRA_PATH, 'utf8'));
if (extraDoc.books.some((b) => b.slug === book.slug || b.folder === book.folder)) {
  console.error(`Book ${book.slug} (${book.folder}) already exists in site/data/extra-books.json`);
  process.exit(1);
}

extraDoc.books.push(book);
fs.writeFileSync(EXTRA_PATH, JSON.stringify(extraDoc, null, 1) + '\n');

const promptsDoc = JSON.parse(fs.readFileSync(PROMPTS_PATH, 'utf8'));
promptsDoc.books[book.folder] = prompts;
fs.writeFileSync(PROMPTS_PATH, JSON.stringify(promptsDoc, null, 1) + '\n');

fs.mkdirSync(path.join(ROOT, 'books', book.folder, 'images'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'books', book.folder, 'audio'), { recursive: true });

console.log(`Promoted "${book.title}" (${book.slug} -> ${book.folder})`);
console.log('Next steps:');
console.log('  1. node site/scripts/import-books.js');
console.log(`  2. python3 site/scripts/generate-waiting-images.py --only ... (or run all waiting)`);
console.log('  3. python3 site/scripts/make-audio.py && python3 site/scripts/make-timings.py');
console.log('  4. node site/scripts/import-books.js && python3 site/scripts/make-thumbs.py && npm run build');
