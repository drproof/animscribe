import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { dist } from '../src/math.js';

const run = (src, read) => {
  const M = load(src, read),
    S = solveAll(M).find(s => s.clip.name === 'A');
  return { M, S, text: check(M, S).text, at: t => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))] };
};
const glb = src => {
  const M = load(src),
    bytes = Buffer.from(writeGLB(M, solveAll(M)));
  return () => bytes;
};

const THROW =
  'part Kiste box .48,.3,.28 at 0,.15,.4 free mat wood\nclip A 4\nidle\ngrab hands Kiste throw to 0,.15,2.5\n';

test('throw: picks the box up, winds up, lets go and lands it on the target', () => {
  const { M, S, text } = run('figure h 1.8\n' + THROW);
  assert.match(
    text,
    /throws Kiste: hands take it at [\d.]+, wind up until [\d.]+, let go at [\d.]+ with [\d.]+m\/s/,
  );
  assert.match(
    text,
    /Kiste lands at -?0(\.0\d)?,[\d.]+,[12]\.\d+ at [\d.]+, comes to rest at -?0(\.0\d)?,0\.15,2\.(4[5-9]|5\d*)$/m,
  );
  assert.doesNotMatch(text, /FLOOR|SLIDE|JUMP Kiste|MISS|GRIP/);
  const p = S.frames.map(f => f.p[M.by.Kiste.i]);
  assert.ok(Math.max(...p.map(q => q[1])) > 1, 'flies in an arc');
});

test('throw: power sets the speed, a wrong line explains itself', () => {
  const src = 'figure h 1.8\n' + THROW;
  const { text } = run(src.replace('throw to 0,.15,2.5', 'throw power 4'));
  assert.match(text, /let go at [\d.]+ with 4m\/s/);
  assert.throws(() => run(src.replace('throw to 0,.15,2.5', 'throw')), /line 5: .*throw/);
  assert.throws(() => run(src.replace(' free', '')), /line 5: .*free/);
});

const SWING = `figure h 1.75 fingers 1
clip Hieb 2.4
idle
arm.r.flex 0:0 .8:120 1.1:150 1.35:60 1.6:40 2.4:0
elbow.r.flex 0:10 .8:70 1.1:80 1.35:12 1.6:20 2.4:10
arm.r.abd 0:9 1.1:12 2.4:9
torso.flex 0:0 1.05:-8 1.35:22 1.7:15 2.4:0
`;

test('strike on a finished motion: finds the swing, turns to the target, hits and pulls back', () => {
  const read = glb(SWING),
    src = z =>
      `figure h 1.75 fingers 1\nmotions from lib.glb Hieb\npart Keule cone .02,.05,.6 mat wood\nweapon Keule hand.r\npart Fass cyl .12,.8 at ${z} mat red\nclip A\nmotion Hieb\nstrike at Fass.top\n`;
  for (const z of ['-.25,.4,1.15', '.1,.4,1.2']) {
    const { text } = run(src(z), read);
    assert.match(text, /hits Fass at [\d.]+s with Keule, [\d.]+m\/s [^,]*, then stops/, text);
    assert.doesNotMatch(text, /MISS|JUMP|HIT Keule/, text);
  }
  assert.match(run(src('0,.4,4'), read).text, /MISS[^\n]*/);
});

test('motion from a figure of another size runs at the speed of its body', () => {
  const read = glb(SWING),
    src = (h, more = '') => `figure h ${h}\nmotions from lib.glb Hieb\nclip A\nmotion Hieb${more}\n`;
  const fast = Math.sqrt(1.75 / 1);
  assert.ok(Math.abs(run(src(1), read).S.dur - 2.4 / fast) < 0.02);
  assert.ok(Math.abs(run(src(1, ' tempo 1'), read).S.dur - 2.4) < 1e-3);
  assert.ok(Math.abs(run(src(1.75), read).S.dur - 2.4) < 1e-3);
  assert.ok(Math.abs(run(src(1).replace('clip A', 'clip A 2'), read).S.dur - 2) < 1e-6);
  // Dieselbe Haltung, nur früher
  const a = run(src(1), read),
    b = run(src(1, ' tempo 1'), read),
    hand = (r, t) => r.at(t).p[r.M.by['hand.r'].i];
  assert.ok(dist(hand(a, 1.1 / fast), hand(b, 1.1)) < 0.03);
});

const CLIMB = `figure h 1.75
clip Rauf 3.4
hips.z 1:0 1.6:.1 2.1:.4 2.6:.95 3.4:1
hips.y 1:0 1.7:.45 2.2:.6 2.7:.3 3.1:0
torso.flex .6:0 1.1:12 2.2:30 2.8:20 3.4:0
leg.lr.flex 1:0 1.7:20 2.2:75 2.5:40 2.8:30 3.2:0
knee.lr.flex 1:5 1.7:45 2.2:95 2.6:30 2.8:50 3.2:5
ik hand.l 1.1-1.9:.24,1.3,.45 fade .3
ik hand.r 1.1-1.9:-.24,1.3,.45 fade .3
`;

test('over: a climb fits a wall of another height and distance, hands on top, nothing inside', () => {
  const read = glb(CLIMB),
    src = (h, z) =>
      `figure h 1.75\nmotions from lib.glb Rauf\npart Mauer box 2,${h},.2 at 0,${h / 2},${z} mat steel\nclip A\nmotion Rauf\nover Mauer\n`;
  for (const [h, z] of [
    [1.24, 0.58],
    [1.15, 0.65],
    [1.3, 0.55],
  ]) {
    const { M, S, text } = run(src(h, z), read);
    assert.match(text, /climbs over Mauer, hands on top: l [\d.]+-[\d.]+/, text);
    assert.doesNotMatch(text, /\/Mauer|MISS|JUMP|FLOATS|REACH/, text);
    assert.ok(S.frames.at(-1).p[M.by.hips.i][2] > z + 0.2, 'gets to the other side');
  }
  assert.match(run(src(0.3, 0.6), read).text, /MISS Mauer is 0\.3m high, motion Rauf gets over about 1/);
  assert.match(run(src(1.06, 5), read).text, /MISS Mauer stands 4\.9m from the hips/);
  assert.throws(
    () => run('figure h 1.75\npart W box 1,1,.2 at 0,.5,1\nclip A 3\nidle\nover W\n'),
    /line 5: over/,
  );
});
