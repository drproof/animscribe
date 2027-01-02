import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { body } from './creatures.js';
import { models } from '../bench/agent61/models.mjs';
import { Bin, readGLB } from '../src/gltf.js';
import { openBody, exportBody, checkBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';

// Append a custom static mesh (cylinder or tilted prism) as a named thing to a GLB
function addThing(bytes, name, pos, tri) {
  const { g, bin } = readGLB(bytes),
    b = new Bin(g, bin),
    m =
      g.meshes.push({
        name,
        primitives: [
          {
            attributes: { POSITION: b.f32(pos, 'VEC3', true) },
            indices: b.add(new Uint16Array(tri), 'SCALAR', 5123),
          },
        ],
      }) - 1,
    n = g.nodes.push({ name, mesh: m }) - 1;
  g.scenes[0].nodes.push(n);
  return Buffer.from(b.glb());
}

// Horizontal cylinder centered at [cx, cy, cz] along Z with radius r and length L
function cylinderThing(bytes, name, [cx, cy, cz], r, L, segs = 24) {
  const pos = [],
    tri = [],
    z0 = cz - L / 2,
    z1 = cz + L / 2;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * 2 * Math.PI,
      x = cx + r * Math.cos(a),
      y = cy + r * Math.sin(a);
    pos.push([x, y, z0], [x, y, z1]);
  }
  const c0 = pos.push([cx, cy, z0]) - 1,
    c1 = pos.push([cx, cy, z1]) - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs,
      a0 = i * 2,
      a1 = a0 + 1,
      b0 = j * 2,
      b1 = b0 + 1;
    tri.push(a0, b0, a1, b0, b1, a1);
    tri.push(c0, b0, a0);
    tri.push(c1, a1, b1);
  }
  return addThing(bytes, name, pos, tri);
}

// Box rotated around Z by deg degrees, centered at [cx, cy, cz]
function tiltedBoxThing(bytes, name, [cx, cy, cz], [w, h, d], deg) {
  const rad = (deg * Math.PI) / 180,
    co = Math.cos(rad),
    si = Math.sin(rad),
    P = [];
  for (const x of [-w / 2, w / 2])
    for (const y of [-h / 2, h / 2])
      for (const z of [-d / 2, d / 2]) P.push([cx + x * co - y * si, cy + x * si + y * co, cz + z]);
  const tri = [
    0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7,
    5,
  ];
  return addThing(bytes, name, P, tri);
}

const roundtrip = (B, clips) => {
  const o = openBody(exportBody(B, clips, true));
  return { B: o.B, s: o.clips[0] };
};

test('curved sweep eliminates gaps on archived dual-sphere rig e/3.rig', () => {
  const src = readFileSync(new URL('../bench/agent61/e/3.rig', import.meta.url), 'utf8'),
    { B, clips } = openBody(src, () => models[2]),
    r = checkBody(B, clips[0]);
  assert.deepEqual(r.problems, []);
  assert.doesNotMatch(r.text, /MOTION head\.tip to (Klein|Gross)/);
  assert.match(completion(r), /^READY/);
  const o = roundtrip(B, clips),
    r2 = checkBody(o.B, o.s);
  assert.deepEqual(r2.problems, []);
  assert.doesNotMatch(r2.text, /MOTION head\.tip to (Klein|Gross)/);
});

test('two-waypoint sweep glides tightly over two spheres without manual arc keys', () => {
  const src = [
      'creature from model.glb',
      'clip TwoPoint auto',
      'poses',
      '0 rest',
      '.8 head.to=-24,55,82',
      '1.8 head.to=-14,55,82',
      '2.4 head.to=0,64,84',
      '3.0 head.to=11,55,85',
      '4.2 head.to=31,55,85',
      '5.0 rest',
      'expect head.tip touches Klein 0.3cm .8-1.8',
      'expect head.tip touches Gross 0.3cm 3-4.2',
      'expect motion sequence head.tip Klein Gross',
    ].join('\n'),
    { B, clips } = openBody(src, () => models[2]),
    r = checkBody(B, clips[0]);
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
  const o = roundtrip(B, clips),
    r2 = checkBody(o.B, o.s);
  assert.deepEqual(r2.problems, [], r2.text);
});

test('articulated arm sweeps flush across a horizontal curved cylinder barrel', () => {
  const base = body([
      ['Rumpf', null, [0, 0.55, 0], 0.14, [0, 0.8, 0], 0.12],
      ['BeinVL', 'Rumpf', [0.18, 0.45, 0.18], 0.05],
      ['FussVL', 'BeinVL', [0.18, 0.2, 0.22], 0.045, [0.18, 0, 0.26], 0.045],
      ['BeinVR', 'Rumpf', [-0.18, 0.45, 0.18], 0.05],
      ['FussVR', 'BeinVR', [-0.18, 0.2, 0.22], 0.045, [-0.18, 0, 0.26], 0.045],
      ['BeinHL', 'Rumpf', [0.18, 0.45, -0.18], 0.05],
      ['FussHL', 'BeinHL', [0.18, 0.2, -0.18], 0.045, [0.18, 0, -0.18], 0.045],
      ['BeinHR', 'Rumpf', [-0.18, 0.45, -0.18], 0.05],
      ['FussHR', 'BeinHR', [-0.18, 0.2, -0.18], 0.045, [-0.18, 0, -0.18], 0.045],
      ['Arm0', 'Rumpf', [0.18, 0.72, 0.05], 0.04],
      ['Arm1', 'Arm0', [0.24, 0.76, 0.35], 0.036],
      ['Arm2', 'Arm1', [0.2, 0.72, 0.65], 0.032, [0.16, 0.66, 0.86], 0.026],
    ]),
    // Horizontal barrel along Z at x=0, y=0.48, z=0.82, radius 0.11m, length 0.30m
    glb = cylinderThing(base, 'Rolle', [0, 0.48, 0.82], 0.11, 0.3),
    src = [
      'creature from model.glb',
      'clip SweepCyl auto',
      'poses',
      '0 rest',
      '.9 head.to=-9,57,82',
      '2.1 head.to=-27,57,82',
      '3.0 rest',
      'expect head.tip touches Rolle 0.3cm .9-2.1',
      'expect legs planted',
    ].join('\n'),
    { B, clips } = openBody(src, () => glb),
    r = checkBody(B, clips[0]);
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
  const o = roundtrip(B, clips),
    r2 = checkBody(o.B, o.s);
  assert.deepEqual(r2.problems, [], r2.text);
});

test('tentacle sweeps over a dome while staying clear of a nearby obstacle', () => {
  const glb = body(
      [
        ['Sockel', null, [0, 0.15, 0], 0.16, [0, 0.45, 0], 0.14],
        ['T0', 'Sockel', [0, 0.45, 0.06], 0.035],
        ['T1', 'T0', [0, 0.68, 0.25], 0.03],
        ['T2', 'T1', [0, 0.75, 0.52], 0.026],
        ['T3', 'T2', [0, 0.68, 0.76], 0.022, [0, 0.6, 0.94], 0.018],
      ],
      {
        things: [
          ['Kuppel', [0, 0.42, 0.85], 0.1],
          ['Sperre', [-0.26, 0.55, 0.85], [0.1, 0.16, 0.12]],
        ],
      },
    ),
    src = [
      'creature from model.glb',
      'clip SweepDome auto',
      'poses',
      '0 rest',
      '.9 spine.to=-7,51,85',
      '2.1 spine.to=7,51,85',
      '3.0 rest',
      'expect spine.tip touches Kuppel 0.3cm .9-2.1',
      'expect spine clear Sperre 2cm',
    ].join('\n'),
    { B, clips } = openBody(src, () => glb),
    r = checkBody(B, clips[0]);
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
});

test('probe glides flush along a slanted ramp face', () => {
  const base = body([
      ['Sockel', null, [0, 0.15, 0], 0.15, [0, 0.5, 0], 0.13],
      ['H0', 'Sockel', [0, 0.5, 0.05], 0.035],
      ['H1', 'H0', [0, 0.72, 0.28], 0.03],
      ['H2', 'H1', [0, 0.74, 0.56], 0.026, [0, 0.66, 0.8], 0.022],
    ]),
    // Box tilted 25 deg around Z, top surface rises toward +X
    glb = tiltedBoxThing(base, 'Rampe', [0, 0.46, 0.78], [0.36, 0.1, 0.22], 25),
    src = [
      'creature from model.glb',
      'clip SweepRamp auto',
      'poses',
      '0 rest',
      '.9 spine.to=-12,48,78',
      '2.1 spine.to=12,59,78',
      '3.0 rest',
      'expect spine.tip touches Rampe 0.3cm .9-2.1',
    ].join('\n'),
    { B, clips } = openBody(src, () => glb),
    r = checkBody(B, clips[0]);
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
  const o = roundtrip(B, clips),
    r2 = checkBody(o.B, o.s);
  assert.deepEqual(r2.problems, [], r2.text);
});
