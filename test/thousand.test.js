import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anatomy, families } from '../bench/anatomies.mjs';
import { load, solveAll, check } from '../src/index.js';
import { measureSolved } from '../bench/population.mjs';

test('1000 unique deterministic rigs in ten equal groups', () => {
  const seen = new Set(),
    legs = new Set();
  for (let i = 0; i < 1000; i++) {
    const a = anatomy(i);
    assert.deepEqual(a, anatomy(i));
    assert.equal(a.family, families[Math.floor(i / 100)]);
    assert.equal(a.src.match(/^part foot/gm).length, a.legs);
    assert.equal(a.src.match(/^bar arm/gm)?.length ?? 0, a.arms);
    assert.match(a.src, /adaptive 1 stride .* dynamic 1 continuous 1/);
    seen.add(a.src);
    legs.add(a.legs);
  }
  assert.equal(seen.size, 1000);
  assert.deepEqual(
    [...legs].sort((a, b) => a - b),
    [4, 5, 6, 7, 8, 9, 10],
  );
  for (const id of [-1, 1000, 1.5, NaN]) assert.throws(() => anatomy(id));
});
test('all ten families reach the motion checker, including crowded bodies', () => {
  for (let i = 0; i < 1000; i += 100) {
    const { src, legs } = anatomy(i + 1);
    const M = load(src),
      [S] = solveAll(M),
      report = check(M, S);
    assert.equal(S.march.feet.length, legs);
    const metrics = measureSolved(S, report);
    assert.ok(Number.isFinite(metrics.accel) && Number.isFinite(metrics.slip));
    assert.ok(metrics.missing + metrics.outside <= metrics.frames);
  }
});
