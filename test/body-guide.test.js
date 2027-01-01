import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { tripod } from '../bench/body-workflow/fixtures.mjs';

const cli = (...args) => execFileSync(process.execPath, ['bin/animscribe.js', ...args], { encoding: 'utf8' });
test('one model guide provides the chain inventory and a runnable starting point', () => {
  const dir = mkdtempSync(join(tmpdir(), 'body-guide-'));
  const model = join(dir, 'pet.glb'), rig = join(dir, 'pet.rig');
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
