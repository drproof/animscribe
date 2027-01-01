import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodies } from '../bench/unseen/models.mjs';
import { extra } from '../bench/unseen/extra.mjs';
import { loadBody, openBody, checkBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';
import { bodyGuide } from '../src/any/guide.js';
const guide = i => bodyGuide(loadBody(bodies[i - 1]), 'model.glb');
function run(i, edit = x => x) {
  const rig = readFileSync(new URL(`../bench/unseen/${i}.rig`, import.meta.url), 'utf8');
  const {
    B,
    clips: [s],
  } = openBody(edit(rig), () => bodies[i - 1] ?? extra[i - 13]);
  return { r: checkBody(B, s), s };
}
test('default tolerance cannot silently approve visible gaps at the tip', () => {
  assert.match(completion(run(16).r), /REVIEW/);
  assert.match(completion(run(16, x => x.replace('touches orb', 'touches orb 0.3cm')).r), /FIX/);
  assert.match(completion(run(15).r), /READY/);
});
test('contact release clears the upper step while keeping both contacts', () => {
  const { r } = run(4);
  assert.deepEqual(r.problems, []);
  assert.match(r.text, /EXPECT 2 of 2 met/);
});
test('fixed effectors get a reachable alternative without erasing REACH', () => {
  for (const i of [5, 6]) assert.match(guide(i), /For an attempt only/);
  assert.match(run(6).r.text, /REACH .*attempt/);
});
test('opposite local angles can produce common lateral motion', () => {
  assert.match(guide(10), /mirrored angles/);
  assert.match(completion(run(10).r), /REVIEW/);
});
test('floating descent needs a height channel', () => {
  assert.match(run(11).r.text, /AXES/);
  const { s, r } = run(11, () => guide(11).split('```')[1]);
  assert.deepEqual(r.problems, []);
  assert.ok(s.frames[0].p[0][1] - s.frames.at(-1).p[0][1] > 0.1);
});
test('planted feet do not imply probing tip contact', () => {
  assert.match(guide(12), /head.tip touches floor/);
  const { r } = run(12);
  assert.match(r.text, /stays 7cm above/);
  assert.match(completion(r), /REVIEW/);
});
