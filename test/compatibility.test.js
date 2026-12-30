import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, writeGLB } from '../src/index.js';
import { measureContacts } from '../src/contacts.js';
import * as solver from '../src/solve.js';
import * as model from '../src/model.js';
import * as joints from '../src/joints.js';
import { RigError } from '../src/parse.js';

test('Direktimporte aus solve.js bleiben verfügbar', () => {
  for (const name of ['build', 'rgb']) assert.equal(solver[name], model[name]);
  for (const name of ['gearFit', 'restAnchor', 'worldAnchor', 'figAngles']) {
    assert.equal(solver[name], joints[name]);
  }
});

const transition = `figure
clip Walk 1.05 loop
gait walk
clip Run .7 loop
gait run
clip Change .85
bridge Walk Run`;

test('Einzeln angeforderte Übergänge behalten ihre Quellen und exportieren nur den Übergang', () => {
  const full = load(transition);
  const expected = solveAll(full).at(-1);
  const filtered = load(transition);
  filtered.clips = filtered.clips.filter(c => c.name === 'Change');
  const clips = solveAll(filtered);
  assert.deepEqual(
    clips.map(c => c.name),
    ['Change'],
  );
  assert.deepEqual(writeGLB(filtered, clips), writeGLB(full, [expected]));
});

test('Fehler in Übergängen nennen Zeile und verfügbare Quellclips', () => {
  const broken = load(transition.replace('bridge Walk Run', 'bridge Walk Missing'));
  assert.throws(
    () => solveAll(broken),
    error => error instanceof RigError && error.message === 'line 7: clip "Missing" not found: Walk Run',
  );
});

test('Bei einer verschachtelten Kette endet die Auflösung mit einem verständlichen Fehler', () => {
  const broken = load(transition + '\nclip Scene 4\nchain Change 1 Run');
  broken.clips = broken.clips.slice(-1);
  assert.throws(() => solveAll(broken), /line 9: chain connects normal clips, not another bridge or chain/);
});

test('Gemessener Sohlenkontakt kompensiert den bewegten Boden und erkennt Rutschen', () => {
  const rig = load('figure\nclip Stand 1');
  const [pose] = solveAll(rig);
  const start = pose.frames[0];
  const shifted = dz => ({ ...start, p: start.p.map(([x, y, z]) => [x, y, z + dz]) });
  const clip = { ...pose, frames: [start, shifted(-0.1), shifted(-0.2)], times: [0, 0.1, 0.2] };
  const moving = measureContacts(rig, { ...clip, belt: [1, 1, 1] });
  assert.equal(moving.samples, 4);
  assert.ok(moving.peakSpeed < 1e-10);
  const fixed = measureContacts(rig, clip);
  assert.ok(Math.abs(fixed.meanSpeed - 1) < 1e-10);
  assert.equal(fixed.skidDuration, 0.2);
});
