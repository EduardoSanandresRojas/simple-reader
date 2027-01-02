// The gzipped dictionaries in public/dict: fetched on first use, then kept in memory (and by the service worker).
let dictBase = './dict/';
/** Where the dictionaries live (URL in the browser, folder in node). Call before the first use. */
export const setDictBase = (base: string) => void (dictBase = base.endsWith('/') ? base : `${base}/`);

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  // Some static hosts un-gzip .gz files on the way out, others do not: accept both.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

export async function loadGz(name: string): Promise<Uint8Array> {
  const path = dictBase + name;
  if ((globalThis as any).process?.versions?.node) {
    const fs = 'node:fs/promises'; // only the unit tests: a computed name keeps Vite out of it
    return gunzip(await (await import(/* @vite-ignore */ fs)).readFile(path));
  }
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return gunzip(new Uint8Array(await res.arrayBuffer()));
}

export async function parseGzJson<T extends object>(bytes: Uint8Array): Promise<T> {
  const dict = JSON.parse(new TextDecoder().decode(await gunzip(bytes))) as T;
  if (!dict || typeof dict !== 'object' || Array.isArray(dict)) throw new Error('not a dictionary file');
  return dict;
}

const loading = new Map<string, Promise<unknown>>();

export function loadGzJson<T extends object>(name: string): Promise<T> {
  let file = loading.get(name) as Promise<T> | undefined;
  if (!file) {
    file = loadGz(name).then((b) => parseGzJson<T>(b));
    file.catch(() => loading.delete(name)); // allow a retry after a network failure
    loading.set(name, file);
  }
  return file;
}
