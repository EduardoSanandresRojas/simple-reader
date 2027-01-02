// EPUB typeface, line spacing, margins and the scrolling mode, in a real browser.
async (page, env = {}) => {
  const BASE = env.BASE ?? 'http://localhost:5199/';
  const FIX = String(env.ROOT ?? '.').split('\\').join('/').replace(/\/*$/, '/') + 'src/reader/fixtures/';
  const results = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
  const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  const step = async (name, fn) => {
    try { results.push({ name, ok: true, note: (await fn()) ?? '' }); }
    catch (e) { results.push({ name, ok: false, note: String(e.message ?? e).split('\n')[0] }); }
  };
  const until = async (fn, what, ms = 10000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await sleep(100);
    }
  };
  async function resetApp() {
    await page.goto(BASE);
    await page.evaluate(async () => {
      localStorage.clear();
      const d = await navigator.storage.getDirectory();
      for await (const [n] of d.entries()) await d.removeEntry(n, { recursive: true });
    });
    await page.goto(BASE + '#');
    await page.reload();
    await page.locator('.lib').waitFor();
  }
  const frames = () => page.frames().filter((f) => f !== page.mainFrame());
  const renderer = (fn) => page.evaluate((src) => (0, eval)(src)(document.querySelector('foliate-view').renderer), String(fn));
  const styleOf = async (prop) => {
    for (const f of frames()) {
      const v = await f.evaluate((prop) => { const p = [...document.querySelectorAll('p')].find((e) => e.textContent.length > 20); return p && getComputedStyle(p)[prop]; }, prop).catch(() => null);
      if (v) return v;
    }
    return '';
  };
  const pick = async (group, name) => {
    if (!(await page.locator('dialog[open]').count())) {
      await page.keyboard.press('Tab');
      await page.getByRole('button', { name: 'Reading settings' }).click();
    }
    await page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
  };
  const section = () => renderer((r) => r.getContents()[0]?.index);

  await page.setViewportSize({ width: 1280, height: 800 });
  await resetApp();
  await page.setInputFiles('input[type=file]', [FIX + 'book-en.epub', FIX + 'book-ja-vertical.epub']);
  await until(async () => (await page.locator('.card').count()) === 2, 'two cards', 15000);
  const open = async (title) => {
    await page.getByRole('button', { name: new RegExp(`^Open ${title}`) }).click();
    await page.locator('.reader').waitFor();
    await until(async () => !(await page.locator('.loading').count()), 'book to load', 20000);
    await until(async () => styleOf('fontFamily'), 'text');
  };

  await step('typeface, line spacing and margins change the page', async () => {
    await open('The Lighthouse');
    const width = await renderer((r) => r.getAttribute('max-inline-size'));
    await pick('Typeface', 'Sans');
    await until(async () => (await styleOf('fontFamily')).startsWith('system-ui'), 'the sans typeface');
    await pick('Line spacing', '2.1');
    await until(async () => Math.abs(parseFloat(await styleOf('lineHeight')) / parseFloat(await styleOf('fontSize')) - 2.1) < 0.02, 'the line spacing');
    await pick('Margins', 'Wide');
    await until(async () => (await renderer((r) => r.getAttribute('gap'))) === '12%', 'the margins');
    ok(parseFloat(await renderer((r) => r.getAttribute('max-inline-size'))) < parseFloat(width), 'shorter lines');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/reading-settings.png` });
  });

  await step('scrolling: a chapter is one long page, and the wheel goes on to the next one and back', async () => {
    await pick('Reading mode', 'Scroll');
    await until(async () => renderer((r) => r.scrolled), 'scrolling');
    await page.keyboard.press('Escape');
    await until(async () => !(await page.locator('dialog[open]').count()), 'settings closed');
    const first = await section();
    await page.mouse.move(640, 400);
    const wheelTo = async (dir, want) => {
      for (let i = 0; i < 60 && (await section()) === want; i++) { await page.mouse.wheel(0, dir * 500); await sleep(300); }
      await sleep(500);
      return section();
    };
    const next = await wheelTo(1, first);
    ok(next > first, `section ${first} -> ${next}`);
    ok((await renderer((r) => r.start)) < 50, 'the next chapter starts at its top');
    await sleep(400);
    eq(await wheelTo(-1, next), first, 'back to the first');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/scrolled.png` });
  });

  await step('scrolling past either end of the book, or sideways, does nothing and leaves the book working', async () => {
    const first = await section();
    const wheel = async (x, y, times = 1) => { for (let i = 0; i < times; i++) { await page.mouse.wheel(x, y); await sleep(350); } };
    await wheel(0, -4000, 3); // the top of the chapter, and on past the start of the book
    await wheel(300, 0, 2);
    eq([await section(), await renderer((r) => r.start)], [first, 0], 'still at the start');
    const last = await renderer((r) => r.sections.length - 1);
    for (let i = 0; i < 80 && (await section()) < last; i++) await wheel(0, 4000);
    eq(await section(), last, 'the last chapter');
    await wheel(0, 4000, 4);
    eq(await section(), last, 'still the last chapter');
    eq(await page.locator('.pct').textContent(), '100%', 'progress at the end');
    for (let i = 0; i < 80 && (await section()) > first; i++) await wheel(0, -4000);
    eq(await section(), first, 'back at the first chapter');
  });

  await step('a chapter shorter than the window turns from the blank space below it, one chapter a flick', async () => {
    await page.setViewportSize({ width: 1280, height: 4400 });
    await sleep(800);
    const [index, height] = [await section(), await renderer((r) => r.viewSize)];
    ok(height < 4200, 'chapter height ' + height);
    await page.mouse.move(640, 4300);
    for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, 120); await sleep(30); }
    await sleep(600);
    eq(await section(), index + 1, 'one chapter on');
    await page.mouse.wheel(0, -120);
    await until(async () => (await section()) === index, 'back');
    await page.setViewportSize({ width: 1280, height: 800 });
    await sleep(500);
  });

  await step('one scroll after a jump from the contents is enough to keep the place', async () => {
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Contents' }).click();
    await page.locator('dialog[open] button', { hasText: /\w/ }).nth(1).click();
    await until(async () => !(await page.locator('dialog[open]').count()), 'contents closed');
    await sleep(800);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 900);
    await sleep(2000);
    const at = [await section(), await renderer((r) => r.start)];
    ok(at[1] > 800, 'scrolled to ' + at);
    await page.reload();
    await until(async () => styleOf('fontFamily'), 'text', 20000);
    await until(async () => { const now = [await section(), await renderer((r) => r.start)]; return now[0] === at[0] && Math.abs(now[1] - at[1]) < 120; }, `place ${at} after the reload`);
  });

  await step('the choices survive a reload, and pages come back with Pages', async () => {
    await page.reload();
    await until(async () => styleOf('fontFamily'), 'text', 20000);
    ok(await renderer((r) => r.scrolled), 'still scrolling');
    ok((await styleOf('fontFamily')).startsWith('system-ui'), 'still sans');
    await pick('Reading mode', 'Pages');
    await until(async () => !(await renderer((r) => r.scrolled)), 'pages');
    await pick('Reading mode', 'Scroll');
    await page.keyboard.press('Escape');
    await until(async () => !(await page.locator('dialog[open]').count()), 'settings closed');
  });

  await step('vertical Japanese keeps its pages', async () => {
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Back to library' }).click();
    await page.locator('.lib').waitFor();
    await open('(?!The Lighthouse)');
    await sleep(800);
    eq(await renderer((r) => [r.direction.vertical, r.scrolled]), [true, false], 'vertical, scrolled');
  });

  return { passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}
