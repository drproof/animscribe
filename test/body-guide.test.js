import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { tripod } from '../bench/body-workflow/fixtures.mjs';
import { griffin, walker } from './creatures.js';
import { resolve } from 'node:path';

const cli = (...args) => execFileSync(process.execPath, ['bin/animscribe.js', ...args], { encoding: 'utf8' });
test('guide inspects one model and requires a selection for multiple GLBs', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'guide-auto-'));
  const guide = () =>
    execFileSync(process.execPath, [resolve('bin/animscribe.js'), 'guide'], { cwd, encoding: 'utf8' });
  writeFileSync(join(cwd, 'one.glb'), griffin());
  assert.match(guide(), /creature from one.glb/);
  writeFileSync(join(cwd, 'two.glb'), walker());
  assert.match(guide(), /guide model.glb/);
  assert.match(cli('guide', join(cwd, 'two.glb')), /creature from two.glb/);
});
test('one model guide provides the chain inventory and a runnable starting point', () => {
  const dir = mkdtempSync(join(tmpdir(), 'body-guide-'));
  const model = join(dir, 'pet.glb'),
    rig = join(dir, 'pet.rig');
  writeFileSync(model, tripod);
  assert.match(cli('guide'), /guide body model.glb/);
  const page = cli('guide', 'body', model);
  assert.match(page, /nose0/);
  assert.match(page, /head.to=Fruit.top/);
  assert.doesNotMatch(page, /animscribe pose|guide creatures/);
  assert.ok(page.length < cli('guide', 'body', '--full').length);
  writeFileSync(rig, page.split('```')[1]);
  const result = cli('check', rig);
  assert.match(result, /EXPECT 1 of 1 met/);
  assert.match(result, /READY/);
});
import * as C from './creatures.js';
import { octo } from '../bench/body-workflow/fixtures.mjs';
import { loadBody } from '../src/any/tools.js';
import { bodyGuide } from '../src/any/guide.js';

test('model templates work without renaming chains or editing poses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'templates-'));
  const rig = join(dir, 'test.rig');
  for (const bytes of [
    octo,
    C.prober({ things: [['Button', [0.25, 0.9, 0.75], 0.05]] }),
    C.spider(),
    C.griffin(),
    C.snake(),
    C.hopper(),
    C.walker(),
    C.centipede(),
    C.looper(),
  ]) {
    writeFileSync(join(dir, 'model.glb'), bytes);
    const page = bodyGuide(loadBody(bytes), 'model.glb');
    if (bytes === octo) assert.match(page, /tentacle1.to=Pearl.top/);
    writeFileSync(rig, page.split('```')[1]);
    assert.match(cli('check', rig), /READY/);
  }
});
