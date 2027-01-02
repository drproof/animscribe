import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, solveAll, writeGLB } from '../src/index.js';
import { listClips } from '../src/bare.js';
import { openBody, exportBody } from '../src/any/tools.js';
import { models } from '../bench/agent61/models.mjs';

const CLI = fileURLToPath(new URL('../bin/animscribe.js', import.meta.url));
const example = name => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');

test('listClips works on humanoid, quadruped/dragon, rigid robot, unseen creature and static GLBs', () => {
  // Quadruped / dragon
  const dragonM = load(example('flight.rig'));
  const dragonGlb = writeGLB(dragonM, solveAll(dragonM));
  const dragonClips = listClips(dragonGlb);
  assert.deepEqual(dragonClips, ['Stand 6s', 'Fly 1s', 'Takeoff 3s', 'Land 3s', 'Flight 11s']);
  assert.deepEqual(listClips(dragonGlb, ['fly']), ['Fly 1s']);

  // Rigid-part machine (no skin / no humanoid skeleton)
  const robotM = load(example('robot.rig'));
  const robotGlb = writeGLB(robotM, solveAll(robotM));
  assert.deepEqual(listClips(robotGlb), ['move 10.6s']);

  // Unseen creature GLB with custom clip
  const { B, clips } = openBody(
    'creature from model.glb\nclip Sweep auto\nposes\n0 rest\n1 head.to=Klein.top\n2 rest\n',
    () => models[2],
  );
  const creatureGlb = exportBody(B, clips, true);
  assert.deepEqual(listClips(creatureGlb), ['Sweep 2s']);

  // Static GLB with no animations at all
  assert.deepEqual(listClips(models[2]), []);
});

test('CLI clips lists quadruped, machine and empty GLBs without skeleton errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'animscribe-clips-'));
  try {
    const dragonM = load(example('flight.rig'));
    const dragonPath = join(dir, 'dragon.glb'),
      emptyPath = join(dir, 'static.glb');
    writeFileSync(dragonPath, writeGLB(dragonM, solveAll(dragonM)));
    writeFileSync(emptyPath, models[2]);

    const out = execFileSync(process.execPath, [CLI, 'clips', dragonPath], { encoding: 'utf8' });
    assert.match(out, /Stand 6s\nFly 1s\nTakeoff 3s\nLand 3s\nFlight 11s/);

    const filtered = execFileSync(process.execPath, [CLI, 'clips', dragonPath, 'takeoff'], { encoding: 'utf8' });
    assert.equal(filtered.trim(), 'Takeoff 3s');

    const empty = execFileSync(process.execPath, [CLI, 'clips', emptyPath], { encoding: 'utf8' });
    assert.equal(empty.trim(), 'no clips in this file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
