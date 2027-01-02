import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { select } from '../bin/select.js';
import { body } from './creatures.js';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'animscribe-select-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runDir(out) {
  const entries = readdirSync(out);
  assert.equal(entries.length, 1);
  return join(out, entries[0]);
}

test('select ranks figure poses variants by GLB unrest and writes winner.glb', () => {
  withTempDir(dir => {
    const rig = join(dir, 'wave.rig'),
      out = join(dir, 'out');
    writeFileSync(
      rig,
      [
        'figure h 1.75',
        'clip Greet auto',
        'poses',
        '0 stand',
        '.5 wave',
        '.7 wave hand.r+=14,0,0',
        '.9 wave hand.r+=-10,0,0',
        '1.1 wave hand.r+=14,0,0',
        '1.4 wave',
        '2.1 stand',
        'expect foot.lr planted',
      ].join('\n'),
    );
    const code = select(rig, 'Greet', out);
    assert.equal(code, 0);
    const res = runDir(out),
      ranking = JSON.parse(readFileSync(join(res, 'ranking.json'), 'utf8'));
    assert.equal(ranking.metric, 'GLB unrest');
    assert.ok(ranking.winner, 'expected a winning variant');
    assert.ok(ranking.rows.length >= 4);
    for (const r of ranking.rows) assert.ok(Number.isFinite(r.score), `finite unrest for ${r.label}`);
    const valid = ranking.rows.filter(r => r.ok);
    assert.equal(
      ranking.winner,
      valid.sort((a, b) => a.score - b.score)[0].label,
      'winner has lowest GLB unrest among valid candidates',
    );
    assert.ok(existsSync(join(res, 'winner.glb')));
    assert.ok(existsSync(join(res, 'compare.html')));
  });
});

test('select returns exit 2 and no winner when an expectation rules out every variant', () => {
  withTempDir(dir => {
    const rig = join(dir, 'fail.rig'),
      out = join(dir, 'out');
    writeFileSync(
      rig,
      [
        'figure h 1.75',
        'clip Stay auto',
        'poses',
        '0 stand',
        '.8 wave',
        '1.6 stand',
        'expect hips.z >5 end',
      ].join('\n'),
    );
    const code = select(rig, 'Stay', out);
    assert.equal(code, 2);
    const res = runDir(out),
      ranking = JSON.parse(readFileSync(join(res, 'ranking.json'), 'utf8'));
    assert.equal(ranking.winner, null);
    assert.ok(ranking.rows.every(r => !r.ok));
    assert.ok(!existsSync(join(res, 'winner.glb')));
    assert.ok(existsSync(join(res, 'compare.html')));
  });
});

test('select ranks chain with fit by source sole slide', () => {
  withTempDir(dir => {
    const rig = join(dir, 'chain.rig'),
      out = join(dir, 'out');
    writeFileSync(
      rig,
      [
        'figure h 1.75',
        'clip Stand 2 loop',
        'idle',
        'clip Walk 1.1 loop',
        'gait walk',
        'clip Scene 8',
        'chain Stand .8 Walk 1.8 Stand fit',
      ].join('\n'),
    );
    const code = select(rig, 'Scene', out);
    assert.equal(code, 0);
    const res = runDir(out),
      ranking = JSON.parse(readFileSync(join(res, 'ranking.json'), 'utf8'));
    assert.equal(ranking.metric, 'source sole slide (cm/s)');
    assert.ok(ranking.winner);
    assert.ok(ranking.rows.length >= 6);
    assert.ok(existsSync(join(res, 'winner.glb')));
  });
});

test('select with --horizontal picks the head pivot axis matching keyed yaw', () => {
  withTempDir(dir => {
    const model = join(dir, 'head.glb'),
      rig = join(dir, 'look.rig'),
      out = join(dir, 'out');
    writeFileSync(
      model,
      body([
        ['Rumpf', null, [0, 0.8, 0], 0.16, [0, 1.1, 0], 0.12],
        ['Hals', 'Rumpf', [0, 1.1, 0], 0.06],
        ['Kopf', 'Hals', [0, 1.25, 0], 0.1, [0, 1.25, 0.25], 0.06],
        ['BeinL', 'Rumpf', [0.12, 0.72, 0], 0.06],
        ['FussL', 'BeinL', [0.12, 0.35, 0], 0.05, [0.12, 0, 0.04], 0.05],
        ['BeinR', 'Rumpf', [-0.12, 0.72, 0], 0.06],
        ['FussR', 'BeinR', [-0.12, 0.35, 0], 0.05, [-0.12, 0, 0.04], 0.05],
      ]),
    );
    writeFileSync(
      rig,
      [
        'creature from head.glb',
        'role head head Kopf x',
        'clip Look auto',
        'poses',
        '0 rest',
        '1 head=30,0',
        '1.5 hold',
        '2.5 rest',
      ].join('\n'),
    );
    const code = select(rig, 'Look', out, true);
    assert.equal(code, 0);
    const res = runDir(out),
      ranking = JSON.parse(readFileSync(join(res, 'ranking.json'), 'utf8'));
    assert.equal(ranking.metric, 'max gaze error (deg)');
    assert.equal(ranking.winner, 'axisy');
    const winRow = ranking.rows.find(r => r.label === 'axisy');
    assert.ok(winRow.ok && winRow.score <= 10);
    assert.ok(existsSync(join(res, 'winner.glb')));
  });
});
