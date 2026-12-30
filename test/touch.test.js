import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, writeGLB } from '../src/index.js';
import { check } from '../src/check.js';
import { applyEdits } from '../src/cure.js';
import { mendRig } from '../src/mend.js';
import { flatHand } from '../src/touch.js';
import { poseValues } from '../src/poses.js';
import { dist, qinv, qrot, sub } from '../src/math.js';

const HEAD = 'figure h 1.75\n',
  one = (rows, head = '') => {
    const M = load(`${HEAD}${head}clip A auto\nposes\n${rows}\n`),
      S = solveAll(M)[0];
    return { M, S, r: check(M, S), at: t => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))] };
  },
  glbOf = src => {
    const M = load(src);
    return Buffer.from(writeGLB(M, solveAll(M)));
  },
  tilt = (M, f, c) => {
    const d = qrot(f.W[M.by['hand.' + c].i], flatHand(M, c).palm);
    return (Math.acos(Math.min(1, -d[1])) * 180) / Math.PI;
  },
  clean = r => r.problems.filter(l => !/^BALANCE/.test(l));

for (const [word, knees] of [
  ['kneel.l', 'l'],
  ['kneel.r', 'r'],
  ['kneel', 'lr'],
])
  test(`${word}: the knee lies on the floor, the figure stands up again`, () => {
    const { r } = one(
      `0 stand\n1.4 ${word}\n2.4 hold\n3.8 stand\nexpect knee.${knees}.low -.03..0.03 1.5-2.3\nexpect stands end`,
    );
    assert.deepEqual(clean(r), []);
  });

test('support: the palm lies flat on the floor beside the knee and nothing jumps', () => {
  const { M, r, at } = one(
    `0 stand\n1.4 kneel.r support.l\n2.4 hold\n3.8 stand\nexpect hand.l.low -.03..0.03 1.5-2.3`,
  );
  assert.ok(tilt(M, at(2), 'l') < 10, `tilt ${tilt(M, at(2), 'l')}`);
  assert.ok(!r.problems.some(l => /^(NO|JUMP|REACH|FLOOR)/.test(l)), r.problems.join('\n'));
});

test('both hands lie on a table, one hand on the chest', () => {
  const a = one(
    `0 stand\n.8 support.l=Table support.r=Table\n2 hold\n3 stand\nexpect hand.lr touches Table 1-2`,
    'part Table box 1.4,.06,.8 at 0,.75,.75\n',
  );
  assert.deepEqual(clean(a.r), []);
  const b = one(`0 stand\n.8 hand.r=chest\n1.6 hold\n2.4 stand\nexpect hand.r touches chest 1-1.5`);
  assert.deepEqual(clean(b.r), []);
});

test('hips count from `at` and `face` of the row', () => {
  const a = one(`0 stand\n1.5 stand at=0,100\n2.5 hips=0,80,0 at=0,100\n3 hold`),
    b = one(`0 stand\n1.5 stand at=0,100\n2.5 hips+=0,0,0 at=0,100\n3 hold`),
    z = q => poseValues(q.M, q.at(2.7)).hips[2];
  assert.ok(Math.abs(z(a) - z(b)) < 6, `${z(a)} and ${z(b)}`);
});

test('a finding names the line that cures it, and fix writes it into the row', () => {
  const src = `${HEAD}clip A auto\nposes\n0 stand\n1.4 kneel.r\n2.4 hold\n3.8 stand\nexpect hand.l.low -.03..0.03 1.5-2.3\n`,
    M = load(src),
    r = check(M, solveAll(M)[0]);
  assert.match(r.text, /NO hand\.l\.low .* -> write `support\.l` in row 1\.4/);
  const R = mendRig(src);
  assert.match(R.src, /^1\.4 kneel\.r support\.l$/m);
  assert.ok(R.done[0].after.problems.length < R.done[0].before.problems.length);
  assert.ok(!R.done[0].after.problems.some(l => l.startsWith('NO')));
});

test('edits add to numbers, replace words and keep notes', () => {
  const src = 'a\n.5 crouch hips+=0,2 hand.l=1,2,3  # note\nstep foot.l .5-1:0,0';
  assert.equal(
    applyEdits(src, [{ ln: 2, token: 'hips+=0,-5,1' }, { ln: 2, token: 'support.l' }, { drop: [3] }]),
    'a\n.5 crouch hips+=0,-3,1 support.l  # note',
  );
});

test('an unknown place says which ones there are', () => {
  assert.throws(() => one('0 stand\n1 hand.l=Tisch\n2 stand'), /floor.*chest/s);
});

test('a named pose comes back exactly, also after own values for a hand', () => {
  for (const c of ['r', 'l']) {
    const M = load(
        `figure h 1.75\nclip Rest 2 loop\nidle\nclip A auto\nposes\n0 Rest\n1.5 Rest hand.${c}=${c === 'r' ? -6 : 6},-20,10\n3 Rest\n`,
      ),
      S = solveAll(M).at(-1),
      [A, B] = [S.frames[0], S.frames.at(-1)];
    for (const n of M.nodes) if (n.fig) assert.ok(dist(A.p[n.i], B.p[n.i]) < 0.002, `${n.name} ${c}`);
  }
});

test('hand on the chest and on the floor: the wrist is not wrenched, the elbow stays down', () => {
  const { M, r, at } = one(`0 stand\n1.4 kneel.r support.l hand.r=chest\n2.4 hold\n3.8 stand`),
    f = at(2);
  assert.ok(!/WRIST hand\.r/.test(r.text), r.text);
  assert.ok(!/twisted/.test(r.text), r.text);
  assert.ok(f.p[M.by['elbow.r'].i][1] < f.p[M.by['arm.r'].i][1] + 0.02);
});

test('a wrenched wrist in a table of poses is a finding with a line', () => {
  const { r } = one(`0 stand\n1 hand.r=-5,-20,25 hand.r.twist=150\n1.6 hold\n2.4 stand`);
  assert.match(r.text, /WRIST hand\.r is (bent|twisted) \d+° .* -> .*elbow\.r=/);
});

test('own columns of one row leave the named poses around it alone, another named pose is hit in every joint', () => {
  const src = more =>
      `figure h 1.75\nclip Rest 2 loop\nidle\nclip Wave 2\nidle\narm.r.abd 0:60 2:60\nelbow.r.flex 0:80 2:80\nclip A auto\nposes\n${more}\n`,
    ends = more => {
      const M = load(src(more)),
        S = solveAll(M).at(-1);
      return { r: check(M, S), S, M };
    };
  const a = ends('0 Rest\n1 Rest arm.r.twist=40\n2 Rest');
  assert.ok(a.S.off.length === 2 && a.S.off.every(q => q.deg < 0.5), JSON.stringify(a.S.off));
  const b = ends('0 Rest\n1 Wave@.5\n2 Rest');
  assert.ok(b.S.off.length === 3 && b.S.off.every(q => q.deg < 1), JSON.stringify(b.S.off));
  assert.ok(!b.r.problems.some(l => /^POSE/.test(l)));
});

test('the point of a weapon goes to a place without a twitch of the wrist, a twitch is a finding', () => {
  const run = aim => {
      const r = [];
      const M = load(
          `figure h 1.75\npart Dolch cyl .014,.11 at 1,1,0\npart Klinge box .035,.2,.008 < Dolch at 1,1.155,0\nweapon Dolch hand.r\nclip A auto\nposes\n0 stand\n.6 hand.r=-18,0,20\n1 hand.r=-20,5,20\n1.4 hand.r=-18,0,20\n2 stand\nik Dolch.tip 1:-.36,1.5,.3 fade .15${aim}\nexpect Dolch.tip.y 1.48..1.52 1`,
        ),
        S = solveAll(M).at(-1);
      return check(M, S).text;
    },
    calm = run('');
  assert.ok(!/WRIST/.test(calm) && !/^ *NO /m.test(calm), calm);
  assert.match(run(' aim 1,-.3,.3'), /WRIST hand\.r snaps \d+° and back .* -> the `ik` line \d+ .*fade/);
});

test('fix brings a hand to the head: it touches, the wrist stays calm on the way', () => {
  const src =
      'figure h 1.75\nclip Panic auto\nposes\n0 stand\n.6 crouch\n1.1 crouch hand.l=16,28,4 chest=20,0,0 head=10,0,0\n1.7 crouch hand.l=16,20,8\n2.4 stand\nexpect hand.l touches head 1.2\n',
    { src: mended, done } = mendRig(src, () => null);
  assert.match(mended, /1\.1 crouch .*hand\.l=head/);
  assert.match(mended, /1\.7 crouch .*hand\.l=head/);
  assert.match(done[0].after.text, /OK hand\.l touches head/);
  assert.ok(!/WRIST/.test(done[0].after.text), done[0].after.text);
});

test('over the skull and on the forehead: both hands find it', () => {
  for (const w of ['head.top', 'head.front']) {
    const { r } = one(
      `0 stand\n.7 crouch hand.l=${w} hand.r=${w}\n1.5 hold\n2.2 stand\nexpect hand.lr touches head 1-1.4`,
    );
    assert.deepEqual(clean(r), [], w);
  }
});

test('a hand that rests on the head in a motion stays there when the body changes, own numbers that lift it off are a finding', () => {
  const file = glbOf(`${HEAD}clip Fear auto\nposes\n0 stand\n.6 crouch hand.l=head.top\n2 hold\n2.6 stand\n`),
    run = (rows, all) => {
      const M = load(
          `${HEAD}motions from a.glb Fear\nclip A auto\nmotion Fear\nposes\n0 same\n${rows}\n2.6 same\nexpect hand.l touches head .8-1.8`,
          () => file,
        ),
        S = solveAll(M).find(S => S.name === 'A'),
        r = check(M, S);
      return all ? { M, S, r } : r;
    };
  const kept = run('.9 chest+=20,10 head+=-25,8\n1.6 chest+=-15 head+=20');
  assert.deepEqual(clean(kept), []);
  // Ein genauer Ort geht vor die Stelle, an der sie in der Vorlage lag
  const mid = r => {
    const { M, S } = r;
    const f = S.frames[Math.round((1.3 / S.dur) * (S.frames.length - 1))],
      h = M.by.head.i;
    return qrot(qinv(f.W[h]), sub(f.p[M.by['hand.l'].i], f.p[h]));
  };
  const [top, front] = ['top', 'front'].map(w =>
    run(`.9 chest+=20,10 hand.l=head.${w}\n1.6 hand.l=head.${w}`, true),
  );
  assert.ok(mid(top)[1] > mid(front)[1] + 0.05, JSON.stringify([mid(top), mid(front)]));
  assert.deepEqual(clean(top.r), []);
  // Wer die Hand schützend an den Kopf hebt, bekommt keinen Rat, wie ein Schlag ausholt
  assert.ok(!/ARM ONLY|NO WINDUP hand|DEAD STOP hand/.test(top.r.text), top.r.text);
  const off = run('.9 hand.l+=15,0,10\n1.6 hand.l+=15,0,10');
  assert.match(off.text, /LOST hand\.l rests on the head .* -> leave out `hand\.l` in rows 0\.9, 1\.6/);
});

test('a jolt that is already in the motion: check names the line that takes it out, feet stay', () => {
  const glb = glbOf(`${HEAD}clip Fear 2.6\ntorso.flex lin 0:0 .6:0 .68:20 .76:0 2.6:0\n`),
    run = calm => {
      const M = load(
          `${HEAD}motions from a.glb Fear\nclip A auto\nmotion Fear\n${calm}poses\n0 same\n1.5 chest+=0,8\n2.6 same\n`,
          () => glb,
        ),
        S = solveAll(M)[0];
      return { text: check(M, S).text, S, M };
    },
    a = run(''),
    line = /TIP JOLT already in Fear: head at [\d.-]+ -> `(calm [\d. -]+)`/.exec(a.text)?.[1];
  assert.ok(line, a.text);
  const b = run(line + '\n');
  assert.doesNotMatch(b.text, /JOLT/);
  for (const c of 'lr') {
    const i = a.M.by['foot.' + c].i;
    a.S.frames.forEach((f, k) => assert.ok(dist(f.p[i], b.S.frames[k].p[i]) < 0.002));
  }
  assert.throws(() => load(`${HEAD}clip A 1\ncalm 0-.4\n`), /write `motion NAME` first/);
});

test('a hand strokes over the forehead: it stays on the skin and moves across', () => {
  const run = (a, b) => {
    const { M, S, r } = one(
        `0 stand\n.8 hand.r=head.front${a}\n1.3 hand.r=head.front${b}\n2 stand\n2.8 stand\nexpect hand.r touches head .9-1.25`,
      ),
      at = t => {
        const f = S.frames[Math.round(t / S.times[1])],
          h = M.by.head.i;
        return qrot(qinv(f.W[h]), sub(f.p[M.by['hand.r'].i], f.p[h]));
      };
    assert.deepEqual(clean(r), []);
    return dist(at(0.85), at(1.28));
  };
  assert.ok(run(':-3,0', ':4,1') > run('', '') + 0.03);
  assert.throws(() => one('0 stand\n1 hand.r=belly:3,0'), /a place in cm goes with floor/);
});
