import test from 'node:test';
import assert from 'node:assert/strict';
import { cases, obstacle, sample, evaluate } from '../bench/body-workflow/obstacles.mjs';
import { dist } from '../src/math.js';

for (const [i, [body, chain]] of cases.entries()) {
  test('obstacle clearance in motion and GLB: ' + body + ' ' + chain, () => {
    const r = evaluate(i);
    assert.ok(r.before > 0 && r.beforeMM > 0);
    assert.equal(r.after, 0);
    assert.equal(r.reopened, 0);
    assert.equal(r.afterMM, 0);
    assert.equal(r.exportMM, 0);
    assert.equal(r.detours, 2);
  });
}

test('spider swivels around the foot before liftoff and keeps the given poses', () => {
  const row = cases[4],
    block = obstacle(4);
  block[1][0] += 0.3 * block[2][0];
  const free = sample(row),
    changed = sample(row, [block]);
  assert.ok(changed.S.detours.some(d => d.swivel));
  assert.deepEqual(changed.report.problems, []);
  for (const k of [0, 90, 120, 210]) {
    const a = free.S.frames[k],
      b = changed.S.frames[k];
    for (const [i, p] of a.p.entries()) assert.ok(dist(p, b.p[i]) < 1e-8);
  }
  assert.ok(dist(free.tip(free.S.frames[8]), changed.tip(changed.S.frames[8])) < 1e-8);
});

test('a remote obstacle leaves the complete motion unchanged', () => {
  const free = sample(cases[0]),
    remote = sample(cases[0], [['Far', [7, 3, 7], [1, 1, 1]]]);
  assert.deepEqual(remote.S.detours, []);
  for (const [i, f] of free.S.frames.entries()) assert.deepEqual(remote.S.frames[i].W, f.W);
});

test('blocked authored pose remains a visible collision', () => {
  const row = cases[1],
    free = sample(row),
    p = free.tip(free.S.frames[90]);
  const result = sample(row, [['Wall', p, [0.2, 0.2, 0.2]]]);
  assert.match(result.report.text, /HIT tail\/Wall/);
  assert.ok(dist(result.tip(result.S.frames[90]), p) < 1e-8);
});
