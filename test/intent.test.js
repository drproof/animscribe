import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodies } from '../bench/unseen/models.mjs';
import { extra } from '../bench/unseen/extra.mjs';
import { openBody, checkBody, exportBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';
const read = f => readFileSync(new URL('../bench/unseen/' + f, import.meta.url), 'utf8');
const tasks = JSON.parse(read('tasks.json'));
function take(i, goal = tasks[i - 1], additional = '') {
  const rig = read(i + '.rig') + '\nintent ' + goal + '\n' + additional;
  const {
    B,
    clips: [s],
  } = openBody(rig, () => bodies[i - 1] ?? extra[i - 13]);
  return { B, s, r: checkBody(B, s) };
}
test('intent derives independent goals for all archived tasks', () => {
  for (let i = 1; i <= 16; i++) {
    const { s, r } = take(i);
    assert.ok(r.motionGoals > 0, i + ' ' + r.text);
    assert.equal(r.open, 0, i + ' ' + r.text);
    if ([5, 6, 10, 11, 12, 14].includes(i)) {
      assert.ok(s.repair?.previous.length, i + ' ' + r.text);
      assert.match(completion(r), /^READY/, r.text);
    }
  }
});
test('unrecognized requests remain open after export', () => {
  const { B, s, r } = take(13, 'Sei geheimnisvoll');
  assert.match(completion(r), /^REVIEW/);
  const saved = openBody(exportBody(B, [s], true));
  assert.match(completion(checkBody(saved.B, saved.clips[0])), /^REVIEW/);
});
test('an attempted correction cannot discard explicit constraints', () => {
  const { r, s } = take(11, undefined, 'expect body.y >2 end');
  assert.ok(!s.repair);
  assert.match(r.text, /MISS body.y/);
  assert.match(completion(r), /^FIX/);
});
test('the requested order is independent of the authored order', () => {
  const { r } = take(15, 'Erst die große Kugel und dann die kleine Kugel antippen');
  assert.match(r.text, /MISS motion sequence spine.tip large small/);
});
