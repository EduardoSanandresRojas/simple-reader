// The user's word list: looked-up words kept with their sentence. Pure; storage is in store.ts.
import { previewText } from '../annotations/model';
import type { BookMeta, LookupResult, SavedWord } from '../types';

/**
 * Stored beside the annotations and in their shape, `{ bookId, items }`, so sync merges it item by item like a book's
 * notes, in this version and in older ones. Book ids are hashes: none is ever "words".
 */
export const WORDS_ID = 'words';
export const WORDS_PATH = `annotations/${WORDS_ID}.json`;

const MAX_SENTENCE = 400;
const MAX_DEFINITIONS = 6;

export const wordId = (r: Pick<LookupResult, 'lang' | 'word' | 'base'>): string => `${r.lang}:${(r.base ?? r.word).toLowerCase()}`;

export const isSaved = (words: SavedWord[], r: LookupResult): boolean => words.some((w) => w.id === wordId(r) && !w.deleted);

/** Saves the word of a lookup, or removes it when it is already saved. */
export function toggleWord(words: SavedWord[], r: LookupResult, from: { sentence: string; book: BookMeta }, now: number): SavedWord[] {
  const old = words.find((w) => w.id === wordId(r));
  if (old && !old.deleted) return removeWord(words, old.id, now);
  const word: SavedWord = {
    id: wordId(r),
    word: r.base ?? r.word,
    lang: r.lang,
    // The reading of the selection is the inflected one: it only fits the word when that is what was selected.
    ...(r.base ? { reading: r.baseReading } : { reading: r.reading, romaji: r.romaji }),
    translation: r.translation,
    definitions: r.definitions.slice(0, MAX_DEFINITIONS),
    sentence: previewText(from.sentence, MAX_SENTENCE),
    bookId: from.book.id,
    book: from.book.title,
    createdAt: now,
    updatedAt: Math.max(now, (old?.updatedAt ?? 0) + 1),
  };
  return [...words.filter((w) => w.id !== word.id), word];
}

/** Leaves a tombstone, so sync can tell "removed" from "never had". */
export const removeWord = (words: SavedWord[], id: string, now: number): SavedWord[] =>
  words.map((w) => (w.id === id && !w.deleted ? { ...w, deleted: true, updatedAt: Math.max(now, w.updatedAt + 1) } : w));

/** What the user sees: newest first. */
export const listWords = (words: SavedWord[]): SavedWord[] => words.filter((w) => !w.deleted).sort((a, b) => b.createdAt - a.createdAt);

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Whatever was on disk or came from the bucket, as a usable list: bad items are dropped. */
export function readWords(raw: unknown): SavedWord[] {
  const items = raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : undefined;
  if (!Array.isArray(items)) return [];
  return items.flatMap((i): SavedWord[] => {
    if (!i || typeof i.id !== 'string' || typeof i.word !== 'string' || !i.word || !Number.isFinite(i.createdAt) || !Number.isFinite(i.updatedAt)) return [];
    return [{
      id: i.id, word: i.word, lang: ['ja', 'en', 'es'].includes(i.lang) ? i.lang : 'other',
      reading: text(i.reading), romaji: text(i.romaji), translation: text(i.translation),
      definitions: Array.isArray(i.definitions) ? i.definitions.filter((d: unknown) => typeof d === 'string') : [],
      sentence: text(i.sentence) ?? '', bookId: text(i.bookId) ?? '', book: text(i.book) ?? '',
      createdAt: i.createdAt, updatedAt: i.updatedAt, ...(i.deleted === true ? { deleted: true } : {}),
    }];
  });
}
