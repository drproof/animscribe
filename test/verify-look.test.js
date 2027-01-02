import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyTimes } from '../bin/verify.js';
import { models } from '../bench/agent61/models.mjs';
import { openBody, exportBody, pathBody } from '../src/any/tools.js';

const CLI = fileURLToPath(new URL('../bin/animscribe.js', import.meta.url));
const round = L => L.map(v => +v.toFixed(4));

test('verifyTimes samples the end window for "last N" and "end" findings', () => {
  assert.deepEqual(round(verifyTimes(['MISS figure still last .3: moves 67.7cm'], 3.6)), [3.3, 3.45, 3.6]);
  assert.deepEqual(round(verifyTimes(['NO figure still last .2: moves 8cm'], 2)), [1.8, 1.9, 2]);
  assert.deepEqual(round(verifyTimes(['MISS hips.z 2..3 end: 1.4'], 4)), [3.9, 3.95, 4]);
  assert.deepEqual(round(verifyTimes(['MISS head.y >1 start: 0.5'], 4)), [0, 0.05, 0.1]);
  assert.deepEqual(
    round(verifyTimes(['HIT toe.l/Table t=1.02-1.58 deepest 6cm at 1.08'], 4)),
    [1.03, 1.08, 1.13],
  );
  assert.deepEqual(
    round(verifyTimes(['NO figure still last .2: moves 16.4cm (toe.r) by 3.58'], 3.6)),
    [3.53, 3.58, 3.6],
  );
  assert.deepEqual(
    round(verifyTimes(['MISS motion taps arm.l.tip Table 3: arm.l.tip enters Table by 1.0mm at 0.68s'], 4)),
    [0.63, 0.68, 0.73],
  );
  assert.deepEqual(round(verifyTimes(['MISS unknown finding'], 4)), [1.95, 2, 2.05]);
});

test('look and pathBody accept the same .tip, group and thing names as check', () => {
  const src = [
      'creature from model.glb',
      'clip Sweep auto',
      'poses',
      '0 rest',
      '1 head.to=Klein.top',
      '1.5 hold',
      '2.5 rest',
    ].join('\n'),
    { B, clips } = openBody(src, () => models[2]),
    s = clips[0];
  const a = pathBody(B, s, { names: ['head'], times: [1] }),
    b = pathBody(B, s, { names: ['head.tip'], times: [1] });
  assert.equal(a.split('\n')[2], b.split('\n')[2], 'head and head.tip report identical tip coordinates');
  assert.match(b, /\nt head\.tip\n/);
  const group = pathBody(B, s, { names: ['body', 'arm.lr.tip', 'Klein'], times: [0, 1] });
  assert.match(group, /\nt body (arm\.[lr]\.tip ){2}Klein\n/);
  assert.throws(() => pathBody(B, s, { names: ['missing.tip'], times: [1] }), /no chain "missing\.tip"/);
});

test('CLI look works on .rig and .glb with .tip names with or without clip name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'animscribe-look-'));
  try {
    const model = join(dir, 'model.glb'),
      rig = join(dir, 'f.rig'),
      out = join(dir, 'out.glb');
    writeFileSync(model, models[2]);
    const src = 'creature from model.glb\nclip Touch auto\nposes\n0 rest\n1 head.to=Klein.top\n2 rest\n';
    writeFileSync(rig, src);
    const { B, clips } = openBody(src, () => models[2]);
    writeFileSync(out, exportBody(B, clips, true));

    const onRig = execFileSync(process.execPath, [CLI, 'look', rig, '0,1', 'Touch', 'head.tip', 'Klein'], {
      encoding: 'utf8',
    });
    assert.match(onRig, /Touch 2s\nt head\.tip Klein\n/);

    const onGlbNoClip = execFileSync(process.execPath, [CLI, 'look', out, '1', 'head.tip', 'arm.lr.tip'], {
      encoding: 'utf8',
    });
    assert.match(onGlbNoClip, /Touch 2s\nt head\.tip (arm\.[lr]\.tip ?){2}\n/);

    const onGlbWithClip = execFileSync(process.execPath, [CLI, 'look', out, '1', 'Touch', 'head.tip'], {
      encoding: 'utf8',
    });
    assert.match(onGlbWithClip, /Touch 2s\nt head\.tip\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
