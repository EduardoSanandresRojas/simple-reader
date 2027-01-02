// One-off: builds public/dict/en-es.json.gz.
//   node --experimental-transform-types src/lookup/tools/build-en-es.mjs <en-es.sqlite3> <folder with verb.exc noun.exc adj.exc adv.exc>
// Words: WikDict (https://www.wikdict.com/page/download), made from Wiktionary, CC BY-SA 4.0. Irregular forms: the exception
// lists of WordNet 3.0. Keeps, for each part of speech, the translations with the best scores, best first.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';
import { stems } from '../stems.ts';

const [dbPath, excDir] = process.argv.slice(2);
const MAX_PER_POS = 6;
const POS = { Noun: 'n', ProperNoun: 'pn', Verb: 'v', Adjective: 'adj', Adverb: 'adv', Preposition: 'prep', Conjunction: 'conj', Pronoun: 'pron', Interjection: 'int', Numeral: 'num', Determiner: 'det', Article: 'det' };

const found = new Map(); // word -> part of speech -> translation -> [best score, senses it is in, place in its list]
for (const { lexentry, written_rep, trans_list, score } of new DatabaseSync(dbPath, { readOnly: true }).prepare('select lexentry, written_rep, trans_list, score from translation where is_good').iterate()) {
  const word = written_rep.toLowerCase().replaceAll('’', "'");
  const pos = POS[lexentry.split('__')[1]] ?? '';
  if (!found.has(word)) found.set(word, new Map());
  const byPos = found.get(word);
  if (!byPos.has(pos)) byPos.set(pos, new Map());
  trans_list.split(' | ').forEach((es, i) => {
    const old = byPos.get(pos).get(es) ?? [0, 0, i];
    byPos.get(pos).set(es, [Math.max(old[0], score ?? 0), old[1] + 1, Math.min(old[2], i)]);
  });
}
const better = (a, b) => b[0] - a[0] || a[2] - b[2] || b[1] - a[1];
const words = Object.create(null);
for (const [word, byPos] of found) {
  const parts = [...byPos].map(([pos, es]) => ({ pos, es: [...es].sort((a, b) => better(a[1], b[1])) }));
  parts.sort((a, b) => better(a.es[0][1], b.es[0][1]));
  words[word] = parts.map(({ pos, es }) => [pos, es.slice(0, MAX_PER_POS).map(([t]) => t)]);
}

const irregular = Object.create(null);
for (const file of ['verb.exc', 'noun.exc', 'adj.exc', 'adv.exc']) {
  for (const line of fs.readFileSync(`${excDir}/${file}`, 'utf8').split('\n')) {
    const [form, base] = line.trim().split(' ');
    if (!base || form.includes('_') || form === base || !words[base] || irregular[form]) continue;
    // The suffix rules find it alone, unless the form is a word of its own and they are never asked.
    if (!words[form] && stems(form).find((s) => words[s]) === base) continue;
    irregular[form] = base;
  }
}
const bytes = zlib.gzipSync(JSON.stringify({ words, irregular }), { level: 9 });
fs.writeFileSync(new URL('../../../public/dict/en-es.json.gz', import.meta.url), bytes);
console.log(Object.keys(words).length, 'words,', Object.keys(irregular).length, 'irregular forms,', bytes.length, 'bytes');
