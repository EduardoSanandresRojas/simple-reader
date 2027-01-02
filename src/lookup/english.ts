// English to Spanish offline: the words of WikDict, slimmed by tools/build-en-es.mjs.
import { loadGzJson } from './dict-file';
import { stems } from './stems';

export interface EnEs {
  /** word -> [part of speech, Spanish translations][]. Keys are lower case. */
  words: Record<string, [string, string[]][]>;
  /** Irregular forms the suffix rules cannot undo: thought -> think. */
  irregular: Record<string, string>;
}

export const loadEnEs = (): Promise<EnEs> => loadGzJson<EnEs>('en-es.json.gz');

const POS: Record<string, string> = {
  n: 'sustantivo', pn: 'nombre propio', v: 'verbo', adj: 'adjetivo', adv: 'adverbio', prep: 'preposición',
  conj: 'conjunción', pron: 'pronombre', det: 'determinante', int: 'interjección', num: 'numeral',
};

export interface EnglishEntry {
  /** The dictionary form, when the word itself has no entry. */
  base?: string;
  /** The likeliest translation. */
  translation: string;
  /** One line per part of speech. */
  definitions: string[];
}

/** The dictionary is spelled the American way. */
const american = (word: string) =>
  word.replace('grey', 'gray').replace(/our(?=(s|ed|ing|ful|less|able|ite|ites|y|hood|er|ers)?$)/, 'or').replace(/([bcdghptv])re(?=s?$)/, '$1er').replace(/([iy])s(?=(e|es|ed|ing|er|ers|ation|ations)$)/, '$1z').replace(/ll(?=(ed|ing|er|ers)$)/, 'l');

/** An irregular form with an entry of its own shows both: "thought" is a noun and the past of "think". */
export function findEnglish(dict: EnEs, text: string): EnglishEntry | undefined {
  const word = text.toLowerCase().replaceAll('’', "'");
  return findForm(dict, word) ?? findForm(dict, american(word), true);
}

function findForm(dict: EnEs, word: string, respelled = false): EnglishEntry | undefined {
  const entriesOf = (form: string) => (Object.hasOwn(dict.words, form) ? dict.words[form]! : []);
  const own = entriesOf(word);
  const base = Object.hasOwn(dict.irregular, word) ? dict.irregular[word]! : own.length ? '' : (stems(word).find((s) => entriesOf(s).length) ?? '');
  const entries = [...own.map((e) => ({ of: '', e })), ...entriesOf(base).map((e) => ({ of: base, e }))];
  if (!entries.length) return undefined;
  return {
    ...(own.length ? (respelled ? { base: word } : {}) : { base }),
    translation: entries[0]!.e[1][0]!,
    definitions: entries.map(({ of, e: [pos, es] }) => {
      const label = [of, POS[pos]].filter(Boolean).join(', ');
      return `${label && `${label}: `}${es.join(', ')}`;
    }),
  };
}
