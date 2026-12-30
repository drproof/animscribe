import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, compare } from '../bench/population.mjs';
import { load, solveAll } from '../src/index.js';

const solve = src => solveAll(load(src + '\n'))[0];
test('dynamic preview reduces lateral acceleration and support violations on a quadruped', () => {
  const { before, after } = compare(0);
  assert.ok(after.accel < before.accel * 0.5);
  assert.ok(after.outside < before.outside);
  assert.equal(after.missing, 0);
  assert.ok(after.slip <= before.slip + 0.001);
});
test('preview keeps target contacts, repeats over cycles and defaults off', () => {
  const src = generate(0).replace('dynamic ', 'cycles 2 ');
  const old = solve(src),
    off = solve(src + 'dynamic 0'),
    on = solve(src + 'dynamic 1');
  assert.deepEqual(old.march.body(0.12), off.march.body(0.12));
  assert.notDeepEqual(on.march.body(0.12), off.march.body(0.12));
  for (let j = 0; j <= 32; j++) {
    const u = j / 64;
    for (const key of ['d', 'a'])
      assert.ok(on.march.body(u)[key].every((v, k) => Math.abs(v - on.march.body(u + 0.5)[key][k]) < 1e-10));
    assert.deepEqual(
      on.march.feet.map(f => f.at(u)),
      old.march.feet.map(f => f.at(u)),
    );
  }
});
test('dynamic march rejects missing prerequisites and invalid strength', () => {
  assert.throws(() => solve(generate(0).replace('adaptive 1', '') + '1'), /requires adaptive/);
  assert.throws(() => solve(generate(0) + '2'), /0 or 1/);
});
test('population is deterministic and covers four leg counts', () => {
  const sources = Array.from({ length: 100 }, (_, id) => generate(id));
  assert.equal(new Set(sources).size, 100);
  for (const [id, src] of sources.entries()) {
    assert.equal(generate(id), src);
    assert.equal(src.match(/foot\d+\.lr/g).length, 2 + (id % 4));
  }
});
