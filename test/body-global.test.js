import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../bench/body-workflow/stress-scenes.mjs';
import { openBody, exportBody, checkBody } from '../src/any/tools.js';
import { moveBody } from '../src/any/move.js';
import { dist, add, sub, mul, qrot, len } from '../src/math.js';

for (const id of [4, 54, 141, 238]) {
  test('global clearance preserves support and bone lengths, scene ' + id, () => {
    const scene = generate(id);
    const {
      B,
      spec,
      clips: [S],
    } = openBody(scene.src, () => scene.glb);
    const original = moveBody(B, spec, spec.clips[0], false);
    const plan = S.detours.at(-1);
    assert.ok(plan.chains.length >= 3);
    if (id === 4) assert.equal(len(plan.shift), 0);
    else assert.ok(len(plan.shift) > 0.01);
    const tip = (f, c) => {
      const j = c.joints.at(-1);
      return add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)));
    };
    let contacts = 0;
    for (const [i, f] of S.frames.entries()) {
      const prior = original.frames[i];
      assert.ok(dist(add(prior.p[B.body], mul(plan.shift, plan.weight[i])), f.p[B.body]) < 1e-7);
      for (const { c, on, free } of f.feet) {
        if (on && !free) {
          assert.ok(dist(tip(f, c), tip(prior, c)) < 1e-6);
          contacts++;
        }
      }
      for (const x of f.ends ?? []) {
        if (x.w > 0.995) assert.ok(dist(tip(f, x.c), x.goal) < 1e-5);
      }
      for (const { i: j, parent: k } of B.J) {
        if (k < 0) continue;
        const expected = add(f.p[k], qrot(f.W[k], sub(B.J[j].rest, B.J[k].rest)));
        assert.ok(dist(expected, f.p[j]) < 1e-5);
      }
    }
    assert.ok(contacts >= S.frames.length);
    assert.deepEqual(checkBody(B, S).problems, []);
    const file = openBody(exportBody(B, [S], true));
    assert.deepEqual(checkBody(file.B, file.clips[0]).problems, []);
  });
}
