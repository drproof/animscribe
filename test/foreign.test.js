// Fremde Bewegungen auf anderen Körpern: Arme am Körper vorbei, passenden Clip suchen, Anlauf kürzen, tiefe Ziele
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { loadSkeleton } from '../src/gltf.js';
import { withoutFlips } from '../src/motion.js';
import { qang, qinv, qmul, qrot } from '../src/math.js';
import { pickMotions, hasPattern } from '../src/pick.js';
import { asGait, steer } from '../src/steer.js';

const glb = src => {
  const M = load(src);
  return Buffer.from(writeGLB(M, solveAll(M)));
};
const run = (src, bytes) => {
  const M = load(src, () => bytes),
    S = solveAll(M).find(s => s.clip.name === 'A');
  return { M, S, text: check(M, S).text };
};
const bin = fileURLToPath(new URL('../bin/animscribe.js', import.meta.url));
// endet mit Status 1, wenn etwas zu melden ist
const cli = (...a) => spawnSync(process.execPath, [bin, ...a], { encoding: 'utf8' }).stdout;

const CLIMB = (name, up) => `clip ${name} 3.4
hips.z 1:0 1.6:.1 2.1:.4 2.6:.95 3.4:1
hips.y 1:0 1.7:${0.45 * up} 2.2:${0.6 * up} 2.7:${0.3 * up} 3.1:0
torso.flex .6:0 1.1:12 2.2:30 2.8:20 3.4:0
leg.lr.flex 1:0 1.7:20 2.2:75 2.5:40 2.8:30 3.2:0
knee.lr.flex 1:5 1.7:45 2.2:95 2.6:30 2.8:50 3.2:5
ik hand.l 1.1-1.9:.24,1.3,.45 fade .3
ik hand.r 1.1-1.9:-.24,1.3,.45 fade .3
`;
const inDir = (files, work) => {
  const dir = mkdtempSync(join(tmpdir(), 'animscribe-'));
  for (const [n, b] of Object.entries(files)) writeFileSync(join(dir, n), b);
  const end = () => rmSync(dir, { recursive: true, force: true });
  return Promise.resolve(work(dir)).finally(end);
};

test('arms of a foreign motion stay out of the body', () => {
  // Hände vor dem Bauch, auf einer kleinen Figur mit anderem Bau stecken sie sonst darin
  const src = `figure h 1.8
clip Griff 2
idle
arm.lr.abd 0:9 .6:-12 1.4:-12 2:9
arm.lr.flex 0:0 .6:18 1.4:18 2:0
elbow.lr.flex 0:10 .6:112 1.4:112 2:10
arm.lr.twist 0:0 .6:50 1.4:50 2:0
`;
  const own = load(src.replace('clip Griff', 'clip A')),
    before = check(own, solveAll(own)[0]).text;
  assert.match(before, /HIT [^\n]*(hand|elbow)/, 'the recording itself goes through the belly');
  const { text } = run('figure h 1.2\nmotions from lib.glb Griff\nclip A\nmotion Griff\n', glb(src));
  assert.doesNotMatch(
    text,
    /HIT (hips|spine|leg)[^\n]*(hand|elbow)|HIT (hand|elbow)\S*\/(leg|spine)|JUMP/,
    text,
  );
});

test('motion NAME*: compares all matches, takes the clean one and says so', () =>
  inDir({ 'lib.glb': glb('figure h 1.75\n' + CLIMB('rauf_1', 0.1) + CLIMB('rauf_2', 1)) }, async dir => {
    const src =
      'figure h 1.75\nmotions from lib.glb all\npart Mauer box 2,1.24,.2 at 0,.62,.58 mat steel\nclip A\nmotion rauf* # suchen\nover Mauer\n';
    assert.ok(hasPattern(src));
    assert.ok(!hasPattern(src.replace('rauf*', 'rauf_1')));
    const r = await pickMotions(src, dir);
    assert.match(r.src, /^motion rauf_2 # suchen$/m);
    assert.match(r.notes[0], /^PICKED for A: `motion rauf_2` of 2 .*rauf_1/);
    await assert.rejects(
      pickMotions(src.replace('rauf*', 'runter*'), dir),
      /line 5: no motion matches runter\*/,
    );
    writeFileSync(join(dir, 'a.rig'), src);
    const out = cli('check', join(dir, 'a.rig'));
    assert.match(out, /PICKED for A/);
    // Ohne Namen nur die eigenen Clips, mit Namen auch einen der Sammlung
    assert.doesNotMatch(out, /(OK|ISSUES?) rauf_1/);
    assert.match(cli('check', join(dir, 'a.rig'), 'rauf_1'), /(OK|ISSUES?) rauf_1/);
  }));

test('over: a wall close to the figure shortens the run-up, the feet stay on the floor before it', () => {
  const lib = glb(
    'figure h 1.75\nclip Geht 1.05 loop\ngait walk\n' +
      CLIMB('Rauf', 1) +
      'clip Szene 8\nchain Geht 3.15 Rauf\n',
  );
  const src = z =>
      `figure h 1.75\nmotions from lib.glb Szene\npart Mauer box 2,1.24,.2 at 0,.62,${z} mat steel\nclip A\nmotion Szene\nover Mauer\n`,
    far = run(src(4), lib),
    near = run(src(1.6), lib);
  for (const r of [far, near]) {
    assert.match(r.text, /climbs over Mauer/, r.text);
    assert.doesNotMatch(r.text, /MISS|JUMP hips|\/Mauer/, r.text);
  }
  assert.ok(near.S.dur < far.S.dur - 0.8, `${near.S.dur} ${far.S.dur}`);
});

test('end: a recording that stops in mid-motion runs into the first pose of the idle', () => {
  const lib = glb(
      'figure h 1.75\nclip Hocke 1.4\ntorso.flex 0:0 1.4:35\nleg.lr.flex 0:0 1.4:50\nknee.lr.flex 0:0 1.4:70\nhips.y 0:0 1.4:-.14\narm.l.flex 0:0 1.4:80\n',
    ),
    src = end =>
      `figure h 1.75\nmotions from lib.glb Hocke\npart Kugel ball .1 at .6,.1,1 free mat red\nclip Ruhe 3 loop\nidle\nclip A\nmotion Hocke\n${end}\n`;
  const M = load(src('end Ruhe'), () => lib),
    SS = solveAll(M),
    A = SS.find(S => S.clip.name === 'A'),
    R = SS.find(S => S.clip.name === 'Ruhe'),
    local = (S, f, n) => S.frames.at(f).p[M.by[n].i].map((v, k) => v - S.frames.at(f).p[M.by.hips.i][k]);
  for (const n of ['head', 'hand.l', 'hand.r', 'foot.l'])
    local(A, -1, n).forEach((v, k) => assert.ok(Math.abs(v - local(R, 0, n)[k]) < 0.004, `${n} ${v}`));
  assert.ok(A.dur > 1.9 && A.dur < 3, `${A.dur}`);
  const { text } = check(M, A);
  assert.match(text, /runs into Ruhe from 1\.4s/);
  assert.doesNotMatch(text, /JUMP|SLIDE|FLOOR/, text);
  assert.throws(() => run(src('end Nix'), lib), /line 8: end: clip "Nix" not found/);
  assert.throws(() => run(src('end'), lib), /line 8: use: end stand/);
});

test('strike overhead at a knee-high target: body bends, the head of the club lands first', () => {
  for (const [h, z] of [
    [1.8, 0.8],
    [1.8, 1],
    [1.4, 0.8],
  ]) {
    const { text } = run(
      `figure h ${h}\npart Keule cyl .03,.6 at 0,.25,0 mat wood\nweapon Keule hand.r\npart Block box .4,.45,.4 at 0,.225,${z} mat steel\nclip A 2.4\nidle\nstrike overhead at Block.top bounce\n`,
    );
    assert.match(text, /hits Block at/, text);
    assert.doesNotMatch(text, /MISS|CLOSE|HIT/, text);
  }
});

test('strike at without a kind: takes the one that hits cleanest and names it', () => {
  const { text } = run(
    'figure h 1.8\npart Pfahl cyl .06,1.4 at 0,.7,1 mat wood\nclip A 2\nstrike at Pfahl\n',
  );
  assert.match(text, /chose `strike (thrust|slash|overhead)` at height/, text);
  assert.doesNotMatch(text, /MISS|CLOSE/, text);
});

test('3ds Max skeleton: the pelvis above the legs leads', () => {
  const b = glb('figure h 1.75\nclip Gruss 2\nidle\ntorso.flex 0:0 1:20 2:0\n'),
    len = b.readUInt32LE(12),
    g = JSON.parse(b.subarray(20, 20 + len)),
    names = {
      Hips: 'Spine',
      Spine: 'Spine1',
      Spine1: 'Spine2',
      Spine2: 'Spine3',
      Shoulder: 'Clavicle',
      Arm: 'UpperArm',
      ForeArm: 'Forearm',
      UpLeg: 'Thigh',
      Leg: 'Calf',
      ToeBase: 'Toe0',
    },
    hips = 0,
    boss = g.nodes.length,
    up = g.nodes.find(n => n.children?.includes(hips));
  g.nodes.push({ name: 'Bip01 Pelvis', translation: g.nodes[hips].translation, children: [hips] });
  delete g.nodes[hips].translation;
  if (up) up.children[up.children.indexOf(hips)] = boss;
  else g.scenes[0].nodes[g.scenes[0].nodes.indexOf(hips)] = boss;
  for (const n of g.nodes)
    n.name = n.name.replace(
      /^mixamorig:(Left|Right)?(.*)/,
      (_, c, k) => `Bip01 ${c ? c[0] + ' ' : ''}${names[k] ?? k}`,
    );
  delete g.animations;
  for (const s of g.skins ?? []) {
    s.joints.push(boss);
    delete s.inverseBindMatrices;
  }
  let json = Buffer.from(JSON.stringify(g));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const head = Buffer.from(b.subarray(0, 20)),
    rest = b.subarray(20 + len);
  head.writeUInt32LE(20 + json.length + rest.length, 8);
  head.writeUInt32LE(json.length, 12);
  const file = new Uint8Array(Buffer.concat([head, json, rest])),
    { map } = loadSkeleton(file);
  assert.equal(g.nodes[map.hips].name, 'Bip01 Pelvis');
  assert.equal(g.nodes[map['leg.l']].name, 'Bip01 L Thigh');
  // Die Figur steht damit
  const M = load('figure from max.glb\nclip A 2\nidle\n', () => file);
  assert.doesNotMatch(check(M, solveAll(M)[0]).text, /FLOOR|REACH|LIMIT/);
});

test('flipped joints of a recording are turned smoothly, fast ones stay', () => {
  const rot = L => L.map(a => [0, Math.sin((a * Math.PI) / 360), 0, Math.cos((a * Math.PI) / 360)]),
    times = Array.from({ length: 31 }, (_, i) => i / 30),
    turn = Q => Math.max(...Q.slice(1).map((q, i) => qang(Q[i], q)));
  const flip = rot(times.map((_, i) => (i < 15 ? 4 * i : 4 * i + 150))),
    fast = rot(times.map((_, i) => 160 / (1 + Math.exp((15 - i) / 0.9))));
  assert.ok(turn(flip) > 150);
  const calm = withoutFlips(times, flip);
  assert.ok(turn(calm) < 30, `${turn(calm)}`);
  assert.deepEqual(calm[0], flip[0]);
  assert.deepEqual(calm.at(-1), flip.at(-1));
  assert.ok(turn(rot([0, 38])) < 42 && turn(fast) > 30);
  assert.deepEqual(withoutFlips(times, rot(times.map((_, i) => 38 * i))), rot(times.map((_, i) => 38 * i)));
});

test('arms that step aside do not jump, not even when raised to the side', () => {
  // Der Arm geht seitlich über 90 Grad, dort springen Winkel um halbe Umdrehungen
  const lib = glb(`figure h 1.8
clip Griff 2
idle
arm.r.abd 0:9 .6:88 1:92 1.4:85 2:9
arm.r.flex 0:0 .6:60 1:75 1.4:60 2:0
elbow.r.flex 0:10 .6:130 1.4:135 2:10
`);
  const { M, S, text } = run(
    'figure h 1.2\nmotions from lib.glb Griff\nclip A\nmotion Griff\n'.replaceAll('\\\n', '\n'),
    lib,
  );
  assert.doesNotMatch(text, /JUMP/, text);
  const { arm, up } = { arm: M.by['arm.r'].i, up: M.by['clav.r'].i },
    local = f => qmul(qinv(f.W[up]), f.W[arm]);
  const most = Math.max(...S.frames.slice(1).map((f, k) => qang(local(S.frames[k]), local(f))));
  assert.ok(most < 14, `${most}`);
});

test('strike on a finished motion looks at the target', () => {
  const lib = glb(
      'figure h 1.75\nclip Hieb 2.4\nidle\narm.r.flex 0:0 .8:120 1.1:150 1.35:60 1.6:40 2.4:0\nelbow.r.flex 0:10 .8:70 1.1:80 1.35:12 1.6:20 2.4:10\nhead.turn 0:0 .8:50 1.6:50 2.4:0\n',
    ),
    { M, S } = run(
      'figure h 1.75\nmotions from lib.glb Hieb\npart Keule cone .02,.05,.6 mat wood\nweapon Keule hand.r\npart Fass cyl .12,.8 at -.1,.4,1.15 mat red\nclip A\nmotion Hieb\nstrike at Fass.top\n',
      lib,
    ),
    f = S.frames[Math.round((S.strike.t / S.dur) * (S.frames.length - 1))],
    h = M.by.head.i,
    z = qrot(f.W[h], [0, 0, 1]),
    d = [-0.1 - f.p[h][0], 1.15 - f.p[h][2]],
    off = Math.abs(Math.atan2(z[0], z[2]) - Math.atan2(...d)) * (180 / Math.PI);
  assert.ok(off < 20, `${off}`);
});

test('the body of a character file is measured on its skin', () => {
  const M = load('figure from c.glb\nclip A 1\nidle\n', () => glb('figure h 1.8\nclip B 1\nidle\n')),
    { spine1, head } = M.by,
    hand = M.by['hand.l'];
  assert.ok(spine1.shell([0, 0.03, 0]) < -0.05, 'inside the chest');
  assert.ok(spine1.shell([0.6, 0.03, 0]) > 0.3, 'beside the body');
  assert.ok(head.shell([0, 0.1, 0]) < -0.04);
  assert.ok(hand.hide.length >= 8, 'the hand counts with points of its skin');
});

test('arms that would go deep into a thick body step aside, but keep their pose', () => {
  // Hand quer durch den Bauch: Der Arm weicht nur bis zur Obergrenze aus, der Rest wird gemeldet
  const src =
      'figure h 1.8\nclip B 2\nidle\narm.lr.abd 0:9 .6:-25 1.4:-25 2:9\narm.lr.flex 0:0 .6:18 1.4:18 2:0\nelbow.lr.flex 0:10 .6:112 1.4:112 2:10\narm.lr.twist 0:0 .6:50 1.4:50 2:0\n',
    lines = 'figure from c.glb\nmotions from b.glb B\nclip A auto\nmotion B\n',
    file = glb(src),
    body = glb('figure h 1.2\nclip C 1\nidle\n'),
    read = p => (/c.glb/.test(p) ? body : file),
    M = load(lines, read),
    S = solveAll(M).find(s => s.clip.name === 'A'),
    { text } = check(M, S),
    plain = load(lines, read);
  // plain: die Aufnahme, wie sie ist
  plain.clips.forEach(c => (c.plain = true));
  const raw = solveAll(plain).find(s => s.clip.name === 'A'),
    e = M.by['arm.l'].i,
    far = Math.max(...S.frames.map((f, k) => qang(f.W[e], raw.frames[k].W[e])));
  assert.ok(far > 5, `the arm steps aside, ${far}°`);
  assert.ok(far < 45, `upper arm ${far}° away`);
  for (const m of S.clip.moved ?? [])
    assert.match(text, new RegExp(`${m.n.replace('.', '\\.')} turned \\d+° away`));
});

test('a foot that only turns on the way into the stand is lifted for it', () => {
  // Beide Füße stehen am Schluss um 25° nach außen gedreht
  const file = glb('figure h 1.8\nclip B 1.5\nleg.lr.twist 0:25\n'),
    { S, text } = run(
      'figure h 1.8\nmotions from b.glb B\nclip A auto\nmotion B\nend stand 1.2\nexpect feet planted\n',
      file,
    );
  assert.ok(S.ended.at < S.dur);
  assert.match(text, /OK feet planted/, text);
});

test('walking past a wide belly keeps one calm arm pose, and the rest is no error of the text', () => {
  const file = glb('figure h 1.8\npart Belly ball .34 at 0,1,0 < hips\nclip B 1\nidle\n'),
    arms = src => {
      const { S, text } = run(`figure from b.glb\nclip A 1.2 loop\n${src}`, file);
      const at = [0, 0.3, 0.6, 0.9].map(t => {
        const o = {};
        S.clip.arms(t, (n, ch, v) => (o[n.name + '.' + ch] = v[0]));
        return o;
      });
      return { at, text };
    },
    { at, text } = arms('gait walk\n');
  assert.ok(at[0]['arm.l.abd'] >= 5, JSON.stringify(at[0]));
  for (const o of at) assert.deepEqual(o, at[0]);
  assert.ok(Math.abs(at[0]['arm.l.abd'] - (at[0]['arm.r.abd'] ?? 0)) <= 10, 'both arms alike');
  assert.doesNotMatch(text, /HIT \S*(arm|elbow|hand)/);
});

test('strike fist.l names the hand, a chain takes the time it needs and tells the hit', () => {
  const punch = 'arm.lr.flex 0:10 .5:-20 .8:85 1.4:10\nelbow.lr.flex 0:60 .5:110 .8:15 1.4:60\n',
    file = glb(`figure h 1.8\nclip B 1.6\nidle\n${punch}`),
    src = `figure h 1.8
motions from b.glb B
part Bag cyl .15,.9 at .1,1.3,.62
clip Rest 2 loop
idle
clip A auto
motion B
strike fist.l at Bag
clip Scene auto
chain Rest .4 A Rest .5
`,
    M = load(src, () => file),
    all = solveAll(M),
    hit = all.find(s => s.clip.name === 'A'),
    scene = all.find(s => s.clip.name === 'Scene');
  assert.match(check(M, hit).text, /hits Bag at [\d.]+s with fist/);
  assert.equal(M.clips.find(c => c.name === 'A').blow.opt.hand, 'l');
  assert.ok(scene.dur > 1.6 && scene.dur < 5, `${scene.dur}s`);
  assert.match(check(M, scene).text, /hits Bag at [\d.]+s|A strikes at/);
});

test('a recorded walk goes to a target like a gait of our own, and its feet stay on the floor', () => {
  const lib = glb('figure h 1.8\nclip Gang 1.1 loop\ngait walk 1.2\nclip Ruhe 3 loop\nidle\n'),
    src = line =>
      `figure h 1.6\nmotions from lib.glb Gang Ruhe\npart Tisch box .6,.8,.6 at 3,.4,1\nclip A auto\nchain Ruhe 1 Gang ${line} Ruhe 1\n`,
    end = r => r.S.frames.at(-1).p[r.M.by.hips.i],
    far = run(src('to 2,2.5'), lib);
  assert.doesNotMatch(far.text, /ISSUE/, far.text);
  assert.ok(Math.hypot(end(far)[0] - 2, end(far)[2] - 2.5) < 0.08, `${end(far)}`);
  // Vor einem Teil bleibt die Figur davor stehen und schaut es an
  const near = run(src('to Tisch'), lib),
    ahead = qrot(near.S.frames.at(-1).W[near.M.by.hips.i], [0, 0, 1]);
  assert.ok(end(near)[0] < 2.6 && end(near)[0] > 1.8, `${end(near)}`);
  assert.ok(ahead[0] > 0.7, `${ahead}`);
  assert.throws(() => run(src('to 2,2.5').replace('Gang to', 'Ruhe to'), lib), /walks or runs forward/);
});

test('steer keeps standing feet with the floor, at any pace and in a curve', () => {
  const M = load('figure h 1.75\nmotions from lib.glb Gang\n', () =>
      glb('figure h 1.75\nclip Gang 1.1 loop\ngait walk 1.2\n'),
    ),
    S = asGait(M, solveAll(M)[0]),
    toe = M.by['toe.l'].i,
    slip = (Z, w) => {
      const W = (w * Math.PI) / 180;
      let most = 0;
      for (let i = 1; i < Z.frames.length; i++) {
        const [a0, b0] = [S.frames[i - 1].p[toe], S.frames[i].p[toe]],
          dt = Z.times[i] - Z.times[i - 1],
          [a, b] = [Z.frames[i - 1].p[toe], Z.frames[i].p[toe]];
        // nur solange der Fuß in der Vorlage fest mit dem Boden geht
        if (Math.abs((b0[2] - a0[2]) / (S.times[i] - S.times[i - 1]) + S.move) > 0.03) continue;
        most = Math.max(
          most,
          Math.hypot(
            (b[0] - a[0]) / dt + (W * (a[2] + b[2])) / 2,
            (b[2] - a[2]) / dt + Z.move - (W * (a[0] + b[0])) / 2,
          ),
        );
      }
      return most;
    };
  for (const [f, w] of [
    [1, 0],
    [0.6, 0],
    [0.8, 50],
    [1.1, -40],
  ]) {
    const Z = steer(M, S, f, w);
    assert.ok(Math.abs(Z.move - f * S.move) < 1e-6);
    assert.ok(slip(Z, w) < 0.06, `${f} ${w}: ${slip(Z, w)}`);
  }
});
