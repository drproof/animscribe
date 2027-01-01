import test from 'node:test';
import assert from 'node:assert/strict';
import { tripod } from '../bench/body-workflow/fixtures.mjs';
import { openBody, moveRows, checkBody, exportBody } from '../src/any/tools.js';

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

test('retime an attached hold but keep fixed, unrelated and partial windows', () => {
  const input = src + ' # contact\n' + [
    'expect head.tip touches Fruit 1.85-2.15 fixed',
    'expect head.tip touches Fruit 1.85-2',
    'expect tail.tip touches Fruit 1.85-2.15',
  ].join('\n');
  const { clips: [S] } = openBody(input, () => tripod);
  const out = moveRows(input, S, S.rows[1], .44);
  assert.match(out, /2.29-2.59 # contact/);
  assert.equal(out.split('# contact')[1], input.split('# contact')[1]);
  assert.equal(moveRows(input, S, S.rows[4], .44).split('expect')[1], input.split('expect')[1]);
});
