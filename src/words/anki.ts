// The word list as a text file Anki imports: https://docs.ankiweb.net/importing/text-files.html. Pure.
import type { SavedWord } from '../types';
import { listWords } from './model';

// Books are untrusted and the fields are HTML.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Quoted, so tabs, line breaks and quotes inside a field do not break the row. */
const field = (s: string) => `"${s.replace(/"/g, '""')}"`;
const LANGUAGE: Record<SavedWord['lang'], string> = { ja: 'japanese', en: 'english', es: 'spanish', other: 'other' };

/**
 * Two fields, front and back, which fit Anki's Basic note type, and the tags. The front is only the word: Anki matches notes
 * by their first field, so importing the list again updates the cards instead of adding them twice.
 */
export function exportAnki(words: SavedWord[]): string {
  const rows = listWords(words).map((w) => {
    const back = [
      [w.reading, w.romaji].filter(Boolean).map((s) => esc(s!)).join(' · '),
      w.translation && `<b>${esc(w.translation)}</b>`,
      w.definitions.filter((d) => d !== w.translation).map(esc).join('<br>'),
      w.sentence && `<i>${esc(w.sentence)}</i>`,
      esc(w.book),
    ].filter(Boolean).join('<br><br>');
    return [esc(w.word), back, `simple-reader ${LANGUAGE[w.lang]}`].map(field).join('\t');
  });
  return ['#separator:tab', '#html:true', '#tags column:3', ...rows].join('\n') + '\n';
}
