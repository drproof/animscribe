import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { readGLB, loadSkeleton } from '../src/gltf.js';
import { add, sub, len, qrot, qmul, qinv, qang } from '../src/math.js';

const run = (src, read) => {
  const M = load(src, read),
    S = solveAll(M);
  return { M, S, by: Object.fromEntries(S.map(s => [s.name, s])) };
};
const BASE = `figure h 1.8
clip Stand 4 loop
idle
clip Walk 1.1 loop
gait walk
`;
const yaw = (f, n) => {
  const d = qrot(f.W[n.i], [0, 0, 1]);
  return (Math.atan2(d[0], d[2]) * 180) / Math.PI;
};
const problems = (M, S) => check(M, S).problems;

test('fit squeezes a chain into exactly the given time and still arrives', () => {
  const { M, by } = run(`${BASE}clip a 4.4
chain Stand .5 Walk to 0,3 Stand fit
clip b 5
chain Stand .5 Walk to 0,3 Stand
clip c 9
chain Stand .5 Walk to 0,3 Stand fit
`);
  assert.equal(by.a.dur, 4.4);
  assert.ok(by.b.dur > 5);
  assert.match(check(M, by.b).text, /instead of 5s, `fit`/);
  assert.equal(by.c.dur, 9);
  for (const s of [by.a, by.b, by.c]) {
    const p = s.frames.at(-1).p[M.by.hips.i];
    assert.ok(Math.abs(p[2] - 3) < 0.03 && Math.abs(p[0]) < 0.03, `${s.name} ends at ${p}`);
    assert.deepEqual(problems(M, s), []);
  }
  assert.throws(
    () => run(`${BASE}clip a 2\nchain Stand .5 Walk to 0,3 Stand fit\n`),
    /needs at least .*even in a hurry/,
  );
});

test('lines in a chain lie on top of the scene, everything else stays', () => {
  const plain = run(`${BASE}clip a 6\nchain Stand .5 Walk to 0,3 Stand\n`),
    over = run(`${BASE}part Box box .2,.2,.2 at 1,.1,1 free
clip a 6
chain Stand .5 Walk to 0,3 Stand
+head.turn 3:0 3.5:30
Box.y 0:0 6:.5
`),
    f = plain.by.a.frames,
    g = over.by.a.frames,
    A = plain.M.by,
    B = over.M.by;
  for (const i of [0, 40, 80, f.length - 1])
    for (const n of ['hips', 'foot.l', 'foot.r', 'hand.l'])
      assert.ok(len(sub(f[i].p[A[n].i], g[i].p[B[n].i])) < 1e-5, `${n} at ${i}`);
  assert.ok(Math.abs(yaw(g.at(-1), B.head) - yaw(f.at(-1), A.head) - 30) < 1.5);
  assert.ok(Math.abs(g.at(-1).p[B.Box.i][1] - 0.6) < 1e-6);
  assert.throws(
    () => run(`${BASE}clip a 1.6\nbridge Stand Walk\n+head.turn 0:10\n`),
    /bridge clip has no other/,
  );
});

test('look turns head, neck and chest exactly to the target, the head first', () => {
  const { M, by } = run(`figure h 1.8
part Door box .5,.5,.1 at 2,1.6,2
ok * Door
clip a 6
idle
look 1-2:Door 3-4:-60 5.2-6:0,1.6,3 body 1
`),
    H = M.by.head,
    at = t => by.a.frames[Math.round((t / 6) * (by.a.frames.length - 1))];
  const dir = f => {
    const e = f.p[H.i];
    return (Math.atan2(2 - e[0], 2 - e[2]) * 180) / Math.PI;
  };
  assert.ok(Math.abs(yaw(at(1.5), H) - dir(at(1.5))) < 2.5);
  assert.ok(Math.abs(yaw(at(3.5), H) + 60) < 1);
  const share = t => yaw(at(t), M.by.spine2) / yaw(at(t), H);
  assert.ok(share(1.5) > 0.2 && share(1.5) < 0.4);
  assert.ok(share(0.75) < share(1.5) - 0.03);
  assert.deepEqual(problems(M, by.a), []);
  const { M: M2, S } = run('figure h 1.8\nclip a 2\nidle\nlook 1-2:170\n');
  assert.match(check(M2, S[0]).text, /AIM head/);
});

test('ik foot keeps the sole level near the floor, lock keeps the hand still', () => {
  const { M, S } = run(`figure h 1.8
clip a 3
hips.y 0:-.12
hips.x 0:0 1.5:.05 3:0
+torso.turn 0:0 1.5:-25 3:0
ik foot.l 0-3:.12,.09,.3
ik palm.l 0-3:.3,1.2,.4 lock
`),
    { by, scale: s } = M;
  const lying = S[0].frames.map(f => qrot(f.W[by['foot.l'].i], [0, 1, 0])[1]);
  assert.ok(Math.min(...lying) > Math.cos((2 * Math.PI) / 180), 'sole tilts');
  const h = by['hand.l'],
    X = f => qmul(f.W[h.i], qinv(h.M)),
    palm = f => add(f.p[h.i], qrot(X(f), [-0.016 * s, -0.085 * s, 0]));
  for (const f of S[0].frames) {
    assert.ok(len(sub(palm(f), [0.3, 1.2, 0.4])) < 0.001);
    assert.ok(Math.abs(qang(X(f), X(S[0].frames[0]))) < 0.5);
  }
});

test('walking on a line, stumbling and side steps keep their feet and end where they say', () => {
  const { M, by } = run(`figure h 1.8
clip line 1.7 loop
gait walk line 1
clip l 2
stumble left
clip r 2.2
stumble right line 1 return 1
clip f 1.9
stumble front distance .8
clip b 1.8
stumble back
clip s 2
sidestep left steps 2 distance .7
`);
  for (const s of Object.values(by)) assert.deepEqual(problems(M, s), [], s.name);
  const end = n => by[n].frames.at(-1).p[M.by.hips.i];
  assert.ok(end('l')[0] > 0.4 && Math.abs(end('r')[0]) < 0.02);
  assert.ok(Math.abs(end('f')[2] - 0.8) < 0.03 && end('b')[2] < -0.4);
  assert.ok(Math.abs(end('s')[0] - 0.7) < 0.03);
  // Der tragende Fuß steht auf der Linie, der freie geht außen herum
  const L = M.by['foot.l'].i,
    x = by.line.frames.map(f => f.p[L]);
  assert.ok(Math.abs(x[Math.round(x.length * 0.3)][0]) < 0.015);
  assert.ok(Math.max(...x.map(p => p[0])) > 0.08);
  assert.throws(() => run('figure h 1.8\nclip a .8\nstumble left\n'), /at least 1.2s/);
});

test('export adds one clip to a character file and leaves the rest alone', () => {
  const own = run(`figure h 1.7
part Club cone .02,.05,.6 mat wood
weapon Club hand.r
clip old 2 loop
idle
clip blow 1.3
idle
`),
    file = Buffer.from(writeGLB(own.M, own.S)),
    before = readGLB(file).g,
    M = load(
      `figure from me.glb
part Post cyl .1,.8 at 0,.4,1.3
weapon Club hand.r
clip blow 1.3
strike overhead at Post
`,
      () => file,
    ),
    S = solveAll(M);
  // Die Waffe steckt schon in der Datei und trifft trotzdem
  assert.match(check(M, S[0]).text, /hits Post at .* with Club/);
  assert.deepEqual(problems(M, S[0]), []);
  assert.ok(Math.abs(M.held[0].size - 0.6) < 0.02);
  const names = b => readGLB(Buffer.from(b)).g.animations.map(a => a.name),
    bare = appendAnims(M.external, M, S, false, true),
    g = readGLB(Buffer.from(bare)).g;
  assert.deepEqual(names(bare), ['blow']);
  for (const k of ['nodes', 'meshes', 'skins', 'materials'])
    assert.deepEqual(g[k]?.length, before[k]?.length, k);
  assert.deepEqual(
    g.nodes.map(n => n.name),
    before.nodes.map(n => n.name),
  );
  assert.deepEqual(names(appendAnims(M.external, M, S, true, true)), ['old', 'blow']);
  assert.equal(readGLB(Buffer.from(appendAnims(M.external, M, S))).g.nodes.length, before.nodes.length + 1);
  assert.throws(
    () => load('figure from me.glb\nweapon Sword hand.r\nclip a 1\nidle\n', () => file),
    /neither a part above nor a node/,
  );
  assert.ok(loadSkeleton(new Uint8Array(file)).meshes.length);
});
