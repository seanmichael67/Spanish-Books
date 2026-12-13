// Exercise the delivered file locally, including the note export. No server.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { booksByTheme } = require('../../api/_lib/catalog');
const { validateBook } = require('./check-lessons');
const { lessons } = require('../../api/_lib/lessons');
const { vocabImages } = require('../../api/_lib/text');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

async function verify() {
  const file = pathToFileURL(path.resolve(process.argv[2], 'animales-review.html')).href;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ offline: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected network request');
    });
    await page.goto(file);
    assert.equal(await page.locator('a:not([href^="#"])').count(), 0);
    assert.equal(await page.locator('#teaser img').count(), 2);
    await page.locator('#start').click();
    assert.ok(await page.locator('#el-gato dialog').isVisible());
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = true)));
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow at ' + width,
      );
    }
    await page.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = false)));
    const books = booksByTheme('animales');
    const versions = {};
    let pictures = 0,
      clips = 0;
    for (const book of books) {
      const section = page.locator('#' + book.slug);
      versions[book.slug] = validateBook(book, lessons[book.slug]);
      assert.equal(await section.getAttribute('data-version'), versions[book.slug]);
      const lesson = lessons[book.slug];
      const targetPages = lesson.targets.map(([, i]) => i);
      const dialog = section.locator('dialog');
      const order = () =>
        dialog.locator('figure').evaluateAll((cards) => cards.map((card) => Number(card.dataset.photo)));
      assert.equal(await section.locator('.sources p').count(), 7);
      await section.locator('.rehearse').click();
      assert.equal(await dialog.locator('h2').textContent(), lesson.days[2][0]);
      assert.deepEqual(await order(), targetPages);
      assert.equal(await dialog.locator('figcaption:visible').count(), 0);
      assert.ok(
        await dialog.evaluate(async (d) => {
          const images = [...d.querySelectorAll('img')];
          await Promise.all(images.map((image) => image.decode()));
          return (
            images.length === 2 &&
            images.every((im, ix) => {
              const n = im.closest('figure').dataset.photo;
              const original = d.closest('section').querySelector('article[data-page="' + n + '"] img');
              return im.alt === ['Picture one', 'Picture two'][ix] && im.src === original.src;
            })
          );
        }),
      );
      await dialog.locator('.reveal').click();
      assert.deepEqual(
        await dialog.locator('figcaption:visible b').allTextContents(),
        targetPages.map((i) => book.pages[i].es),
      );
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 850 });
        assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth), book.slug + ' pair at ' + width);
      }
      await dialog.locator('.switch').click();
      assert.deepEqual(await order(), [...targetPages].reverse());
      assert.equal(await dialog.locator('figcaption:visible').count(), 0);
      await dialog.locator('.done').click();
      await section.locator('.rehearse').click();
      assert.deepEqual(await order(), targetPages);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('output').textContent(), '0 of 56 checked');
      const map = vocabImages(book);
      for (const [i, p] of book.pages.entries()) {
        const row = section.locator('article').nth(i);
        const compare = async (selector, index, dir, name) => {
          const encoded = await row.locator(selector).nth(index).getAttribute('src');
          const bytes = fs.readFileSync(path.join(root, 'books', book.folder, dir, name));
          assert.ok(Buffer.from(encoded.split(',')[1], 'base64').equals(bytes), book.slug + ' ' + name);
        };
        await compare('img', 0, 'images', p.image);
        pictures++;
        const word = book.vocab.find((w) => map[w.es] === p.image);
        const parts = word ? [p, word] : [p];
        assert.equal(await row.locator('audio').count(), parts.length);
        for (const [j, item] of parts.entries()) {
          await compare('audio', j, 'audio', item.audio);
          assert.equal(await row.locator('h3').nth(j).textContent(), item.es);
          assert.equal(await row.locator('p').nth(j).textContent(), item.en);
          clips++;
        }
      }
    }
    assert.equal(clips, 104);
    assert.equal(pictures, 56);
    const durations = await page.evaluate(async () => {
      const players = [...document.querySelectorAll('audio')];
      return Promise.all(
        players.map(
          (player) =>
            new Promise((resolve, reject) => {
              player.onloadedmetadata = () => {
                const times = [...player.parentNode.querySelectorAll('[data-time]')].map((w) =>
                  w.dataset.time.split(',').map(Number),
                );
                resolve(
                  player.duration > 0 &&
                    times.every(
                      ([start, end], i) =>
                        start >= (times[i - 1]?.[1] || 0) && end > start && end <= player.duration * 1000,
                    ),
                );
              };
              player.onerror = () => reject(new Error('unplayable audio'));
              player.load();
            }),
        ),
      );
    });
    assert.ok(durations.every(Boolean));
    assert.ok(await page.evaluate(() => [...document.images].every((im) => im.complete && im.naturalWidth > 0)));
    const duck = page.locator('#el-pato article').nth(4);
    await duck
      .locator('audio')
      .first()
      .evaluate((a) => a.play());
    await page.waitForSelector('#el-pato .active:text-is("pasto.")', { timeout: 4500 });
    await duck.locator('select').selectOption({ label: 'Needs a change' });
    await duck.locator('input').fill('Test feedback');
    assert.equal(await page.locator('output').textContent(), '1 of 56 checked');
    const pending = page.waitForEvent('download');
    await page.click('#download');
    const download = await pending;
    const response = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(response.notes.length, 56);
    assert.deepEqual(
      response.notes.filter((n) => n.comment),
      [
        {
          book: 'el-pato',
          page: 4,
          edition: versions['el-pato'],
          finding: 'Needs a change',
          comment: 'Test feedback',
        },
      ],
    );
    const restore = async (saved) => {
      await page.locator('#saved').setInputFiles({
        name: 'notes.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(saved)),
      });
    };
    await restore(response);
    await page.waitForSelector('#result:text("Keep your current work")');
    await page.goto('about:blank');
    await page.goto(file);
    const stale = structuredClone(response);
    stale.notes.at(-1).edition = 'wrong-edition';
    await restore(stale);
    await page.waitForSelector('#result:text("exact edition")');
    assert.equal(await duck.locator('input').inputValue(), '');
    assert.equal(await page.locator('output').textContent(), '0 of 56 checked');
    await restore(response);
    await page.waitForSelector('#result:text("Notes restored")');
    assert.equal(await duck.locator('input').inputValue(), 'Test feedback');
    assert.equal(await page.locator('output').textContent(), '1 of 56 checked');
    assert.equal(await page.locator('nav a[href="#el-pato"] span').textContent(), '1/7');
    assert.match(await page.locator('#review-status').textContent(), /Needs a change · 1/);
    await page.locator('#el-gato select').first().selectOption({ label: 'Clear' });
    await page.locator('#continue').click();
    assert.ok(await page.locator('#el-gato article[data-page="1"]:focus').count());
    await page.locator('article select').evaluateAll((inputs) => {
      for (const input of inputs) input.value = 'Unsure';
      inputs.at(-1).dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.locator('output').textContent(), '56 of 56 checked');
    assert.ok(await page.locator('#continue').isDisabled());
    assert.match(await page.locator('#review-status').textContent(), /Unsure · 56/);
    assert.deepEqual(errors, []);
    console.log(
      'Offline proof verified: 8 editions and picture pairs, 56 images, 104 recordings, 5 widths, highlight, note export, safe resume and stale edition rejection.',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
