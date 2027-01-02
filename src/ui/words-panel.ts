import type { SavedWord } from '../types';
import { exportAnki } from '../words/anki';
import { listWords, removeWord } from '../words/model';
import { loadWords, updateWords } from '../words/store';
import { download, h, icon, iconButton, sheet, toast } from './dom';

const LANG: Partial<Record<SavedWord['lang'], string>> = { ja: 'ja', en: 'en', es: 'es' };

/** The saved words of every book, newest first, in a side sheet: remove them, or take them to Anki. */
export function openWords(host: HTMLElement): void {
  const dlg = sheet('sheet-notes', 'Saved words');
  dlg.addEventListener('close', () => dlg.remove());

  function row(w: SavedWord): HTMLElement {
    const lang = LANG[w.lang] ?? null;
    return h('li', { class: 'word' },
      h('div', { class: 'word-body' },
        h('p', { class: 'word-head' }, h('b', { lang }, w.word), w.reading && w.reading !== w.word && h('span', { lang }, w.reading)),
        h('p', {}, w.translation || w.definitions[0] || ''),
        w.sentence && h('p', { class: 'word-sentence', lang }, w.sentence),
        w.book && h('p', { class: 'word-book' }, w.book)),
      iconButton('trash', `Remove ${w.word}`, () => void updateWords((all) => removeWord(all, w.id, Date.now())).then(render, () => toast("Couldn't remove the word.", 'error')), 'small'));
  }

  function render(words: SavedWord[]) {
    const live = listWords(words);
    dlg.replaceChildren(
      h('div', { class: 'toc notes' },
        h('div', { class: 'set-head' }, h('h2', {}, 'Saved words'), iconButton('close', 'Close saved words', () => dlg.close())),
        live.length
          ? h('div', { class: 'notes-tools' },
              h('button', { class: 'btn small', type: 'button', onclick: () => download('simple-reader-words.txt', exportAnki(words), 'text/plain') }, icon('download'), 'Export for Anki'),
              h('span', { class: 'note-hint' }, 'In Anki: File, Import'))
          : h('p', { class: 'notes-empty' }, 'No saved words yet. Look a word up in a book and press its star to keep it here with its sentence.'),
        h('ul', { class: 'ann-list', 'aria-label': 'Saved words' }, ...live.map(row))));
  }

  host.append(dlg);
  void loadWords().then((words) => {
    render(words);
    dlg.showModal();
  });
}
