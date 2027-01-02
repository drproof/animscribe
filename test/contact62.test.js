import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { body } from './creatures.js';
import { models } from '../bench/agent61/extra.mjs';
import { models as eight } from '../bench/agent61/models.mjs';
import { openBody, exportBody, checkBody, loadBody } from '../src/any/tools.js';
import { bodyGuide } from '../src/any/guide.js';
import { completion } from '../src/any/command.js';
import { add, sub, qrot, dist } from '../src/math.js';

const rig = rows => 'creature from model.glb\nclip A auto\nposes\n' + rows;
const again = (B, clips) => {
  const o = openBody(exportBody(B, clips, true));
  return { B: o.B, s: o.clips[0] };
};
const tip = (B, f, name) => {
  const c = B.chains[name],
    j = c.joints.at(-1);
  return add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)));
};
const at = (s, t) => s.frames[s.times.findIndex(x => x >= t - 1e-6)];

test('planted in a time window follows the skin, not whichever corner is lowest', () => {
  const src = rig('0 rest\n1 body=0,-3,0\n1.5 hold\n2.5 rest\nexpect legs planted .8-1.6'),
    { B, clips } = openBody(src.replace('clip', 'kind head2 leg\nclip'), () => models[2]);
  assert.deepEqual(checkBody(B, clips[0]).problems, []);
  const o = again(B, clips);
  assert.ok(o.s.clip.expect.some(e => e.a[1] === 'planted'));
  assert.deepEqual(checkBody(o.B, o.s).problems, []);
  // Real sliding inside the window: 5cm between .8 and 1.6
  o.s.frames.forEach((f, i) => {
    const x = 0.05 * Math.min(1, Math.max(0, (o.s.times[i] - 0.8) / 0.8));
    f.p = f.p.map(p => [p[0] + x, p[1], p[2]]);
  });
  assert.match(checkBody(o.B, o.s).problems.join(' '), /planted.*it moves 5cm/);
});

const arm = (n, x) => [
  [n + '0', 'Rumpf', [x, 0.9, 0], 0.05],
  [n + '1', n + '0', [x * 1.4, 1.05, 0.35], 0.05],
  [n + '2', n + '1', [x * 1.3, 0.92, 0.7], 0.05, [x * 1.2, 0.78, 0.87], 0.05],
];
const reacher = body(
  [['Rumpf', null, [0, 0, 0], 0.16, [0, 1, 0], 0.12], ...arm('L', 0.25), ...arm('R', -0.25)],
  {
    things: [['Tisch', [0, 0.6, 0.85], [1.2, 0.1, 0.5]]],
  },
);
const goals = '\nexpect motion touch arm.l.tip Tisch\nexpect motion touch arm.r.tip Tisch';

test('a tip on a table stays put when another joins or leaves', () => {
  const L = 'arm.l.to=Tisch.top',
    R = 'arm.r.to=Tisch.top';
  for (const [rows, a, b] of [
    [`0 rest\n1 ${L}\n1.5 hold\n2.3 ${L} ${R}\n2.7 hold\n3.7 rest`, 1.1, 2.6],
    [`0 rest\n1 ${L}\n1.5 hold\n2.3 hold ${R}\n2.7 hold\n3.7 rest`, 1.1, 2.6],
    [`0 rest\n1 ${L} ${R}\n1.4 hold\n2.2 ${L}\n2.7 hold\n3.7 rest`, 1.1, 2.6],
  ]) {
    const { B, clips } = openBody(rig(rows + goals), () => reacher),
      s = clips[0];
    assert.deepEqual(checkBody(B, s).problems, [], rows);
    const spot = tip(B, at(s, a), 'arm.l');
    for (const [i, f] of s.frames.entries())
      if (s.times[i] >= a && s.times[i] <= b)
        assert.ok(dist(tip(B, f, 'arm.l'), spot) < 0.01, rows + s.times[i]);
  }
});

test('two tips at once on one table keep apart', () => {
  const { B, clips } = openBody(
    rig('0 rest\n1 arm.lr.to=Tisch.top\n1.4 hold\n2.4 rest' + goals),
    () => reacher,
  );
  assert.deepEqual(checkBody(B, clips[0]).problems, []);
  const f = at(clips[0], 1.2);
  assert.ok(dist(tip(B, f, 'arm.l'), tip(B, f, 'arm.r')) > 0.2);
});

test('a path written as body offsets on a turned body is not READY', () => {
  const archived = readFileSync(new URL('../bench/agent61/b/4.rig', import.meta.url), 'utf8');
  for (const src of [
    archived,
    readFileSync(new URL('../bench/agent61/c/4.rig', import.meta.url), 'utf8'),
    rig(
      '0 rest\n1.6 body=25,-55,110 face=50\n2.4 body=85,-90,125 face=100\n3.2 body=140,-110,95 face=130\n3.6 hold',
    ),
  ]) {
    const { B, clips } = openBody(src, () => models[3]),
      r = checkBody(B, clips[0]);
    assert.match(r.text, /MOTION body travels sideways or backwards.*at=LEFT,FORWARD/);
    assert.match(completion(r), /^REVIEW/);
  }
  for (const src of [
    readFileSync(new URL('../bench/agent61/e/12.rig', import.meta.url), 'utf8'),
    rig(
      '0 rest\n1.6 at=25,110 face=50 body=0,-55,0\n2.4 at=85,125 face=100 body=0,-90,0\n3.2 at=140,95 face=130 body=0,-110,0\n3.6 hold',
    ),
    // Backwards on purpose
    rig('0 rest\n2 at=0,-120\n2.4 hold'),
  ]) {
    const { B, clips } = openBody(src, () => models[3]);
    assert.doesNotMatch(checkBody(B, clips[0]).text, /MOTION body/);
  }
});

test('the guide of a floating body says how to write a path', () => {
  const g = bodyGuide(loadBody(models[3]), 'model.glb');
  assert.match(g, /Path: at=LEFT,FORWARD.*body offsets turn with face/);
  assert.doesNotMatch(bodyGuide(loadBody(eight[5]), 'model.glb'), /Path:/);
});
