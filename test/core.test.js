import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { godotAnims, load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { loadSkeleton, readGLB } from '../src/gltf.js';
import { dist, qrot, qmul } from '../src/math.js';
const run = src => {
    const M = load(src),
      S = solveAll(M);
    return { M, S, R: S.map(s => check(M, s)) };
  },
  issues = r => r.R.flatMap(x => x.problems).join('\n');
for (const f of [
  'walk',
  'moves',
  'gestures',
  'crate',
  'excavator',
  'robot',
  'crank',
  'dog',
  'octopus',
  'dragon',
  'mech',
  'spider',
  'excavator_small',
  'wolf',
  'bear',
  'horse',
  'cat',
  'fighter',
  'club',
  'balance',
  'crane',
  'curves',
  'goals',
  'salute',
])
  test(`example ${f} without a finding`, () =>
    assert.equal(issues(run(readFileSync(new URL(`../examples/${f}.rig`, import.meta.url), 'utf8'))), ''));
test('Gelenkgrenze wird begrenzt und gemeldet', () => {
  const r = run('part a box 1,.1,.1 at 0,2,0 hinge z -30..30\nclip c 1\na 0:0 1:90');
  assert.match(issues(r), /LIMIT a .*max 30/);
  assert.equal(r.S[0].frames.at(-1).S[0].v, 30);
});
test('Durchdringung wird gemeldet', () =>
  assert.match(
    issues(run('part a box .2,.2,.2 at 0,1,0\npart b box .2,.2,.2 at 1,1,0 slide x\nclip c 1\nb 0:0 1:-.9')),
    /HIT a\/b .*deepest (9\.\d|10)cm/,
  ));
test('Boden, Naht und unerreichbares Ziel', () => {
  assert.match(
    issues(run('part a box .2,.2,.2 at 0,.5,0 slide y\nclip c 1 loop\na 0:0 1:-.5')),
    /FLOOR a[\s\S]*LOOP a/,
  );
  assert.match(
    issues(
      run(
        'part a box .1,1,.1 at 0,1,0 pivot bottom hinge z\npart p point < a at a.top\nclip c 1\nik p 0-1:3,1,0',
      ),
    ),
    /REACH p/,
  );
});
test('IK trifft das Ziel innerhalb der Grenzen', () => {
  const r = run(
    'ground off\npart a box .05,1,.05 pivot bottom hinge z -120..90\npart b box .05,1,.05 < a at a.top pivot bottom hinge z 0..150\npart p point < b at b.top\nclip c 1\nik p 0-1:.9,.8,0',
  );
  assert.ok(dist(r.S[0].frames[5].p[2], [0.9, 0.8, 0]) < 1e-3);
});
test('mirror bewegt symmetrisch', () => {
  const r = run(
      'ground off\npart a.l box .5,.1,.1 at .3,1,0 pivot right hinge z\nmirror\nclip c 1\na.lr 0-1:40',
    ),
    f = r.S[0].frames[0];
  assert.ok(Math.abs(f.W[0][2] + f.W[1][2]) < 1e-9);
});
test('Formeln sind kein JavaScript', () => {
  assert.throws(() => run('part a box 1,1,1 hinge z\nclip c 1\na = constructor(1)'), /unknown function/);
  assert.throws(() => run('part a box 1,1,1 hinge z\nclip c 1\na = process.exit'), /does not exist/);
});
test('Fehler nennt die Zeile', () =>
  assert.throws(() => run('part a box 1,1,1\npart b kugel 1'), /line 2: unknown shape/));
test('Animation auf fremdes Skelett trifft dieselben Positionen', () => {
  // eigenes GLB, Knochen verdreht und in Zentimetern unter skalierter Wurzel, wie bei Mixamo-Exporten
  const { M, S } = run('figure\nclip c 1.1 loop\ngait walk speed 1.3'),
    glb = writeGLB(M, []),
    { g, bin } = readGLB(glb);
  const arm = g.nodes.length;
  g.nodes.push({
    name: 'Armature',
    scale: [0.01, 0.01, 0.01],
    rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    children: [0],
  });
  g.scenes[0].nodes = g.scenes[0].nodes.map(i => (i === 0 ? arm : i));
  g.nodes[0].rotation = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  const t0 = g.nodes[0].translation;
  g.nodes[0].translation = [t0[0] * 100, t0[2] * 100, -t0[1] * 100];
  for (let i = 1; i < 22; i++) g.nodes[i].translation = g.nodes[i].translation.map(v => v * 100);
  const j = Buffer.from(JSON.stringify(g)),
    J = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]),
    h = Buffer.alloc(20),
    b = Buffer.alloc(8);
  h.writeUInt32LE(0x46546c67, 0);
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(28 + J.length + bin.length, 8);
  h.writeUInt32LE(J.length, 12);
  h.writeUInt32LE(0x4e4f534a, 16);
  b.writeUInt32LE(bin.length, 0);
  b.writeUInt32LE(0x004e4942, 4);
  const file = new Uint8Array(Buffer.concat([h, J, b, bin]));
  const M2 = load('figure from x.glb\nclip c 1.1 loop\ngait walk speed 1.3', () => file),
    S2 = solveAll(M2);
  for (const n of M.nodes)
    assert.ok(dist(S[0].frames[9].p[n.i], S2[0].frames[9].p[M2.by[n.name].i]) < 2e-3, n.name);
  const out = appendAnims(M2.external, M2, S2),
    e = loadSkeleton(out);
  assert.equal(e.g.animations.length, 1);
  assert.equal(e.g.animations[0].channels.length, 23);
});
test('Windows-Zeilenenden, BOM und Kommentare', () => {
  const a = run('\uFEFFpart a box 1,1,1 hinge z # Kiste\r\nclip c 1 # Bewegung\r\na 0:0 1:9\r\n');
  assert.equal(a.S[0].frames.at(-1).S[0].v, 9);
});
test('Zahnstellung: Befund nennt die Drehung, die ihn behebt', () => {
  const s = d =>
    `ground off\npart a gear .04,.01,12 axis z hinge z\npart b gear .08,.01,24 at .12,0,0 axis z rot 0,0,${d} hinge z\nclip c 1\na 0:0 1:360 lin\nb = -a/2`;
  const m = /turn b by (-?[\d.]+)/.exec(issues(run(s(2))));
  assert.ok(m);
  assert.equal(issues(run(s(2 + +m[1]))), '');
  assert.match(issues(run(s(7.5).replace('-a/2', 'a/2'))), /GEAR a\/b drift/);
});
test('Handflaechen folgen einem bewegten Gegenstand', () => {
  const M = load(readFileSync(new URL('../examples/crate.rig', import.meta.url), 'utf8')),
    S = solveAll(M)[0],
    d = t => {
      const f = S.frames[Math.round(t * 30)];
      return dist(f.p[M.by['hand.l'].i], f.p[M.by.crate.i]);
    };
  assert.ok(Math.abs(d(2) - d(2.8)) < 0.05);
});
test('Schwebende und unberuehrt bewegte Teile werden gemeldet', () =>
  assert.match(
    issues(run('part a box .2,.2,.2 at 0,.1,0 free\nclip c 1\na.y 0:0 1:.5')),
    /LOOSE a[\s\S]*FLOATS a/,
  ));
test('Deckungsgleiche Flaechen: Befund bei zwei Farben, Hinweis bei gleicher, still bei Versatz', () => {
  const s = (z, m) =>
    `ground off\nmat a #ff0000\nmat b #0000ff\npart p box .1,.1,.02 at 0,0,0 hinge z mat a\npart q box .05,.05,.02 < p at .04,0,${z} mat ${m}\nclip c 1\np 0:0 1:0`;
  assert.match(issues(run(s(0, 'b'))), /FLICKER p\/q/);
  assert.doesNotMatch(issues(run(s(0, 'a'))), /FLICKER/);
  assert.doesNotMatch(issues(run(s(0.003, 'b'))), /FLICKER/);
});
test('Godot: eine Animation je Clip mit Skelettpfaden, Schleife und allen Knochen', () => {
  const M = load('figure\nclip g 1.1 loop\ngait walk\nclip j 1.8\njump'),
    A = godotAnims(writeGLB(M, solveAll(M)));
  assert.deepEqual(
    A.map(a => a.name),
    ['g', 'j'],
  );
  assert.match(A[0].text, /loop_mode = 1/);
  assert.match(A[1].text, /loop_mode = 0/);
  assert.match(A[0].text, /NodePath\("[^"]*Skeleton3D:mixamorig_Hips"\)/);
  assert.doesNotMatch(A[0].text, /mixamorig:|NaN/);
  assert.equal(A[0].text.match(/type = "rotation_3d"/g).length, 22);
});
test('Stange und Zahnraeder: Endpunkt stimmt, Zaehne und Uebersetzung ohne Angaben', () => {
  for (const [x, at] of [
    ['z', '.0848528,.0848528,0'],
    ['y', '.0848528,0,.0848528'],
    ['x', '0,.0848528,.0848528'],
  ]) {
    const M = load(
        `ground off\npart a gear .04,.01,12 axis ${x} hinge ${x}\npart b gear .08,.01,24 at ${at} axis ${x} meshes a\nbar s .01 from a+0,.02,0 to .1,.3,.2 < a\nclip c 1\na 0:0 1:360 lin`,
      ),
      S = solveAll(M)[0];
    assert.equal(
      check(M, S)
        .problems.filter(p => /GEAR/.test(p))
        .join(),
      '',
    );
    assert.ok(Math.abs(S.frames.at(-1).S[M.by.b.i].v + 180) < 1e-6);
  }
  assert.match(
    issues(
      run(
        'ground off\npart a gear .04,.01,12 axis z hinge z\npart b gear .08,.01,24 at .2,0,0 axis z meshes a\nclip c 1\na 0:0 1:360 lin',
      ),
    ),
    /do not touch.*need 12/,
  );
  const M = load(
    'part p box .1,.1,.1 at 0,.05,0\nbar b .02 from p.top to .3,.4,.2 hinge z\npart q ball .02 at b.end',
  );
  assert.ok(dist(M.by.q.rest, [0.3, 0.4, 0.2]) < 1e-9);
  assert.ok(dist(M.by.b.rest, [0, 0.1, 0]) < 1e-9);
});
test('Zylinder: zeigt in jedem Bild auf beide Enden, meldet zu grossen Weg', () => {
  const s = a =>
    `ground off\npart p box .2,.2,.2 at 0,0,0\nbar arm .1 from 0,.1,0 to 0,1.1,0 < p hinge x\nram r .03 p .0,0,.5 arm 0,.6,0\nclip c 1\narm 0:0 1:${a}`;
  const M = load(s(25)),
    S = solveAll(M)[0],
    a = M.by.r,
    b = M.by['r.rod'];
  assert.equal(issues(run(s(25))), '');
  for (const f of S.frames)
    for (const [n, o] of [
      [a, b],
      [b, a],
    ]) {
      const d = f.p[o.i].map((v, k) => v - f.p[n.i][k]),
        y = qrot(qmul(f.W[n.i], n.R), [0, 1, 0]),
        l = Math.hypot(...d);
      assert.ok(d[0] * y[0] + d[1] * y[1] + d[2] * y[2] > l * (1 - 1e-9));
    }
  assert.match(issues(run(s(-90))), /RAM r .*pulled apart/);
});
test('slide along faehrt in Stangenrichtung', () => {
  const M = load('ground off\nbar b .02 from 0,0,0 to .3,.4,0 slide along\nclip c 1\nb 0:0 1:1'),
    S = solveAll(M)[0];
  assert.ok(dist(S.frames.at(-1).p[M.by.b.i], [0.6, 0.8, 0]) < 1e-9);
});
test('Formel sieht das ik-Gelenk desselben Bildes', () => {
  const M = load(
      'ground off\npart p box .1,.1,.1 at 0,0,0\nbar a .05 from p to 0,1,0 hinge x\nbar b .05 from a.end to 0,1,1 < a hinge x\npart e point < b at 0,1,1\npart w box .1,.1,.1 < b at 0,1,1.1 hinge x\nclip c 1\nik e 0:0,1,1 1:0,.3,1.2\nw = -a-b',
    ),
    S = solveAll(M)[0];
  for (const f of S.frames) assert.ok(Math.abs(f.S[M.by.w.i].v + f.S[M.by.a.i].v + f.S[M.by.b.i].v) < 0.01);
});
test('glTF: nie mehr als 90 Grad zwischen zwei Drehschluesseln', () => {
  const M = load('ground off\npart w cyl .1,.02 axis z hinge z\nclip c 1 loop\nw 0:0 1:-720 lin'),
    g = writeGLB(M, solveAll(M)),
    D = new DataView(g.buffer, g.byteOffset),
    n = D.getUint32(12, true),
    J = JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + n)));
  const A = J.animations[0],
    c = A.channels.find(c => c.target.path === 'rotation'),
    a = J.accessors[A.samplers[c.sampler].output],
    o = 28 + n + (J.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
  assert.equal(a.componentType, 5126);
  const q = [...Array(a.count)].map((_, i) => [0, 1, 2, 3].map(k => D.getFloat32(o + 16 * i + 4 * k, true)));
  assert.ok(a.count >= 9);
  for (let i = 1; i < q.length; i++)
    assert.ok(Math.abs(q[i].reduce((s, v, k) => s + v * q[i - 1][k], 0)) > Math.cos(Math.PI / 4) - 1e-3);
});
test('march: Fuesse stehen am Boden still, der Rumpf sackt nach dem Aufsetzen ein', () => {
  const src = readFileSync(new URL('../examples/mech.rig', import.meta.url), 'utf8'),
    r = run(src),
    S = r.S[0],
    f = r.M.by['foot.l'],
    q = S.march.feet[0];
  S.frames.forEach((F, i) => {
    const u = (S.times[i] / S.dur) % 1,
      w = q.at(u);
    if (w.down && i < S.frames.length - 1 && q.at((S.times[i + 1] / S.dur) % 1).down) {
      const v = (S.frames[i + 1].p[f.i][2] - F.p[f.i][2]) / (S.times[i + 1] - S.times[i]);
      assert.ok(Math.abs(v + S.march.speed) < 0.05);
    }
  });
  assert.throws(
    () =>
      run(
        'part a box 1,1,1 at 0,2,0 free\npart f box .2,.2,.2 < a at 0,.1,0 hinge x\npart g box .2,.2,.2 < a at 1,.1,0 hinge x\nclip c 1\nmarch a f g',
      ),
    /two hinges/,
  );
});
test('loose hang: Last pendelt nach und kommt zur Ruhe, Laenge bleibt', () => {
  const r = run(
      'part arm box .1,.1,1.2 at 0,2,0 pivot 0,0,-.6 hinge y -90..90\nbar seil .02 from 0,2,1.1 to 0,1.2,1.1 < arm ball\npart last box .3,.3,.3 < seil at seil.end pivot top\nclip s 6\narm 0:0 1:60 6:60\nloose seil hang',
    ),
    S = r.S[0],
    a = r.M.by.seil.i,
    b = r.M.by.last.i,
    off = i => {
      const d = [0, 1, 2].map(k => S.frames[i].p[b][k] - S.frames[i].p[a][k]);
      assert.ok(Math.abs(Math.hypot(...d) - 0.8) < 1e-3);
      return Math.hypot(d[0], d[2]);
    };
  assert.ok(Math.max(...S.frames.map((_, i) => off(i))) > 0.1);
  assert.ok(off(S.frames.length - 1) < 0.06);
});
test('Tentakel: haelt die Laenge, trifft das Ziel, meldet zu viele Windungen', () => {
  const s = 'tentacle t .06 from 0,.3,0 to 0,1.8,0\npart f cyl .1,1 at 0,.5,.7\nclip a 3\n',
    r = run(s + 'ik t 1:.5,.8,.6 2:-.4,.9,.6'),
    S = r.S[0],
    T = r.M.by['t.tip'].i;
  assert.ok(Math.hypot(...S.frames[60].p[T].map((v, k) => v - [-0.4, 0.9, 0.6][k])) < 0.03);
  assert.match(issues(run(s + 'wrap t f 1:4')), /WRAP t .*turns fit/);
});
test('Maschinenformen: Loeffel, Mulde, Raupe und Keil haben Netz, Abstand und Boden', () => {
  for (const [s, h] of [
    ['tray 1,.5,.8', 0.5],
    ['scoop .6,.45,.5', 0.45],
    ['track .3,.5,1.6', 0.5],
    ['wedge .4,.3,.6', 0.3],
  ]) {
    const M = load(`part a ${s} at 0,1,0`),
      g = M.nodes[0].geo,
      y = g.mesh.pos.map(p => p[1]);
    assert.ok(Math.abs(Math.max(...y) - Math.min(...y) - h) < 0.05, s);
    assert.ok(M.nodes[0].samples.length > 8);
  }
  const M = load('part a tray 1,.5,.8 at 0,1,0'),
    n = M.nodes[0];
  assert.ok(n.sdf([0, 0, 0]) > 0.1, 'Mulde ist innen leer');
});
test('drop faellt nach dem Fallgesetz, prallt an Waende und bleibt in der Mulde liegen', () => {
  const M = load('part T tray 1,.4,1 at 0,.2,0\npart B ball .1 at .1,1.5,.1 free\nclip c 2\ndrop B .5'),
    S = solveAll(M)[0],
    y = S.frames.map(f => f.p[M.by.B.i][1]);
  assert.ok(Math.abs(y[15] - 1.5) < 1e-6);
  assert.ok(Math.abs(1.5 - y[24] - 4.905 * 0.09) < 0.08);
  assert.ok(y.at(-1) > 0.1 && y.at(-1) < 0.16, String(y.at(-1)));
  assert.match(check(M, S).text, /^OK/);
});
test('hold: Schluessel nach dem Loslassen zaehlen ab dort', () => {
  const M = load(
      'part A box .2,.2,.2 at 0,1,0 free\npart B box .1,.1,.1 at 0,1.15,0 free\nclip c 2\nA.x 0:0 1:1\nhold B A 0-1\nB.x 1:0 2:.5',
    ),
    S = solveAll(M)[0];
  assert.ok(Math.abs(S.frames.at(-1).p[M.by.B.i][0] - 1.5) < 1e-6);
});
test('mirror spiegelt auch Haeute, wirkungslose Schluessel werden genannt', () => {
  const M = load(
    'part a.l cap .05,.2 at .3,1,0\npart b.l ball .06 < a.l at .3,1.1,0\nskin arm.l of a.l b.l\nmirror',
  );
  assert.deepEqual(
    M.skins.map(s => s.name),
    ['arm.l', 'arm.r'],
  );
  assert.ok(M.skins[1].mesh.pos.every(p => p[0] < 0));
  assert.match(
    run('figure\nclip c 1.1 loop\ngait walk\n+knee.l.flex 0-1.1:20').R[0].text,
    /no effect on planted limbs: knee/,
  );
  assert.doesNotMatch(run('figure\nclip c 1.1 loop\ngait walk\n+arm.l.flex 0-1.1:20').R[0].text, /no effect/);
});
test('grab: ein Tentakel greift, hebt, setzt ab und laesst los', () => {
  const src = readFileSync(new URL('../examples/crane.rig', import.meta.url), 'utf8'),
    { M, R } = run(src),
    S = solveAll(M)[0],
    p = S.frames.map(f => f.p[M.by.barrel.i]);
  assert.equal(R[0].problems.length, 0, R[0].text);
  assert.ok(Math.max(...p.map(q => q[1])) > 0.7);
  assert.ok(Math.hypot(p.at(-1)[0] - 1.1, p.at(-1)[1] - 0.33, p.at(-1)[2] - 0.7) < 1e-3);
  assert.throws(() => load(src.replace('1.3 free', '1.3')), /free part/);
});
