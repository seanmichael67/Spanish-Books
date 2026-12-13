const credits = require('../../site/data/animales-credits.json');
const { esc } = require('./text');

function attribution(book, image, compact = false) {
  const photo = credits[book.slug]?.[image];
  if (!photo?.license.startsWith('CC BY')) return '';
  // Keep the source readable on a detached card, even with link annotations removed.
  const note = compact ? (photo.changes.includes('detail') ? 'WebP detail' : 'WebP') : photo.changes;
  return `<small class="photo-credit"><a href="${esc(photo.source)}" rel="noreferrer">${esc(photo.title)}</a> · ${esc(photo.credit)} · ${esc(note)} · <a href="${esc(photo.licenseUrl)}" rel="noreferrer">${esc(photo.license)}</a><span>commons.wikimedia.org/?curid=${photo.commonsId}</span></small>`;
}

module.exports = { attribution };
