import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anatomy } from '../bench/anatomies.mjs';
import { load, solveAll, check } from '../src/index.js';
import { cyclicSeeds } from '../src/cyclic.js';
import { dist, qang } from '../src/math.js';

function solve(id, extra = '', loop = true) {
  const src = anatomy(id).src.trim() + ' ' + extra + '\n';
  const M = load(loop ? src : src.replace(' loop', ''));
  const [s] = solveAll(M);
  return { s, r: check(M, s) };
}
test('cyclic preference biases towards rest and respects hinge limits', () => {
  const ring = cyclicSeeds(
    [
      [18, 8],
      [18, 10],
      [18, 20],
      [18, 8],
    ],
    [
      [-30, 30],
      [5, 10],
    ],
  );
  assert.equal(ring.length, 3);
  for (const [x, y] of ring) {
    assert.ok(x > 0 && x < 18);
    assert.ok(y >= 5 && y <= 10);
  }
});
test('redundant hinges close without changing planted feet or hiding the old seam', () => {
  for (const id of [415, 901]) {
    const old = solve(id, 'cyclic 0'),
      { s, r } = solve(id);
    assert.match(old.r.text, /LOOP/);
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.phases, old.r.phases);
    const a = s.frames[0],
      b = s.frames.at(-1);
    a.W.forEach((v, i) => assert.ok(qang(v, b.W[i]) < 0.001));
    for (const { f } of s.march.feet)
      s.frames.forEach((p, k) => assert.ok(dist(p.p[f.i], old.s.frames[k].p[f.i]) < 0.0001));
  }
});
test('travel keeps its displacement and non-loop clips keep the forward solver', () => {
  const { s } = solve(415, 'travel cyclic 1');
  const i = s.march.b.i;
  assert.ok(Math.abs(s.frames.at(-1).p[i][2] - s.frames[0].p[i][2] - s.march.stride) < 1e-6);
  assert.deepEqual(solve(415, '', false).s.frames, solve(415, 'cyclic 0', false).s.frames);
  assert.throws(() => solve(415, 'cyclic 2'), /cyclic/);
});
