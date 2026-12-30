import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { readMotion } from '../src/motion.js';
import { loadSkeleton } from '../src/gltf.js';
import { retarget } from '../src/retarget.js';
import { sole, soleAt } from '../src/contacts.js';
import { sub, norm, dot, qrot } from '../src/math.js';

// Sammlung aus der eigenen Figur, damit der Test ohne heruntergeladene Dateien läuft
const M0 = load(`figure h 1.75
clip Reach 1
arm.r.flex 0:0 .4:70 1:0
elbow.r.flex 0:10 .4:25 1:20
spine.turn 0:0 .4:20 1:0
clip Stride 1 loop
gait walk upper 0
clip Lie 2
death
`);
const bytes = writeGLB(M0, solveAll(M0)),
  file = loadSkeleton(new Uint8Array(bytes)),
  run = src => {
    const M = load(src, () => bytes);
    return { M, S: solveAll(M) };
  },
  along = (f, M, a, b) => norm(sub(f.p[M.by[b].i], f.p[M.by[a].i])),
  source = (name, t, a, b) => {
    const { p } = readMotion(file, name).at(t);
    return norm(sub(p[b], p[a]));
  };

test('motions from: every clip of the file becomes a clip of a figure of another size', () => {
  const { M, S } = run('figure h 1.1\nmotions from lib.glb all\n');
  assert.deepEqual(
    S.map(s => [s.clip.name, s.loop]),
    [
      ['Reach', false],
      ['Stride', true],
      ['Lie', false],
    ],
  );
  const [reach, stride] = S,
    tempo = Math.round(100 * Math.sqrt(1.75 / 1.1)) / 100,
    f = reach.frames[12];
  // Ein paar Grad weicht der Arm dem Körper der neuen Figur aus
  for (const [a, b] of [
    ['arm.r', 'elbow.r'],
    ['elbow.r', 'hand.r'],
    ['spine2', 'neck'],
  ])
    assert.ok(
      dot(along(f, M, a, b), source('Reach', reach.times[12] * tempo, a, b)) > 0.998,
      `${a} zeigt anders`,
    );
  // Knochen behalten die Länge der neuen Figur
  for (const s of S)
    for (const g of s.frames)
      for (const n of M.nodes)
        if (n.fig && n.parent >= 0) {
          const L = Math.hypot(...sub(n.rest, M.nodes[n.parent].rest)),
            now = Math.hypot(...sub(g.p[n.i], g.p[n.parent]));
          assert.ok(Math.abs(L - now) < 1e-6, n.name);
        }
  // Füße rutschen nicht, das Tempo passt zur Größe: kurze Beine gehen schneller
  assert.match(check(M, reach).text, /plays 1\.26x as fast as recorded/);
  assert.match(check(M, stride).text, /contact L/);
  assert.match(check(M, stride).text, /^OK Stride[^]*speed \d\.\d+m\/s, in place/);
  const own = solveAll(load('figure from lib.glb\nclip A auto loop\nmotion Stride steady\n', () => bytes))[0];
  const ratio = stride.motion.speed / own.motion.speed;
  assert.ok(Math.abs(ratio - (1.1 / 1.75) * tempo) < 0.03, `Tempo ${ratio}`);
});

test('motions from: soles stay on the floor, a lying body does not sink in', () => {
  const { M, S } = run('figure h 2.1\nmotions from lib.glb Stride Lie\n');
  for (const c of 'lr') {
    const points = sole(M, 'foot', c);
    for (const f of S[0].frames)
      assert.ok(Math.min(...soleAt(M.nodes, points, f).map(p => p[1])) > -0.004, 'Sohle im Boden');
  }
  assert.doesNotMatch(check(M, S[1]).text, /FLOOR (hips|spine|head|arm)/);
});

test('retarget: T-pose and hanging arms end in the same direction', () => {
  const T = structuredClone(file.joints),
    turn = v => [v[1] * -1, v[0], v[2]];
  for (const [c, s] of [
    ['l', 1],
    ['r', -1],
  ]) {
    const a = file.joints['arm.' + c];
    for (const n of ['elbow.', 'hand.']) {
      const [x, y, z] = turn(sub(file.joints[n + c], a));
      T[n + c] = [a[0] + s * Math.abs(x), a[1] + s * y, a[2] + z];
    }
  }
  const at = readMotion(file, 'Reach').at,
    move = retarget(file, { joints: T }, at);
  for (const t of [0, 0.3, 0.7]) {
    const { W } = move(t),
      { p } = at(t);
    for (const c of 'lr')
      for (const [a, b] of [
        ['arm.', 'elbow.'],
        ['elbow.', 'hand.'],
      ]) {
        const d = qrot(W[a + c], norm(sub(T[b + c], T[a + c])));
        assert.ok(dot(d, norm(sub(p[b + c], p[a + c]))) > 0.9999, `${a}${c} bei ${t}`);
      }
  }
});

test('retarget: a joint the figure has no bone for does not turn, so that the next bone only turns', () => {
  const { at } = readMotion(file, 'Reach'),
    whole = retarget(file, { joints: file.joints }, at)(0.7).W,
    part = retarget(file, { joints: file.joints, virt: ['neck', 'clav.l'] }, at)(0.7).W;
  assert.ok(whole.neck && whole['clav.l']);
  assert.ok(!part.neck && !part['clav.l']);
  assert.deepEqual(part.head, whole.head);
  assert.deepEqual(part['arm.l'], whole['arm.l']);
});

test('motions from: clips take edits, connect in a chain, mistakes are explained', () => {
  const { M, S } = run(
    'figure h 1.4\nmotions from lib.glb Stride\nclip Look auto\nmotion Reach\n+head.turn 0:0 .5:30 1:0\nclip C 6.5\nchain Look Stride 2 Look\n',
  );
  assert.equal(S.length, 3);
  assert.doesNotMatch(
    check(
      M,
      S.find(s => s.clip.name === 'C'),
    ).text,
    /SLIDE|JUMP|FLOOR/,
  );
  assert.throws(
    () => run('figure h 1.4\nmotions from lib.glb Jump\n'),
    /line 2: motion "Jump" not in the file/,
  );
  assert.throws(() => run('figure h 1.4\nmotions lib.glb\n'), /use: motions from FILE.glb/);
  assert.throws(
    () => run('figure h 1.4\nmotions from lib.glb all\nclip Reach auto\nmotion Reach\n'),
    /clip Reach is there twice/,
  );
  assert.throws(() => run('beast wolf\nmotions from lib.glb all\n'), /needs a "figure" line/);
});
