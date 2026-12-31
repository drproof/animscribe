import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../bench/body-workflow/stress-scenes.mjs';
import { run } from '../bench/body-workflow/stress.mjs';
import { openBody, exportBody, checkBody } from '../src/any/tools.js';
import { moveBody } from '../src/any/move.js';
import { add, sub, qrot, dist } from '../src/math.js';

for (const id of [14, 75, 18]) {
  test('paired clearance across all frames, seed 58173 scene ' + id, () => {
    const { before, after } = run(id);
    assert.ok(before.self > 0.01);
    if (id === 18) assert.ok(before.initial > 0);
    if (id === 75) assert.equal(before.key, 0);
    assert.ok(after.clean);
    assert.equal(after.self, 0);
    assert.equal(after.block, 0);
  });
}

test('paired bends keep both constrained tips and survive GLB export', () => {
  const a = generate(14);
  const { B, spec, clips: [S] } = openBody(a.src, () => a.glb);
  assert.ok(S.detours.some(d => d.partner));
  const original = moveBody(B, spec, spec.clips[0], false);
  let checked = 0;
  for (const [i, f] of original.frames.entries()) {
    for (const { c, w } of f.ends ?? []) {
      if (w < 0.995) continue;
      const j = c.joints.at(-1);
      const tip = frame => add(frame.p[j], qrot(frame.W[j], sub(c.tip, B.J[j].rest)));
      assert.ok(dist(tip(f), tip(S.frames[i])) < 1e-5);
      checked++;
    }
  }
  assert.ok(checked > 20);
  const opened = openBody(exportBody(B, [S], true));
  assert.deepEqual(checkBody(opened.B, opened.clips[0]).problems, []);
});

for (const id of [33, 71]) {
  test('blocked rest pose clears the full clip, scene ' + id, () => {
    const r = run(id);
    assert.ok(r.before.initial > 0.005);
    assert.ok(r.after.clean);
    assert.equal(r.after.block, 0);
  });
}
