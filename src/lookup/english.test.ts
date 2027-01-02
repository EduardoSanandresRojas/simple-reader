import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGzJson } from './dict-file';
import { type EnEs, findEnglish } from './english';

describe('the offline English dictionary, as shipped', () => {
  const dict = parseGzJson<EnEs>(new Uint8Array(fs.readFileSync('public/dict/en-es.json.gz')));
  it.each([
    ['run', 'correr', undefined],
    ['Lighthouse', 'faro', undefined],
    ['running', 'correr', undefined],
    ['walked', 'caminar', 'walk'],
    ['children', 'niño', 'child'],
    ['went', 'ir', 'go'],
    ['harbour', 'puerto', 'harbor'],
    ['colours', 'color', 'color'],
    ['grey', 'gris', 'gray'],
    ['theatre', 'teatro', 'theater'],
    ['realised', 'percatarse', 'realize'],
    ['travelling', 'viajar', undefined],
  ])('%s', async (word, es, base) => {
    const hit = findEnglish(await dict, word);
    expect([hit?.translation, ...(hit?.definitions ?? [])].join(' ')).toContain(es);
    if (base) expect(hit?.base).toBe(base);
  });
  it.each(['constructor', 'xqzt', ''])('knows nothing of "%s"', async (word) => expect(findEnglish(await dict, word)).toBeUndefined());
});
