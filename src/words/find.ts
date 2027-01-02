// Where the saved words appear in a piece of text, in any of their forms. Pure.
import { stems } from '../lookup/stems';
import type { TextRange, WordToken } from '../lookup/word-at';
import type { SavedWord } from '../types';

export interface WordIndex {
  /** Single words written in letters, lower case. */
  words: Set<string>;
  /** Selections of several words. */
  phrases: string[];
  japanese: Set<string>;
  /** Irregular English forms (thought -> think), when that dictionary is loaded. */
  irregular: Record<string, string>;
}

/** Lower case, and one kind of apostrophe. */
const plain = (s: string) => s.toLowerCase().replaceAll('’', "'");

export function indexWords(saved: SavedWord[], irregular: Record<string, string> = {}): WordIndex {
  const live = saved.filter((w) => !w.deleted);
  const latin = live.filter((w) => w.lang !== 'ja').map((w) => plain(w.word));
  return {
    words: new Set(latin.filter((w) => !w.includes(' '))),
    phrases: latin.filter((w) => w.includes(' ')),
    japanese: new Set(live.filter((w) => w.lang === 'ja').map((w) => w.word)),
    irregular,
  };
}

/** A quick no for most paragraphs, before the tokenizer is asked: the first character of a word survives inflection. */
export const mayHoldJapanese = (text: string, index: WordIndex): boolean => [...index.japanese].some((w) => text.includes(w[0]!));

const LETTERS = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

/** `tokens` are the morphemes of `text`, needed only for Japanese. */
export function findSaved(text: string, index: WordIndex, tokens: readonly (WordToken & { basic_form?: string })[] = []): TextRange[] {
  const out: TextRange[] = [];
  const lower = plain(text);
  const sameLength = lower.length === text.length; // a few letters grow when lowered, and the offsets would be off
  if (index.words.size) {
    for (const m of text.matchAll(LETTERS)) {
      const word = plain(m[0]);
      const irregular = Object.hasOwn(index.irregular, word) ? [index.irregular[word]!] : [];
      if ([word, ...irregular, ...stems(word)].some((w) => index.words.has(w))) out.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  const isLetter = (c: string | undefined) => !!c && /[\p{L}\p{M}]/u.test(c);
  for (const phrase of sameLength ? index.phrases : [])
    for (let i = lower.indexOf(phrase); i >= 0; i = lower.indexOf(phrase, i + phrase.length))
      if (!isLetter(lower[i - 1]) && !isLetter(lower[i + phrase.length])) out.push({ start: i, end: i + phrase.length });

  const spans = tokens.map((t) => ({ t, start: t.word_position - 1, end: t.word_position - 1 + t.surface_form.length }));
  for (const { t, start, end } of spans) if (index.japanese.has(t.surface_form) || index.japanese.has(t.basic_form ?? '')) out.push({ start, end });
  // A word the tokenizer splits (a compound) counts where it starts and ends with one of its pieces.
  const starts = new Set(spans.map((s) => s.start));
  const ends = new Set(spans.map((s) => s.end));
  for (const word of spans.length ? index.japanese : [])
    for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length))
      if (starts.has(i) && ends.has(i + word.length)) out.push({ start: i, end: i + word.length });
  return out;
}
