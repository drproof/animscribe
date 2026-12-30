// Schritte mit genug Zeit, und was bei fremden Körpern von selbst mitschwingt und ausläuft
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from './creatures.js';
import { load, solveAll } from '../src/index.js';
import { check } from '../src/check.js';
import { checkBody, openBody } from '../src/any/tools.js';
import { dist, qang, qinv, qmul } from '../src/math.js';

const figure = rows => {
    const M = load('figure h 1.75\nclip A auto\nposes\n' + rows),
      S = solveAll(M).at(-1);
    return { M, S, text: check(M, S).text };
  },
  beast = (text, glb = C.griffin()) => {
    const { B, clips } = openBody(`creature from x.glb\n${text}\n`, () => glb),
      [S] = clips;
    return { B, S, dt: S.times[1] - S.times[0], text: checkBody(B, S).text };
  },
  // Weg eines Punkts, gemessen am Körper: was der Körper selbst geht, zählt nicht mit
  swing = ({ B, S }, j) => {
    const at = f => f.p[j].map((x, c) => x - f.p[B.body][c]);
    return S.frames.slice(1).reduce((sum, f, i) => sum + dist(at(f), at(S.frames[i])), 0);
  },
  // Größte Drehung eines Knochens gegen seinen Vorgänger in einem Bild, in Grad
  snap = ({ B, S }, j) => {
    const own = f => qmul(qinv(f.W[B.J[j].parent]), f.W[j]);
    return Math.max(...S.frames.slice(1).map((f, i) => qang(own(f), own(S.frames[i]))));
  };

test('quick steps to the side: fewer and wider steps instead of tripping, no foot jumps', () => {
  const q = figure(
    '0 stand\n.5 cheer at=30,0\n.9 crouch:.4 at=30,0\n1.3 cheer at=-30,0\n1.7 crouch:.4 at=-30,0\n2.1 wave at=0,0\n3 stand',
  );
  assert.doesNotMatch(q.text, /JUMP|SLIDE/, q.text);
  assert.match(q.text, /^OK/, q.text);
});

test('turning round on the spot: the feet step around each other, none through the other', () => {
  // Aus dem Stand und aus der Kampfstellung, schnell und langsam, halb und ganz herum
  for (const pose of ['stand', 'guard'])
    for (const face of [90, 150, 180, -180])
      for (const long of [0.5, 0.8, 1.4]) {
        const q = figure(
          `0 stand\n.8 ${pose}\n${(0.8 + long).toFixed(2)} stand face=${face}\n${(1.6 + long).toFixed(2)} hold`,
        );
        assert.doesNotMatch(q.text, /HIT|JUMP|SLIDE/, `${pose} ${face} in ${long}s: ${q.text}`);
      }
  // Für eine schnelle ganze Drehung reichen drei Schritte: heraus, herum, heran
  const quick = figure('0 stand\n.8 stand\n1.3 stand face=180\n2.1 hold');
  assert.equal(quick.S.steps.length, 3);
});

test('what hangs loose on a body swings with its steps, a machine keeps it still', () => {
  const walk = nature =>
      beast(`nature all ${nature}\nclip A auto\nposes\n0 rest\n~ at=0,300\n~ rest\nlife 0`),
    tip = q => q.B.chains['wing.l'].joints.at(-1),
    way = q => swing(q, tip(q)),
    [loose, calm, slow, hard] = ['organic loose', 'organic', 'organic heavy', 'mech'].map(walk);
  assert.ok(way(hard) < 0.02, `a machine holds its wings: ${way(hard)}`);
  assert.ok(way(calm) > 1, `wings go with the steps: ${way(calm)}`);
  assert.ok(way(slow) > 1, `also in a slow heavy walk: ${way(slow)}`);
  // Auch locker flattert nichts: Bei schnellen Schritten wird das Wippen kleiner
  assert.ok(way(loose) >= way(calm) - 1e-6);
  assert.doesNotMatch(loose.text, /JERK|JUMP/, loose.text);
  // Beide Flügel gehen zusammen auf und ab, nicht gegeneinander
  const up = (q, n) => q.S.frames.map(f => f.p[q.B.chains[n].joints.at(-1)][1] - f.p[q.B.body][1]),
    [l, r] = [up(calm, 'wing.l'), up(calm, 'wing.r')];
  assert.ok(Math.max(...l.map((v, i) => Math.abs(v - r[i]))) < 0.03);
});

test('a hit lands at full speed and runs out after it, only a machine stops dead', () => {
  const rows = 'clip A auto\nposes\n0 rest\n.6 head=0,-25\n.85 head=0,45 hit\n1.6 hold\n2.2 rest\nlife 0',
    speed = (q, t) => {
      const j = q.B.chains.head.joints.at(-1),
        i = Math.round(t / q.dt);
      return dist(q.S.frames[i + 1].p[j], q.S.frames[i].p[j]) / q.dt;
    },
    soft = beast(`nature all organic\n${rows}`),
    hard = beast(`nature all mech\n${rows}`);
  assert.ok(speed(soft, 0.83) > 1, `fast into the hit: ${speed(soft, 0.83)}`);
  assert.ok(
    speed(soft, 0.87) > 0.2 * speed(soft, 0.83),
    `it runs out: ${speed(soft, 0.87)} after ${speed(soft, 0.83)}`,
  );
  assert.ok(speed(soft, 1.4) < 0.05, 'and comes to rest');
  assert.ok(speed(hard, 0.9) < 0.08, `a machine stops: ${speed(hard, 0.9)}`);
});

test('a tail that comes down on the floor lays itself there over some frames, not in one', () => {
  const rows =
      'nature all organic\nclip A auto\nposes\n0 rest\n.5 tail=0,20\n.75 tail=0,-70 body=0,-14\n1.3 hold\n1.9 rest',
    low = x => Math.min(...x.S.frames.flatMap(f => x.B.chains.tail.joints.map(j => f.p[j][1]))) - x.B.floor;
  // Auch ohne `life`: Auf dem Boden liegen ist kein Leben, sondern der Boden
  for (const q of [beast(rows), beast(rows + '\nlife 0')]) {
    assert.ok(low(q) > 0 && low(q) < 0.08, `it reaches the floor and nothing sinks in: ${low(q)}`);
    for (const j of q.B.chains.tail.joints)
      assert.ok(snap(q, j) < 15, `joint ${j} turns ${snap(q, j)} in a frame`);
    assert.doesNotMatch(q.text, /JUMP|FLOOR|SINK/, q.text);
  }
});

test('check names the fastest hand, so a tired gesture shows in a number', () => {
  const wave = t =>
      figure(
        `0 stand\n${t} wave\n${2 * t} wave hand.r+=14,0,0\n${3 * t} wave\n${4 * t} wave hand.r+=14,0,0\n${6 * t} stand`,
      ),
    speed = q => +/fastest: hand\.r ([\d.]+)m\/s at [\d.]+/.exec(q.text)[1],
    [quick, slow] = [wave(0.3), wave(0.8)];
  assert.ok(speed(quick) > 1.8 * speed(slow), `${speed(quick)} ${speed(slow)}`);
  assert.doesNotMatch(figure('0 stand\n2 hold').text, /fastest/);
});

test('a heavy trunk does not hop up before it ducks: the windup stays within what a body can do', () => {
  const q = beast(
      'nature body organic heavy\nclip A auto\nposes\n0 rest\n1 hold\n1.4 crouch\n2 hold\n2.6 rest\nlife 0',
    ),
    y = q.S.frames.map(f => f.p[q.B.body][1]),
    at = t => Math.round(t / q.dt),
    rise = Math.max(...y.slice(at(1), at(1.3))) - y[at(1)];
  assert.ok(rise < 0.015, `rises ${rise} m before going down`);
  assert.ok(y[at(1)] - y[at(1.9)] > 0.12, 'and it does crouch');
  assert.doesNotMatch(q.text, /JERK/, q.text);
});

test('the windup before a strike stays calm, and a standing leg that strikes the floor stops there', () => {
  const rows = part =>
      `clip A auto\nposes\n0 rest\n2.4 ${part}=0,45 body=0,3,-6,0,-12\n2.65 hold\n2.9 ${part}=25,-15 body=0,-2,10,0,8 hit\n3.3 hold\n4 rest`,
    arms = beast(`kind leg1.lr arm\nnature all organic heavy\n${rows('arm.lr')}`, C.spider()),
    j = arms.B.chains['arm.l'].joints.at(-1),
    P = arms.S.frames.map(f => f.p[j]),
    // Größte Beschleunigung der Armspitze im Ausholen, in m/s²
    push = Math.max(
      ...P.slice(2).map((p, i) =>
        arms.S.times[i + 1] < 2.3 || arms.S.times[i + 1] > 2.8
          ? 0
          : Math.hypot(...[0, 1, 2].map(k => p[k] - 2 * P[i + 1][k] + P[i][k])) / arms.dt ** 2,
      ),
    );
  assert.ok(push < 70, `the arm tip is pushed with ${push} m/s² in the windup`);
  const legs = beast(`nature all organic\n${rows('leg1.lr')}`, C.spider());
  assert.doesNotMatch(legs.text, /JUMP/, legs.text);
});

test('expect takes several chains at once, as the rows do, and names the one that fails', () => {
  const rows = 'clip A auto\nposes\n0 rest\n1 leg1.l.tip=0,20,10\n1.6 hold\n2.4 rest\n',
    said = line => beast(rows + line, C.spider()).text;
  assert.match(said('expect leg2.lr planted'), /OK leg2\.lr planted/);
  assert.match(said('expect legs touches floor 2.4'), /OK legs touches floor/);
  assert.match(said('expect leg1.lr planted'), /MISS leg1\.lr planted: leg1\.l it moves [\d.]+cm/);
  assert.match(said('expect leg9.lr planted'), /no chain "leg9\.lr"/);
});

test('TIP JERK says how far over each spot is', () => {
  const q = beast(
    'nature all organic playful\nclip A auto\nposes\n0 rest\n.5 tail=60,0\n.62 tail=-60,0\n.74 tail=60,0\n1.4 rest',
  );
  assert.match(q.text, /TIP JERK tail at [\d.]+ \(\d+\.\dx\)/, q.text);
});
