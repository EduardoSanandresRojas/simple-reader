// Optional backup/sync to the user's own bucket: Cloudflare R2 or another service with the S3 API (./providers.ts).
// This file is only I/O (signing, HTTP, listing, copying). Every decision about
// WHAT to copy lives in ./plan.ts. Credentials are never logged or put in errors.
//
// The network layer is tested against a REAL S3 server: see r2.s3.test.ts.
import { AwsClient } from 'aws4fetch';
import type { BookFormat, BookMeta, R2Config, Storage } from '../types';
import { seriesFromKey } from '../library/series';
import { WORDS_PATH } from '../words/model';
import { regionOf } from './providers';
import { planAnnotations, planSync, srcWins, type Direction, type Merge, type Snapshot } from './plan';

/** Where the app runs: the hosted version and the Windows and Android apps, which share one bucket. */
const ORIGINS = ['https://eduardosanandresrojas.github.io', 'http://tauri.localhost'];

/** The CORS rule the bucket needs, as the dashboards take it. */
export function describeCors(origin?: string): string {
  const here = origin ?? (globalThis as { location?: { origin?: string } }).location?.origin;
  return JSON.stringify(
    [{ AllowedOrigins: [...new Set([here, ...ORIGINS].filter(Boolean))], AllowedMethods: ['GET', 'PUT', 'HEAD'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }],
    null,
    2,
  );
}

// --- ListObjectsV2 response parsing (no DOMParser: must also run in node) -------
function blocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  for (let i = xml.indexOf(open); i >= 0; i = xml.indexOf(open, i)) {
    const end = xml.indexOf(close, i);
    if (end < 0) break;
    out.push(xml.slice(i + open.length, end));
    i = end + close.length;
  }
  return out;
}
const unescapeXml = (s: string) =>
  s.split('&lt;').join('<').split('&gt;').join('>').split('&quot;').join('"').split('&apos;').join("'").split('&amp;').join('&');
const text = (xml: string, tag: string) => {
  const b = blocks(xml, tag)[0];
  return b === undefined ? undefined : unescapeXml(b);
};

export function parseList(xml: string): { sizes: Record<string, number>; next?: string } {
  const entries = blocks(xml, 'Contents').map((c): [string, number] => [text(c, 'Key') ?? '', Number(text(c, 'Size') ?? 1)]);
  return { sizes: Object.fromEntries(entries.filter(([key]) => key)), next: text(xml, 'IsTruncated') === 'true' ? text(xml, 'NextContinuationToken') : undefined };
}

/** The bucket's address. Every service takes it in the path except Tigris, whose newer buckets only answer on their own host. */
export function bucketUrl(cfg: R2Config): string {
  const host = cfg.endpoint ? cfg.endpoint.replace(/\/+$/, '') : `https://${cfg.accountId}.r2.cloudflarestorage.com`;
  return host === 'https://t3.storage.dev' ? `https://${cfg.bucket}.t3.storage.dev` : `${host}/${cfg.bucket}`;
}

// --- the bucket ---------------------------------------------------------------------
function bucket(cfg: R2Config) {
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: 's3', region: regionOf(cfg.endpoint) });
  const base = bucketUrl(cfg);
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

  async function call(method: string, url: string, body?: Uint8Array, notFoundOk = false): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(await client.sign(url, { method, body: body as BodyInit | undefined }));
    } catch {
      if (globalThis.navigator?.onLine === false) throw new Error('There is no internet connection.');
      throw new Error('Could not reach the bucket. Check its name and endpoint, and that it has the CORS rule for this app.');
    }
    if (!res.ok && !(res.status === 404 && notFoundOk)) {
      const hint =
        res.status === 403 ? ' (check the keys, and that they can read and write this bucket)' : res.status === 404 ? ' (bucket not found: check the bucket name)' : '';
      throw new Error(`The bucket refused (${method}): HTTP ${res.status}${hint}`);
    }
    return res;
  }

  return {
    /** Every key under `prefix`, with its size in bytes. */
    async list(prefix: string): Promise<Record<string, number>> {
      const sizes: Record<string, number> = {};
      let token: string | undefined;
      do {
        const q = `list-type=2&prefix=${encodeURIComponent(prefix)}` + (token ? `&continuation-token=${encodeURIComponent(token)}` : '');
        const page = parseList(await (await call('GET', `${base}?${q}`)).text());
        Object.assign(sizes, page.sizes);
        token = page.next;
      } while (token);
      return sizes;
    },
    async get(path: string): Promise<Uint8Array | null> {
      const res = await call('GET', `${base}/${enc(path)}`, undefined, true);
      return res.status === 404 ? null : new Uint8Array(await res.arrayBuffer());
    },
    async put(path: string, data: Uint8Array): Promise<void> {
      await call('PUT', `${base}/${enc(path)}`, data);
    },
  };
}

/** Lists, writes and reads back a small file, so a setup that will not work says why before anything is saved. */
export async function checkBucket(cfg: R2Config): Promise<void> {
  const r2 = bucket(cfg);
  const note = utf8.encode('simple-reader keeps your library in this bucket.\n');
  await r2.list('simple-reader.txt');
  await r2.put('simple-reader.txt', note);
  if ((await r2.get('simple-reader.txt'))?.length !== note.length) throw new Error('The bucket did not give back what was written to it.');
}

// --- executor: snapshot both sides, ask the domain, copy ------------------------------
const FILE_PREFIXES = ['meta/', 'progress/', 'annotations/', 'settings.json'];
const utf8 = new TextEncoder();

/** Run `fn` over `items`, a few at a time (books are many and the round trips dominate). */
async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]!);
    }),
  );
}
const PARALLEL = 6;
/** `books/<id>.<ext>` -> `<id>`. */
const bookIdOf = (path: string) => path.slice('books/'.length).replace(/\.[^.]*$/, '');
const dec = new TextDecoder();

interface Side {
  list(prefix: string): Promise<Record<string, number>>;
  get(path: string): Promise<Uint8Array | null>;
}

async function snapshot(side: Side): Promise<Snapshot> {
  const books = await side.list('books/');
  const files: Record<string, string> = {};
  for (const prefix of FILE_PREFIXES) {
    for (const p of Object.keys(await side.list(prefix))) {
      if (prefix === 'settings.json' && p !== prefix) continue;
      const data = await side.get(p);
      if (data) files[p] = dec.decode(data);
    }
  }
  return { books, files };
}

/**
 * Writes merged notes on this device. The reader may have saved a note while the bucket was answering, so they are merged
 * into what is stored now, not into the copy the sync started from.
 */
async function writeNotes(storage: Storage, { path, text }: Merge): Promise<void> {
  const now = await storage.read(path);
  const merge = planAnnotations(path, now ? dec.decode(now) : undefined, text);
  if (merge?.local) await storage.write(path, merge.text);
}

async function run(direction: Direction, cfg: R2Config, storage: Storage): Promise<number> {
  const r2 = bucket(cfg);
  const local: Side = {
    list: async (prefix) => Object.fromEntries(await Promise.all((await storage.list(prefix)).map(async (p) => [p, await storage.size(p)] as const))),
    get: (p) => storage.read(p),
  };
  const plan = planSync(direction, await snapshot(local), await snapshot(r2));
  // annotations are merged two-way whatever the direction; the count is what this call wrote to the side it syncs TO
  const writes = plan.merge.filter((m) => (direction === 'push' ? m.remote : m.local));
  await pool(plan.merge, PARALLEL, async (m) => {
    if (m.remote) await r2.put(m.path, utf8.encode(m.text));
    if (m.local) await writeNotes(storage, m);
  });
  if (direction === 'push') {
    await pool(plan.upload, PARALLEL, async (p) => {
      const data = await storage.read(p);
      if (data) await r2.put(p, data);
    });
    return plan.upload.length + writes.length;
  }
  await pool(plan.download, PARALLEL, async (p) => {
    const data = await r2.get(p);
    if (!data) return;
    // Same here: a position saved since the sync started may be the newer one.
    const now = p.startsWith('books/') ? null : await storage.read(p);
    if (now && !srcWins(dec.decode(data), dec.decode(now))) return;
    await storage.write(p, data);
    // The library shows where each book came from (see cloudIds in storage/library.ts).
    if (p.startsWith('books/')) await storage.write(`origin/${bookIdOf(p)}`, '');
  });
  return plan.download.length + writes.length;
}

export async function pushToR2(cfg: R2Config, storage: Storage): Promise<{ uploaded: number }> {
  return { uploaded: await run('push', cfg, storage) };
}

export async function pullFromR2(cfg: R2Config, storage: Storage): Promise<{ downloaded: number }> {
  return { downloaded: await run('pull', cfg, storage) };
}

/**
 * Syncs one book's reading position and notes, and the saved words, with the bucket, both ways: the newest position wins and
 * the notes and words merge.
 * It never touches a book file or any other book, so it is cheap enough to run whenever a book is opened or closed.
 */
export async function syncBookState(cfg: R2Config, storage: Storage, id: string): Promise<{ pulledProgress: boolean }> {
  const r2 = bucket(cfg);
  const textOf = (data: Uint8Array | null) => (data ? dec.decode(data) : undefined);
  const position = `progress/${id}.json`;
  const newerHere = async (remote: string) => {
    const now = textOf(await storage.read(position));
    return now !== undefined && !srcWins(remote, now);
  };
  const [here, there] = [textOf(await storage.read(position)), textOf(await r2.get(position))];
  let pulledProgress = false;
  // Read again at the write: the reader may have saved a newer position while the bucket was answering.
  if (there !== undefined && (here === undefined || srcWins(there, here)) && !(await newerHere(there))) {
    await storage.write(position, there);
    pulledProgress = true;
  } else if (here !== undefined && (there === undefined || srcWins(here, there))) {
    await r2.put(position, utf8.encode(here));
  }
  await Promise.all([`annotations/${id}.json`, WORDS_PATH].map(async (notes) => {
    const remote = textOf(await r2.get(notes));
    const merge = planAnnotations(notes, textOf(await storage.read(notes)), remote);
    if (merge?.remote) await r2.put(notes, utf8.encode(merge.text));
    if (merge?.local) await writeNotes(storage, merge);
  }));
  return { pulledProgress };
}

// --- books that are in the bucket but not on this device ----------------------------

const FORMATS: readonly BookFormat[] = ['epub', 'pdf', 'cbz'];
const idOfKey = (key: string) => key.slice(key.lastIndexOf('/') + 1).replace(/.[^.]*$/, '');

/** The metadata of a book as the bucket holds it, or undefined when it cannot be read as one. */
function parseMeta(data: Uint8Array | null): BookMeta | undefined {
  try {
    const m = JSON.parse(dec.decode(data ?? new Uint8Array())) as Partial<BookMeta> | null;
    const ok = !!m && /^[\w-]+$/.test(String(m.id)) && typeof m.title === 'string' && FORMATS.includes(m.format as BookFormat);
    return ok ? (m as BookMeta) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The books in the bucket that `haveIds` lacks, as metadata only (title, cover, series), so they can be shown without
 * downloading them. A book counts once its file is in the bucket too; unreadable metadata is skipped.
 */
export async function listCloudBooks(cfg: R2Config, haveIds: ReadonlySet<string>): Promise<BookMeta[]> {
  const r2 = bucket(cfg);
  const withFile = new Set(Object.entries(await r2.list('books/')).filter(([key, size]) => size > 0 && !key.endsWith('.mokuro')).map(([key]) => idOfKey(key)));
  const ids = Object.keys(await r2.list('meta/')).map(idOfKey).filter((id) => withFile.has(id) && !haveIds.has(id));
  const found: BookMeta[] = [];
  await pool(ids, PARALLEL, async (id) => {
    const m = parseMeta(await r2.get(`meta/${id}.json`));
    if (m) found.push(m);
  });
  return found;
}

/**
 * Brings one book from the bucket into the library: the file, the position and the notes, then the metadata (the book
 * shows up in the library once that is written, so a failure half way leaves nothing behind in the list).
 */
export async function downloadCloudBook(cfg: R2Config, storage: Storage, meta: BookMeta): Promise<void> {
  const r2 = bucket(cfg);
  const file = await r2.get(`books/${meta.id}.${meta.format}`);
  if (!file?.length) throw new Error('That book is no longer in the bucket.');
  const text = meta.format === 'cbz' ? await r2.get(`books/${meta.id}.mokuro`) : null;
  const extras = [`progress/${meta.id}.json`, `annotations/${meta.id}.json`, `meta/${meta.id}.json`];
  const bodies = [] as (Uint8Array | null)[];
  for (const path of extras) bodies.push(await r2.get(path));
  if (!bodies[2]) throw new Error('That book is no longer in the bucket.');
  await storage.write(`books/${meta.id}.${meta.format}`, file);
  if (text) await storage.write(`books/${meta.id}.mokuro`, text);
  await storage.write(`origin/${meta.id}`, '');
  for (const [i, path] of extras.entries()) if (bodies[i]) await storage.write(path, bodies[i]!);
}

// --- folders of plain files in the bucket, imported as series ---------------------------
const naturalOrder = new Intl.Collator(undefined, { numeric: true });
const IMPORT_PARALLEL = 3;

/** Every series book in the bucket (all pages), grouped by folder, in natural order. */
async function seriesGroups(r2: ReturnType<typeof bucket>): Promise<{ series: string; keys: string[] }[]> {
  const groups = new Map<string, string[]>();
  for (const key of Object.keys(await r2.list(''))) {
    const hit = seriesFromKey(key);
    if (hit) groups.set(hit.series, [...(groups.get(hit.series) ?? []), key]);
  }
  return [...groups]
    .sort(([a], [b]) => naturalOrder.compare(a, b))
    .map(([series, keys]) => ({ series, keys: keys.sort(naturalOrder.compare) }));
}

export async function listSeriesFolders(cfg: R2Config): Promise<{ series: string; keys: string[] }[]> {
  return seriesGroups(bucket(cfg));
}

/**
 * Downloads each series book and hands it to `add`. A book that fails (download or add) is listed
 * by its key in `failed` and does not stop the others. Errors are not copied into the result,
 * so no credential can end up there.
 */
export async function importSeriesFolders(
  cfg: R2Config,
  add: (file: File, series: string) => Promise<unknown>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ books: number; series: number; failed: string[] }> {
  const r2 = bucket(cfg);
  const items = (await seriesGroups(r2)).flatMap(({ series, keys }) => keys.map((key) => ({ key, series })));
  const imported = new Array<boolean>(items.length);
  let done = 0;
  await pool(
    items.map((item, index) => ({ ...item, index })),
    IMPORT_PARALLEL,
    async ({ key, series, index }) => {
      try {
        const data = await r2.get(key);
        if (!data) throw new Error('missing');
        await add(new File([data as BlobPart], key.slice(key.lastIndexOf('/') + 1)), series);
        imported[index] = true;
      } catch {
        imported[index] = false;
      }
      onProgress?.(++done, items.length);
    },
  );
  const ok = items.filter((_, i) => imported[i]);
  return {
    books: ok.length,
    series: new Set(ok.map((i) => i.series)).size,
    failed: items.filter((_, i) => !imported[i]).map((i) => i.key),
  };
}
