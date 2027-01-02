// A comic with the text mokuro found in it: beside the .cbz or inside it, in pages and as a strip. The comic is built here.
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
  const LINES = ['猫が好き', 'です'];
  const files = await (async () => {
    await resetApp();
    return page.evaluate(async (lines) => {
      const { storeZip } = await import('/src/storage/store-zip.ts');
      const c = Object.assign(document.createElement('canvas'), { width: 800, height: 1200 });
      const x = c.getContext('2d');
      x.fillStyle = '#ddd';
      x.fillRect(0, 0, 800, 1200);
      const png = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
      const pages = [1, 2, 3, 4].map((n) => ({ img_width: 800, img_height: 1200, img_path: `00${n}.jpg`, blocks: [{ box: [300, 400, 500, 800], vertical: true, font_size: 90, lines }] }));
      const text = new TextEncoder().encode(JSON.stringify({ version: '0.2.1', pages }));
      const images = Object.fromEntries([1, 2, 3, 4].map((n) => [`Vol/00${n}.png`, png]));
      return { plain: [...storeZip(images)], inside: [...storeZip({ ...images, 'Vol.mokuro': text, 'Vol/005.png': png })], text: [...text] };
    }, LINES);
  })();
  const file = (name, bytes) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  const bubble = page.locator('.sr-ocr').first();
  async function open(title) {
    await page.getByRole('button', { name: new RegExp(`^Open ${title}`) }).click();
    await page.locator('.reader').waitFor();
    await until(async () => !(await page.locator('.loading').count()), 'book to load', 20000);
    await bubble.waitFor({ state: 'attached' });
  }
  /** The bubble covers the part of the drawing its box names. */
  async function checkPlace() {
    const [b, i] = await until(async () => {
      const boxes = await Promise.all([bubble.boundingBox(), page.locator('.sr-manga img').first().boundingBox()]);
      return boxes[0]?.width > 5 && boxes[1]?.width > 5 && boxes;
    }, 'sizes');
    const scale = Math.min(i.width / 800, i.height / 1200);
    const left = i.x + (i.width - 800 * scale) / 2;
    const top = i.y + (i.height - 1200 * scale) / 2;
    const off = [b.x - (left + 300 * scale), b.y - (top + 400 * scale), b.width - 200 * scale, b.height - 400 * scale].map(Math.round);
    ok(off.every((n) => Math.abs(n) <= 2), 'bubble off by ' + off);
  }
  /** Clicks the first character. */
  async function lookUp() {
    await page.mouse.move(640, 300);
    const at = await bubble.evaluate((p) => {
      const r = document.createRange();
      r.setStart(p.firstChild.firstChild, 0);
      r.setEnd(p.firstChild.firstChild, 1);
      const q = r.getBoundingClientRect();
      return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
    });
    await page.mouse.click(at.x, at.y);
    await sleep(15000);
    const d = await page.evaluate((at) => { const c = document.caretPositionFromPoint(at.x, at.y); const p = document.querySelector('.sr-ocr'); return JSON.stringify({ at, caret: [c?.offsetNode?.nodeName, c?.offsetNode?.textContent?.slice(0, 30), c?.offset], top: document.elementsFromPoint(at.x, at.y).slice(0, 4).map((e) => e.className || e.tagName), sel: String(getSelection()), popup: document.querySelector('.popup')?.outerHTML.slice(0, 400), box: p.getBoundingClientRect(), fs: getComputedStyle(p).fontSize, lh: getComputedStyle(p).lineHeight, spans: [...p.children].map((s) => s.getBoundingClientRect()), chars: [0, 1, 2, 3].map((i) => { const r = document.createRange(); r.setStart(p.firstChild.firstChild, i); r.setEnd(p.firstChild.firstChild, i + 1); return r.getBoundingClientRect(); }) }); }, at);
    console.log('DIAG', d);
    await until(async () => (await page.locator('.popup:not([hidden]) .pop-word').textContent().catch(() => '')).trim() === '猫', 'the popup for 猫', 60000);
  }

  await page.route(/googleapis\.com|mymemory\.translated|wiktionary\.org/, (r) => r.abort());
  await page.setViewportSize({ width: 1280, height: 800 });

  await step('a .mokuro added with its comic gives the page its text, in place', async () => {
    await page.setInputFiles('input[type=file]', [file('Neko 1.cbz', files.plain), file('Neko 1.mokuro', files.text)]);
    await page.locator('.toast', { hasText: 'Added the text of 1 comic' }).waitFor({ timeout: 15000 });
    await open('Neko 1');
    await checkPlace();
  });

  await step('a click on a bubble looks the word up; saved, it is underlined', async () => {
    await lookUp();
    await page.locator('.popup').getByRole('button', { name: 'Save word' }).click({ timeout: 30000 });
    await until(() => page.evaluate(() => [...(CSS.highlights.get('sr-saved-word') ?? [])].map(String).includes('猫')), 'the underline');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/mokuro.png` });
    await page.keyboard.press('Escape');
  });

  await step('a click outside the bubbles still turns the page', async () => {
    const label = () => page.locator('.chapter').first().textContent();
    const before = await label();
    await page.evaluate(() => document.getSelection()?.removeAllRanges());
    await page.mouse.click(30, 400);
    await until(async () => (await label()) !== before, 'another page');
  });

  await step('as a strip the text stays in place', async () => {
    await page.mouse.move(640, 20);
    await page.mouse.move(600, 24);
    await page.locator('.bar-top').getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('checkbox', { name: 'Vertical scroll (webtoon)' }).click();
    await page.keyboard.press('Escape');
    await page.locator('.sr-strip').waitFor();
    await bubble.waitFor({ state: 'attached' });
    await checkPlace();
    await page.mouse.move(640, 20);
    await page.mouse.move(600, 24);
    await page.locator('.bar-top').getByRole('button', { name: 'Back to library' }).click();
    await page.locator('.lib').waitFor();
  });

  await step('the text inside the archive works too', async () => {
    await page.setInputFiles('input[type=file]', [file('Inu 1.cbz', files.inside)]);
    await open('Inu 1');
    await checkPlace();
  });

  return { passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}
