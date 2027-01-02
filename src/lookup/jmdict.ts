// JMdict, slimmed by tools/build-jmdict.mjs: { form: [[reading, [es senses], [en senses], common]] }.
import { loadGzJson, parseGzJson } from './dict-file';
import { kataToHira } from './ruby';

type Raw = [string, string[], string[], 0 | 1];
export type Jmdict = Record<string, Raw[]>;
export interface Entry {
  /** Hiragana. */
  reading: string;
  /** One string per sense, glosses joined with ", ". */
  es: string[];
  en: string[];
  common: boolean;
}

export const parseJmdict = (bytes: Uint8Array): Promise<Jmdict> => parseGzJson<Jmdict>(bytes);

/** Fetched on first Japanese lookup (2 MB). */
export const loadJmdict = (): Promise<Jmdict> => loadGzJson<Jmdict>('jmdict.json.gz');

/** Same reading first, then common words, then those with Spanish glosses; file order (JMdict id) breaks ties. */
function rank(entries: Raw[], reading?: string): Raw[] {
  const score = (e: Raw) => (reading && e[0] === reading ? 4 : 0) + e[3] * 2 + (e[1].length ? 1 : 0);
  return [...entries].sort((a, b) => score(b) - score(a));
}

/** Every entry of the first candidate that is in the dictionary, best first. */
export function findEntries(dict: Jmdict, candidates: { form: string; reading?: string }[]): { form: string; entries: Entry[] } | undefined {
  for (const { form, reading } of candidates) {
    const found = Object.hasOwn(dict, form) ? dict[form]! : [];
    if (!found.length) continue;
    const entries = rank(found, reading && kataToHira(reading)).map(([r, es, en, common]) => ({ reading: r, es, en, common: common === 1 }));
    return { form, entries };
  }
  return undefined;
}

export const findEntry = (dict: Jmdict, candidates: { form: string; reading?: string }[]): Entry | undefined => findEntries(dict, candidates)?.entries[0];
