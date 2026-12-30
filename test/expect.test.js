// Forderungen aus der Aufgabe als Zeile, gemessen am sichtbaren Netz
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, solveAll, check, writeGLB } from '../src/index.js';

const ask = (src, ...lines) => {
  const M = load(src + lines.map(l => `expect ${l}\n`).join('')),
    r = check(M, solveAll(M).at(-1));
  return { ...r, say: r.expected.map(e => e.line), ok: r.expected.map(e => e.ok) };
};
const BOX = `figure h 1.8
part Box box .4,.4,.4 at 0,1.2,.75
clip A 2
idle
ik palm.r 0:-.2,1.1,.2 .9:-.05,1.2,.45 1.1:-.05,1.2,.45 2:-.2,1.1,.2
`;

test('expect answers touch, time and depth with a number', () => {
  const { say, ok, text } = ask(
    BOX,
    'fist.r touches Box 12cm 1',
    'fist.r touches Box 2',
    'fist.l touches Box',
    'fist.r clear Box 12cm',
    'figure clear Box.front 1cm',
  );
  assert.deepEqual(ok.slice(0, 4), [true, false, false, true], say.join('\n'));
  assert.match(say[1], /^NO fist\.r touches Box 2: [\d.]+cm away at 2, nearest [\d.]+cm at/);
  assert.match(say[2], /never, nearest/);
  assert.match(text, /EXPECT \d of 5 met/);
  // Was nicht erfüllt ist, zählt als Befund und bestimmt so auch die Wahl eines Clips
  assert.ok(check(load(BOX), solveAll(load(BOX))[0]).problems.every(l => !/^NO/.test(l)));
});

test('expect measures between two frames, an exact time is not rounded', () => {
  const src = `figure h 1.8
part Ball ball .05 at 0,1,1 free
clip A 1 fps 10
idle
Ball.x 0:0 1:1 lin
`;
  const { say, ok } = ask(
    src,
    'Ball.x .34...36 .35',
    'Ball speed .95..1.05 .5',
    'Ball.x >.5 .2-.9',
    'Ball tilt <1',
  );
  assert.deepEqual(ok, [true, true, false, true], say.join('\n'));
  assert.match(say[2], /0\.2m at 0\.2/);
});

test('expect: still, planted, above, stands and length', () => {
  const src = `figure h 1.8
clip A 3
idle breath 0 sway 0
arm.lr.flex .5:0 1.2:170 2:170 2.5:0
`;
  const { say, ok } = ask(
    src,
    'foot.lr planted',
    'feet planted end',
    'figure still last .2',
    'hand.lr above head 1.6',
    'hand.lr above head .2',
    'stands end',
    'length 2..4',
    'hand.l still 0-1.2',
    'head.top 1.7..1.95',
  );
  assert.deepEqual(ok, [true, true, true, true, false, true, true, false, true], say.join('\n'));
  const crouch = ask(
    'figure h 1.8\nclip A 1\nidle\nhips.y 0:0 .8:-.45\nplant foot.lr\n',
    'stands end',
    'stands start',
  );
  assert.deepEqual(crouch.ok, [false, true], crouch.say.join('\n'));
  // Ein gleitender Fuß fällt auf
  const slide = ask('figure h 1.8\nclip A 1\nhips.x 0:0 1:.3\n', 'foot.l planted');
  assert.match(slide.say[0], /^NO foot\.l planted: slides (2\d|3\d)/);
});

test('expect: mistakes in the line are explained', () => {
  const src = 'figure h 1.8\nclip A 1\nidle\n';
  assert.throws(() => ask(src, 'hand.l touches Box .05 .6'), /write the distance with its unit/);
  assert.throws(() => ask(src, 'hand.l grabs Box'), /unknown "grabs"/);
  const { say } = ask(src, 'hand.l touches Wall', 'Cup.y <1', 'hips.y >.5 4');
  assert.match(say[0], /no part or joint "Wall"/);
  assert.match(say[1], /no part or joint "Cup"/);
  assert.match(say[2], /ends at 1s/);
});

test('expect works on a character file and from the command line', () => {
  const own = load('figure h 1.8\nclip Wave 1.5\nidle\narm.l.abd 0:9 .7:120 1.5:9\n'),
    bytes = Buffer.from(writeGLB(own, solveAll(own))),
    dir = mkdtempSync(join(tmpdir(), 'animscribe-'));
  try {
    writeFileSync(join(dir, 'c.glb'), bytes);
    writeFileSync(
      join(dir, 'a.rig'),
      'figure from c.glb\nclip A auto\nmotion Wave\nexpect hand.l.y >1.5 .7\n',
    );
    const bin = fileURLToPath(new URL('../bin/animscribe.js', import.meta.url)),
      r = spawnSync(process.execPath, [bin, 'check', join(dir, 'a.rig'), '-e', 'hand.l above head start'], {
        encoding: 'utf8',
      });
    assert.match(r.stdout, /OK hand\.l\.y >1\.5 \.7: 1\.\d+m/);
    assert.match(r.stdout, /NO hand\.l above head start/);
    assert.equal(r.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('expect touches: too deep inside is not a touch', () => {
  const src =
      'figure h 1.8\npart Box box .4,.4,.4 at 0,.2,0\npart Pin box .1,.1,.3 at 0,.2,.25 free\nclip A 1\nidle\n',
    { ok, say } = ask(src, 'Pin touches Box .5', 'Pin touches Box 12cm .5', 'Pin touches Box 0-1');
  assert.deepEqual(ok, [false, true, false], say.join('\n'));
  assert.match(say[0], /cm deep at 0\.5/);
  assert.match(say[2], /deep .* more than 2\.5cm/);
});
