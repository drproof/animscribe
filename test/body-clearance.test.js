import test from 'node:test';
import assert from 'node:assert/strict';
import { tripod } from './creatures.js';
import { depths } from '../bench/body-workflow/clearance.mjs';
import { openBody, exportBody, checkBody } from '../src/any/tools.js';

test('front knee stays outside the trunk during a low walk without a clear request', () => {
  const { B, clips: [S] } = openBody(`creature from x.glb
clip Low auto
go walk stride 28 lift 8
poses
0 rest
1.5 at=0,25 body=0,-12,0,0,8
3 at=0,50 body=0,-12,0,0,8
4 rest at=0,50
5 hold`, () => tripod());
  const file = openBody(exportBody(B, [S], true));
  for (const [body, motion] of [[B, S], [file.B, file.clips[0]]]) {
    const d = depths(body, motion, body.chains.leg1, body.chains.head);
    assert.ok(Math.max(...d) <= 0, String(Math.max(...d)));
    assert.deepEqual(checkBody(body, motion).problems, []);
  }
});
