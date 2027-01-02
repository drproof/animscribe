// Ein verfehltes Ziel nennt die fertige Änderung, und `fix` schreibt sie hinein, wenn sie hilft
import test from 'node:test';
import assert from 'node:assert/strict';
import { models } from '../bench/agent62/models.mjs';
import { fixBody, moveRows, openBody, checkBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';

const meerkat = models[7],
  rig = (rows, goals) =>
    `creature from model.glb\nclip T auto\nposes\n0 rest\n${rows}\n2.8 rest\n3.1 hold\n${goals}`,
  check = src => {
    const { B, clips } = openBody(src, () => meerkat);
    return checkBody(B, clips[0]);
  };

test('an arm that does not rise far enough: the report names the higher place, fix writes it in', () => {
  const src = rig('1.2 arm.l.to=58,64,6\n1.6 hold', 'expect motion rise arm.l 30'),
    r = check(src);
  assert.match(
    r.text,
    /MISS motion rise arm\.l 30: 12cm short, 18cm at [\d.]+ -> `arm\.l\.to=58,77\.\d,6` in row 1\.2/,
  );
  assert.match(completion(r), /^FIX .*animscribe fix/);
  const f = fixBody(src, () => meerkat);
  assert.match(f.src, /arm\.l\.to=58,77\.\d,6/);
  assert.match(completion(f.reports[0]), /^READY/);
});

test('the same with angles instead of a place', () => {
  const src = rig('1.2 arm.l=0,20\n1.6 hold', 'expect motion rise arm.l 25');
  assert.match(check(src).text, /short, .* -> `arm\.l=0,[\d.]+` in row 1\.2/);
  assert.deepEqual(fixBody(src, () => meerkat).reports[0].problems, []);
});

test('a hand that misses a thing or sinks into it is led onto its surface', () => {
  for (const place of ['-2,60,30', '-10,66,36']) {
    const src = rig(
        `1.2 arm.r.to=${place}\n1.6 hold`,
        'expect motion touch arm.r.tip Kapsel\nexpect arm.r.tip touches Kapsel 0.5cm 1.2-1.6',
      ),
      f = fixBody(src, () => meerkat);
    assert.match(check(src).text, /MISS motion touch .* -> `arm\.r\.to=Kapsel` in row 1\.2/);
    assert.match(f.src, /1\.2 arm\.r\.to=Kapsel/);
    assert.deepEqual(f.reports[0].problems, []);
  }
});

test('a stroke keeps its own places: no row of it is replaced by the name of the thing', () => {
  const r = check(
    rig('1 arm.r.to=-10,66,36\n1.6 arm.r.to=-14,66,36\n2 hold', 'expect arm.r.tip touches Kapsel 0.1cm 1-2'),
  );
  assert.doesNotMatch(r.text, /arm\.r\.to=Kapsel/);
});

test('a stroke that ends out of reach: the body comes nearer, and the dome is stroked from foot to foot', () => {
  const src =
      'creature from model.glb\nclip T auto\nposes\n0 rest\n1.2 head.to=0,4,24\n4 head.to=0,4,92\n4.5 hold\n' +
      'expect head.tip touches Kuppel 0.3cm 1.2-4.5\nexpect legs planted',
    f = fixBody(src, () => models[1]);
  assert.match(f.src, /4 head\.to=0,4,92 body=0,-8,8/);
  assert.deepEqual(f.reports[0].problems, []);
});

test('`+.5` is half a second after the row before, also after `~`, and moves along when fix makes room', () => {
  const src =
      'creature from model.glb\nclip T auto\nposes\n0 rest\n~ at=0,20\n+.3 hold\n+1 arm.r=0,20\n+.4 hold',
    { clips } = openBody(src, () => meerkat),
    t = clips[0].rows.map(r => r.t);
  assert.ok(
    Math.abs(t[2] - t[1] - 0.3) < 1e-3 &&
      Math.abs(t[3] - t[2] - 1) < 1e-3 &&
      Math.abs(t[4] - t[3] - 0.4) < 1e-3,
  );
  const moved = moveRows(src, clips[0], clips[0].rows[3], 0.5);
  assert.match(moved, new RegExp(`\n${+(t[3] + 0.5).toFixed(6)} arm\\.r=0,20\n\\+\\.4 hold$`));
});
