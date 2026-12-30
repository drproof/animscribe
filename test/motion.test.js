import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { readGLB } from '../src/gltf.js';
import { readMotion } from '../src/motion.js';

// Kleine Quelldatei aus der eigenen Figur, damit die Tests ohne heruntergeladene Dateien laufen
function makeSource() {
  const M = load(`figure h 1.75
clip Reach 1
arm.r.flex 0:0 .4:70 1:0
elbow.r.flex 0:10 .4:25 1:10
hips.z 0:0 .4:.05 1:0
clip Stride 1 loop
gait walk upper 0
`);
  return writeGLB(M, solveAll(M));
}
const bytes = makeSource();
const run = (src, file = bytes) => {
  const M = load('figure from a.glb\n' + src, () => file);
  return { M, S: solveAll(M) };
};
const gap = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const turned = (a, b) => 1 - Math.abs(a.reduce((s, x, i) => s + x * b[i], 0));
const fig = M => M.nodes.filter(n => n.fig);
const rename = (file, edit) => {
  const { g, bin } = readGLB(file);
  edit(g);
  let json = JSON.stringify(g);
  while (json.length % 4) json += ' ';
  const j = Buffer.from(json),
    head = Buffer.alloc(20),
    mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + j.length + bin.length, 8);
  head.writeUInt32LE(j.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(bin.length, 0);
  mid.writeUInt32LE(0x004e4942, 4);
  return new Uint8Array(Buffer.concat([head, j, mid, bin]));
};

test('motion: plays the source unchanged, also after export and reading it again', () => {
  const { M, S } = run('clip A auto\nmotion Reach\nclip B auto loop\nmotion Stride\n');
  assert.ok(Math.abs(S[0].dur - 1) < 1e-6);
  const again = load('figure from a.glb', () => appendAnims(M.external, M, S));
  for (const [s, name, out] of [
    [S[0], 'Reach', 'A'],
    [S[1], 'Stride', 'B'],
  ]) {
    const src = readMotion(M.external, name),
      exported = readMotion(again.external, out);
    for (const i of [21, 3, 30, 12, 0]) {
      const want = src.at(s.times[i]),
        back = exported.at(s.times[i]);
      for (const n of fig(M)) {
        assert.ok(gap(s.frames[i].p[n.i], want.p[n.name]) < 1e-5, `${name} ${n.name}`);
        assert.ok(turned(s.frames[i].W[n.i], want.W[n.name]) < 1e-9, `${name} ${n.name}`);
        assert.ok(gap(back.p[n.name], want.p[n.name]) < 0.003, `${out} ${n.name}`);
      }
    }
  }
});

test('motion: names and competing lines are explained', () => {
  assert.throws(
    () => run('clip A auto\nmotion Jump\n'),
    /line 3: motion "Jump" not in the file.*Reach Stride/,
  );
  assert.throws(() => run('clip A auto\n'), /auto takes its length from a motion/);
  assert.throws(() => run('clip A auto\nmotion Reach\ngait walk\n'), /use two clips/);
  assert.throws(() => run('clip A 1\npace 0:0 1:1\n'), /pace changes the timing of a motion/);
  assert.throws(() => run('clip A 1\nmotion Reach\npace 0:0 .5:.6 1:.4\n'), /must ascend/);
  assert.throws(() => run('clip A 1\nmotion Reach\npace 0:0 .5:.6\n'), /must run from 0 to the clip end/);
  assert.throws(() => run('clip A auto\nmotion Reach travel\n'), /does not walk on the spot/);
  assert.throws(() => load('figure h 1.75\nclip A 1\nmotion Reach\n'), /figure from FILE/);
  const twice = rename(bytes, g => g.animations.forEach(a => (a.name = 'Same')));
  assert.throws(() => run('clip A auto\nmotion Same\n', twice), /in the file 2 times/);
  const cubic = rename(bytes, g => (g.animations[0].samplers[0].interpolation = 'CUBICSPLINE'));
  assert.throws(
    () => run('clip A auto\nmotion Reach\n', cubic),
    /CUBICSPLINE interpolation is not supported/,
  );
});

test('motion: added turns leave the other joints alone', () => {
  const { M, S } = run('clip A auto\nmotion Reach\nclip B auto\nmotion Reach\n+head.turn 0:0 .5:30 1:0\n'),
    [a, b] = S.map(s => s.frames[15]);
  for (const n of fig(M)) {
    if (/^(head|eye)/.test(n.name)) continue;
    assert.ok(gap(a.p[n.i], b.p[n.i]) < 1e-9 && turned(a.W[n.i], b.W[n.i]) < 1e-9, n.name);
  }
  const h = M.by.head.i;
  assert.ok(Math.abs((2 * Math.acos(1 - turned(a.W[h], b.W[h])) * 180) / Math.PI - 30) < 0.1);
});

test('motion: ik steers the fist to a target and gives the arm back', () => {
  const free = run('clip A auto\nmotion Reach\n'),
    n = free.M.by['hand.r'].i,
    at = free.S[0].frames[12].p[n],
    goal = [at[0] + 0.1, at[1] - 0.05, at[2] - 0.05].map(v => +v.toFixed(3)),
    { M, S } = run(`clip A auto\nmotion Reach\nik hand.r .35-.45:${goal} fade .15\n`),
    s = S[0];
  assert.ok(gap(s.frames[12].p[n], goal) < 1e-4);
  for (const i of [0, 4, 20, 30]) assert.ok(gap(s.frames[i].p[n], free.S[0].frames[i].p[n]) < 1e-9);
  // Der Ellbogen beugt weiter in seine natürliche Richtung
  assert.ok(!/LIMIT/.test(check(M, s).text), check(M, s).text);
  const fist = run(`clip A auto\nmotion Reach\nik fist.r .35-.45:${goal} fade .15\n`);
  assert.ok(!/REACH/.test(check(fist.M, fist.S[0]).text));
  assert.throws(() => {
    const m = load('figure h 1.75\nclip A 1\nik fist.r 0:0,1,.4\n');
    solveAll(m);
  }, /fist.l and fist.r work in a clip with a motion/);
});

test('motion: pace moves the hit and keeps start, end and length', () => {
  const { M, S } = run('clip A auto\nmotion Reach\npace 0:0 .7:.4 1:1\n'),
    src = readMotion(M.external, 'Reach'),
    h = M.by['hand.r'].i;
  assert.ok(Math.abs(S[0].dur - 1) < 1e-6);
  for (const [i, t] of [
    [0, 0],
    [21, 0.4],
    [30, 1],
  ])
    assert.ok(gap(S[0].frames[i].p[h], src.at(t).p['hand.r']) < 1e-5);
});

test('motion: steps on the spot travel at the speed of the planted foot, steady stops the sliding', () => {
  const { M, S } = run(
      'clip A auto\nmotion Stride cycles 2 travel\nclip B auto loop\nmotion Stride steady\n',
    ),
    h = M.by.hips.i,
    way = S[0].frames.at(-1).p[h][2] - S[0].frames[0].p[h][2];
  assert.ok(Math.abs(S[0].dur - 2) < 1e-6);
  const own = solveAll(load('figure h 1.75\nclip x 1 loop\ngait walk upper 0\n'))[0].gait.speed;
  assert.ok(Math.abs(way - 2 * own) < 0.05 * own, `${way} ${2 * own}`);
  const slide = s => +check(M, s).text.match(/sole slide avg ([\d.]+)cm/)[1];
  assert.ok(slide(S[1]) < 2, check(M, S[1]).text);
});

test('motion: clips connect in a chain without sliding feet', () => {
  const { M, S } = run(
      'clip Walk auto loop\nmotion Stride steady\nclip Hit auto\nmotion Reach\nclip C 6\nchain Hit Walk 2 Hit\n',
    ),
    c = S.at(-1),
    h = M.by.hips.i;
  assert.ok(!/SLIDE|JUMP/.test(check(M, c).text), check(M, c).text);
  assert.ok(c.frames.at(-1).p[h][2] > 1.5);
  const way = run('clip Walk auto loop\nmotion Stride\nclip C auto\nchain Walk to 1,3 Walk 1\n');
  assert.match(check(way.M, way.S.at(-1)).text, /Walk to 1,3: 3\.16m, passes at x 1 z 3/);
});

test('SWAY names a body that rocks on planted feet at the end, its line calms it', () => {
  for (const [axis, keys] of [
    ['flex', '0:20 .8:0 1.5:-19 2.2:1 3:0'],
    ['side', '0:0 .8:0 1.5:12 2.2:0 3:0'],
  ]) {
    const src = load(`figure h 1.8\nclip Vor 3\nhips.${axis} ${keys}\nplant foot.lr\n`),
      glb = Buffer.from(writeGLB(src, solveAll(src))),
      text = line => {
        const M = load(`figure from c.glb\nclip B auto\nmotion Vor\n${line}\n`, () => glb);
        return check(M, solveAll(M)[0]).text;
      },
      raw = text('');
    assert.match(raw, /TIP SWAY body rocks .* on planted feet/);
    assert.doesNotMatch(text(/`(\+spine[^`]*)`/.exec(raw)[1]), /SWAY/);
  }
});
