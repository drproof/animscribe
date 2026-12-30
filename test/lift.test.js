import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { dist, qrot } from '../src/math.js';

const run = (src, read) => {
  const M = load(src, read),
    S = solveAll(M).at(-1);
  return { M, S, text: check(M, S).text, at: t => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))] };
};
const BAD = /HIT|REACH|LIMIT|JUMP|GRIP|FLOOR|FLOATS|LOOSE|SLIDE/;

test('grab hands: squats, lifts a box off the floor and puts it down exactly', () => {
  const { M, text, at } = run(
    'figure h 1.75\npart Kiste box .35,.25,.25 at 0,0,.42 pivot bottom free mat wood\nclip A 5\nidle\ngrab hands Kiste 1.3-3.6 to 0,0,.45\n',
  );
  assert.doesNotMatch(text, BAD);
  assert.match(text, /both hands take Kiste at 1\.3 and set it down at 3\.6/);
  const box = t => at(t).p[M.by.Kiste.i];
  assert.ok(dist(box(1.2), [0, 0, 0.42]) < 1e-6);
  assert.ok(box(2.6)[1] > 0.8, `${box(2.6)}`);
  assert.ok(dist(box(4.5), [0, 0, 0.45]) < 0.003, `${box(4.5)}`);
  assert.ok(at(1.3).p[M.by.hips.i][1] < 0.65, 'goes down');
  // Beide Handflächen liegen an den Seiten, die Kiste bleibt waagrecht
  for (const t of [1.3, 2, 2.6, 3.4])
    for (const c of 'lr') {
      const h = at(t).p[M.by['hand.' + c].i];
      assert.ok(Math.abs(Math.abs(h[0] - box(t)[0]) - 0.175) < 0.04, `${t} ${h}`);
    }
  assert.ok(qrot(at(2.6).W[M.by.Kiste.i], [0, 1, 0])[1] > 0.999);
});

test('grab hands: carries the box while walking', () => {
  const { M, S, text, at } = run(
    'figure h 1.75\npart Tisch box .9,.05,.5 at 0,.75,3 mat wood\npart Kiste box .4,.3,.3 at 0,0,.45 pivot bottom free mat red\nclip Walk 1.1 loop\ngait walk\nclip Stand 3 loop\nidle\nclip B 11.6\nchain Stand 3.4 Walk to Tisch Stand 3.4\ngrab hands Kiste 1.4-8 to 0,.776,2.9\n',
  );
  assert.doesNotMatch(text, BAD);
  const k = M.by.Kiste.i,
    h = M.by.hips.i;
  for (const t of [3, 4, 5, 6]) assert.ok(at(t).p[k][2] - at(t).p[h][2] > 0.2 && at(t).p[k][1] > 0.8);
  assert.ok(dist(S.frames.at(-1).p[k], [0, 0.776, 2.9]) < 0.003);
});

test('grab hands on a finished motion: the box stays between the hands of the clip', () => {
  const src = load(
      'figure h 1.75 fingers 1\nclip Vor 4\nidle\narm.lr.flex 0:0 1:45 3:45 4:0\nelbow.lr.flex 0:10 1:50 3:50 4:10\narm.lr.abd 0:8 1:4 3:4 4:8\n',
    ),
    glb = Buffer.from(writeGLB(src, solveAll(src))),
    { text } = run(
      'figure from c.glb\npart Kiste box .36,.2,.2 at 0,.9,.42 free mat red\nclip B auto\nmotion Vor\ngrab hands Kiste 1-3 to 0,.9,.42\n',
      () => glb,
    );
  assert.match(text, /both hands take Kiste .* it stays between the hands of the clip/);
  assert.doesNotMatch(text, /REACH|JUMP|LIMIT|HIT/);
});

test('grab hands explains what is missing', () => {
  const src =
    'figure h 1.75\npart K box .3,.3,.3 at 0,.15,.4 free\npart F box .3,.3,.3 at 1,.15,.4\nclip A 4\nidle\n';
  assert.throws(() => run(src + 'grab hands F 1-3 to 0,1,.4\n'), /line 6: grab hands: F must be a free part/);
  assert.throws(() => run(src + 'grab hands K 1-3\n'), /say where it goes/);
});

// Größter Tempowechsel des Teils von einem Bild aufs nächste
const kick = (S, i) =>
  Math.max(
    ...S.frames
      .slice(1, -1)
      .map((f, k) =>
        Math.hypot(...[0, 1, 2].map(a => S.frames[k].p[i][a] - 2 * f.p[i][a] + S.frames[k + 2].p[i][a])),
      ),
  );

test('a carried box moves without a jerk and the limbs stay clear', () => {
  for (const [size, z, h] of [
    ['.4,.3,.3', 0.45, 1.75],
    ['.36,.25,.25', 0.5, 1.75],
    ['.3,.2,.2', 0.35, 1.75],
    ['.4,.3,.3', 0.4, 1.4],
  ]) {
    const { M, S, text } = run(
      `figure h ${h}\npart Kiste box ${size} at 0,0,${z} pivot bottom free mat red\nclip B 5.5\nidle\ngrab hands Kiste 1.4-3.6 to 0,0,${z}\n`,
    );
    assert.doesNotMatch(text, BAD, `${size} ${z}`);
    assert.ok(kick(S, M.by.Kiste.i) < 0.015, `${size} ${kick(S, M.by.Kiste.i)}`);
  }
});

test('little time between lifting and setting down: no box in the face', () => {
  for (const end of [2.4, 3]) {
    const { text } = run(
      `figure h 1.75\npart Kiste box .4,.3,.3 at 0,0,.45 pivot bottom free mat red\nclip B 5\nidle\ngrab hands Kiste 1.4-${end} to 0,0,.45\n`,
    );
    assert.doesNotMatch(text, /HIT|JUMP/, `${end}`);
  }
});

test('JUMP names a carried part that jerks', () => {
  const { M, S, text } = run(
    'figure h 1.75\npart Kiste box .4,.3,.3 at 0,0,.45 pivot bottom free mat red\nclip B 5\nidle\ngrab hands Kiste 1.3-3.6 to 0,0,.45\n',
  );
  assert.doesNotMatch(text, /JUMP/);
  const k = M.by.Kiste.i;
  S.frames.forEach((f, i) => {
    if (S.times[i] > 2.4) f.p[k] = [f.p[k][0], f.p[k][1], f.p[k][2] - 0.08];
  });
  assert.match(check(M, S).text, /JUMP Kiste jerks by \d.*cm within one frame at 2\.4/);
});
