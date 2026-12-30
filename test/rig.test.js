import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSkeleton, loadModel, placeJoints, rigModel, readPNG } from '../src/skeleton.js';
import { pointsPicture } from '../src/points.js';
import { readGLB, readAcc, Bin } from '../src/gltf.js';
import { loadBody } from '../src/any/body.js';
import { load, solveAll } from '../src/index.js';
import { waveLine } from '../src/lively.js';
import { knownBeast, beastStart } from '../src/any/known.js';
import { openBody, checkBody } from '../src/any/tools.js';

// Ein Tisch von einem Tier: ein Rumpf, vier dünne Beine, alles eine Haut. Würfelnetz aus Zellen von 5 cm
function beast(wings) {
  const full = new Set(),
    box = (a, b) => {
      for (let x = a[0]; x < b[0]; x++)
        for (let y = a[1]; y < b[1]; y++) for (let z = a[2]; z < b[2]; z++) full.add([x, y, z].join());
    };
  box([-4, 8, -10], [4, 14, 10]);
  for (const x of [-4, 2]) for (const z of [-10, 8]) box([x, 0, z], [x + 2, 8, z + 2]);
  box([-2, 12, 10], [2, 18, 16]);
  if (wings) for (const x of [-17, 4]) box([x, 11, -2], [x + 13, 13, 4]);
  const P = [],
    at = new Map(),
    v = p => (at.has(p.join()) || at.set(p.join(), P.push(p.map(c => c * 0.05)) - 1), at.get(p.join())),
    T = [];
  for (const k of full) {
    const c = k.split(',').map(Number);
    for (let a = 0; a < 3; a++)
      for (const s of [0, 1]) {
        const n = c.slice();
        n[a] += s ? 1 : -1;
        if (full.has(n.join())) continue;
        const [u, w] = [(a + 1) % 3, (a + 2) % 3],
          q = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ].map(([i, j]) => {
            const p = c.slice();
            p[a] += s;
            p[u] += i;
            p[w] += j;
            return v(p);
          });
        if (!s) q.reverse();
        T.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
      }
  }
  return { P, T };
}
const obj = ({ P, T }) =>
    Buffer.from(
      [...P.map(p => `v ${p.join(' ')}`), ...T.map(t => `f ${t.map(i => i + 1).join(' ')}`)].join('\n'),
    ),
  // Das Modell steht in der Mitte seiner Länge, die mit dem Kopf vorn 15 cm weiter vorn liegt
  bones = `skeleton for a.obj
hips 0,55,-55
chest 0,55,20
head 0,70,40
nose 0,75,63 end
leg.lr 15,45,-60 < hips
knee.lr ?,22,-60
foot.lr ?,5,-60
arm.lr 15,45,30 < chest
elbow.lr ?,22,30
hand.lr ?,5,30`,
  A = beast();

test('joints read off pictures become a body that walks', () => {
  const R = rigModel(parseSkeleton(bones), () => obj(A));
  assert.deepEqual(R.problems, []);
  const knee = R.joints.find(j => j.name === 'knee.l').p;
  assert.ok(Math.abs(knee[0] - 0.15) < 1e-3, 'the middle of the leg');
  // Der Fuß bewegt nur sein eigenes Bein, der Bauch gehört dem Rumpf
  const w = (i, n) => R.R.J[i].reduce((s, j, k) => s + (R.joints[j].name === n ? R.R.W[i][k] : 0), 0),
    near = p =>
      R.M.P.reduce(
        (b, q, i) =>
          Math.hypot(...q.map((v, k) => v - p[k])) < Math.hypot(...R.M.P[b].map((v, k) => v - p[k])) ? i : b,
        0,
      );
  assert.ok(w(near([0.15, 0, -0.6]), 'foot.l') > 0.8);
  assert.ok(w(near([0.15, 0, -0.6]), 'foot.r') < 0.01);
  const belly = near([0, 0.4, -0.15]);
  assert.ok(w(belly, 'hips') + w(belly, 'chest') > 0.8, 'the belly stays with the trunk');
  R.R.W.forEach(r => assert.ok(Math.abs(r.reduce((a, b) => a + b) - 1) < 1e-6 && r.every(v => v >= 0)));
  const B = loadBody(R.glb);
  assert.ok(B.chains['leg1.l'] && B.chains['leg2.r']);
  const src = 'creature from a.glb\nclip Go auto\nposes\n0 rest\n~ at=0,100\n';
  const { B: C, clips } = openBody(src, () => R.glb);
  assert.deepEqual(checkBody(C, clips[0]).problems, []);
});

test('a glb keeps its mesh data, whatever its node does and wherever it looks', () => {
  const g = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, scale: [-2, 2, 2], translation: [5, 1, 3] }],
      meshes: [{ primitives: [] }],
      materials: [{ name: 'Fell' }],
    },
    b = new Bin(g);
  // Blick nach -Z in der Datei
  g.meshes[0].primitives.push({
    attributes: {
      POSITION: b.f32(
        A.P.map(([x, y, z]) => [-x, y, -z]),
        'VEC3',
        true,
      ),
      TEXCOORD_0: b.f32(
        A.P.map(p => [p[0], p[1]]),
        'VEC2',
      ),
    },
    indices: b.add(new Uint32Array(A.T.flat()), 'SCALAR', 5125),
    material: 0,
  });
  const file = b.glb(),
    R = rigModel(parseSkeleton(bones.replace('a.obj\n', 'a.glb\nfaces -z\nheight 90\n')), () => file),
    out = readGLB(R.glb),
    p = out.g.meshes[0].primitives[0],
    pos = readAcc(out, p.attributes.POSITION),
    B = loadBody(R.glb);
  assert.deepEqual(R.problems, []);
  assert.equal(out.g.materials[0].name, 'Fell');
  assert.equal(readAcc(out, p.attributes.TEXCOORD_0).length, A.P.length);
  assert.ok(
    Math.abs(Math.min(...pos.map(v => v[1]))) < 1e-6 &&
      Math.abs(Math.max(...pos.map(v => v[1])) - 0.9) < 1e-5,
  );
  assert.equal(B.faces, '+z');
  // Die Haut zeigt weiter nach außen
  const t = readAcc(out, p.indices).flat(),
    vol = t.reduce((s, _, k) => {
      if (k % 3) return s;
      const [x, y, z] = [pos[t[k]], pos[t[k + 1]], pos[t[k + 2]]];
      return (
        s +
        x[0] * (y[1] * z[2] - y[2] * z[1]) +
        x[1] * (y[2] * z[0] - y[0] * z[2]) +
        x[2] * (y[0] * z[1] - y[1] * z[0])
      );
    }, 0);
  assert.ok(vol > 0);
  assert.throws(
    () => rigModel(parseSkeleton('skeleton for a.glb\nhips 0,1,0'), () => R.glb),
    /already has a skeleton/,
  );
});

test('mistakes are named with their line', () => {
  const no = (s, m) => assert.throws(() => rigModel(parseSkeleton(s), () => obj(A)), m);
  no('skeleton for a.obj\nhips 0,55', /line 2/);
  no('skeleton for a.obj\nhips 0,55,0\nleg.lr 15,40,0 < hip', /no joint "hip".*hips/);
  no('skeleton for a.obj\nhips 0,55,0\nnose 0,60,60 end\ntail 0,50,-40', /line 4.*PARENT/);
  no('skeleton for a.obj\nhips 0,55,0\nleg.lr ?,55,0', /one piece.*how far left/);
  no('skeleton for a.obj\nhips 0,55,0\nleg.lr ?,20,0', /no flesh/);
  const S = parseSkeleton('skeleton for a.obj\nhips 0,55,0\nleg.lr 60,30,0'),
    M = loadModel(S, () => obj(A));
  assert.match(placeJoints(S, M).problems.join(), /OUTSIDE leg.l/);
  const pic = pointsPicture(M, S.joints, ['side'], 300);
  assert.equal(readPNG(pic).w, 300);
});

test('a wing is stretched on the downstroke and bent on the upstroke', () => {
  const M = beast(true),
    src = bones + '\nwing.lr 20,60,5 < chest\nwing1.lr 45,60,5\nwing2.lr 65,60,5\nwingtip.lr 84,60,5 end',
    R = rigModel(parseSkeleton(src), () => obj(M)),
    { B, clips } = openBody(
      'creature from a.glb\nclip Fly loop\ngo fly\nflap wings 40 rate 1\nposes\n0 rest body=0,100\n2 rest body=0,100\n',
      () => R.glb,
    ),
    c = B.chains['wing.l'],
    S = clips[0],
    // Wie viel höher oder tiefer die Spitze steht, als der Arm des Flügels zeigt
    bend = S.frames.map((_, i) => {
      const [a, b, d] = c.joints.map(j => S.frames[i].p[j]);
      return Math.atan2(d[1] - b[1], d[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    }),
    lift = S.frames.map((_, i) => S.frames[i].p[c.joints[1]][1] - S.frames[i].p[c.joints[0]][1]),
    mean = up => {
      const q = bend
        .slice(1)
        .filter((_, i) => Math.abs(lift[i + 1] - lift[i]) > 0.004 && lift[i + 1] > lift[i] === up);
      return q.reduce((a, b) => a + b) / q.length;
    };
  assert.ok(mean(true) < mean(false) - 0.3, `${mean(true)} ${mean(false)}`);
});

test('own names of a four-legged body are not taken for a person', () => {
  const R = rigModel(parseSkeleton(bones), () => obj(A));
  assert.throws(() => load('figure from a.glb\nclip I 2 loop\nidle\n', () => R.glb), /four legs/);
});

// Ein stehendes Tier mit dem Schulterpunkt vorn, die Pfoten hinter Schulter und Hüfte
const animal = `skeleton for a.obj
hips 0,55,-55
spine 0,55,-25
chest 0,55,5
neck 0,62,27
head 0,72,40
nose 0,75,63 end
tail1 0,50,-63 < hips
tailtip 0,45,-64 end
leg.lr 15,45,-59 < hips
knee.lr 15,28,-60
foot.lr 15,12,-61
toe.lr 15,4,-60
toetip.lr 15,2,-56 end
clav.lr 14,60,15 < chest
arm.lr 15,45,29
elbow.lr 15,28,30
hand.lr 15,12,31
paw.lr 15,4,30
claw.lr 15,2,33 end`;

test('a rigged animal gets the worked-out gaits, and is sent there', () => {
  const file = rigModel(parseSkeleton(animal), () => obj(A)).glb,
    M = load('beast from a.glb\nclip Walk 1 loop\ngait walk\n', () => file),
    S = solveAll(M)[0];
  // Die Schritte liegen unter dem Gelenk: gleich weit davor wie dahinter
  for (const [top, end] of [
    ['leg.l', 'toe.l'],
    ['arm.l', 'paw.l'],
  ]) {
    const z = S.frames.map(F => F.p[M.by[end].i][2] - F.p[M.by[top].i][2]),
      mid = (Math.min(...z) + Math.max(...z)) / 2;
    assert.ok(Math.max(...z) - Math.min(...z) > 0.1, `${end} steps`);
    assert.ok(Math.abs(mid) < 0.12, `${end} ${mid}`);
  }
  assert.deepEqual(rigModel(parseSkeleton(animal), () => obj(A)).problems, []);
  assert.deepEqual(knownBeast(file), { wings: false });
  assert.match(beastStart('a.glb', { wings: false }).join('\n'), /beast from a\.glb\n[^]*gait walk/);
  assert.equal(
    knownBeast(
      rigModel(
        parseSkeleton('skeleton for a.obj\nhips 0,55,0\nchest 0,55,20\nhead 0,70,40\nnose 0,75,63 end'),
        () => obj(A),
      ).glb,
    ),
    null,
  );
});

test('foreign wings fly and fold', () => {
  const src =
      animal + '\nwing.lr 20,60,5 < chest\nwing1.lr 45,60,5\nwing2.lr 65,60,5\nwingtip.lr 84,60,5 end',
    file = rigModel(parseSkeleton(src), () => obj(beast(true))).glb,
    M = load('beast from a.glb\nclip Fly 1 loop\ngait fly\nclip Stand 5 loop\nidle\n', () => file),
    span = S => S.frames.map(F => F.p[M.by['wing1.l'].i].map((v, k) => v - F.p[M.by['wing.l'].i][k])),
    [fly, stand] = solveAll(M).map(span);
  const ys = fly.map(v => v[1]);
  assert.ok(
    Math.max(...ys) > 0.05 && Math.min(...ys) < -0.02,
    `beats up and down ${Math.min(...ys)} ${Math.max(...ys)}`,
  );
  // Am Boden liegt der Flügel hinten am Körper
  assert.ok(stand[0][2] < -0.15, `folded back ${stand[0]}`);
  assert.deepEqual(knownBeast(file), { wings: true });
});

test('`rigid` skin rides on its joint without a bone', () => {
  const R = rigModel(
      parseSkeleton(bones + '\nbraid 0,66,10 < head rigid\nbraid2 0,66,-20\nbraidtip 0,66,-48 end'),
      () => obj(A),
    ),
    name = R.joints.map(j => j.name);
  assert.ok(!name.some(n => n.startsWith('braid')));
  const i = R.M.P.findIndex(p => Math.hypot(p[0], p[1] - 0.7, p[2] + 0.2) < 0.08);
  assert.ok(i >= 0);
  const head = R.R.J[i].reduce((s, j, k) => s + (name[j] === 'head' ? R.R.W[i][k] : 0), 0);
  assert.ok(head > 0.6, `${head}`);
});

test('a raised hand alone is no greeting', () => {
  const tip = rows => {
    const M = load(`figure h 1.75\nclip A 2\nposes\n0 stand\n${rows}\n2 stand\n`);
    return waveLine(M.clips[0]);
  };
  assert.match(tip('.6 wave'), /greet to/);
  assert.equal(tip('.6 wave hand.r+=14,0,0\n.8 wave hand.r+=-10,0,0'), null);
});

test('a closed mouth is cut open along the lips', () => {
  const file = `${bones}\njaw 0,68,42 < head\nlips 72,50 73,56 74,70 teeth 4`,
    R = rigModel(parseSkeleton(file), () => obj(A)),
    jaw = R.joints.findIndex(j => j.name === 'jaw'),
    skin = z =>
      R.M.P.flatMap((p, i) =>
        z(p) ? [R.R.J[i].reduce((s, j, k) => s + (j === jaw ? R.R.W[i][k] : 0), 0)] : [],
      );
  // Vorn gehört alles unter den Lippen zum Kiefer, alles darüber zum Kopf
  const low = skin(p => p[2] > 0.61 && p[1] < 0.67),
    up = skin(p => p[2] > 0.61 && p[1] > 0.8);
  assert.ok(low.length && low.every(w => w > 0.5), low.join());
  assert.ok(up.length && up.every(w => w === 0));
  const g = readGLB(R.glb).g;
  assert.deepEqual(
    g.materials.slice(-3).map(m => m.name),
    ['Mouth', 'Tongue', 'Teeth'],
  );
  assert.throws(() => parseSkeleton(bones + '\nlips 72,55 74,90'), /hinge/);
  const B = loadBody(R.glb);
  assert.ok(
    B.chains.jaw && !B.chains.jaw.joints.some(j => B.J[j].out === 'head'),
    Object.values(B.chains)
      .map(c => c.name + ':' + c.joints.map(j => B.J[j].out))
      .join(' '),
  );
});

test('the whole body joins in, what a row names stays as written', () => {
  const file = rigModel(parseSkeleton(animal), () => obj(A)).glb,
    at = rows => {
      const { B, clips } = openBody(`creature from a.glb\nclip A auto\n${rows}`, () => file),
        F = clips[0].frames,
        S = Math.round((F.length - 1) / 2);
      return { B, f: F[S], a: F[0] };
    },
    way = ({ B, f, a }) => Math.hypot(...f.p[B.body].map((v, k) => v - a.p[B.body][k]));
  const rows = 'poses\n0 rest\n1 head=60,-30\n2 rest\n';
  assert.ok(way(at(rows)) > 0.015, `${way(at(rows))}`);
  assert.ok(way(at('life 0\n' + rows)) < 0.002, 'life 0 switches it off');
  assert.ok(way(at(rows.replace('-30\n', '-30 body=0,0,0,0,0,0\n'))) < 0.01, 'a row that names the body');
});
