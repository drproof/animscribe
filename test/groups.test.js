// Gleiche Glieder in einer Reihe oder im Kreis, der Fuß auf dem Kasten und der Guide dazu
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { models } from '../bench/agent62/models.mjs';
import { models as five } from '../bench/agent61/models.mjs';
import { loadBody } from '../src/any/tools.js';
import { parseBody } from '../src/any/parse.js';
import { bodyFor, exportBody, reportOf, solveClip } from '../src/any/tools.js';

const [, , bird, , ibex, anemone] = models,
  dir = mkdtempSync(join(tmpdir(), 'groups-')),
  cli = (...a) => execFileSync(process.execPath, ['bin/animscribe.js', ...a], { encoding: 'utf8' }),
  run = (model, rows) => {
    const spec = parseBody('creature from a.glb\n' + rows);
    return bodyFor(
      spec,
      () => model,
      B => {
        const S = solveClip(B, spec, spec.clips[0]);
        return { B, S, r: reportOf(B, S) };
      },
    );
  };

test('a row of equal stalks is counted through instead of split into head, left and right', () => {
  const B = loadBody(anemone);
  assert.deepEqual(Object.keys(B.chains).sort(), ['row1', 'row2', 'row3', 'row4', 'row5', 'row6']);
  assert.equal(B.faces, '+z');
  const z = k => B.coords(B.chains['row' + k].tip)[2];
  for (let k = 2; k <= 6; k++) assert.ok(z(k) < z(k - 1), 'row1 stands in front');
});

test('wave ... each: one line lets every chain swing once, one after the other', () => {
  const rows = 'clip W auto\nposes\n0 rest\n5 rest\n';
  const q = run(
    anemone,
    rows + 'wave row6..1 35 each .3 .5-4.5\nexpect motion wave row6 row5 row4 row3 row2 row1',
  );
  assert.match(q.r.text, /EXPECT 1 of 1 met/);
  assert.deepEqual(q.r.problems, []);
  const back = run(
    anemone,
    rows + 'wave row1..6 35 each .3 .5-4.5\nexpect motion wave row1 row2 row3 row4 row5 row6',
  );
  assert.match(back.r.text, /EXPECT 1 of 1 met/);
  assert.throws(() => run(anemone, rows + 'wave rows 35 each 1 .5-4.5'), /need a longer time/);
  assert.throws(() => run(anemone, rows + 'wave rows 35 each .5-4.5'), /each SECONDS/);
});

test('a table and an export from 0.63 keep their names', () => {
  const q = run(
    anemone,
    'clip W auto\nposes\n0 rest\n1 arm1.l=20,0\n2 rest\nexpect motion excursion arm1.l 5',
  );
  assert.equal(q.B.groups, false);
  assert.match(q.r.text, /OLD NAMES/);
  assert.match(q.r.text, /EXPECT 1 of 1 met/);
  const out = exportBody(q.B, [q.S], true);
  assert.ok(loadBody(out).chains['arm1.l']);
  const now = run(
      anemone,
      'faces -z\nclip W auto\nposes\n0 rest\n1 row1=20,0\n2 rest\nexpect motion excursion row1 5',
    ),
    again = loadBody(exportBody(now.B, [now.S], true));
  assert.ok(again.chains.row1);
  assert.equal(again.faces, '-z', 'the file remembers where its front is');
});

test('a foot goes up and over the edge of a box, and back the same way', () => {
  const q = run(
    ibex,
    'clip Step auto\nposes\n0 rest\n1 body=-4,0,-4 leg1.l.to=Quader.top\n1.8 hold\n2.8 rest\n3.2 hold\n' +
      'expect leg1.l.tip touches Quader 0.3cm 1-1.8\nexpect leg1.r planted\nexpect leg2.lr planted',
  );
  assert.deepEqual(q.r.problems, []);
  assert.match(q.r.text, /EXPECT 3 of 3 met/);
});

test('the guide of a four-legged animal with an object shows a clean first draft for it', () => {
  const model = join(dir, 'ibex.glb'),
    rig = join(dir, 'f.rig');
  writeFileSync(model, ibex);
  const page = cli('guide', model);
  assert.match(page, /beast from ibex\.glb/);
  assert.match(page, /leg1\.l\.to=Quader\.top/);
  writeFileSync(rig, page.split('```')[1]);
  assert.match(cli('check', rig), /READY/);
});

test('the guide takes the object it can reach, not the one in the way', () => {
  const model = join(dir, 'bird.glb');
  writeFileSync(model, bird);
  const page = cli('guide', model);
  assert.match(page, /head\.to=Kugel\.top/);
  assert.match(page, /figure clear Balken/);
  assert.doesNotMatch(page, /not clean/);
});

test('Plate.top on a sloping plate: both tips lie on the slope, one left and one right', () => {
  const q = run(
    models[3],
    'clip Press auto\nposes\n0 rest\n1 arm.lr.to=Platte.top\n1.6 hold\n2.6 rest\n3 hold\n' +
      'expect motion taps arm.l.tip Platte 1\nexpect motion taps arm.r.tip Platte 1\nexpect legs planted',
  );
  assert.deepEqual(q.r.problems, []);
});

test('a target behind another thing is taken from above, and a tip from the side touches with its skin', () => {
  const q = run(
    bird,
    'clip Peck auto\nposes\n0 rest\n1.2 head.to=Kugel\n1.4 hold\n2.6 rest\n3 hold\n' +
      'expect motion taps head.tip Kugel 1\nexpect figure clear Balken 1cm\nexpect legs planted',
  );
  assert.deepEqual(q.r.problems, []);
  const a = run(
    models[7],
    'clip Touch auto\nposes\n0 rest\n1.2 arm.r.to=Kapsel\n2 hold\n3.2 rest\nexpect motion touch arm.r.tip Kapsel',
  );
  assert.deepEqual(a.r.problems, []);
});

test('a tentacle stroking over a dome bows aside at the near rim instead of passing through it', () => {
  const q = run(
    models[1],
    'clip Dome auto\nposes\n0 rest\n1.2 head.to=0,4,24\n4 head.to=0,4,92\n4.5 hold\nexpect legs planted',
  );
  const deep = [...q.r.text.matchAll(/HIT head\/Kuppel.*?deepest ([\d.]+)cm/g)].map(m => +m[1]);
  assert.ok(
    deep.every(d => d < 3),
    'deepest ' + deep,
  );
});

test('a body that makes room for a leg stays where it is at the end of the clip instead of twitching back', () => {
  const { B, S } = run(models[1], 'clip Turn auto\nposes\n0 rest\n1 head=30,50\n1.4 hold'),
    at = t => S.frames[Math.round(t * 60)].p[B.body],
    way = [1.2, 1.25, 1.3, 1.35, 1.4].map(t => Math.hypot(...at(t).map((v, k) => v - at(1.15)[k])));
  // Vorher 1,9 cm in der letzten Zehntelsekunde
  assert.ok(Math.max(...way) < 0.005, 'moves ' + way.map(v => (100 * v).toFixed(1)));
});

test('two pairs of long feet close behind each other walk without stepping on their own heels', () => {
  const { r } = run(five[5], 'clip Walk auto\nposes\n0 rest\n~ at=0,120');
  assert.deepEqual(r.problems, []);
  assert.match(r.text, /5 steps per leg/);
});

test('a thick leg without a foot bone stands on its rim when it leans, not with the rim in the ground', () => {
  const { r } = run(models[1], 'clip Walk auto\nposes\n0 rest\n~ at=0,120');
  assert.doesNotMatch(r.text, /FLOOR|SLIDE/);
});

test('a trunk that bends down to a thing leaves the front feet where they stand', () => {
  for (const at of ['', '.top']) {
    const { r } = run(
      ibex,
      `clip Sniff auto\nposes\n0 rest\n1.2 spine.to=Quader${at}\n1.6 hold\n2.8 rest\n3.2 hold\n` +
        'expect motion touch spine.tip Quader\nexpect legs planted',
    );
    assert.deepEqual(r.problems, []);
  }
});

test('a slow walk in two rows: the hind foot does not land on the front one', () => {
  for (const rows of ['~ at=0,-50\n~ at=0,0', '~ at=0,-50\n~ at=0,-100']) {
    const { r } = run(models[3], 'clip Walk auto\nposes\n0 rest\n' + rows);
    assert.doesNotMatch(r.text, /HIT leg/);
  }
});
