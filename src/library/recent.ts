// "Continue reading": the books opened most recently.
import type { BookMeta } from '../types';

export const RECENT_LIMIT = 8;

/** `opened` maps a book id to when it was last opened. Newest first; ids without a book are ignored; ties go by id. */
export function recentBooks<T extends BookMeta>(books: readonly T[], opened: ReadonlyMap<string, number>, limit = RECENT_LIMIT): T[] {
  return books
    .filter((b) => opened.has(b.id))
    .sort((a, b) => opened.get(b.id)! - opened.get(a.id)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, limit);
}

/**
 * When each book was last opened on this device. It is not part of the synced position: opening a book does not make its
 * position newer than the one another device saved.
 */
const OPENED = 'sr.opened';

export function openedTimes(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(OPENED) ?? '{}') as Record<string, number> | null) ?? {};
  } catch {
    return {};
  }
}

export function markOpened(id: string): void {
  try {
    localStorage.setItem(OPENED, JSON.stringify({ ...openedTimes(), [id]: Date.now() }));
  } catch {
    /* storage is full: the book is just not moved up in "Continue reading" */
  }
}
