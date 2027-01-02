// Kuromoji tokeniser behind kuroshiro. The 17 MB dictionary is only fetched on first use.
import Kuroshiro from 'kuroshiro';
import { loadGz, setDictBase as setBase } from './dict-file';
import type { Token } from './ruby';

let engine: Promise<{ kuro: Kuroshiro; analyzer: Analyzer }> | undefined;

interface Analyzer {
  init(): Promise<void>;
  parse(s: string): Promise<Token[]>;
}

/**
 * kuroshiro's analyzer interface over kuromoji. Its own loader brings a zip library and breaks where the server has already
 * un-gzipped the files, so the dictionary is read here and handed to the tokenizer.
 */
async function createAnalyzer(): Promise<Analyzer> {
  const [{ default: Tokenizer }, { default: Dictionaries }, ...files] = await Promise.all([
    import('kuromoji/src/Tokenizer.js'),
    import('kuromoji/src/dict/DynamicDictionaries.js'),
    ...['base', 'check', 'tid', 'tid_pos', 'tid_map', 'cc', 'unk', 'unk_pos', 'unk_map', 'unk_char', 'unk_compat', 'unk_invoke'].map((n) => loadGz(`${n}.dat.gz`)),
  ]);
  const [base, check, tid, tidPos, tidMap, cc, unk, unkPos, unkMap, unkChar, unkCompat, unkInvoke] = files as Uint8Array[];
  const dic = new Dictionaries();
  dic.loadTrie(new Int32Array(base!.buffer), new Int32Array(check!.buffer));
  dic.loadTokenInfoDictionaries(tid!, tidPos!, tidMap!);
  dic.loadConnectionCosts(new Int16Array(cc!.buffer));
  dic.loadUnknownDictionaries(unk!, unkPos!, unkMap!, unkChar!, new Uint32Array(unkCompat!.buffer), unkInvoke!);
  const tokenizer = new Tokenizer(dic);
  return { init: async () => {}, parse: async (s) => tokenizer.tokenize(s) };
}

/** Where the dictionaries live (URL in the browser, folder in node). Call before the first use. */
export function setDictBase(base: string): void {
  setBase(base);
  engine = undefined;
}

function load() {
  engine ??= (async () => {
    const analyzer = await createAnalyzer();
    const kuro = new Kuroshiro();
    await kuro.init(analyzer);
    return { kuro, analyzer };
  })().catch((e) => {
    engine = undefined; // allow a retry after a network failure
    throw e;
  });
  return engine;
}

export const preloadJapanese = async (): Promise<void> => void (await load());

export async function tokenize(text: string): Promise<Token[]> {
  return text ? (await load()).analyzer.parse(text) : [];
}

export async function readings(text: string): Promise<{ reading: string; romaji: string }> {
  const { kuro } = await load();
  return {
    reading: await kuro.convert(text, { to: 'hiragana' }),
    romaji: await kuro.convert(text, { to: 'romaji', romajiSystem: 'hepburn' }),
  };
}
