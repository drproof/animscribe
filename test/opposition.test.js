import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { cases } from '../bench/hand-cases.mjs';
import { distances, wristAngles } from '../bench/hand-distance.mjs';
import { dist, qrot, D } from '../src/math.js';

for (const { id, side, src } of cases())
  test('opposed pads and clear hand mesh: ' + id, () => {
    const M = load(src),
      S = solveAll(M)[0],
      report = check(M, S);
    assert.match(report.text, new RegExp('hand\\.' + side + ' closes around D'));
    assert.deepEqual(report.problems, []);
    const hold = S.clip.holds[0],
      target = [side === 'r' ? 0.18 : -0.18, 0.825 + M.by.D.geo.ext[1], 0.5];
    assert.equal(hold.place.support, 'Tisch');
    assert.equal(hold.to[1], 0.95);
    assert.ok(Math.abs(hold.place.turn) <= 20);
    const hand = M.by['hand.' + side];
    for (const [k, angles] of wristAngles(M, S, side).entries()) {
      angles.forEach((v, i) => {
        const [lo, hi] = hand.lim[i];
        assert.ok(v >= lo - 1e-6 && v <= hi + 1e-6, 'wrist axis ' + i + ' at ' + S.times[k] + ': ' + v);
      });
      const f = S.frames[k], i = M.by.D.i;
      assert.ok(f.p[i][1] >= target[1] - 1e-6, 'below table at ' + S.times[k]);
      assert.ok(qrot(f.W[i], [0, 1, 0])[1] > 1 - 1e-6);
      if (S.times[k] >= 3) {
        assert.ok(dist(f.p[i], target) < 1e-6, 'placement at ' + S.times[k]);
        const x = qrot(f.W[i], [1, 0, 0]);
        assert.ok(Math.abs(Math.atan2(-x[2], x[0]) / D - hold.place.turn) < 1e-5);
      }
    }
    const samples = distances(M, S, side);
    for (const { t, thumb, finger, palm, opposition, clearance } of samples) {
      assert.ok(clearance >= 0, 'hand inside table at ' + t);
      assert.ok(Math.min(thumb, finger, palm) >= 0, 'skin inside object at ' + t);
      if (t < 1 || t > 3) continue;
      assert.ok(thumb < 0.0005 && finger < 0.0005, 'pad gap at ' + t);
      assert.ok(opposition < -0.3, 'opposition at ' + t + ': ' + opposition);
    }
  });

for (const [reason, size, y] of [
  ['overhang', '.5', '.8'],
  ['too far below', '.9', '.65'],
]) {
  test('grab keeps the requested target when there is no suitable surface: ' + reason, () => {
    const src = cases().next().value.src.replace('.9,.05,.5 at 0,.8', size + ',.05,.5 at 0,' + y),
      M = load(src),
      S = solveAll(M)[0];
    assert.equal(S.clip.holds[0].place, null);
    assert.ok(dist(S.frames.at(-1).p[M.by.D.i], [0.18, 0.95, 0.5]) < 1e-6);
    assert.ok(check(M, S).problems.some(p => p.startsWith('FLOATS D ')));
  });
}

const scene = grab =>
  'figure h 1.8\npart Tisch box .9,.05,.5 at 0,.8,.62\npart D box .09,.09,.09 at -.12,.87,.5 free\nclip A 4\nidle\n' +
  grab +
  '\n';
test('what is held to the end of the clip stays up, what is let go is lowered onto the table and named', () => {
  const run = grab => {
    const M = load(scene(grab)),
      S = solveAll(M)[0],
      r = check(M, S);
    assert.deepEqual(r.problems, []);
    return { y: S.frames.at(-1).p[M.by.D.i][1], text: r.text };
  };
  const held = run('grab hand.r D 1-4 to .1,.96,.5'),
    put = run('grab hand.r D 1-3 to .1,.96,.5');
  assert.ok(Math.abs(held.y - 0.96) < 1e-6, 'held at ' + held.y);
  assert.doesNotMatch(held.text, /lowered/);
  assert.ok(Math.abs(put.y - 0.87) < 1e-6, 'put down at ' + put.y);
  assert.match(put.text, /lets go at 3, lowered 9cm onto Tisch/);
});
test('handed on in mid-air it is not put down first', () => {
  const S = solveAll(load(scene('grab hand.r D 1-2.4 to 0,.96,.5\ngrab hand.l D 2.4-3.5 to .2,.87,.5')))[0];
  assert.equal(S.clip.holds.find(h => h.t0 < 2).place.p[1], 0.96);
});
test('walking off with a thing and putting it down keeps the wrist within its limits', () => {
  const M = load(readFileSync(new URL('../examples/pick_up.rig', import.meta.url), 'utf8')),
    S = solveAll(M).find(s => s.name === 'Tidy_up');
  assert.deepEqual(check(M, S).problems, []);
});
