import { models as extra } from '../bench/agent61/extra.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { models } from '../bench/agent61/models.mjs';
import { bodyGuide } from '../src/any/guide.js';
import { loadBody, openBody, checkBody, exportBody } from '../src/any/tools.js';
const source = i => readFileSync(new URL('../bench/agent61/a/' + i + '.rig', import.meta.url), 'utf8');
const run = (i, s = source(i)) => openBody(s, () => models[i - 1]);
test('object guide reaches with a movable subchain instead of a zero-length mount', () => {
  const guide = bodyGuide(loadBody(extra[0]), 'model.glb', 'Kugel');
  assert.match(guide, /crest\.to=Kugel/);
  assert.doesNotMatch(guide, /Infinity|MISS/);
});
test('contact guide tests the nearer face and clearance on the other object', () => {
  const guide = bodyGuide(loadBody(models[1]), 'model.glb', 'Wuerfel');
  assert.match(guide, /figure clear Kugel/);
  const {
    B,
    clips: [s],
  } = run(2, guide.split('```')[1] + '\nexpect figure clear Kugel 1cm');
  assert.deepEqual(checkBody(B, s).problems, []);
});
test('rise and fall accept explicit tip names', () => {
  const {
    B,
    clips: [s],
  } = run(4, source(4).replaceAll('fall wing.l', 'fall wing.l.tip').replace('rise tail', 'rise tail.tip'));
  assert.deepEqual(checkBody(B, s).problems, []);
});
test('common mount does not excuse a collision between tips', () => {
  const {
    B,
    clips: [s],
  } = run(5, source(5).split('expect')[0]);
  assert.match(checkBody(B, s).text, /HIT/);
});
for (const id of [5, 6])
  test('measured correction survives export ' + id, () => {
    const { B, clips } = run(id);
    // Das gehobene Bein in 6 rutscht von selbst nicht mehr, da gibt es nichts mehr zu ändern
    if (id === 5) assert.match(clips[0].adjustment, /Before: HIT/);
    else assert.equal(clips[0].adjustment, undefined);
    const saved = openBody(exportBody(B, clips, true));
    assert.deepEqual(checkBody(saved.B, saved.clips[0]).problems, []);
  });
test('unsatisfied goals remain reported', () => {
  const {
    B,
    clips: [s],
  } = run(6, source(6) + '\nexpect motion rise leg3 500');
  assert.match(checkBody(B, s).text, /MISS/);
});
