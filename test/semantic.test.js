import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openBody, checkBody, exportBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';
import { bodies } from '../bench/unseen/models.mjs';
import { extra } from '../bench/unseen/extra.mjs';
const read = file => readFileSync(new URL('../bench/unseen/' + file, import.meta.url), 'utf8');
const goals = JSON.parse(read('goals.json'));
function take(id, rules = goals[id - 1], corrected = false) {
  const rig =
    read((corrected ? 'corrected-' : '') + id + '.rig').trim() +
    '\n' +
    rules.map(x => 'expect ' + x).join('\n');
  const {
    B,
    clips: [s],
  } = openBody(rig, () => bodies[id - 1] ?? extra[id - 13]);
  const r = checkBody(B, s);
  return { B, s, r };
}
test('the same body-relative predicates discriminate the original and corrected clips', () => {
  for (const id of [10, 11, 12]) {
    const bad = take(id).r;
    assert.match(bad.text, /MISS motion/);
    assert.match(completion(bad), /^FIX/);
    const repaired = take(id, undefined, true).r;
    assert.match(completion(repaired), /^READY/, repaired.text);
  }
});
test('ordered and concurrent goals are not satisfied by separate contacts in any order', () => {
  assert.match(completion(take(15).r), /^READY/);
  for (const rule of [
    'motion sequence spine.tip large small',
    'motion together spine.tip:small spine.tip:large',
    'motion taps spine.tip large 2',
  ])
    assert.match(take(15, [rule]).r.text, /MISS motion/);
  assert.match(completion(take(3).r), /^READY/);
});
test('strict contact and ideal extension do not silently accept the best available pose', () => {
  assert.match(take(16).r.text, /MISS motion touch/);
  assert.match(take(5).r.text, /MISS motion reach/);
  assert.match(take(6).r.text, /OK motion reach/);
  assert.match(completion(take(6).r), /^FIX/);
});
test('goals survive GLB roundtrip and are remeasured, including failed targets', () => {
  for (const id of [1, 9, 13, 16]) {
    const { B, s } = take(id);
    const opened = openBody(exportBody(B, [s], true));
    const clip = opened.clips[0];
    assert.deepEqual(
      clip.clip.expect.map(e => e.line),
      s.clip.expect.map(e => e.line),
    );
    const r = checkBody(opened.B, clip);
    assert.match(completion(r), id === 16 ? /^FIX/ : /^READY/, r.text);
  }
});
test('invalid and missing motion subjects fail closed', () => {
  for (const line of [
    'motion rise body -5',
    'motion taps head.tip floor 0',
    'motion wave head head head',
    'motion jump body 2',
    'motion opposed unknown head',
  ])
    assert.match(completion(take(13, [line]).r), /^FIX/);
});
