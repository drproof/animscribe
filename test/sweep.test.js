import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { body } from './creatures.js';
import { models } from '../bench/agent61/models.mjs';
import { Bin, readGLB } from '../src/gltf.js';
import { openBody, loadBody, exportBody, checkBody, pathBody } from '../src/any/tools.js';
import { bodyGuide } from '../src/any/guide.js';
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

// Two arms before a table, a ball or a crate
const TABLE = [['Tisch', [0, 0.6, 0.85], [1, 0.1, 0.5]]],
  BALL = [['Kugel', [0.2, 0.7, 0.85], 0.15]];
function hands(things, rows, expect = []) {
  const arm = (n, x) => [
      [`${n}0`, 'Rumpf', [x, 0.9, 0], 0.05],
      [`${n}1`, `${n}0`, [1.4 * x, 1.05, 0.35], 0.05],
      [`${n}2`, `${n}1`, [1.3 * x, 0.92, 0.7], 0.05, [1.2 * x, 0.78, 0.875], 0.05],
    ],
    glb = body([['Rumpf', null, [0, 0, 0], 0.16, [0, 1, 0], 0.12], ...arm('L', 0.25), ...arm('R', -0.25)], {
      things,
    }),
    src = ['creature from model.glb', 'clip X auto', 'poses', ...rows, ...expect.map(e => `expect ${e}`)],
    { B, clips } = openBody(src.join('\n'), () => glb);
  return { B, s: clips[0], r: checkBody(B, clips[0]) };
}
const tipPath = (B, s) =>
  pathBody(B, s, { names: ['arm.l'], step: 0.05 })
    .split('\n')
    .slice(2)
    .map(l => l.split(' '))
    .map(([t, p]) => [+t, ...p.split(',').map(Number)]);

test('a hand that hovers over a table is not pulled onto it', () => {
  const { B, s, r } = hands(TABLE, ['0 rest', '1 arm.l.to=40,71,85', '2.2 arm.l.to=5,71,85', '3.2 rest']);
  assert.match(completion(r), /^READY/);
  for (const [t, , y] of tipPath(B, s))
    if (t >= 1 && t <= 2.2) assert.ok(Math.abs(y - 71) <= 1, `${t}: ${y}`);
});

test('tapping lifts between the hits although every lift is small', () => {
  const { r } = hands(
    TABLE,
    [
      '0 rest',
      '1 arm.l.to=Tisch.top',
      '1.4 arm.l.to=25,72,85',
      '1.8 arm.l.to=Tisch.top',
      '2.2 arm.l.to=25,72,85',
      '2.6 arm.l.to=Tisch.top',
      '3.6 rest',
    ],
    ['motion taps arm.l.tip Tisch 3'],
  );
  assert.deepEqual(r.problems, [], r.text);
});

test('rows on opposite sides of a ball lead over it in one smooth way', () => {
  const { B, s, r } = hands(
    BALL,
    ['0 rest', '1 arm.l.to=35,70,85', '2.2 arm.l.to=5,70,85', '3.2 rest'],
    ['arm.l.tip touches Kugel 0.3cm 1-2.2'],
  );
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
  const top = Math.max(
    ...tipPath(B, s)
      .filter(([t]) => t > 1.3 && t < 1.9)
      .map(q => q[2]),
  );
  assert.ok(top >= 85, `over the top: ${top}`);
});

test('the lead holds through a hold, before, between and after strokes', () => {
  const { r } = hands(
    BALL,
    [
      '0 rest',
      '1 arm.l.to=33,80,85',
      '1.5 hold',
      '2.5 arm.l.to=7,80,85',
      '3 hold',
      '4 arm.l.to=33,80,85',
      '4.4 hold',
      '5.2 rest',
    ],
    ['arm.l.tip touches Kugel 0.3cm 1-4.4'],
  );
  assert.deepEqual(r.problems, [], r.text);
  assert.match(completion(r), /^READY/);
});

test('a stroke over an edge leaves the crate without a jump', () => {
  const { r } = hands(
    [['Kiste', [0.2, 0.6, 0.85], [0.5, 0.4, 0.3]]],
    ['0 rest', '1 arm.l.to=25,81,85', '1.8 arm.l.to=25,81,72', '2.6 arm.l.to=25,66,69', '3.6 rest'],
    ['arm.l.tip touches Kiste 0.3cm 1-2.6'],
  );
  assert.deepEqual(r.problems, [], r.text);
});

test('the guide offers a stroke that this body can do as written', () => {
  const glb = models[2],
    B = loadBody(glb),
    hint = bodyGuide(B, 'model.glb').match(/^Stroke: (\S+) then (\S+) and expect (.*) T-T\./m);
  assert.ok(hint);
  const src = ['creature from model.glb', 'clip X auto', 'poses', '0 rest', `1 ${hint[1]}`, `2 ${hint[2]}`];
  const o = openBody([...src, '3 rest', `expect ${hint[3]} 1-2`].join('\n'), () => glb);
  assert.match(completion(checkBody(o.B, o.clips[0])), /^READY/);
});

test('a floating body that dips below height 0 is shown for review', () => {
  const glb = body([
      ['Leib', null, [0, 1, 0], 0.08, [0, 1, 0.4], 0.06],
      ['FL1', 'Leib', [0.1, 1, 0.1], 0.04],
      ['FL2', 'FL1', [0.5, 1, 0.1], 0.03, [0.9, 1, 0.1], 0.02],
      ['FR1', 'Leib', [-0.1, 1, 0.1], 0.04],
      ['FR2', 'FR1', [-0.5, 1, 0.1], 0.03, [-0.9, 1, 0.1], 0.02],
    ]),
    wing =
      Object.keys(loadBody(glb).chains)
        .find(n => n.endsWith('.l'))
        .slice(0, -1) + 'lr',
    run = down => {
      const rows = ['0 rest', `1 body=0,-${down},0 ${wing}=0,-60`, '2 rest'],
        o = openBody(['creature from model.glb', 'clip X auto', 'poses', ...rows].join('\n'), () => glb);
      return checkBody(o.B, o.clips[0]);
    };
  assert.doesNotMatch(run(5).text, /below the ground/);
  const deep = run(45);
  assert.match(deep.text, /MOTION \S+ dips [\d.]+cm below the ground \(height 0\) at/);
  assert.match(completion(deep), /^REVIEW/);
});

// Ein Tentakel auf einem Sockel, das ruhend vor und über dem Ding hängt
const tentacle = things =>
    body(
      [
        ['Sockel', null, [0, 0.15, 0], 0.16, [0, 0.45, 0], 0.14],
        ['T0', 'Sockel', [0, 0.45, 0.06], 0.035],
        ['T1', 'T0', [0, 0.68, 0.25], 0.03],
        ['T2', 'T1', [0, 0.75, 0.52], 0.026],
        ['T3', 'T2', [0, 0.68, 0.76], 0.022, [0, 0.6, 0.94], 0.018],
      ],
      { things },
    ),
  stroke = (glb, thing, from, to) => {
    const { B, clips } = openBody(
      `creature from model.glb\nclip X auto\nposes\n0 rest\n.9 spine.to=${from}\n2.1 spine.to=${to}\n3.2 rest\n` +
        `expect spine.tip touches ${thing} 0.3cm .9-2.1`,
      () => glb,
    );
    return checkBody(B, clips[0]);
  };

test('solving and checking prints nothing by itself', t => {
  const log = t.mock.method(console, 'log', () => {});
  stroke(tentacle([['Balken', [0, 0.72, 0.75], [0.5, 0.1, 0.16]]]), 'Balken', '-12,67,75', '12,67,75');
  assert.equal(log.mock.callCount(), 0);
});

test('a tentacle strokes along the underside of a beam, across and lengthwise', () => {
  for (const [beam, from, to] of [
    [['Balken', [0, 0.72, 0.75], [0.5, 0.1, 0.16]], '-12,67,75', '12,67,75'],
    [['Balken', [0, 0.85, 0.75], [0.3, 0.1, 0.4]], '0,80,62', '0,80,88'],
  ]) {
    const r = stroke(tentacle([beam]), 'Balken', from, to);
    assert.deepEqual(r.problems, [], r.text);
  }
});

test('a stroke over an edge of a box, from the near face up and from the top down the far face', () => {
  const near = stroke(tentacle([['Kiste', [0, 0.25, 0.8], [0.3, 0.5, 0.3]]]), 'Kiste', '0,30,65', '0,50,85'),
    far = stroke(tentacle([['Kiste', [0, 0.25, 0.6], [0.3, 0.5, 0.2]]]), 'Kiste', '0,50,58', '0,40,70');
  assert.deepEqual(near.problems, [], near.text);
  assert.deepEqual(far.problems, [], far.text);
});

test('a stroke inside a gutter, along it and from wall to wall', () => {
  // Halbes Rohr quer vor dem Tentakel, innen 12 cm, außen 14 cm
  const N = 12,
    ring = r => i => [r * Math.cos(Math.PI * (1 + i / N)), r * Math.sin(Math.PI * (1 + i / N))],
    ids = [...Array(N + 1).keys()],
    prof = [...ids.map(ring(0.12)), ...[...ids].reverse().map(ring(0.14))],
    n = prof.length,
    tri = prof.flatMap((_, i) => [i, (i + 1) % n, n + i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  for (let i = 0; i < N; i++)
    for (const [a, b, c] of [
      [i, i + 1, n - 1 - i],
      [i + 1, n - 2 - i, n - 1 - i],
    ])
      tri.push(a, c, b, n + a, n + b, n + c);
  const pos = [-0.25, 0.25].flatMap(x => prof.map(([z, y]) => [x, 0.55 + y, 0.75 + z])),
    glb = addThing(tentacle([]), 'Rinne', pos, tri);
  for (const [from, to] of [
    ['-15,43,75', '15,43,75'],
    ['0,49,66', '0,49,84'],
  ]) {
    const r = stroke(glb, 'Rinne', from, to);
    assert.deepEqual(r.problems, [], r.text);
  }
});

test('a loop that strokes the underside of a beam the whole time closes without a jump', () => {
  const { B, clips } = openBody(
      'creature from model.glb\nclip X loop\nposes\n0 spine.to=0,80,88\n1.5 spine.to=0,80,62\n2.2 spine.to=6,80,70\n' +
        '3 spine.to=0,80,88\nexpect spine.tip touches Balken 0.3cm 0-3',
      () => tentacle([['Balken', [0, 0.85, 0.75], [0.3, 0.1, 0.4]]]),
    ),
    r = checkBody(B, clips[0]),
    { frames } = clips[0];
  assert.deepEqual(r.problems, [], r.text);
  for (const j of B.chains.spine.joints)
    assert.ok(Math.hypot(...frames[0].p[j].map((v, k) => v - frames.at(-1).p[j][k])) < 1e-3, 'joint ' + j);
});
