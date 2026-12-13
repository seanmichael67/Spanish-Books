/*
 * The catalog: every book, theme and product the site knows about.
 * Used by the build script (to make the pages) AND by the /api functions
 * (to know what a customer bought). Prices come from site/site.config.json.
 */
const books = require('../../site/data/books.json');
const themes = require('../../site/data/themes.json');
const config = require('../../site/site.config.json');

const LIBRARY_ID = 'biblioteca';
const SCHOOL_ID = 'escuela';
const CLUB_ID = 'club';
const CLUB_ANNUAL_ID = 'club-anual';
const CLUB_SOFIA_ID = 'club-sofia';
const sofiaEnabled = process.env.ENABLE_SOFIA === 'true';

const ALL_ACCESS_IDS = [LIBRARY_ID, SCHOOL_ID, CLUB_ID, CLUB_ANNUAL_ID, CLUB_SOFIA_ID];
const RECURRING_IDS = [CLUB_ID, CLUB_ANNUAL_ID, CLUB_SOFIA_ID, SCHOOL_ID];

const booksByTheme = (themeId) => books.filter((b) => b.theme === themeId);

// A theme becomes a printable pack once it has a full set of 8 books.
const packs = themes
  .filter((t) => booksByTheme(t.id).length >= 8)
  .map((t) => ({
    id: 'pack-' + t.id,
    kind: 'pack',
    theme: t.id,
    name: `${t.en} Interactive & Printable Pack (${t.es})`,
    description: `${booksByTheme(t.id).length} interactive & printable Spanish books (${t.en}), with audio, picture vocabulary, flashcards and word tracing.`,
    priceCents: config.packPriceCents,
    books: booksByTheme(t.id).map((b) => b.slug),
  }));

const library = {
  id: LIBRARY_ID,
  kind: 'library',
  name: 'Biblioteca Completa: Lifetime Family Library',
  description: `Lifetime access to all ${books.length} interactive Spanish books, word games, and all ${packs.length} printable packs, plus every future release.`,
  priceCents: config.libraryPriceCents,
  books: packs.flatMap((p) => p.books),
};

// For preschools and language schools: every digital book & printable pack, annual per-campus licence.
const school = {
  id: SCHOOL_ID,
  kind: 'school',
  recurring: 'year',
  includesSofia: true,
  name: 'School Licence: all interactive & printable books for one school (1 year)',
  description: `All ${books.length} interactive books, ${sofiaEnabled ? 'Sofia AI classroom companion, ' : ''}and ${packs.length} printable packs for every classroom, teacher, and enrolled family at one school site.`,
  priceCents: config.schoolPriceCents,
  books: library.books,
};

// Monthly family membership: every interactive book & printable pack while active.
const club = {
  id: CLUB_ID,
  kind: 'club',
  recurring: 'month',
  name: 'Club de Lectura Monthly: every interactive book & printable pack',
  description: `Full access to all ${books.length} interactive Spanish books, word games, and all ${packs.length} printable packs, plus new releases. Cancel any time.`,
  priceCents: config.clubPriceCents,
  books: library.books,
};

// Annual family membership: best-value full year of digital + printables.
const clubAnnual = {
  id: CLUB_ANNUAL_ID,
  kind: 'club',
  recurring: 'year',
  name: 'Club de Lectura Annual: every interactive book & printable pack (1 year)',
  description: `Full year of all ${books.length} interactive Spanish books, word games, and all ${packs.length} printable packs, plus new releases.`,
  priceCents: config.clubAnnualPriceCents,
  books: library.books,
};

// Club + Sofia AI Tutor tier: unlimited conversational Spanish practice with Sofia after every book.
const clubSofia = {
  id: CLUB_SOFIA_ID,
  kind: 'club',
  recurring: 'month',
  includesSofia: true,
  name: 'Club + Sofia AI Tutor: unlimited books, printables & voice practice',
  description: `Everything in Club de Lectura plus unlimited conversational Spanish practice with Sofia after every book.`,
  priceCents: config.clubSofiaPriceCents,
  books: library.books,
};

// Deterministic freemium sampler:
// - First book of every theme (so every theme page has a full free read-along)
// - Second book of the 6 core starter themes
// - Explicit configured sample books
const STARTER_THEMES = ['silabas', 'animales', 'colores', 'comida', 'familia', 'cuentos'];
const freeSlugs = new Set();
for (const t of themes) {
  const list = booksByTheme(t.id);
  if (list[0]) freeSlugs.add(list[0].slug);
  if (STARTER_THEMES.includes(t.id) && list[1]) freeSlugs.add(list[1].slug);
}
if (config.freeSampleBook) freeSlugs.add(config.freeSampleBook);
if (config.freeSyllableSample) freeSlugs.add(config.freeSyllableSample);

const FREE_BOOK_SLUGS = [...freeSlugs];
const isFreeBook = (bookOrSlug) => {
  const slug = typeof bookOrSlug === 'string' ? bookOrSlug : bookOrSlug && bookOrSlug.slug;
  return freeSlugs.has(slug);
};

const products = [...packs, library, school, club, clubAnnual, clubSofia];
const getProduct = (id) => products.find((p) => p.id === id) || null;
const getBook = (slug) => books.find((b) => b.slug === slug) || null;
const getTheme = (id) => themes.find((t) => t.id === id) || null;

/** Does a list of purchased product ids permanently unlock this product? */
const owns = (purchased, productId) => purchased.includes(LIBRARY_ID) || purchased.includes(productId);

/** Does a list of purchased product ids include an active recurring tier? */
const hasSubscription = (purchased) => RECURRING_IDS.some((id) => purchased.includes(id));

/** Does a list of purchased product ids include Sofia AI? */
const hasSofiaAccess = (purchased) => purchased.includes(CLUB_SOFIA_ID) || purchased.includes(SCHOOL_ID);

/** Does a list of purchased product ids unlock a pack (either permanently or via recurring plan)? */
const hasPackOrAll = (purchased, productId) => owns(purchased, productId) || hasSubscription(purchased);

module.exports = {
  sofiaEnabled,
  books,
  themes,
  config,
  packs,
  library,
  school,
  club,
  clubAnnual,
  clubSofia,
  products,
  LIBRARY_ID,
  SCHOOL_ID,
  CLUB_ID,
  CLUB_ANNUAL_ID,
  CLUB_SOFIA_ID,
  ALL_ACCESS_IDS,
  RECURRING_IDS,
  FREE_BOOK_SLUGS,
  isFreeBook,
  getProduct,
  getBook,
  getTheme,
  booksByTheme,
  owns,
  hasSubscription,
  hasSofiaAccess,
  hasPackOrAll,
};
