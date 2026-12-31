import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { cases } from '../bench/hand-cases.mjs';
import { distances, wristAngles } from '../bench/hand-distance.mjs';
import { add, dist, mul, qinv, qmul, qrot, sub, D } from '../src/math.js';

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
      const f = S.frames[k],
        i = M.by.D.i;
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
    const src = cases()
        .next()
        .value.src.replace('.9,.05,.5 at 0,.8', size + ',.05,.5 at 0,' + y),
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

// Kleinster Abstand der Haut zum Ding, getrennt nach Daumen, Fingern und Handfläche
function skinGaps(M, f, side) {
  const d = M.by.D,
    q = qinv(qmul(f.W[d.i], d.R)),
    out = { thumb: Infinity, finger: Infinity, palm: Infinity };
  for (const m of M.external.meshes)
    m.pos.forEach((p, i) => {
      let v = [0, 0, 0],
        top = 0,
        who = null;
      m.J[i].forEach((j, k) => {
        const n = M.by[j],
          w = m.W[i][k];
        if (!w || !n) return;
        if (w > top) [top, who] = [w, n];
        v = add(v, mul(add(f.p[n.i], qrot(f.W[n.i], sub(p, n.rest))), w));
      });
      if (!who || (who.name !== 'hand.' + side && who.finger?.c !== side)) return;
      const key = !who.finger ? 'palm' : who.name.startsWith('thumb') ? 'thumb' : 'finger';
      out[key] = Math.min(out[key], d.sdf(qrot(q, sub(v, f.p[d.i]))));
    });
  return out;
}
const glbOf = head => {
  const src = load(`figure ${head}\nclip A 1\nidle\n`);
  return Buffer.from(writeGLB(src, solveAll(src)));
};
test('a figure from a file holds a thing between its own thumb and fingers', () => {
  const glb = glbOf('h 1.7 names unreal fingers 1');
  for (const [side, thing] of [
    ['r', 'box .09,.09,.09'],
    ['l', 'ball .045'],
  ]) {
    const x = side === 'r' ? 1 : -1,
      M = load(
        `figure from c.glb\npart Tisch box .9,.05,.5 at 0,.8,.62\npart D ${thing} at ${-0.12 * x},.87,.5 free\nclip B 4\nidle\ngrab hand.${side} D 1-3 to ${0.18 * x},.87,.5\n`,
        () => glb,
      ),
      S = solveAll(M)[0],
      { problems, text } = check(M, S);
    assert.deepEqual(problems, []);
    assert.match(text, new RegExp(`hand\\.${side} closes around D`));
    const o = S.clip.holds[0].grip.opposed;
    assert.ok(o?.own, 'two-sided grip');
    for (const t of [1.1, 2, 2.9]) {
      const f = S.frames[S.times.findIndex(v => v >= t)],
        gap = skinGaps(M, f, side);
      assert.ok(
        Math.min(gap.thumb, gap.finger, gap.palm) > -0.0005,
        `${side} inside at ${t}: ${JSON.stringify(gap)}`,
      );
      assert.ok(gap.thumb < 0.001 && gap.finger < 0.001, `${side} away at ${t}: ${JSON.stringify(gap)}`);
      // Daumen und Mittelfinger liegen auf verschiedenen Seiten
      const [a, b] = ['thumb3.', 'middle3.'].map(n => sub(f.p[M.by[n + side].i], f.p[M.by.D.i]));
      assert.ok(a[0] * b[0] + a[2] * b[2] < 0, `${side} same side at ${t}`);
    }
  }
});
test('at a hanging arm, or without finger bones, the grip stays the simple one', () => {
  const run = (glb, end) => {
    const M = load(
      `figure from c.glb\npart Tisch box .9,.05,.5 at 0,.8,.62\npart D box .09,.09,.09 at -.12,.87,.5 free\nclip B 4\nidle\ngrab hand.r D 1-3${end}\n`,
      () => glb,
    );
    return solveAll(M)[0].clip.holds[0].grip.opposed;
  };
  assert.ok(!run(glbOf('h 1.7 fingers 1'), ''));
  assert.ok(!run(glbOf('h 1.7 fingers 0'), ' to .18,.87,.5'));
});
test('a second grab later in the clip does not twist the hand of the first one', () => {
  const M = load(
      'figure h 1.75\npart Tisch box 1,.05,.5 at 0,.88,.6\npart D box .09,.09,.09 at -.25,.95,.46 free\npart Kugel ball .045 at .28,.95,.46 free\nclip A 7\nidle\ngrab hand.r D 1-2.8 to -.03,.95,.48\ngrab hand.l Kugel 4-5.8 to .11,.95,.48\n',
    ),
    { problems, text } = check(M, solveAll(M)[0]);
  assert.deepEqual(problems, []);
  assert.match(text, /hand\.r closes around D at 1/);
  assert.match(text, /hand\.l closes around Kugel at 4/);
});
