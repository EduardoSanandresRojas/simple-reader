// Icons and headers on a phone and a tablet, with the button padding of Safari on iOS 16 and 17 (WebKit's html.css:
// "button { padding: 0 1.0em }"), which no other browser has: an icon button that forgets to reset it shows its icon off centre.
// Run through e2e/run-annotations.mjs.
async (page, ctx = {}) => {
  const BASE = ctx.BASE ?? 'http://localhost:5199/';
  const results = [];
  const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
  const step = async (name, fn) => {
    try { results.push({ name, ok: true, note: (await fn()) ?? '' }); }
    catch (e) { results.push({ name, ok: false, note: String(e.message ?? e).split('\n')[0] }); }
  };
  const SIZES = [[320, 640], [360, 740], [390, 844], [820, 1180], [1180, 820]];

  /** Icon-only buttons on screen whose icon is off centre or spills out, and how many were looked at. */
  const offCentre = () => page.evaluate(() => {
    const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
    const buttons = [...top.querySelectorAll('button')].filter((b) => b.offsetParent && b.querySelector('svg') && !b.innerText.trim());
    const bad = buttons.filter((b) => {
      const r = b.getBoundingClientRect();
      const i = b.querySelector('svg').getBoundingClientRect();
      return Math.abs(r.x + r.width / 2 - i.x - i.width / 2) > 0.75 || Math.abs(r.y + r.height / 2 - i.y - i.height / 2) > 0.75 || i.width > r.width || i.width !== i.height;
    });
    return { seen: buttons.length, bad: bad.map((b) => b.getAttribute('aria-label') ?? b.className) };
  });
  async function check(where, atLeast) {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      const { seen, bad } = await offCentre();
      ok(seen >= atLeast, `${where} at ${width}: only ${seen} icon buttons`);
      ok(!bad.length, `${where} at ${width}: off centre: ${bad.join(', ')}`);
    }
  }
  const safari = () => page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '@layer safari { button { padding: 0 1em; } }'; // any rule of the app wins over a layer, as it does over the browser's own
    document.head.prepend(style);
  });

  await page.goto(BASE);
  await page.locator('.lib').waitFor();
  await page.evaluate(async () => {
    const { addBook } = await import('/src/storage/library.ts');
    const bytes = await (await fetch('/src/reader/fixtures/book-en.epub')).arrayBuffer();
    await addBook(new File([bytes], 'book-en.epub'), {});
  });
  await page.reload();
  await page.locator('.card').first().waitFor();
  await safari();

  await step('library: every icon is centred in its button', () => check('library', 2));

  await step('library header: on any width its parts stay on one line, whole and apart from each other', async () => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const parts = await page.evaluate(() => [...document.querySelectorAll('.logo, .lib-actions > button')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, right: r.right, w: r.width, h: r.height }; }));
      ok(parts[0].w === parts[0].h, `${width}: the logo is ${parts[0].w} x ${parts[0].h}`);
      ok(parts.every((p) => p.h <= 44.5 && p.right <= width), `${width}: a button wraps or leaves the screen: ${JSON.stringify(parts)}`);
      ok(parts.every((p, i) => !i || p.x >= parts[i - 1].right), `${width}: parts overlap: ${JSON.stringify(parts)}`);
      const name = await page.evaluate(() => { const r = document.querySelector('.brand h1').getBoundingClientRect(); const b = document.querySelector('.brand').getBoundingClientRect(); return { right: r.right, top: r.top, end: b.right, bottom: b.bottom }; });
      ok(name.right <= name.end + 0.5 || name.top >= name.bottom - 0.5, `${width}: the name is cut: ${JSON.stringify(name)}`);
    }
  });

  await step('categories: every icon is centred in its button', async () => {
    await page.locator('.card-more').click();
    await page.getByRole('button', { name: 'Edit categories' }).click();
    await page.locator('.tag-input').fill('sea');
    await page.keyboard.press('Enter');
    await page.locator('.chip-x').waitFor();
    await check('categories', 1);
    await page.getByRole('button', { name: 'Done' }).click();
  });

  await step('reader: every icon is centred in its button, in the bar and in the annotations', async () => {
    await page.locator('.grid .card-open').click();
    await page.locator('.loading').waitFor({ state: 'detached' });
    await page.keyboard.press('Tab'); // shows the bars, and keeps them while a button has the focus
    await check('reader', 6);
    await page.getByRole('button', { name: 'Add bookmark' }).click();
    await page.getByRole('button', { name: 'Annotations' }).click();
    await check('annotations', 2);
  });

  await step('touch: a tap on the middle of a PDF page hides the bars, and another brings them back', async () => {
    await page.goto(BASE);
    await page.setInputFiles('input[type=file]', ctx.ROOT + '/src/reader/fixtures/sample.pdf');
    await page.locator('.grid .card-open[aria-label*="PDF"]').click();
    await page.locator('.reader').waitFor();
    await page.locator('.loading').waitFor({ state: 'detached' });
    const hidden = () => page.evaluate(() => document.querySelector('.reader').classList.contains('chrome-hidden'));
    const { width, height } = page.viewportSize();
    const before = await hidden();
    await page.touchscreen.tap(width / 2, height / 2);
    ok((await hidden()) !== before, 'the first tap did nothing');
    await page.touchscreen.tap(width / 2, height / 2);
    ok((await hidden()) === before, 'the second tap did nothing');
  });

  const failed = results.filter((r) => !r.ok);
  return { passed: results.length - failed.length, failed: failed.length, results };
}
