import test from 'node:test';
import assert from 'node:assert/strict';
import { tripod } from '../bench/body-workflow/fixtures.mjs';
import { openBody, moveRows, checkBody, exportBody, fixBody } from '../src/any/tools.js';
import { skinned } from '../src/any/skin.js';
import { inside, nearest } from '../src/any/things.js';
import { dist } from '../src/math.js';

const src = `creature from tripod.glb
clip Playful auto
nature body organic playful
poses
0 rest
0.65 at=6,37 head=22,25
1.35 at=0,80 head=-15,18
1.85 head.to=Fruit.top
2.15 hold
2.6 head=16,65
3 head=-10,52
expect head.tip touches Fruit 1.85-2.15`;

test('a rushed walk finds a clean cadence within the original time budget', () => {
  const {
    B,
    clips: [s],
  } = openBody(src, () => tripod);
  assert.equal(s.moves[0].n, 2);
  assert.equal(s.dur, 3);
  assert.deepEqual(checkBody(B, s).problems, []);
  assert.equal(fixBody(src, () => tripod).src, src);
});

test('explicit stride keeps timing repairs in fix and protects absolute contact windows', () => {
  const text = src.replace('poses', 'go walk stride 37\nposes');
  const fixed = fixBody(text, () => tripod);
  assert.match(fixed.text, /2 issues before, 0 left/);
  assert.match(fixed.src, /touches Fruit 2.47-2.77/);
  assert.equal(fixBody(text + ' fixed', () => tripod).src, text + ' fixed');
});

test('retime an attached hold but keep fixed, unrelated and partial windows', () => {
  const input =
    src +
    ' # contact\n' +
    [
      'expect head.tip touches Fruit 1.85-2.15 fixed',
      'expect head.tip touches Fruit 1.85-2',
      'expect tail.tip touches Fruit 1.85-2.15',
    ].join('\n');
  const {
    clips: [S],
  } = openBody(input, () => tripod);
  const out = moveRows(input, S, S.rows[1], 0.44);
  assert.match(out, /2.29-2.59 # contact/);
  assert.equal(out.split('# contact')[1], input.split('# contact')[1]);
  assert.equal(moveRows(input, S, S.rows[4], 0.44).split('expect')[1], input.split('expect')[1]);
});

test('a hollow end rests within 2 mm of the curved top without sinking, including GLB', () => {
  const { B, clips } = openBody(src, () => tripod);
  const file = openBody(exportBody(B, clips, true));
  for (const [b, s] of [
    [B, clips[0]],
    [file.B, file.clips[0]],
  ]) {
    const tip = b.J[b.chains.head.joints.at(-1)],
      fruit = b.things.Fruit;
    let samples = 0;
    for (const [i, t] of s.times.entries()) {
      if (t < 1.85 || t > 2.15) continue;
      const gap = tip.skin.map(([m, k]) => {
        const mesh = b.meshes[m];
        const p = skinned(b, s.frames[i], { p: mesh.pos[k], J: mesh.J[k], w: mesh.W[k] });
        assert.ok(!inside(fruit, p));
        return dist(p, nearest(fruit, p));
      });
      assert.ok(Math.min(...gap) < 0.002);
      samples++;
    }
    assert.ok(samples >= 17);
  }
});
