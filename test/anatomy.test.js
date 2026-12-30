import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB, analyzeAnatomy, analyzeGLB } from '../src/index.js';
import { anatomy, assignTasks } from '../src/anatomy.js';

// Laufender Körper aus namenlosen Teilen: legs Beinpaare, ein Armpaar, ein Kopf
function walker(legs, clip = 'clip A 1.6 loop\nmarch p0 ') {
  const L = ['part p0 box .6,.3,1.6 at 0,1,0 free'],
    feet = [];
  let n = 1;
  const limb = (x, z, y, knee, end, foot) => {
    const [a, b, c, d] = [n, n + 1, n + 2, n + 3].map(i => 'p' + i);
    n += 4;
    L.push(
      `part ${a}.l ball .07 < p0 at ${x},${y},${z} hinge y -70..70`,
      `bar ${b}.l .08 from ${x},${y},${z} to ${knee} < ${a}.l hinge z -90..90`,
      `bar ${c}.l .06 from ${knee} to ${end} < ${b}.l hinge ${foot ? 'z' : 'y'} -110..110`,
      `part ${d}.l ball .06 < ${c}.l at ${end}`,
    );
    if (foot) feet.push(d + '.lr');
  };
  for (let i = 0; i < legs; i++) {
    const z = +(0.65 - (1.3 * i) / (legs - 1)).toFixed(3);
    limb(0.3, z, 1, `.7,1.2,${z}`, `1,.06,${z}`, true);
  }
  limb(0.28, 0.78, 1.1, '.5,1.1,1.2', '.35,1.15,1.6', false);
  L.push('part p99 box .2,.2,.2 < p0 at 0,1.35,.7 hinge y -60..60', 'part p98 ball .04 < p99 at 0,1.4,.82');
  return { src: L.join('\n') + '\nmirror\n' + clip + feet.join(' ') + ' ', feet };
}

test('analyzeAnatomy finds legs, arms and head without names', () => {
  for (const legs of [2, 3, 4]) {
    const body = analyzeAnatomy(load(walker(legs).src + '\n'));
    const count = k => body.limbs.filter(l => l.kind === k).length;
    assert.equal(body.root, 'p0');
    assert.deepEqual([count('leg'), count('arm'), body.heads.length], [2 * legs, 2, 1]);
    assert.equal(body.gait.length, 2 * legs);
  }
});

test('analyzeGLB reads the same body from the exported file', () => {
  const m = load(
      walker(3).src + '\np99.y 0:0 .8:20 1.6:0\np21.l.y 0:0 .8:5 1.6:0\n'.replace(/p21\.l\.y/, 'p13.l.y'),
    ),
    body = analyzeGLB(Buffer.from(writeGLB(m, solveAll(m))));
  assert.equal(body.limbs.filter(l => l.kind === 'leg').length, 6);
  assert.ok(body.inferred);
});

test('assignTasks gives each task its own limb in reach', () => {
  const m = load(walker(3).src + '\n'),
    body = analyzeAnatomy(m),
    arms = body.limbs.filter(l => l.kind === 'arm'),
    plan = assignTasks(body, [
      { role: 'carry', targets: [[0.35, 1.1, 1.5]] },
      { role: 'carry', targets: [[-0.35, 1.1, 1.5]] },
    ]);
  assert.equal(new Set(plan.map(p => p.limb)).size, 2);
  assert.ok(plan[0].limb.rest[0] > 0 && plan[1].limb.rest[0] < 0);
  assert.equal(arms.length, 2);
  assert.throws(
    () => assignTasks(body, [{ role: 'carry', targets: [[0, 9, 0]] }]),
    /No reachable allocation/,
  );
  assert.throws(
    () => anatomy(m, 'p0', [{ base: 'p1.l', tip: 'nix', roles: ['walk'] }]),
    /Unknown anatomy node/,
  );
});

test('march cycles N walks N strides in one clip', () => {
  const run = (line, dur) => {
      const m = load(walker(3, `clip A ${dur}\nmarch p0 `).src + `stride .5 travel${line}\n`),
        S = solveAll(m)[0];
      return { m, S, z: S.frames.at(-1).p[m.by.p0.i][2] - S.frames[0].p[m.by.p0.i][2] };
    },
    one = run('', 1.6),
    three = run(' cycles 3', 4.8);
  assert.ok(Math.abs(three.z - 3 * one.z) < 0.03, `${one.z} ${three.z}`);
  assert.doesNotMatch(check(three.m, three.S).text, /REACH|SLIDE/);
  assert.throws(() => run(' cycles 1.5', 1.6), /cycles must be a positive integer/);
});

test('march adaptive keeps the body over the standing feet', () => {
  const m = load(walker(3).src + 'adaptive 1 stride .4\n'),
    S = solveAll(m)[0];
  assert.doesNotMatch(check(m, S).text, /REACH|BALANCE|SLIDE/);
});
