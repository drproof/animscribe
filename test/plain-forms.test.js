// Was Agenten naheliegend anders schreiben, wird verstanden oder mit der fertigen Zeile beantwortet
import test from 'node:test';
import assert from 'node:assert/strict';
import { models } from '../bench/agent62/models.mjs';
import { openBody, checkBody } from '../src/any/tools.js';

const meerkat = models[7],
  open = body => openBody(`creature from model.glb\n${body}`, () => meerkat),
  clip = body => open(body).clips[0],
  check = body => {
    const { B, clips } = open(body);
    return checkBody(B, clips[0]);
  },
  times = S => S.rows.map(r => r.t);

test('rows without `poses`, `poses:`, times like 1.2s and 1.2:, comments with //', () => {
  const want = times(clip('clip T auto\nposes\n0 rest\n1.2 arm.l=0,20\n2 rest'));
  for (const s of [
    'clip T\n0 rest\n1.2s arm.l=0,20\n2s rest',
    'clip T\nposes:\n0: rest\n1.2: arm.l=0,20 // up\n2: rest',
  ])
    assert.deepEqual(times(clip(s)), want);
});

test('a length after the name holds the last row until then', () => {
  assert.equal(clip('clip T 3s\n0 rest\n1 arm.l=0,20').times.at(-1), 3);
  assert.equal(clip('clip T 1 loop\n0 rest\n1 arm.l=0,20\n2 rest').times.at(-1), 2);
});

test('a loop whose last row differs goes back to its first row by itself', () => {
  const S = clip('clip T loop\n0 rest\n1 arm.l=0,30'),
    r = check('clip T loop\n0 rest\n1 arm.l=0,30');
  assert.ok(S.closed > 1);
  assert.deepEqual(r.problems, []);
  assert.match(r.text, /goes back to its first row by itself/);
  assert.equal(clip('clip T loop\n0 rest\n1 arm.l=0,30\n2 rest').closed, 0);
  assert.equal(clip('clip T loop\n0 rest\n2 body=0,0,0').closed, 0);
});

test('a walk in place: with a length only, at a given speed or at its own pace', () => {
  for (const [s, v] of [
    ['clip T 2 loop\ngo walk speed 30', 0.3],
    ['clip T 2 loop\ngo walk 30', 0.3],
    ['clip T 2 loop\nwalk speed=30', 0.3],
  ])
    assert.equal(clip(s).move, v);
  const S = clip('clip T loop\ngo walk');
  assert.ok(S.move > 0.05, `${S.move}`);
  assert.deepEqual(check('clip T loop\ngo walk').problems, []);
});

test('a loop that walks away gets the line for a walk in place, a walk without a way is named', () => {
  assert.throws(() => open('clip T loop\n0 rest\n2 at=0,60'), /write `go walk speed 30` and leave out `at`/);
  assert.match(
    check('clip T\ngo walk\n0 rest\n2 hold').text,
    /go walk, but no row goes anywhere: `at=0,\d+`/,
  );
});

test('words and names in a nearby form', () => {
  const r = check(
    'clip T\n0 rest\n1 arm.l=0,20\nexpect arm.l touch floor at 1\nexpect motion rises arm.l 5\nexpect leg.l stays 0-1',
  );
  assert.doesNotMatch(r.text, /use: |unknown motion/);
  assert.throws(() => open('clip T\n0 rest\n1 arm.l=Platte'), /write `arm\.l\.to=Platte`/);
  assert.throws(() => open('clip T\n0 rest\n1 arm.l.to=10,20'), /needs three numbers/);
});
