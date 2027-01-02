import type { LookupResult } from '../types';
import { cacheGet, cacheSet } from './cache';
import { type EnglishEntry, findEnglish, loadEnEs } from './english';
import { LookupError } from './errors';
import { lookupJapaneseLocal } from './japanese';
import { type Entry, type Jmdict, loadJmdict } from './jmdict';
import { type Translation, translate } from './providers';
import { cleanSelection, detectScript, guessLatinLang } from './script';
import { fetchExtract, parseDefinitions } from './wiktionary';

const MISSING_ES = 'Sin traducción: no hay conexión con el servicio de traducción.';

/** Anything that is not already a LookupError becomes one; offline is told apart from a provider failure. */
function asLookupError(e: unknown): LookupError {
  if (e instanceof LookupError) return e;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return new LookupError(offline ? 'offline' : 'network', offline ? 'Sin conexión.' : 'El servicio no respondió.');
}

/** A dictionary can list many rare homographs; the popup has room for the likeliest. */
const MAX_OTHERS = 3;
const inEnglish = (e: Entry) => e.en.map((d) => `(en) ${d}`);

async function lookupJapanese(word: string): Promise<LookupResult> {
  const dict: Jmdict | undefined = await loadJmdict().catch(() => undefined);
  const { reading, romaji, entry, form, others } = await lookupJapaneseLocal(word, dict);
  const result: LookupResult = {
    word, lang: 'ja', reading, romaji, definitions: [], source: 'kuromoji',
    ...(entry && form && form !== word ? { base: form, baseReading: entry.reading } : {}),
    ...(others.length ? { others: others.slice(0, MAX_OTHERS).map((e) => ({ reading: e.reading, definitions: e.es.length ? e.es : inEnglish(e) })) } : {}),
  };

  if (entry?.es.length) {
    return { ...result, definitions: entry.es, translation: entry.es[0]!.split(',')[0], source: 'JMdict (es)' };
  }
  try {
    if (entry?.en.length) {
      const t = await translate(entry.en.join('\n'), 'en');
      const definitions = t.text.split('\n').map((l) => l.trim()).filter(Boolean);
      return { ...result, definitions, translation: definitions[0], source: `JMdict (en) + ${t.provider}` };
    }
    const t = await translate(word, 'ja');
    return { ...result, definitions: t.alternatives, translation: t.text, source: t.provider };
  } catch {
    // The reading above is still valid offline; say honestly what is missing.
    return { ...result, definitions: entry ? inEnglish(entry) : [MISSING_ES], source: entry ? 'JMdict (en)' : 'kuromoji' };
  }
}

async function lookupLatin(word: string, context: string): Promise<LookupResult> {
  const isPhrase = word.split(' ').length > 3;
  let lang: 'en' | 'es' | 'other' | undefined = guessLatinLang(word, context);
  let translation: Translation | undefined;
  if (!lang) {
    try {
      translation = await translate(word, 'auto');
    } catch (e) {
      const local = await findLocally(word);
      if (local) return offlineEnglish(word, local);
      throw e;
    }
    lang = translation.detected === 'es' || translation.detected === 'en' ? translation.detected : 'other';
  }

  if (lang === 'es') {
    const definitions = isPhrase ? [] : parseDefinitions(await fetchExtract(word).catch((e) => Promise.reject(asLookupError(e))), 'Español');
    return { word, lang, definitions, source: 'es.wiktionary.org' };
  }

  const wanted = lang === 'en' && !isPhrase;
  // Loaded on every English lookup, so that it is on the device the day there is no connection.
  const dictionary = wanted ? findLocally(word) : undefined;
  const offline = navigator.onLine === false && (await dictionary);
  if (offline) return offlineEnglish(word, offline);
  const [t, extract] = await Promise.allSettled([
    translation ?? translate(word, lang === 'en' ? 'en' : 'auto'),
    wanted ? fetchExtract(word) : Promise.resolve(''),
  ]);
  // The first time it is a 1 MB download: an answer that is already here does not wait long for it.
  const local = await (t.status === 'fulfilled' ? Promise.race([dictionary, new Promise<undefined>((r) => setTimeout(r, 1500))]) : dictionary);
  if (t.status === 'rejected' && local) return offlineEnglish(word, local);
  if (t.status === 'rejected' && extract.status === 'rejected') throw asLookupError(t.reason);
  const defs = extract.status === 'fulfilled' ? parseDefinitions(extract.value, 'Inglés') : [];
  const tr = t.status === 'fulfilled' ? t.value : undefined;
  return {
    word,
    lang,
    ...(local?.base ? { base: local.base } : {}),
    translation: tr?.text,
    definitions: defs.length ? defs : (local?.definitions ?? tr?.alternatives ?? []),
    source: [tr?.provider, defs.length ? 'es.wiktionary.org' : local ? 'WikDict' : undefined].filter(Boolean).join(' + ') || 'es.wiktionary.org',
  };
}

const findLocally = (word: string) => loadEnEs().then((d) => findEnglish(d, word), () => undefined);
const offlineEnglish = (word: string, { base, translation, definitions }: EnglishEntry): LookupResult =>
  ({ word, lang: 'en', ...(base ? { base } : {}), translation, definitions, source: 'WikDict' });

async function lookupOther(word: string): Promise<LookupResult> {
  const t = await translate(word, 'auto').catch((e) => Promise.reject(asLookupError(e)));
  return { word, lang: 'other', translation: t.text, definitions: t.alternatives, source: t.provider };
}

/**
 * Looks a selection up. Resolves with whatever could be found (Japanese readings work offline);
 * rejects with LookupError only when nothing at all could be produced.
 */
export async function lookup(text: string, context = ''): Promise<LookupResult> {
  const word = cleanSelection(text);
  if (!word) throw new LookupError('empty', 'Nada seleccionado.');
  const cached = cacheGet(word);
  if (cached) return cached;

  const script = detectScript(word);
  const result =
    script === 'ja' ? await lookupJapanese(word) : script === 'latin' ? await lookupLatin(word, context) : await lookupOther(word);
  // A degraded answer (Japanese reading without translation) is not kept, so the next try can complete it.
  if (result.lang === 'es' ? result.definitions.length : result.translation !== undefined) cacheSet(word, result);
  return result;
}
