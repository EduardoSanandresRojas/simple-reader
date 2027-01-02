// Where each book came from, shown as a strip on its cover: a file added on this device, or a book that came down from
// the cloud. Real app, real OPFS and the real storage path (addBook), like the other library specs.
// Run through e2e/run-annotations.mjs.
async (page, ctx = {}) => {
  const BASE = ctx.BASE ?? 'http://localhost:5199/';
  const results = [];
  const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
  const step = async (name, fn) => {
    try { results.push({ name, ok: true, note: (await fn()) ?? '' }); }
    catch (e) { results.push({ name, ok: false, note: String(e.message ?? e).split('\n')[0] }); }
  };

  const LIGHT = 'The Lighthouse & the Sea';
  const NEKO = '吾輩は猫である';
  const strip = (title) => page.locator('.grid .card', { hasText: title }).locator('.card-origin');

  async function seed(books) {
    await page.evaluate(async (books) => {
      const { addBook } = await import('/src/storage/library.ts');
      for (const [name, fromCloud] of books) {
        const bytes = await (await fetch('/src/reader/fixtures/' + name)).arrayBuffer();
        await addBook(new File([bytes], name), { fromCloud });
      }
    }, books);
    await page.reload();
    await page.locator('.lib').waitFor();
    await page.locator('.grid .card').first().waitFor();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(BASE);
  await page.evaluate(async () => {
    localStorage.clear();
    const d = await navigator.storage.getDirectory();
    for await (const [n] of d.entries()) await d.removeEntry(n, { recursive: true });
  });
  await page.goto(BASE + '#');
  await page.reload();
  await page.locator('.lib').waitFor();
  await seed([['book-en.epub', false], ['book-ja.epub', true]]);

  await step('only a book from the cloud says where it came from, with a word and an icon', async () => {
    ok((await strip(LIGHT).count()) === 0, 'a label on a local book');
    ok((await strip(NEKO).textContent()).trim() === 'Cloud', 'cloud label: ' + (await strip(NEKO).textContent()));
    ok((await strip(NEKO).getAttribute('data-origin')) === 'cloud', 'data-origin');
    ok((await strip(NEKO).locator('svg').count()) === 1, 'the label has no icon');
  });

  await step('the label does not change what the card button is called or what a click does', async () => {
    ok((await page.getByRole('button', { name: `Open ${LIGHT}`, exact: true }).count()) === 1, 'card name changed');
    await strip(NEKO).click();
    await page.locator('.reader').waitFor();
  });

  const failed = results.filter((r) => !r.ok);
  return { passed: results.length - failed.length, failed: failed.length, results };
}
