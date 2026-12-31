import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = file =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse)
    .sort((a, b) => a.id - b.id);
const [before, after] = process.argv.slice(2);
if (!after) throw Error('node bench/placement-compare.mjs BEFORE.jsonl AFTER.jsonl');
const a = read(before),
  b = read(after);
assert.equal(a.length, b.length);
for (const [i, row] of a.entries()) {
  assert.equal(row.id, i);
  assert.equal(b[i].id, i);
  assert.equal(b[i].src, row.src, 'changed scene ' + i);
  assert.ok(!row.error && !b[i].error, 'failed execution ' + i);
}

console.log('| Gruppe | Anzahl | Vorher | Jetzt | Neu bestanden | Verloren |');
console.log('|---|---:|---:|---:|---:|---:|');
function group(name, filter) {
  const ids = a.filter(filter).map(r => r.id);
  const old = ids.filter(i => a[i].pass),
    current = ids.filter(i => b[i].pass);
  const gains = current.filter(i => !a[i].pass),
    losses = old.filter(i => !b[i].pass);
  console.log(
    '| ' + [name, ids.length, old.length, current.length, gains.length, losses.length].join(' | ') + ' |',
  );
  return losses;
}
const lost = group('Gesamt', () => true);
for (const shape of ['book', 'cube', 'ball', 'parcel']) group(shape, r => r.shape === shape);
group('Handseitig', r => !r.reverse);
group('Gegenüber', r => r.reverse);
group('Mit Hindernis', r => r.blocked);
group('Ohne Hindernis', r => !r.blocked);
console.log('\nRückschritte', lost.join(', '));
for (const i of lost) console.log(i, Object.keys(b[i].failures).join(), b[i].problems.join(' / '));
