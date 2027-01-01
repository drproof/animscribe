import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBody, openBody } from '../src/any/tools.js';
import { tripod, octo } from '../bench/body-workflow/fixtures.mjs';

function run(name, model) {
  const src = readFileSync(new URL('../bench/body-workflow/' + name + '.rig', import.meta.url), 'utf8');
  return openBody(src, () => model);
}

test('releasing a top contact into an authored bend keeps both trunk styles continuous', () => {
  const { B, clips } = run('fruit', tripod);
  assert.equal(B.legs.length, 3);
  assert.equal(clips.length, 2);
  for (const clip of clips) {
    const report = checkBody(B, clip);
    assert.deepEqual(report.problems, []);
    assert.match(report.text, /2 of 2 met/);
    assert.doesNotMatch(report.text, /TIP JERK/);
  }
});

test('a tentacle passes around the pearl before maintaining top contact and lifting away', () => {
  const {
    B,
    clips: [S],
  } = run('pearl', octo);
  const report = checkBody(B, S);
  assert.deepEqual(report.problems, []);
  assert.match(report.text, /2 of 2 met/);
  assert.match(report.text, /OK tentacle1\.tip touches Pearl 1\.4-1\.7/);
});

test('a distant named target still reports a missed expectation and reach', () => {
  const src = readFileSync(new URL('../bench/body-workflow/fruit.rig', import.meta.url), 'utf8').replaceAll(
    'at=0,72',
    'at=0,-150',
  );
  const { B, clips } = openBody(src, () => tripod);
  for (const clip of clips) {
    const report = checkBody(B, clip);
    assert.match(report.text, /MISS head\.tip touches Fruit/);
    assert.match(report.text, /REACH head/);
  }
});
