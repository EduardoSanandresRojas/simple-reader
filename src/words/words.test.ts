import { describe, expect, it } from 'vitest';
import type { BookMeta, LookupResult, SavedWord } from '../types';
import { memoryStorage } from '../storage';
import { planAnnotations } from '../sync/plan';
import { exportAnki } from './anki';
import { findSaved, indexWords } from './find';
import { isSaved, listWords, readWords, removeWord, toggleWord, WORDS_PATH } from './model';
import { loadWords, updateWords } from './store';

const book = { id: 'b1', title: 'A <b>book</b>', format: 'epub', addedAt: 1 } as BookMeta;
const result = (over: Partial<LookupResult> = {}): LookupResult => ({ word: 'thought', lang: 'en', base: 'think', translation: 'pensar', definitions: ['pensar', 'creer'], source: 'x', ...over });
const save = (words: SavedWord[], r: LookupResult, now: number) => toggleWord(words, r, { sentence: 'I "thought"\tso.', book }, now);

describe('saved words', () => {
  it('saves the dictionary form, recognises any form of it, and a second press removes it', () => {
    const one = save([], result(), 10);
    expect(one[0]).toMatchObject({ id: 'en:think', word: 'think', bookId: 'b1', sentence: 'I "thought" so.' });
    expect(isSaved(one, result({ word: 'thinks' }))).toBe(true);
    const gone = save(one, result(), 20);
    expect(isSaved(gone, result())).toBe(false);
    expect(gone[0]).toMatchObject({ deleted: true, updatedAt: 20 });
    expect(listWords(save(gone, result(), 30))).toHaveLength(1);
  });

  it('merges between devices through the same rule as the notes: both words stay, the newest change wins', () => {
    const file = (items: SavedWord[]) => JSON.stringify({ bookId: 'words', items });
    const a = save([], result(), 10);
    const b = save(removeWord(a, 'en:think', 50), result({ word: 'faro', base: undefined, lang: 'es' }), 20);
    const merged = planAnnotations(WORDS_PATH, file(a), file(b))!;
    expect(merged).toMatchObject({ local: true, remote: false });
    expect(listWords(readWords(JSON.parse(merged.text))).map((w) => w.word)).toEqual(['faro']);
  });

  it('keeps two changes made at once, and reads a damaged or hostile file as what is usable in it', async () => {
    const fs = memoryStorage();
    await Promise.all([updateWords((w) => save(w, result(), 1), fs), updateWords((w) => save(w, result({ word: 'run', base: undefined }), 2), fs)]);
    expect(await loadWords(fs)).toHaveLength(2);
    await fs.write(WORDS_PATH, 'oops');
    expect(await loadWords(fs)).toEqual([]);
    expect(readWords({ items: [null, 5, { id: 'x' }, { id: 'en:a', word: 'a', lang: 'klingon', definitions: [1, 'ok'], createdAt: 1, updatedAt: 1 }] })).toMatchObject([{ word: 'a', lang: 'other', definitions: ['ok'] }]);
  });

  it('exports to Anki one quoted row per word, with the text of the book escaped', () => {
    const [sep, html, tags, row, end] = exportAnki(save([], result(), 1)).split('\n');
    expect([sep, html, tags, end]).toEqual(['#separator:tab', '#html:true', '#tags column:3', '']);
    expect(row!.split('\t')).toHaveLength(3);
    expect(row).toMatch(/^"think"\t".*<b>pensar<\/b>.*creer.*I ""thought"" so\..*A &lt;b&gt;book&lt;\/b&gt;"\t"simple-reader english"$/);
  });
});

describe('findSaved: where the saved words are in a text', () => {
  const index = indexWords([...save([], result(), 1), ...save([], result({ word: 'run', base: undefined }), 1), ...save([], result({ word: 'give up', base: undefined }), 1), ...save([], result({ word: '食べる', base: undefined, lang: 'ja' }), 1)], { thought: 'think' });
  const found = (text: string, tokens?: Parameters<typeof findSaved>[2]) => findSaved(text, index, tokens).map((r) => text.slice(r.start, r.end));

  it('finds inflected and irregular English forms, and phrases, but not parts of other words', () => {
    expect(found('She thought of Running; he runs. A prune. They give up, give upon.')).toEqual(['thought', 'Running', 'runs', 'give up']);
  });

  it('takes a typographic apostrophe for a plain one', () => {
    const dont = indexWords(save([], result({ word: 'don’t', base: undefined }), 1));
    expect([findSaved('I don’t.', dont), findSaved("I don't.", dont)]).toEqual([[{ start: 2, end: 7 }], [{ start: 2, end: 7 }]]);
  });

  it('finds Japanese words by the dictionary form of each morpheme', () => {
    const tokens = [
      { surface_form: '肉', word_position: 1, basic_form: '肉' }, { surface_form: 'を', word_position: 2, basic_form: 'を' },
      { surface_form: '食べ', word_position: 3, basic_form: '食べる' }, { surface_form: 'た', word_position: 5, basic_form: 'た' },
    ] as Parameters<typeof findSaved>[2];
    expect(found('肉を食べた', tokens)).toEqual(['食べ']);
  });
});
