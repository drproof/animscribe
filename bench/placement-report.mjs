import { readFileSync } from 'node:fs';
import { scene } from './placement-cases.mjs';
import assert from 'node:assert/strict';

const file = process.argv[2] ?? 'out/placement-56001-1000.jsonl';
const rows = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
const seed = rows[0].seed;
for (const [i, r] of rows.entries()) {
  assert.equal(i, r.id);
  assert.equal(r.src, scene(i, seed).src);
}
assert.equal(new Set(rows.map(r => r.src)).size, rows.length);
const clean = r => !r.error && !r.problems.length,
  direct = r => !r.error && !Object.keys(r.failures).length,
  target = r => !r.error && !('target' in r.failures),
  count = (a, f) => a.filter(f).length;
function group(label, filter) {
  const a = rows.filter(filter);
  console.log(
    '| ' +
      [
        label,
        a.length,
        count(a, r => r.planned),
        count(a, target),
        count(a, clean),
        count(a, direct),
        count(a, r => r.pass),
      ].join(' | ') +
      ' |',
  );
}
console.log(
  '| Gruppe | Anzahl | Plan | Zielkontakt | Prüfer sauber | Direktmessung sauber | Beides sauber |',
);
console.log('|---|---:|---:|---:|---:|---:|---:|');
group('Alle', () => true);
for (const s of ['book', 'cube', 'ball', 'parcel']) group(s, r => r.shape === s);
for (const [key, a, b] of [
  ['blocked', 'Mit Block', 'Ohne Block'],
  ['reverse', 'Start gegenüber', 'Start handseitig'],
  ['opposed', 'Gegenhalt aktiv', 'Ohne Gegenhalt'],
]) {
  group(a, r => r[key]);
  group(b, r => !r[key]);
}
for (const side of ['l', 'r']) group(side, r => r.side === side);
group('Handseitig ohne Block', r => !r.reverse && !r.blocked);
group('Gegenüber ohne Block', r => r.reverse && !r.blocked);
console.log(
  '\nAusführungsfehler',
  count(rows, r => r.error),
  'Unauffällig trotz Messfehler',
  count(rows, r => clean(r) && !direct(r)),
);
for (const [title, extract] of [
  ['Direktmessung', r => Object.keys(r.failures)],
  ['Prüfer', r => r.problems.map(p => p.split(' ')[0])],
]) {
  const counts = new Map();
  for (const r of rows.filter(r => !r.error))
    for (const key of new Set(extract(r))) counts.set(key, 1 + (counts.get(key) ?? 0));
  console.log(
    '\n' + title,
    Array.from(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => k + ' ' + v)
      .join(', '),
  );
}
for (const key of ['handTable', 'wrist', 'pads', 'skin', 'objectBlock', 'handBlock']) {
  const a = rows.filter(r => !r.error && key in r.failures);
  console.log(
    key,
    'first detected before pickup / holding / release',
    count(a, r => r.failures[key] < 1),
    count(a, r => r.failures[key] >= 1 && r.failures[key] <= 3),
    count(a, r => r.failures[key] > 3),
  );
}
