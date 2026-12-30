import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, solveAll, writeGLB } from '../src/index.js';
import { check } from '../src/check.js';
import { checkBare, listClips, poseSheet } from '../src/bare.js';
import { fixClips, fixReport } from '../src/fix.js';
import { readGLB } from '../src/gltf.js';
import { wristLine } from '../src/lively.js';
import { poseValues } from '../src/poses.js';
import { dist, qaxis, qmul, qinv, qang } from '../src/math.js';

const HEAD = 'figure h 1.75\n',
  play = (src, read) => {
    const M = load(src.startsWith('figure') ? src : HEAD + src, read);
    return { M, SS: solveAll(M) };
  },
  one = (src, read) => {
    const { M, SS } = play(src, read);
    const S = SS.find(S => S.name === 'B') ?? SS.at(-1);
    return { M, S, r: check(M, S) };
  },
  glb = src => {
    const { M, SS } = play(src);
    return Buffer.from(writeGLB(M, SS));
  },
  at = (S, t) => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))],
  range = (M, S, k, i, a, b) => {
    const L = S.frames.filter((_, j) => S.times[j] >= a && S.times[j] <= b).map(f => poseValues(M, f)[k][i]);
    return Math.max(...L) - Math.min(...L);
  };

test('poses in words: the example is clean, sneaks, strikes fast and ends where it says', () => {
  const { M, SS } = play(readFileSync(new URL('../examples/poses.rig', import.meta.url), 'utf8'));
  for (const S of SS) assert.deepEqual(check(M, S).problems, [], S.name);
  const [S] = SS,
    rest = poseValues(M, S.frames[0]).hips,
    end = poseValues(M, S.frames.at(-1)).hips;
  assert.ok(Math.abs(end[2] - rest[2] - 110) < 3, `ends at ${end[2]}`);
  assert.ok(poseValues(M, at(S, 1.5)).hips[1] < rest[1] - 12, 'crouches');
  // Zwei gleiche Haltungen hintereinander: Der Körper arbeitet im Takt der Schritte mit
  assert.ok(range(M, S, 'chest', 0, 0.7, 1.7) > 8);
  assert.ok(range(M, S, 'hand.l', 2, 0.7, 1.7) > 10);
});

test('fill 0 leaves only what the table says', () => {
  const src = fill =>
      `clip A auto\nposes fill ${fill}\n0 stand\n.5 crouch\n2.5 crouch at=0,120\n3 stand at=0,120\n`,
    a = one(src(0)),
    b = one(src(1));
  assert.ok(range(a.M, a.S, 'chest', 0, 0.8, 2.2) < 1);
  assert.ok(range(b.M, b.S, 'chest', 0, 0.8, 2.2) > 8);
});

test('own values win over words, += adds to them', () => {
  const row = more => {
      const { M, S } = one(`clip A auto\nposes\n0 stand\n.8 windup ${more}\n1.6 stand\n`);
      return poseValues(M, at(S, 0.8));
    },
    plain = row(''),
    more = row('hand.r+=0,8,0 chest+=-10'),
    own = row('hand.r=-20,-10,35');
  assert.ok(Math.abs(more['hand.r'][1] - plain['hand.r'][1] - 8) < 2.5);
  assert.ok(Math.abs(more.chest[0] - plain.chest[0] + 10) < 2);
  assert.ok(dist(own['hand.r'], [-20, -10, 35]) < 3, own['hand.r'].join());
});

test('steps come by themselves: turning in two halves, sideways, backwards, without tangled legs', () => {
  for (const rows of [
    '0 stand\n.6 lookleft\n1.2 stand face=45\n1.8 stand face=90\n2.6 stand at=80,0\n3.2 stand',
    '0 stand\n1.2 crouch at=70,0\n2.4 crouch at=0,0\n3 stand',
    '0 stand\n1 guard\n2.2 guard at=0,-80\n3 stand face=-120\n4.5 stand at=100,-80',
  ]) {
    const { M, S, r } = one(`clip A auto\nposes\n${rows}\nexpect foot.lr planted\n`);
    assert.deepEqual(r.problems, [], r.text);
    assert.ok(S.steps.length >= 4);
    const f = S.frames.at(-1),
      mid = ['foot.l', 'foot.r'].map(k => f.p[M.by[k].i]),
      hips = f.p[M.by.hips.i];
    assert.ok(
      Math.hypot((mid[0][0] + mid[1][0]) / 2 - hips[0], (mid[0][2] + mid[1][2]) / 2 - hips[2]) < 0.12,
    );
  }
});

test('stab drives the point of a weapon to the place and holds it there', () => {
  const { M, S, r } = one(
    'part Dolch cyl .014,.11 at 1,1,0\npart Klinge box .035,.2,.008 < Dolch at 1,1.155,0\nweapon Dolch hand.r\nclip A auto\nposes\n0 stand\n.6 windup\n.9 thrust at=0,20\n1.3 hold\n2 stand at=0,20\nstab Dolch.tip .9-1.3:-.05,1.1,1.05\n',
  );
  assert.ok(!r.problems.some(p => /REACH|JUMP|LIMIT/.test(p)), r.text);
  for (const t of [0.92, 1.1, 1.28])
    assert.ok(dist(at(S, t).p[M.by['Dolch.tip'].i], [-0.05, 1.1, 1.05]) < 0.015, `at ${t}`);
});

const punch = glb(
  'figure h 1.75\nclip Hieb 1.6\nidle\narm.r.flex 0:0 .5:90 1:90 1.6:0\nelbow.r.flex 0:20 .5:90 .7:10 1.6:20\n',
);
test('over a finished motion the rows change only their own time', () => {
  const src = more => `figure h 1.75\nmotions from a.glb Hieb\nclip B auto fps 60\nmotion Hieb\n${more}`,
    a = one(src(''), () => new Uint8Array(punch)),
    b = one(src('poses\n.4 same\n.8 crouch:.6 hand.l+=0,10,0\n1.2 same\n'), () => new Uint8Array(punch)),
    gap = (t, k) => dist(at(a.S, t).p[a.M.by[k].i], at(b.S, t).p[b.M.by[k].i]);
  assert.deepEqual(b.r.problems, [], b.r.text);
  for (const k of ['hips', 'hand.r', 'head', 'foot.l']) {
    assert.ok(gap(0.2, k) < 0.004, `${k} before`);
    assert.ok(gap(1.5, k) < 0.004, `${k} after`);
  }
  assert.ok(gap(0.8, 'hips') > 0.06);
  assert.ok(gap(0.8, 'foot.l') < 0.004, 'feet stay');
  assert.throws(() => one(src('poses\n.8 crouch at=0,20\n'), () => new Uint8Array(punch)), /over a motion/);
});

test('a pose of a finished motion stands in an own table', () => {
  const { M, S } = one(
    'figure h 1.75\nmotions from a.glb Hieb\nclip B auto\nposes\n0 stand\n.6 Hieb@.7\n1.2 stand\n',
    () => new Uint8Array(punch),
  );
  const up = t => poseValues(M, at(S, t))['hand.r'][2];
  assert.ok(up(0.6) > up(0) + 25, `${up(0)} ${up(0.6)}`);
});

test('the sheet of a figure starts a file that works', () => {
  const L = poseSheet(punch, [], 'a.glb'),
    head = L.at(-1).split('\n').slice(1).join('\n');
  assert.match(L[0], /^1\d\dcm tall/);
  assert.match(L.join('\n'), /clips: Hieb 1\.6s/);
  const { r } = one(`${head}\n1 crouch\n`, () => new Uint8Array(punch));
  assert.deepEqual(r.problems, []);
});

test('fix repairs feet, floor and arms by itself and keeps first and last frame', () => {
  const file = glb(
      `figure h 1.75\nclip Rutscht 2\nhips.z 0:0 2:.25\nclip Arm 2\narm.l.abd 0:0 .8:-14 1.4:-14 2:0\narm.l.twist 0:0 .8:40 1.4:40 2:0\nelbow.l.flex 0:10 .8:80 1.4:80 2:10\nclip Zehe 2\nfoot.r.flex 0:0 1:-20 2:0\n`,
    ),
    R = fixClips(file),
    left = checkBare(Buffer.from(R.glb)).results;
  for (const d of R.done) assert.ok(d.before.problems.length > 0, d.clip.name);
  for (const r of left) assert.deepEqual(r.problems, [], r.text);
  assert.match(fixReport(R).join('\n'), /gone: SLIDE[\s\S]*arms moved out of the body[\s\S]*toes and soles/);
  const [M, d] = [R.M, R.done[1]];
  assert.ok(dist(d.S.frames[0].p[M.by['hand.l'].i], at(solveAll(M)[1], 0).p[M.by['hand.l'].i]) < 0.03);
});

test('fix keeps tracks that do not belong to the skeleton', () => {
  const file = glb('figure h 1.75\npart Ball ball .1 at 1,.1,0 free\nclip A 1\nidle\nBall.x 0:0 1:.3\n'),
    count = b => {
      const { g } = readGLB(new Uint8Array(b)),
        i = g.nodes.findIndex(n => n.name === 'Ball');
      return g.animations[0].channels.filter(c => c.target.node === i).length;
    };
  assert.ok(count(file) > 0);
  assert.equal(count(Buffer.from(fixClips(file).glb)), count(file));
});

test('a wrenched wrist is a hint, clips are found in German and English', () => {
  const line = v => {
    const { M, S } = one('clip A 1\nidle\n'),
      { i } = M.by['hand.r'];
    S.frames.forEach(f => (f.W[i] = qmul(f.W[M.by['elbow.r'].i], qaxis([0, 1, 0], v))));
    return wristLine(M, S);
  };
  assert.match(line(70), /TIP WRIST hand\.r is (?:bent|twisted) [67]\d°/);
  assert.equal(line(20), null);
  assert.deepEqual(listClips(punch, ['strike']), ['Hieb 1.6s']);
  assert.deepEqual(listClips(punch, ['walk']), []);
});

test('bending down to the floor: back and pelvis share the bend, and the head does not crane back', () => {
  // Vorher bog sich der Rücken allein 110° zwischen Becken und Brust, das Becken kippte nur 16°, und der Kopf blieb in der Welt
  // stehen: 138° gegen die Brust in den Nacken gelegt
  const { M, S, r } = one(
      'clip B auto\nposes\n0 stand\n.8 low reach hand.r=floor:20,45\n1.3 hold\n2.1 carry\n2.9 stand\n',
    ),
    { by } = M,
    F0 = S.frames[0],
    F = S.frames[Math.round(1.1 / (S.times[1] - S.times[0]))],
    // Wie weit b gegen a geknickt ist, verglichen mit dem Stehen
    bent = (a, b) => qang(qmul(qinv(F0.W[a.i]), F0.W[b.i]), qmul(qinv(F.W[a.i]), F.W[b.i])),
    [back, head, pelvis] = [
      bent(by.hips, by.spine2),
      bent(by.spine2, by.head),
      qang(F0.W[by.hips.i], F.W[by.hips.i]),
    ];
  assert.ok(back > 60 && back < 80, `Rücken ${back}`);
  assert.ok(pelvis > 35 && pelvis < 65, `Becken ${pelvis}`);
  assert.ok(head < 91, `Kopf ${head}`);
  assert.ok(F.p[by['hand.r'].i][1] < 0.08, `Hand ${F.p[by['hand.r'].i]}`);
  assert.doesNotMatch(r.text, /BEND|REACH/, r.text);
});

// Um wie viel sich der Weg eines Gelenks von einem Bild zum nächsten ändert, in Metern: die größte Stelle
const jolt = (S, i) => {
  const P = S.frames.map(f => f.p[i]);
  let most = 0;
  for (let k = 1; k + 1 < P.length; k++)
    most = Math.max(
      most,
      dist(
        P[k + 1].map((x, c) => x + P[k - 1][c] - P[k][c]),
        P[k],
      ),
    );
  return most;
};

test('leaning on a hand: the pelvis tips forward with the back from the first degree, also on one knee', () => {
  // Der Rücken bog sich allein, bis er nicht weiter kam, und erst dann neigte sich das Becken, im Knien gar nicht: Wer dort eine Hand
  // auf den Boden legte, saß mit senkrechtem Becken (10°) und eingerolltem Rücken (93°, BEND) da. Am Tisch 80° Rücken bei 12° Becken
  const lean = (src, t) => {
    const { M, S, r } = one(src),
      { by } = M,
      F0 = S.frames[0],
      F = S.frames[Math.round(t / (S.times[1] - S.times[0]))];
    return {
      S,
      r,
      i: by.spine2.i,
      back: qang(
        qmul(qinv(F0.W[by.hips.i]), F0.W[by.spine2.i]),
        qmul(qinv(F.W[by.hips.i]), F.W[by.spine2.i]),
      ),
      pelvis: qang(F0.W[by.hips.i], F.W[by.hips.i]),
    };
  };
  const knee = lean(
    'figure h 1.72\nclip B auto\nposes style weary\n0 stand\n1.5 crouch:.3\n3.2 at=0,60 crouch:.4\n4.5 crouch:.7 bow:1.2 chest+=0,10 at=0,90\n' +
      '5.3 crouch:.8 bow:1.2 chest+=0,4 at=0,90\n' +
      '6.4 kneel.r hand.r=floor:-28,106 elbow.r=-0.6,-.8,-.3 hips+=0,0,0,0,8 chest+=0,22 hand.l=11,-24,10 at=0,90\n7.3 hold\n8.8 hold\n',
    7.3,
  );
  assert.ok(knee.pelvis > 20 && knee.pelvis < 34, `Becken ${knee.pelvis}`);
  assert.ok(knee.back < 82, `Rücken ${knee.back}`);
  assert.match(knee.r.text, /^OK/, knee.r.text);
  const table = lean(
    'part Table box 1.2,.7,.6 at 0,.35,.75\nclip B auto\nposes\n0 stand\n1 bow:.6 hand.r=Table.top hand.l=Table.top\n2 hold\n3 stand\n',
    1.5,
  );
  assert.ok(table.pelvis > 25, `Becken ${table.pelvis}`);
  assert.ok(table.back < 55, `Rücken ${table.back}`);
  assert.match(table.r.text, /^OK/, table.r.text);
  // Die Hand auf der Seite des vorderen Beins: Dort läge die Brust auf dem Oberschenkel, das Becken bleibt zurück
  const front = lean(
    'figure h 1.72\nclip B auto\nposes\n0 stand\n1 crouch:.4 chest=0,10\n2.4 kneel.r support.l head=0,20\n3.6 hold\n4.6 kneel.r head=0,-5\n5.4 hold\n',
    3,
  );
  assert.match(front.r.text, /^OK/, front.r.text);
  // Erst die eine Hand, dann die andere: Der Rumpf wechselt ohne Sprung
  const both = lean(
    'clip B auto\nposes\n0 stand\n1.4 kneel.l support.l\n2.4 hold\n3.4 kneel.l support.r\n4.2 hold\n5.4 stand\n',
    2,
  );
  assert.ok(jolt(both.S, both.i) < 0.004, `${jolt(both.S, both.i)}`);
});

test('a foot starts its step softly and keeps its speed when the roll passes from ball to heel', () => {
  // Der Punkt, um den der Fuß rollt, sprang vom Ballen zur Ferse, sobald sich die Neigung umkehrte: Das Fußgelenk verlor in einem
  // Bild zwei Drittel seines Tempos nach unten. Und im ersten Bild eines Schritts stand der Fuß schon auf einem Zehntel seiner Höhe
  const { M, S, r } = one(
    'clip B auto\nposes style weary\n0 stand\n1 hold\n2.2 stand at=0,60\n3.2 crouch:.6 bow:.8 at=0,90\n4.4 hold\n',
  );
  for (const c of 'lr')
    assert.ok(jolt(S, M.by['foot.' + c].i) < 0.0105, `foot.${c} ${jolt(S, M.by['foot.' + c].i)}`);
  assert.match(r.text, /^OK/, r.text);
  assert.ok(+/sole slide avg ([\d.]+)cm/.exec(r.text)[1] < 1, r.text);
});
