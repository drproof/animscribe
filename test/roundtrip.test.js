import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../bench/population.mjs';
import { load, solveAll, writeGLB, check } from '../src/index.js';
import { loadBody } from '../src/any/tools.js';
import { qmul, qaxis } from '../src/math.js';
import { reopened } from '../bin/verify.js';

function walker(id) {
  const M = load(generate(id) + '1 continuous 1\n'),
    [S] = solveAll(M);
  const B = loadBody(Buffer.from(writeGLB(M, [S])));
  return { M, S, B };
}
test('rotated bars and fixed feet round-trip in source axes', () => {
  const { M, S, B } = walker(63);
  const r = reopened(B, M, S);
  assert.ok(r.turn < 0.05 && r.way < 0.0005);
  const file = check(M, r.S);
  assert.deepEqual(file.problems, []);
  assert.deepEqual(file.phases, check(M, S).phases);
});
test('verification detects a genuine angular mismatch independently of translation', () => {
  const { M, S, B } = walker(0);
  const i = M.by['lower0.l'].i,
    k = 5;
  S.frames[k].W[i] = qmul(qaxis([0, 1, 0], 7), S.frames[k].W[i]);
  const r = reopened(B, M, S);
  assert.equal(r.rotationNode, M.nodes[i].out);
  assert.equal(r.rotationTime, S.times[k]);
  assert.ok(Math.abs(r.turn - 7) < 0.05);
  assert.ok(r.way < 0.0005);
});
test('round trip preserves an actual source collision', () => {
  const { M, S, B } = walker(183);
  const r = reopened(B, M, S);
  assert.match(check(M, r.S).text, /HIT upper0.lr\/upper1.lr/);
});
