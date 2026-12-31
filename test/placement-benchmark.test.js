import test from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../bench/placement-cases.mjs';
import { overlaps, score } from '../bench/placement-score.mjs';
import { load, solveAll } from '../src/index.js';

test('placement population is reproducible and distinct', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => scene(i));
  assert.equal(new Set(rows.map(r => r.src)).size, 1000);
  assert.deepEqual(scene(433), rows[433]);
  assert.notEqual(scene(433, 11).src, rows[433].src);
  for (const key of ['book', 'cube', 'ball', 'parcel'])
    assert.equal(rows.filter(r => r.shape === key).length, 250);
  assert.equal(rows.filter(r => r.blocked).length, 256);
});

test('rotated objects can hit a block even with the centre outside it', () => {
  const c = Math.SQRT1_2,
    axes = [
      [c, 0, c],
      [0, 1, 0],
      [-c, 0, c],
    ],
    geo = { kind: 'box', ext: [0.1, 0.02, 0.02] },
    block = { rest: [0, 0, 0], geo: { ext: [0.03, 0.03, 0.03] } };
  assert.ok(overlaps([0.08, 0, 0.08], axes, geo, block));
  assert.ok(!overlaps([0.08, 0, -0.08], axes, geo, block));
  assert.ok(!overlaps([0, 0.05, 0], axes, geo, block));
});

test('placement score rejects hand penetration independently of checker messages', () => {
  const a = score(scene(0)),
    b = score(scene(1));
  assert.equal('handTable' in a.failures, a.metrics.minTable < -1e-6);
  if (a.metrics.minTable < -1e-6) assert.equal(a.pass, false);
  assert.ok(b.pass);
});

for (const id of [0, 9, 14, 25]) {
  test('adaptive approach clears the table, torso and obstacles in scene ' + id, () => {
    const result = score(scene(id));
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.failures, {});
    assert.ok(result.metrics.minTable >= 0);
    assert.ok(result.metrics.maxError < 1e-6);
  });
}

for (const id of [3, 7, 11, 15]) {
  test('lateral package grip holds through transport and withdrawal in scene ' + id, () => {
    const result = score(scene(id));
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.failures, {});
    assert.ok(result.metrics.maxGap < 0.0005);
  });
}

test('grasp preview adjusts the pickup angle for a low destination without moving the target', () => {
  const input = scene(52),
    M = load(input.src),
    S = solveAll(M)[0],
    hold = S.clip.holds[0];
  assert.ok(Math.abs(hold.route.angle) > 0);
  assert.equal(hold.route.lateral, false);
  assert.deepEqual(hold.place.p.map(v => Math.round(v * 1000)), input.goal.map(v => Math.round(v * 1000)));
  assert.ok(score(input).pass);
});
