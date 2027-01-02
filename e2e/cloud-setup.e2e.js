// The cloud backup setup, under the page's real Content-Security-Policy. The bucket is a stand-in behind Playwright's network
// layer, at the real address of a service that is on offer (Storj).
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
  const KEY = 'j' + 'a2b3c4d5e'.repeat(3);
  const SECRET = 'j' + 'a2b3'.repeat(13);
  const store = new Map();
  let refuse = false;
  const auth = [];
  await page.route('https://gateway.storjshare.io/**', async (route) => {
    const req = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,PUT,HEAD', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    auth.push((await req.allHeaders()).authorization ?? '');
    if (refuse) return route.fulfill({ status: 403, headers, body: '' });
    const url = new URL(req.url());
    const [, bucket, ...rest] = url.pathname.split('/');
    if (bucket !== 'shelf') return route.fulfill({ status: 404, headers, body: '' });
    const key = decodeURIComponent(rest.join('/'));
    if (req.method() === 'PUT') {
      store.set(key, req.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ status: 200, headers, body: '' });
    }
    if (!key) {
      const keys = [...store.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix') ?? ''));
      return route.fulfill({ status: 200, headers, body: `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key><Size>${store.get(k).length}</Size></Contents>`).join('')}</ListBucketResult>` });
    }
    return store.has(key) ? route.fulfill({ status: 200, headers, body: store.get(key) }) : route.fulfill({ status: 404, headers, body: '' });
  });
  const setup = page.getByRole('dialog', { name: 'Cloud backup setup' });
  const status = () => setup.locator('.status').textContent();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('sr.r2') ?? 'null'));
  const openSetup = async (name) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await page.getByRole('button', { name }).click();
    await setup.waitFor();
  };

  await page.setViewportSize({ width: 1280, height: 800 });
  await resetApp();

  await step('each service shows its steps, and the rule to paste where one is needed', async () => {
    await openSetup('Set up cloud backup');
    eq(await setup.getByRole('radio').count(), 5, 'services');
    await setup.getByRole('button', { name: 'Copy the rule' }).click();
    const rule = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    ok(rule[0].AllowedOrigins.includes(new URL(BASE).origin) && rule[0].AllowedOrigins.includes('http://tauri.localhost'), 'origins of the rule: ' + rule[0].AllowedOrigins);
    await setup.getByRole('radio', { name: /^Backblaze/ }).check();
    await setup.getByRole('button', { name: 'Copy the rule' }).click();
    await until(async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).CORSRules?.length === 1, 'the rule as the AWS command takes it');
    await setup.getByRole('radio', { name: /^Storj/ }).check();
    eq(await setup.getByRole('button', { name: 'Copy the rule' }).count(), 0, 'Storj needs no rule');
    eq(await setup.getByLabel('Endpoint, account ID or region').inputValue(), 'https://gateway.storjshare.io', 'endpoint');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/cloud-setup.png` });
  });

  await step('what is missing or wrong is said, and nothing is saved', async () => {
    await setup.getByRole('button', { name: 'Connect' }).click();
    eq(await status(), 'Bucket is missing.', 'missing bucket');
    await setup.getByLabel('Bucket', { exact: true }).fill('shelf');
    await setup.getByLabel('Access key ID').fill(KEY);
    await setup.getByLabel('Secret access key').fill(SECRET);
    await setup.getByLabel('Bucket', { exact: true }).fill('evil.example/');
    await setup.getByRole('button', { name: 'Connect' }).click();
    eq(await status(), 'That is not the name of a bucket.', 'bucket name');
    await setup.getByLabel('Bucket', { exact: true }).fill('shelf');
    refuse = true;
    await setup.getByRole('button', { name: 'Connect' }).click();
    await until(async () => /403.*check the keys/.test(await status()), 'the refusal');
    await setup.getByLabel('Endpoint, account ID or region').fill('https://evil.example');
    await setup.getByRole('button', { name: 'Connect' }).click();
    eq(await status(), 'That endpoint is not one of these services.', 'unknown host');
    eq(await saved(), null, 'saved config');
  });

  await step('pasting what the dashboard shows fills the fields and connects by itself', async () => {
    refuse = false;
    auth.length = 0;
    await setup.locator('textarea').fill('simple-reader:eyJlbmRwb2lu');
    ok(/not complete/.test(await status()), 'a cut code');
    await setup.getByLabel('Bucket', { exact: true }).fill('');
    await setup.locator('textarea').fill(`Bucket: shelf\nAccess Key\n${KEY}\nSecret Key\n${SECRET}\nEndpoint\nhttps://gateway.storjshare.io`);
    await setup.waitFor({ state: 'detached' });
    eq(await saved(), { endpoint: 'https://gateway.storjshare.io', bucket: 'shelf', accessKeyId: KEY, secretAccessKey: SECRET }, 'saved config');
    ok(auth[0].includes('/us-east-1/s3/'), 'region in the signature: ' + auth[0]);
    await page.getByText('Connected to shelf').waitFor();
    ok(store.has('simple-reader.txt'), 'the check wrote its file');
  });

  await step('a backup goes to that bucket', async () => {
    await page.getByRole('button', { name: 'Back up now' }).click();
    await until(async () => /Backed up|already backed up/.test(await page.locator('.status').first().textContent()), 'backup status');
    if (env.SHOTS) await page.screenshot({ path: `${env.SHOTS}/cloud-connected.png` });
  });

  await step('the code of this device sets up another one in one paste', async () => {
    await page.getByRole('button', { name: 'Set up another device' }).click();
    await until(async () => /Code copied/.test(await page.locator('.status').first().textContent()), 'copied');
    const code = await page.evaluate(() => navigator.clipboard.readText());
    ok(/^simple-reader:[\w-]+$/.test(code), 'code shape');
    const before = await saved();
    await resetApp();
    await openSetup('Set up cloud backup');
    await setup.locator('textarea').fill(code);
    await setup.waitFor({ state: 'detached' });
    eq(await saved(), before, 'config on the other device');
  });

  return { passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}
