import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../bench/body-workflow/stress-scenes.mjs';
import { run } from '../bench/body-workflow/stress.mjs';

test('seeded scenes reproduce independently of scheduling', () => {
  const a = generate(15);
  assert.notDeepEqual(a.scale, generate(15, 123).scale);
  assert.deepEqual(generate(15), a);
  assert.equal(new Set(a.pair.names).size, 2);
});

test('stress measures a resolved wing sweep against both boxes', () => {
  const r = run(0);
  assert.equal(r.blocks, 2);
  assert.ok(r.before.block > 0.07);
  assert.equal(r.before.key, 0);
  assert.ok(r.after.clean);
  assert.equal(r.after.block, 0);
});

test('stress records crossing depth independently of planner decisions', () => {
  const r = run(14);
  assert.equal(r.group, 'self');
  assert.equal(r.before.initial, 0);
  assert.ok(r.before.self > 0.04 && r.before.self < 0.045);
  assert.ok(!r.before.free);
  assert.ok(r.before.problems.some(p => p.startsWith('HIT ')));
});

test('mixed scene keeps initial overlap and crossing in the score', () => {
  const r = run(18);
  assert.ok(r.before.initial > 0 && r.before.block > 0 && r.before.self > 0);
  assert.ok(!r.before.clean);
});
