// Lebendige Füllung der Posentabelle: Was zwischen den Zeilen und beim Halten von selbst geschieht
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll } from '../src/index.js';
import { check } from '../src/check.js';
import { poseValues } from '../src/poses.js';
import { dist } from '../src/math.js';

const play = src => {
    const M = load('figure h 1.75\n' + src);
    return { M, S: solveAll(M).at(-1) };
  },
  // Spanne einer Größe in einem Zeitraum
  span = (M, S, k, i, a, b) => {
    const L = S.frames.filter((_, j) => S.times[j] >= a && S.times[j] <= b).map(f => poseValues(M, f)[k][i]);
    return Math.max(...L) - Math.min(...L);
  },
  // Größte Tempoänderung von einem Bild zum nächsten, in m/s
  edge = (M, S, name) => {
    const i = M.by[name].i,
      dt = S.times[1],
      v = S.frames.slice(1).map((f, j) => f.p[i].map((x, c) => (x - S.frames[j].p[i][c]) / dt));
    return Math.max(...v.slice(1).map((q, j) => dist(q, v[j])));
  },
  CLAP = fill => `clip A 3.3
poses${fill}
0 stand
.5 hand.r=2,-10,32 hand.l=-2,-10,32
.66 hand.r=16,-8,36 hand.l=-16,-8,36
.82 hand.r=2,-10,32 hand.l=-2,-10,32
.98 hand.r=16,-8,36 hand.l=-16,-8,36
1.14 hand.r=2,-10,32 hand.l=-2,-10,32
1.3 hand.r=16,-8,36 hand.l=-16,-8,36
2.3 stand
3.3 hold`;

test('a hold breathes and shifts its weight, the first and last frame stand as written', () => {
  const { M, S } = play('clip A 6\nposes\n0 stand\n1 crouch:.3\n5 hold\n6 hold');
  assert.ok(span(M, S, 'chest', 1, 1.6, 4.6) > 0.8, 'the chest breathes');
  assert.ok(span(M, S, 'hips', 0, 1.6, 4.6) > 0.3, 'the weight wanders');
  const calm = play('clip A 6\nposes fill 0\n0 stand\n1 crouch:.3\n5 hold\n6 hold');
  assert.ok(span(calm.M, calm.S, 'chest', 1, 1.6, 4.6) < 1e-6, 'fill 0 holds still');
  const end = S.frames.at(-1),
    before = S.frames.filter((_, j) => S.times[j] >= S.dur - 0.3);
  for (const f of before)
    for (const n of M.nodes) assert.ok(dist(f.p[n.i], end.p[n.i]) < 0.01, n.name + ' is calm at the end');
  const [a, b] = [poseValues(M, S.frames[0]), poseValues(calm.M, calm.S.frames[0])];
  for (const k of ['hips', 'chest', 'head'])
    a[k].forEach((v, i) => assert.ok(Math.abs(v - b[k][i]) < 1e-6, k));
});

test('hands alone take the trunk along, a chest written in numbers stays as written', () => {
  const { M, S } = play(CLAP(''));
  assert.ok(span(M, S, 'chest', 1, 0.5, 1.4) > 1.5, 'the chest closes and opens with the hands');
  assert.ok(span(M, S, 'head', 1, 0.5, 1.4) > 0.4, 'the head goes with it a little');
  const still = play(CLAP(' fill 0'));
  assert.ok(span(still.M, still.S, 'chest', 1, 0.5, 1.4) < 1e-6);
  const own = play('clip A 2\nposes\n0 stand\n1 reach chest=20,10,0\n2 stand'),
    at1 = poseValues(own.M, own.S.frames[Math.round(own.S.frames.length / 2 - 0.5)]).chest;
  assert.ok(Math.abs(at1[0] - 20) < 0.5 && Math.abs(at1[1] - 10) < 0.5, `chest at its row: ${at1}`);
});

test('walking keeps the hips up and takes longer steps when it goes faster', () => {
  const { M, S } = play('clip A 2.6\nposes\n0 stand\n1.6 stand at=0,180\n2.6 hold'),
    y = S.frames.map(f => poseValues(M, f).hips[1]);
  assert.ok(Math.min(...y) > y[0] - 12, `hips sink ${(y[0] - Math.min(...y)).toFixed(1)}cm`);
  assert.deepEqual(check(M, S).problems, []);
  const slow = play('clip A 4.6\nposes\n0 stand\n3.6 stand at=0,180\n4.6 hold'),
    steps = X => X.S.poses?.steps?.length ?? X.S.steps?.length;
  if (steps({ S }) !== undefined) assert.ok(steps({ S }) <= steps(slow), 'fewer, longer steps at speed');
});

test('a hand that twitched on its way is calmed, the contact after it still holds', () => {
  const { M, S } = play(`clip Alarm auto
poses
0 stand
.55 lookleft
.74 recoil cover
.94 crouch cover
1.65 kneel.r support.l hand.r=chest
2.35 hold
3.05 stand
3.5 hold
expect knee.r.low -.02..0.02 1.75-2.05
expect hand.l.low 0..0.03 1.75-2.05
expect hand.l tilt <15 1.75-2.05
expect figure still last .25`);
  assert.ok(
    edge(M, S, 'hand.l') < 4.5,
    `hand.l changes its speed by ${edge(M, S, 'hand.l').toFixed(2)}m/s in one frame`,
  );
  assert.deepEqual(check(M, S).problems, []);
});
