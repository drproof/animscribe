import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { add, dist, qinv, qmul, qrot, sub } from '../src/math.js';

const run = (src, read) => {
  const M = load(src, read),
    L = solveAll(M);
  return { M, S: L.at(-1), text: check(M, L.at(-1)).text };
};
const at = (S, t) => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))];
const TABLE = 'part Tisch box .9,.05,.5 at 0,.8,.62 mat wood\n',
  CUP = 'part Tasse cyl .035,.11 at -.12,.88,.5 free mat red\n';
// Abstand der Fingerspitzen zur Oberfläche einer Kugel
const tips = (M, S, t, ball, r) =>
  ['thumb', 'index', 'middle', 'ring'].map(f => {
    const n = M.by[f + '3.r'],
      up = M.by[f + '2.r'],
      F = at(S, t),
      end = add(
        F.p[n.i],
        qrot(F.W[n.i], sub(n.rest, up.rest)).map(v => v * 0.8),
      );
    return dist(end, F.p[M.by[ball].i]) - r;
  });

test('grab: one line reaches, closes the fingers, carries and puts down exactly', () => {
  const { M, S, text } = run(
    `figure h 1.8\n${TABLE}${CUP}clip A 4\nidle\ngrab hand.r Tasse 1-3 to .18,.88,.5\n`,
  );
  assert.doesNotMatch(text, /HIT|REACH|LIMIT|JUMP|GRIP|FLOATS|LOOSE/);
  assert.match(text, /hand\.r closes around Tasse at 1, lets go at 3/);
  const p = t => at(S, t).p[M.by.Tasse.i];
  assert.ok(dist(p(0.9), [-0.12, 0.88, 0.5]) < 1e-6);
  assert.ok(dist(p(4), [0.18, 0.88, 0.5]) < 0.003, `${p(4)}`);
  assert.ok(p(2)[1] > 0.93, 'is lifted over the table');
  // Die Tasse bleibt aufrecht
  assert.ok(qrot(at(S, 2).W[M.by.Tasse.i], [0, 1, 0])[1] > 0.999);
});

test('grab: fingers open on the way, touch the ball and open again', () => {
  const { M, S, text } = run(
    'figure h 1.8\npart Ball ball .05 at .02,.05,.64 free mat red\nclip A 3\npickup\ngrab hand.r Ball 1.6-3\n',
  );
  assert.doesNotMatch(text, /GRIP|LOOSE|FLOATS|REACH/);
  for (const d of tips(M, S, 2.2, 'Ball', 0.05)) assert.ok(Math.abs(d) < 0.03, `${d}`);
  const bend = t => {
    const n = M.by['middle2.r'],
      F = at(S, t);
    return Math.acos(Math.min(1, Math.abs(qmul(qinv(F.W[n.parent]), F.W[n.i])[3])));
  };
  assert.ok(bend(2.2) > bend(1.35) + 0.1);
});

test('grab: a fixed rail is held, the hand stays on it while the body moves', () => {
  const { M, S, text } = run(
    'figure h 1.8\nbar Gel .03 from -.55,1,.35 to .55,1,.35 mat steel\nclip A 4\nidle sway 2\ngrab hand.l Gel 0-4\ngrab hand.r Gel 1-3\n',
  );
  assert.doesNotMatch(text, /HIT|REACH|GRIP|JUMP/);
  const h = M.by['hand.l'].i;
  for (const t of [1, 2, 3, 4]) assert.ok(dist(at(S, t).p[h], at(S, 0).p[h]) < 0.002);
});

test('hold with a foreign character closes its own fingers, GRIP says when the hand is elsewhere', () => {
  const src = load('figure h 1.7 names unreal fingers 1\nclip A 1\nidle\n'),
    glb = Buffer.from(writeGLB(src, solveAll(src))),
    names = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).nodes.map(n => n.name);
  assert.ok(names.includes('index_01_l') && names.includes('thumb_03_r'));
  const far = run(
    'figure from c.glb\npart Ball ball .04 at .5,1,.5 free mat red\nclip B 2\nidle\nhold Ball hand.r .5-1.5\n',
    () => glb,
  );
  assert.match(
    far.text,
    /GRIP Ball is \d.* away from the palm of hand\.r at 0\.5: `grab hand\.r Ball 0\.5-1\.5`/,
  );
  const near = run(
    'figure from c.glb\npart Ball ball .04 at -.2,.9,.35 free mat red\nclip B 2\nidle\ngrab hand.r Ball .6-2\n',
    () => glb,
  );
  assert.doesNotMatch(near.text, /GRIP|REACH/);
  assert.match(near.text, /closes around Ball/);
});

// Fertige Bewegung aus Zeilen, wie sie aus einer Datei käme
const motionOf = (lines, sec = 3) => {
  const src = load(`figure h 1.8 fingers 1\nclip Vor ${sec}\n${lines}`);
  return Buffer.from(writeGLB(src, solveAll(src)));
};
const SQUAT =
  'hips.y 0:0 1:-.42 1.8:-.42 3:0\nhips.z 0:0 1:-.12 1.8:-.12 3:0\nhips.flex 0:0 1:45 1.8:45 3:0\nspine.flex 0:0 1:30 1.8:30 3:0\nspine1.flex 0:0 1:25 1.8:25 3:0\nplant foot.lr\n';

test('grab out of a deep squat neither twists the arm nor breaks the wrist', () => {
  const glb = motionOf(SQUAT);
  for (const where of ['-.1,.06,.65', '-.2,.06,.7', '-.45,.06,.6', '.25,.06,.6']) {
    const { text } = run(
      `figure from c.glb\npart Ball ball .06 at ${where} free\nclip B auto\nmotion Vor\ngrab hand.r Ball 1.2-2.8\n`,
      () => glb,
    );
    assert.doesNotMatch(text, /LIMIT (arm|elbow|hand)|JUMP|REACH/, where);
  }
});

test('the thumb goes round a handle, opposite the fingers', () => {
  for (const r of [0.02, 0.035]) {
    const { M, S, text } = run(
      `figure h 1.8\npart Griff cyl ${r},.4 at -.35,1.1,.4\nclip A 2\nidle\ngrab hand.r Griff 0-2\n`,
    );
    assert.doesNotMatch(text, /GRIP/); // die Hand ist zu Beginn weit weg, wird aber die ganze Zeit geführt
    const f = at(S, 1),
      o = f.p[M.by.Griff.i],
      tip = name => {
        const n = M.by[name + '3.r'],
          end = add(
            f.p[n.i],
            qrot(f.W[n.i], sub(n.rest, M.by[name + '2.r'].rest)).map(v => v * 0.8),
          );
        return [end[0] - o[0], end[2] - o[2]];
      },
      [a, b] = [tip('thumb'), tip('middle')];
    for (const v of [a, b]) assert.ok(Math.abs(Math.hypot(...v) - r) < 0.018, `${r}: ${v}`);
    const palm = [f.p[M.by['hand.r'].i][0] - o[0], f.p[M.by['hand.r'].i][2] - o[2]],
      side = v => Math.sign(palm[0] * v[1] - palm[1] * v[0]);
    assert.ok(side(a) !== side(b) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.6 * r + 0.02, `${r}`);
  }
});

test('moving the hips of a finished motion keeps the squat, plant keeps the feet', () => {
  const glb = motionOf(SQUAT),
    pose = lines => {
      const { M, S } = run(`figure from c.glb\nclip B auto\nmotion Vor\n${lines}`, () => glb),
        f = at(S, 1.4);
      return { hips: f.p[M.by.hips.i], foot: f.p[M.by['foot.l'].i], turn: f.W[M.by.hips.i] };
    },
    raw = pose(''),
    up = pose('+hips.y 0:0 1.2:.03 1.6:.03 3:0\n'),
    held = pose('+hips.y 0:0 1.2:.03 1.6:.03 3:0\nplant foot.lr\n');
  for (const p of [up, held]) {
    assert.ok(Math.abs(p.hips[1] - raw.hips[1] - 0.03) < 0.002, `${p.hips}`);
    assert.ok(Math.abs(qmul(qinv(raw.turn), p.turn)[3]) > 0.9999);
  }
  assert.ok(dist(held.foot, raw.foot) < 0.003);
  assert.ok(dist(up.foot, raw.foot) > 0.02);
});

test('FLOOR names fingers that hang below the floor', () => {
  const low =
    'figure h 1.8 fingers 1\nclip A 2\n' + SQUAT.replace('3:0', '2:0') + 'ik hand.r .9-1.6:-.2,.05,.45\n';
  const { text } = run(low.replace(/ 1\.8:/g, ' 1.6:').replace(/ 3:0/g, ' 2:0'));
  assert.match(text, /FLOOR fingers\.r .*sink .*raise hand\.r/);
});

test('fingers appear only when a line needs them', () => {
  const plain = load('figure h 1.8\nclip A 1\nidle\n');
  assert.ok(!plain.by['index1.l']);
  assert.ok(load('figure h 1.8 fingers 1\nclip A 1\nidle\n').by['index1.l']);
  assert.throws(
    () => load('figure h 1.8\npart P box .1,.1,.1 at 0,1,.4\nclip A 2\nidle\ngrab hand.r P 0-1 to 0,1,1\n'),
    /line 5: grab \.\.\. to: P is not free/,
  );
});

test('a short handle is held in the middle, fingers stay out of the floor', () => {
  const { M, S } = run(
    'figure h 1.8\npart Griff cyl .02,.26 at -.3,1.1,.4\nclip A 2\nidle\ngrab hand.r Griff .8-2\n',
  );
  const f = at(S, 1.5),
    n = M.by['middle1.r'].i;
  assert.ok(Math.abs(f.p[n][1] - 1.1) < 0.05, `${f.p[n]}`);
  for (const [t, z] of [
    [1.3, 0.62],
    [1.6, 0.55],
  ]) {
    const { text } = run(
      `figure h 1.8\npart Ball ball .04 at .02,.04,${z} free mat red\nclip A 3\npickup\ngrab hand.r Ball ${t}-3\n`,
    );
    assert.doesNotMatch(text, /FLOOR|JUMP/, `${t}`);
  }
});

test('lowering the hips of a borrowed motion is not lifted back up', () => {
  const glb = motionOf(SQUAT),
    hips = line => {
      const M = load(
          `figure h 1.7\nmotions from c.glb Vor\nclip B auto\nmotion Vor\n${line}plant foot.lr\n`,
          () => glb,
        ),
        S = solveAll(M).find(s => s.name === 'B');
      return at(S, 1.4).p[M.by.hips.i][1];
    };
  assert.ok(Math.abs(hips('') - hips('+hips.y 0:0 1.2:-.04 1.6:-.04 3:0\n') - 0.04) < 0.002);
});

test('grab on a finished motion starts softly, also between two frames', () => {
  // Hand steht vorher verdreht, der Griff beginnt nicht genau auf einem Bild
  const glb = motionOf(SQUAT + 'hand.r.twist 0:-30 3:-30\n'),
    M = load(
      'figure h 1.8\nmotions from c.glb Vor\npart Ball ball .05 at -.05,.05,.5 free mat red\nclip B auto\nmotion Vor\ngrab hand.r Ball 1.45-2.8\n',
      () => glb,
    ),
    S = solveAll(M).find(s => s.name === 'B'),
    n = M.by['hand.r'],
    turn = S.frames.map(f => qmul(qinv(f.W[n.parent]), f.W[n.i]));
  let most = 0;
  for (let k = 1; S.times[k] < 1.5; k++)
    most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(qmul(qinv(turn[k - 1]), turn[k])[3]))));
  assert.ok((most * 180) / Math.PI < 15, `${(most * 180) / Math.PI}`);
  assert.doesNotMatch(check(M, S).text, /JUMP/);
});

test('a cup stays upright while the figure walks, unless level 0', () => {
  const tilt = more => {
    const M = load(
        `figure h 1.75\npart Tisch box .9,.05,.5 at 0,.8,.55\npart Glas cyl .035,.14 at -.15,.895,.45 free\nclip Walk 1.1 loop\ngait walk\nclip Stand 3 loop\nidle\nclip Weg 12\nchain Stand 2 Walk to 2,2 Stand 2\ngrab hand.r Glas 1.2-12 ${more}\n`,
      ),
      S = solveAll(M).find(s => s.name === 'Weg'),
      i = M.by.Glas.i;
    return Math.max(
      ...S.frames.map(f => (Math.acos(Math.min(1, qrot(f.W[i], [0, 1, 0])[1])) * 180) / Math.PI),
    );
  };
  assert.ok(tilt('') < 1);
  assert.ok(tilt('level 0') > 30);
});

// Beugung eines Fingers über alle Glieder, 0 = gerade
const curl = (M, F, f, c = 'r') =>
  [1, 2, 3].reduce((s, i) => {
    const n = M.by[`${f}${i}.${c}`],
      q = qmul(qinv(F.W[n.parent]), F.W[n.i]);
    return s + (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI;
  }, 0);

test('fingers: words shape the hand, also on a figure that got its fingers just for that', () => {
  const { M, S, text } = run(
      'figure h 1.75\nclip A 4\nposes\n0 stand\n1 point fingers.r=point\n2 point fingers.r=fist\n3 point fingers.lr=spread\n4 stand\n',
    ),
    c = (t, f, side) => curl(M, at(S, t + 0.05), f, side);
  assert.ok(c(1, 'index') < 25 && c(1, 'middle') > 150, `${c(1, 'index')} ${c(1, 'middle')}`);
  assert.ok(c(2, 'index') > 150);
  assert.ok(c(3, 'index') < 25 && c(3, 'pinky', 'l') < 30);
  // Ohne Wort liegt die Hand locker, weder flach noch zur Faust
  assert.ok(c(0, 'middle') > 30 && c(0, 'middle') < 110);
  assert.match(text, /fingers\.r: relaxed, point at 1, fist at 2, spread at 3, relaxed at 4/);
  assert.doesNotMatch(text, /JUMP|LIMIT/);
});

test('fingers: a file with fingers gets shapes from the words of the body, unknown bone names included', () => {
  const src = load('figure h 1.75 fingers 1\nclip A 1\nidle\n'),
    file = Buffer.from(writeGLB(src, solveAll(src))),
    n = file.readUInt32LE(12),
    g = JSON.parse(file.subarray(20, 20 + n)),
    id = { Thumb: 0, Index: 1, Middle: 2, Ring: 3, Pinky: 4 };
  // Zählende Namen wie aus 3ds Max: Finger0, Finger01, Finger1 ...
  for (const q of g.nodes)
    q.name = q.name?.replace(
      /^.*(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)(\d)$/,
      (_, s, f, i) => `Bip01 ${s[0]} Finger${id[f]}${i > 1 ? i - 1 : ''}`,
    );
  let j = Buffer.from(JSON.stringify(g));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  const head = Buffer.from(file.subarray(0, 20));
  head.writeUInt32LE(j.length, 12);
  head.writeUInt32LE(file.length - n + j.length, 8);
  const renamed = Buffer.concat([head, j, file.subarray(20 + n)]);
  assert.ok(g.nodes.some(q => q.name === 'Bip01 R Finger12'));
  for (const f of [file, renamed]) {
    const { M, S, text } = run(
      'figure from f.glb\nclip A 3\nposes\n0 stand\n1 point\n2 punch\n3 stand\n',
      () => f,
    );
    assert.ok(M.by['index1.r'] && M.by['thumb3.l'] && M.by['pinky2.l']);
    assert.ok(curl(M, at(S, 1.02), 'index') < 25 && curl(M, at(S, 1.02), 'ring') > 140);
    assert.ok(curl(M, at(S, 2.04), 'index') > 150);
    assert.match(text, /fingers\.r: relaxed, point at 1, fist at 2, relaxed at 3 \(by itself\)/);
  }
});

test('fingers: a held weapon and a written grip go first, wrong words name the right ones', () => {
  assert.throws(() => load('figure h 1.75\nclip A 1\nfingers.r banane\n'), /line 3.*relaxed open flat/);
  const { M, S, text } = run(
    'figure h 1.75\npart Stab cyl .015,.8 at 0,2,0 mat wood\nweapon Stab hand.r\nclip A 2\nposes\n0 stand\n1 stand fingers.r=spread\n2 stand\n',
  );
  assert.ok(curl(M, at(S, 1), 'middle') > 60);
  assert.match(text, /TIP HANDS hand\.r holds something/);
});
