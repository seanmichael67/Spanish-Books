const credits = require('../../site/data/animales-credits.json');
const { esc } = require('./text');

function attribution(book, image, compact = false) {
  const photo = credits[book.slug]?.[image];
  if (!photo?.licenseUrl) return '';
  const title = compact ? 'Duck photo' : photo.title;
  const note = compact ? 'detail' : photo.changes;
  return `<small class="photo-credit"><a href="${esc(photo.source)}" rel="noreferrer">${esc(title)}</a> · ${esc(photo.credit)} · ${esc(note)} · <a href="${esc(photo.licenseUrl)}" rel="noreferrer">${esc(photo.license)}</a></small>`;
}

module.exports = { attribution };
