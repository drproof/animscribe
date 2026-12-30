import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anatomy } from '../bench/anatomies.mjs';
import { load, solveAll, check } from '../src/index.js';
import { measureSolved } from '../bench/population.mjs';

function run(id, enabled = true) {
  const src = anatomy(id).src.trim() + (enabled ? ' workspace 1' : '') + '\n';
  const model = load(src),
    [s] = solveAll(model);
  return { s, metrics: measureSolved(s, check(model, s)) };
}
test('workspace leaves a clean gait and its foot positions intact', () => {
  const a = run(0),
    b = run(0, false);
  assert.equal(a.s.march.plan, undefined);
  assert.deepEqual(a.s.frames, b.s.frames);
});
test('workspace repairs radial and offset mounts without shortening the stride', () => {
  for (const id of [800, 827, 241, 650]) {
    const old = run(id, false),
      now = run(id);
    assert.ok(old.metrics.issues.length);
    assert.deepEqual(now.metrics.issues, []);
    assert.equal(now.metrics.missing + now.metrics.outside, 0);
    assert.equal(now.s.march.stride, old.s.march.stride);
    assert.equal(now.s.dur, old.s.dur);
    assert.ok(now.s.march.plan);
    assert.ok(now.metrics.slip < 0.01);
  }
});
test('workspace requires continuous marching', () => {
  const src = anatomy(0).src.trim().replace('continuous 1', 'continuous 0');
  assert.throws(() => solveAll(load(src + ' workspace 1\n')), /requires continuous/);
});
