import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { sub, len, qrot, qinv } from '../src/math.js';

const run = src => {
  const M = load(src),
    S = solveAll(M);
  return { M, S, by: Object.fromEntries(S.map(s => [s.name, s])) };
};
const BASE = `figure h 1.8
clip Stand 4 loop
idle
clip Walk 1.1 loop
gait walk
`;
// Tempo der Huefte in m/s je Bild
const speeds = (M, s) =>
  s.frames.slice(1).map((f, i) => {
    const a = s.frames[i].p[M.by.hips.i],
      b = f.p[M.by.hips.i];
    return Math.hypot(b[0] - a[0], b[2] - a[2]) / (s.times[i + 1] - s.times[i]);
  });
// Sekunden, in denen das Tempo beim Anhalten von 85 % auf 10 % faellt
const braking = (M, s) => {
  const v = speeds(M, s),
    top = Math.max(...v),
    from = v.findLastIndex(x => x > 0.8 * top),
    to = v.findIndex((x, i) => i > from && x < 0.1 * top);
  return s.times[to] - s.times[from];
};

test('a walk slows down over the last steps before it stops, and arrives at the same place', () => {
  const { M, by } = run(`${BASE}clip soft 7
chain Stand .3 Walk to 0,4 Stand
clip hard 7
chain Stand .3 Walk to 0,4 Stand brake 0
`);
  const soft = braking(M, by.soft),
    hard = braking(M, by.hard);
  assert.ok(soft > 0.75 && soft > 1.8 * hard, `soft ${soft}s, hard ${hard}s`);
  for (const s of [by.soft, by.hard]) {
    const p = s.frames.at(-1).p[M.by.hips.i];
    assert.ok(Math.hypot(p[0], p[2] - 4) < 0.03, `${s.name} ends at ${p}`);
    assert.deepEqual(check(M, s).problems, []);
  }
});

test('braking gives way when the clip is too short for it, and is off before a strike', () => {
  const { M, by } = run(`${BASE}clip Hit 1.2
strike overhead
clip free 9
chain Walk 2 Stand
clip tight 5
chain Walk 2 Stand
clip a 8
chain Stand .3 Walk 2 Hit Stand
clip b 8
chain Stand .3 Walk 2 Hit Stand brake 0
`);
  assert.equal(by.tight.dur, 5);
  assert.ok(braking(M, by.tight) <= braking(M, by.free) + 0.02);
  const at = s => s.gait.info.match(/Hit ([\d.]+)/)[1];
  assert.ok(Math.abs(at(by.a) - at(by.b)) < 0.05, `${at(by.a)} ${at(by.b)}`);
  assert.throws(() => run(`${BASE}clip a 5\nchain Walk 2 Stand brake 3\n`), /brake 0\.\.1\.5/);
});

test('greet looks first, raises the open hand and swings it, left and right mirrored', () => {
  const { M, by } = run(`${BASE}clip R 4
greet to -50 times 4
clip L 4
greet to 50 times 4 hand l
clip Up 4
greet stay 1
clip Pass 7
chain Walk 1 R Walk
`);
  for (const s of Object.values(by)) assert.deepEqual(check(M, s).problems, [], s.name);
  const P = (f, n) => f.p[M.by[n].i];
  // Umkehrpunkte der Hand gegenueber dem Ellbogen, solange sie oben ist
  const side = by.R.frames
      .filter(f => P(f, 'hand.r')[1] > P(f, 'arm.r')[1] + 0.1)
      .map(f => P(f, 'hand.r')[0] - P(f, 'elbow.r')[0]),
    turns = side.slice(2).filter((x, i) => (side[i + 1] - side[i]) * (x - side[i + 1]) < 0).length;
  assert.ok(turns >= 6, `${turns} turning points`);
  by.R.frames.forEach((f, i) => {
    const l = P(by.L.frames[i], 'hand.l'),
      r = P(f, 'hand.r');
    assert.ok(Math.hypot(l[0] + r[0], l[1] - r[1], l[2] - r[2]) < 0.12, `mirrored at frame ${i}`);
  });
  // Schulter geht beim Heben mit, das Gewicht wechselt erst weg und dann auf die Seite, zu der gewinkt wird
  const inChest = f => qrot(qinv(f.W[M.by.spine2.i]), sub(P(f, 'arm.r'), P(f, 'spine2'))),
    shoulder = by.R.frames.map(f => len(sub(inChest(f), inChest(by.R.frames[0])))),
    hips = by.R.frames.map(f => P(f, 'hips')[0]);
  assert.ok(Math.max(...shoulder) > 0.025, `shoulder moves ${Math.max(...shoulder)}m`);
  assert.ok(
    Math.max(...hips) > 0.012 && Math.min(...hips) < -0.03,
    `hips ${Math.min(...hips)}..${Math.max(...hips)}`,
  );
  const end = by.Up.frames.at(-1);
  assert.ok(P(end, 'hand.r')[1] > P(end, 'arm.r')[1]);
  assert.match(check(M, by.R).text, /waves 4 times .* turned 50 to the right/);
  assert.throws(() => run(`${BASE}clip G 2\ngreet times 6\n`), /greet times 6 needs at least/);
});

test('BALANCE: an imported walk catches itself with every step, standing beside the foot does not', () => {
  const { M, S } = run(`${BASE}clip Way 5
chain Stand .3 Walk to 0,3 Stand
`);
  const file = Buffer.from(writeGLB(M, S)),
    B = load('figure from walk.glb\nclip Way auto\nmotion Way\n', () => file),
    way = check(B, solveAll(B)[0]);
  assert.doesNotMatch(way.text, /BALANCE/);
  assert.match(way.text, /balance ok/);
  const one = run(`figure h 1.8
clip Lean 3
plant foot.l
hips.x 0:0 1.2:-.04 3:-.04
ik foot.r 0:-.1,.08,0 1:-.1,.08,0 1.5:-.1,.35,.1 3:-.1,.35,.1
`);
  assert.match(check(one.M, one.S[0]).text, /BALANCE mass/);
});

test('BALANCE: before, in and after a flight nobody has to stand over the feet, a lasting lean stays a finding', () => {
  const jump = run(`figure h 1.75
clip Leap 1.6
hips.y 0:0 .4:-.2 .55:.05 .75:.4 .95:.05 1.1:-.15 1.6:0
hips.z 0:0 .4:0 .55:.35 .95:1.2 1.1:1.35 1.6:1.35
knee.lr.flex 0:0 .4:55 .55:5 .75:40 .95:10 1.1:45 1.6:0
leg.lr.flex 0:0 .4:35 .55:-15 .75:30 .95:25 1.1:35 1.6:0
`),
    air = check(jump.M, jump.S[0]).text;
  assert.doesNotMatch(air, /BALANCE/);
  assert.match(air, /balance in motion: mass up to .* outside foot\.\S.* at .*, in the air 0\.5\d*-0?\.9/);
  const lean = run(`figure h 1.75
clip Lean 2
hips.z 0:0 .5:.3 2:.3
leg.lr.flex 0:0 .5:-18 2:-18
`);
  assert.match(check(lean.M, lean.S[0]).text, /BALANCE mass .* outside feet/);
});
