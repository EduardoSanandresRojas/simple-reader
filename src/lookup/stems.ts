/** What an English word can be an inflection of, by spelling alone; the word itself is not included. Some guesses are not words. */
export function stems(word: string): string[] {
  const out: string[] = [];
  const cut = (suffix: string, ...endings: string[]) => {
    if (!word.endsWith(suffix) || word.length < suffix.length + 2) return;
    const stem = word.slice(0, -suffix.length);
    for (const e of endings) out.push(stem + e);
    if (/^e|^i/.test(suffix) && /([b-df-hj-np-tv-z])\1$/.test(stem)) out.push(stem.slice(0, -1)); // stopped: stop
  };
  cut("'s", '');
  cut('ies', 'y', 'ie');
  cut('ves', 'f', 'fe');
  cut('es', '', 'e');
  cut('s', '');
  cut('ied', 'y', 'ie');
  cut('ed', '', 'e');
  cut('ying', 'ie');
  cut('ing', '', 'e');
  cut('ier', 'y');
  cut('er', '', 'e');
  cut('iest', 'y');
  cut('est', '', 'e');
  return [...new Set(out)];
}
