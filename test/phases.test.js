import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactPhases } from '../src/phases.js';
import { readFileSync } from 'node:fs';
import { traceRig } from '../src/trace.js';
import { load, solveAll, check } from '../src/index.js';

test('contact events count a closed seam once and do not invent an open landing', () => {
  const t = [0, 0.1, 0.2, 0.3],
    tracks = [['leg', [true, true, false, true]]];
  const p = contactPhases(t, tracks, true);
  assert.deepEqual(
    p.events.map(e => [e.time, e.type]),
    [
      [0, 'touchdown'],
      [0.2, 'liftoff'],
    ],
  );
  assert.deepEqual(
    p.support.map(s => s.phase),
    [1, 0, 1],
  );
  assert.equal(contactPhases(t, tracks).events[0].time, 0.2);
  assert.deepEqual(contactPhases(t, []).support, []);
});
test('traced gallop lands on every foot, reports no BALANCE and no extra line', () => {
  const M = load(traceRig(readFileSync(new URL('../examples/gallop.trace', import.meta.url), 'utf8')).src);
  const result = check(M, solveAll(M)[0]);
  assert.doesNotMatch(result.text, /foot phases/);
  assert.doesNotMatch(result.text, /BALANCE mass/);
  assert.match(result.text, /sole slide avg/);
  assert.equal(new Set(result.phases.events.filter(e => e.type === 'touchdown').map(e => e.name)).size, 4);
});
