// Underlines the saved words of a document. It uses the browser's custom highlights, which paint ranges without touching the
// page: no element is added, so positions and annotations stay valid. A browser without them simply shows no underlines.
import { HAS_KANA, HAS_KANJI } from '../lookup/script';
import { toDomRange, type WordToken } from '../lookup/word-at';
import type { SavedWord } from '../types';
import { findSaved, indexWords, mayHoldJapanese } from '../words/find';
import { BLOCK, baseTextWalker } from './selection';
import { WORD_MARK } from './theme';

const SLICE_MS = 12;
const runs = new WeakMap<Element, number>();

const isJapanese = (text: string) => HAS_KANJI.test(text) || HAS_KANA.test(text);

/**
 * Marks `words` in the text of `root`; a newer call cancels one still working. `groupOf` says which text nodes read as one
 * piece of text: a paragraph by default, so a word can run across <em> or furigana.
 */
export async function markWords(root: Element, words: SavedWord[], groupOf?: (n: Text) => Element | null | undefined): Promise<void> {
  const view = root.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  const registry = view?.CSS?.highlights;
  if (!view || !registry || !view.Highlight) return;
  const run = (runs.get(root) ?? 0) + 1;
  runs.set(root, run);
  const live = words.filter((w) => !w.deleted);
  if (!live.length) return void registry.delete(WORD_MARK);

  const groups: Text[][] = [];
  let last: unknown;
  const walker = baseTextWalker(root);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const group = groupOf ? groupOf(n) : (n.parentElement?.closest(BLOCK) ?? root);
    if (group === last) groups.at(-1)!.push(n);
    else groups.push([n]);
    last = group;
  }

  const irregular = live.some((w) => w.lang === 'en') ? await import('../lookup/english').then((m) => m.loadEnEs()).then((d) => d.irregular, () => undefined) : undefined;
  const index = indexWords(live, irregular);
  const marks = new view.Highlight();
  let sliceStart = performance.now();
  for (const nodes of groups) {
    const parts = nodes.map((n) => n.data);
    const text = parts.join('');
    const tokens = isJapanese(text) && mayHoldJapanese(text, index) ? await import('../lookup/ja').then((m) => m.tokenize(text)).catch(() => []) : [];
    if (runs.get(root) !== run) return;
    for (const { start, end } of findSaved(text, index, tokens as WordToken[])) {
      const at = toDomRange(parts, start, end);
      if (!at || !nodes[at.startPart]!.isConnected || !nodes[at.endPart]!.isConnected) continue;
      const range = root.ownerDocument.createRange();
      range.setStart(nodes[at.startPart]!, at.startOffset);
      range.setEnd(nodes[at.endPart]!, at.endOffset);
      marks.add(range);
    }
    if (performance.now() - sliceStart > SLICE_MS) {
      await new Promise((r) => setTimeout(r));
      sliceStart = performance.now();
    }
  }
  if (runs.get(root) === run) registry.set(WORD_MARK, marks);
}
