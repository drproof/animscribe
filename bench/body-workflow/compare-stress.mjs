// Compare two planner runs only if both used the same unplanned motions.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function read(path) {
  return readFileSync(path, 'utf8').trim().split('\n').map(line => JSON.parse(line));
}

const previous = read(process.argv[2]);
const current = read(process.argv[3]);
assert.equal(current.length, previous.length);
const pairs = current.map((r, i) => {
  const prior = previous[i];
  assert.equal(r.id, i);
  assert.ok(!r.error && !prior.error, 'invalid scene ' + i);
  for (const key of ['id', 'seed', 'group', 'model', 'blocks', 'before']) {
    assert.deepEqual(r[key], prior[key], 'different ' + key + ' in scene ' + i);
  }
  return { ...r, prior: prior.after };
});

function summary(group, rows) {
  const count = fn => rows.filter(fn).length;
  return {
    group,
    total: rows.length,
    previous: count(r => r.prior.clean),
    now: count(r => r.after.clean),
    gained: count(r => !r.prior.clean && r.after.clean),
    lost: count(r => r.prior.clean && !r.after.clean),
    free: count(r => r.after.free),
    silent: count(r => !r.after.clean && !r.after.problems.length),
  };
}
console.table([
  summary('all', pairs),
  ...[...new Set(pairs.map(r => r.group))].map(group => summary(group, pairs.filter(r => r.group === group))),
  summary('blocked keys', pairs.filter(r => r.before.key > 1e-6)),
  summary('clear keys', pairs.filter(r => r.before.key <= 1e-6)),
]);
const depth = result => Math.max(result.self, result.block);
for (const r of pairs) {
  const delta = depth(r.after) - depth(r.prior);
  if (r.prior.clean && !r.after.clean) console.log('lost scene', r.id);
  if (delta > 0.001) console.log('depth increased >1mm', r.id, (1000 * delta).toFixed(2), 'mm');
}
