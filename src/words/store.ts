import { storage } from '../storage/index';
import type { SavedWord, Storage } from '../types';
import { readWords, WORDS_ID, WORDS_PATH } from './model';

export async function loadWords(fs: Storage = storage): Promise<SavedWord[]> {
  const data = await fs.read(WORDS_PATH);
  try {
    return readWords(JSON.parse(new TextDecoder().decode(data ?? new Uint8Array())));
  } catch {
    return []; // none yet, or a damaged file
  }
}

let writes: Promise<unknown> = Promise.resolve();

/** Applies `change` to the list as it is stored now (a sync may have added to it) and returns the new one. */
export function updateWords(change: (words: SavedWord[]) => SavedWord[], fs: Storage = storage): Promise<SavedWord[]> {
  const run = writes.then(async () => {
    const items = change(await loadWords(fs));
    await fs.write(WORDS_PATH, JSON.stringify({ bookId: WORDS_ID, items }));
    return items;
  });
  writes = run.catch(() => {});
  return run;
}
