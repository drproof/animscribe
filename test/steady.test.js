import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { qinv, qmul } from '../src/math.js';

const clip = lines => {
  const M = load(`figure h 1.8\nclip A 3\n${lines}`);
  return Buffer.from(writeGLB(M, solveAll(M)));
};
const run = (glb, line) => {
  const M = load(`figure from x.glb\nclip B auto\nmotion A ${line}\n`, () => glb),
    [S] = solveAll(M);
  return {
    M,
    S,
    text: check(M, S).text,
    foot: (c, t) => S.frames[Math.round((t / 3) * (S.frames.length - 1))].p[M.by['foot.' + c].i],
  };
};
const BODY = 'hips.z 0:0 .4:.02 1.0:.3 1.5:.45 2:.6 3:.6\nhips.y 0:-.04 .5:-.07 1:-.07 2:-.04 3:-.04\n';

test('steady: a step that drags flat over the floor stays a step', () => {
  const glb = clip(
      BODY +
        'ik foot.l 0-.4:.1,.09,0 .9-3:.1,.09,.6\nik foot.r 0-1.2:-.1,.09,0 1.45:-.1,.2,.35 1.7-3:-.1,.09,.6\n',
    ),
    raw = run(glb, ''),
    fixed = run(glb, 'steady');
  assert.match(raw.text, /SLIDE foot/);
  assert.doesNotMatch(fixed.text, /SLIDE|STEADY|JUMP/);
  // Beide Füße beginnen und enden, wo der Clip sie hat; dazwischen ist der Fuß vom Boden
  for (const c of 'lr')
    for (const t of [0, 0.3, 2.5])
      assert.ok(Math.abs(fixed.foot(c, t)[2] - raw.foot(c, t)[2]) < 0.02, `${c} ${t} ${fixed.foot(c, t)[2]}`);
  assert.ok(fixed.foot('l', 0.65)[1] > raw.foot('l', 0.65)[1] + 0.02);
});

test('steady: check names a clip whose feet do not fit the body path', () => {
  // Beide Sohlen gleiten gemeinsam einen halben Meter: das ist kein Schritt
  const glb = clip(
    'hips.y 0-3:-.04\nhips.z 0-1:0 2-3:.5\nik foot.l 0-1:.1,.09,0 2-3:.1,.09,.5\nik foot.r 0-1:-.1,.09,0 2-3:-.1,.09,.5\n',
  );
  assert.match(run(glb, 'steady').text, /STEADY moves foot\.[lr] by \d+/);
  assert.doesNotMatch(run(glb, '').text, /STEADY/);
});

test('steady: the end of a step skims the floor without a jolt in the knee', () => {
  const glb = clip(
      'hips.z 0:0 .4:.02 1.0:.12 1.5:.15 2:.2 3:.2\nhips.y 0-3:-.001\n' +
        'ik foot.l 0-.4:.1,.09,0 .55:.1,.13,.02 .68:.1,.093,.05 .8-3:.1,.09,.2\n' +
        'ik foot.r 0-1.2:-.1,.09,0 1.45:-.1,.2,.15 1.7-3:-.1,.09,.2\n',
    ),
    { M, S, text } = run(glb, 'steady'),
    knee = M.by['knee.l'],
    bend = S.frames.map(
      f =>
        (2 * Math.acos(Math.min(1, Math.abs(qmul(qinv(f.W[knee.parent]), f.W[knee.i])[3]))) * 180) / Math.PI,
    ),
    most = Math.max(...bend.slice(1).map((v, i) => Math.abs(v - bend[i])));
  assert.doesNotMatch(text, /JUMP|SLIDE/);
  assert.ok(most < 15, `${most}`);
});

test('steady: a sole that leaves the floor for a blink keeps standing', () => {
  const glb = clip(
      'hips.z 0:0 3:.2\nhips.y 0-3:-.03\nik foot.l 0:.1,.09,0 1:.1,.09,.08 1.035:.1,.108,.083 1.07:.1,.09,.086 3:.1,.09,.2\nik foot.r 0:-.1,.09,0 1.4:-.1,.09,.08 1.47:-.1,.13,.12 1.54:-.1,.09,.16 3:-.1,.09,.2\n',
    ),
    { text, foot } = run(glb, 'steady');
  assert.doesNotMatch(text, /JUMP|SLIDE/);
  // Vorher und nachher steht der Fuß am selben Ort
  assert.ok(Math.abs(foot('l', 0.8)[2] - foot('l', 1.3)[2]) < 0.012);
});
