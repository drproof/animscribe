import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, compare } from '../bench/population.mjs';
import { load, solveAll } from '../src/index.js';

const solve = src => solveAll(load(src + '\n'))[0];
test('continuous IK handles a short swing, a folded shin and crowded footprints', () => {
  for (const id of [10, 38, 63]) {
    const { before, after } = compare(id, true);
    assert.ok(before.issues.length);
    assert.deepEqual(after.issues, []);
    assert.equal(after.outside + after.missing, 0);
    assert.equal(after.frames, before.frames);
  }
});
test('continuous march keeps stance planted, repeats the loop and preserves stride', () => {
  const src = generate(63) + '1';
  const old = solve(src),
    s = solve(src + ' continuous 1');
  assert.ok(Math.abs(s.march.stride - old.march.stride) < 1e-10);
  assert.ok(s.march.feet.some(q => Math.abs(q.clearance) > 0.01));
  for (const q of s.march.feet) {
    const a = q.at(q.ph + 0.05),
      b = q.at(q.ph + 0.15);
    assert.ok(a.down && b.down);
    assert.ok(Math.abs(a.p[2] - b.p[2] - 0.1 * s.march.stride) < 1e-8);
  }
  for (const [i, p] of s.frames[0].p.entries())
    assert.ok(Math.hypot(...p.map((v, j) => v - s.frames.at(-1).p[i][j])) < 0.001);
});
test('continuous march needs dynamic preview and stays opt-in', () => {
  const src = generate(3);
  assert.throws(() => solve(src + '0 continuous 1'), /requires/);
  assert.throws(() => solve(src + '1 continuous 2'), /continuous/);
  assert.deepEqual(solve(src + '1').frames, solve(src + '1 continuous 0').frames);
});
