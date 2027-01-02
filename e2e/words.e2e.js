// Saved words in a real browser: the star in the popup, the underlines in the page, the list, the Anki file. English comes
// from the offline dictionary (the lookup providers are cut off), so nothing depends on a live service.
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
  /** The text under the saved-word underlines of the sections on screen. */
  const marked = async () => (await Promise.all(frames().map((f) => f.evaluate(() => [...(CSS.highlights.get('sr-saved-word') ?? [])].map(String)).catch(() => [])))).flat();
  async function openBook(title) {
    await page.getByRole('button', { name: new RegExp(`^Open ${title}`) }).click();
    await page.locator('.reader').waitFor();
    await until(async () => !(await page.locator('.loading').count()), 'book to load', 20000);
  }
  async function backToLibrary() {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Back to library' }).click();
    await page.locator('.lib').waitFor();
  }
  async function select(word) {
    await until(async () => {
      for (const f of frames())
        if (await f.evaluate((word) => {
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode(); n; n = w.nextNode()) {
            const i = n.data.indexOf(word);
            if (i < 0) continue;
            document.getSelection().setBaseAndExtent(n, i, n, i + word.length);
            return true;
          }
          return false;
        }, word).catch(() => false)) return true;
    }, `"${word}" in the book`, 20000);
    await page.locator('.popup:not([hidden])').waitFor();
  }
  const star = (name) => page.locator('.popup').getByRole('button', { name });

  await page.route(/googleapis\.com|mymemory\.translated|wiktionary\.org/, (r) => r.abort());
  await page.setViewportSize({ width: 1280, height: 800 });
  await resetApp();
  await page.setInputFiles('input[type=file]', [FIX + 'book-en.epub', FIX + 'book-ja.epub']);
  await until(async () => (await page.locator('.card').count()) === 2, 'two cards', 15000);

  await step('an English word is looked up without its providers, saved, and underlined where it appears', async () => {
    await openBook('The Lighthouse');
    await select('lighthouse');
    await page.locator('.pop-translation', { hasText: 'faro' }).waitFor({ timeout: 20000 });
    await star('Save word').click();
    await star('Remove saved word').waitFor();
    const words = await until(async () => { const m = await marked(); return m.length && m; }, 'underlines');
    ok(words.every((w) => /^lighthouses?$/i.test(w)), 'underlined: ' + words);
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/word-saved.png` });
    await backToLibrary();
    return `${words.length} underlined`;
  });

  await step('a Japanese word shows its other entries and is saved in its dictionary form', async () => {
    await openBook('吾輩');
    const word = await until(async () => {
      for (const f of frames()) {
        const t = await f.evaluate(() => document.body.textContent).catch(() => '');
        const m = t.match(/[\u4e00-\u9fff]{1,2}/);
        if (m) return m[0];
      }
    }, 'Japanese text', 20000);
    await select(word);
    await page.locator('.popup .pop-reading, .popup .pop-romaji').first().waitFor({ timeout: 60000 });
    await star('Save word').click();
    await until(async () => (await marked()).length, 'underline', 30000);
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/word-ja.png` });
    await backToLibrary();
    return word;
  });

  await step('the list has both words with their sentence, and exports them for Anki', async () => {
    await page.getByRole('button', { name: 'Words' }).click();
    const list = page.getByRole('dialog', { name: 'Saved words' });
    await until(async () => (await list.locator('.word').count()) === 2, 'two words');
    ok((await list.locator('.word').nth(1).textContent()).includes('lighthouse'), 'newest first');
    ok((await list.locator('.word-sentence').nth(1).textContent()).length > 20, 'sentence');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/word-list.png` });
    const [file] = await Promise.all([page.waitForEvent('download'), list.getByRole('button', { name: 'Export for Anki' }).click()]);
    eq(file.suggestedFilename(), 'simple-reader-words.txt', 'file name');
    const chunks = [];
    for await (const c of await file.createReadStream()) chunks.push(c);
    const rows = Buffer.concat(chunks).toString('utf8').trim().split('\n');
    eq(rows.length, 5, 'rows');
    ok(rows[4].startsWith('"lighthouse"\t"') && rows[4].includes('faro'), rows[4]);
    await list.getByRole('button', { name: 'Remove lighthouse' }).click();
    await until(async () => (await list.locator('.word').count()) === 1, 'one word left');
    await page.keyboard.press('Escape');
  });

  await step('a removed word is not underlined any more', async () => {
    await openBook('The Lighthouse');
    await sleep(1500);
    eq(await marked(), [], 'underlines');
  });

  await step('the star saves a word that a late sync brought meanwhile, it does not remove it', async () => {
    await select('lighthouse');
    await star('Save word').waitFor({ timeout: 20000 });
    await page.evaluate(async () => {
      const { updateWords } = await import('/src/words/store.ts');
      await updateWords((all) => all.map((w) => (w.word === 'lighthouse' ? { ...w, deleted: undefined, updatedAt: w.updatedAt + 1 } : w)));
    });
    await star('Save word').click();
    await star('Remove saved word').waitFor();
    await until(async () => (await marked()).length, 'underlines');
  });

  await step('a word with no clue to its language is still found without connection', async () => {
    const r = await page.evaluate(async () => { const { lookup } = await import('/src/lookup/index.ts'); return lookup('Castle', 'Dark Castle'); });
    eq([r.source, r.lang], ['WikDict', 'en'], 'lookup');
  });

  return { passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}
