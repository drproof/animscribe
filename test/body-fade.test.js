import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../bench/body-workflow/stress-scenes.mjs';
import { body } from './creatures.js';
import { openBody, checkBody, reportOf } from '../src/any/tools.js';
import { moveBody } from '../src/any/move.js';
import { fade } from '../src/any/fade.js';
import { dist, add, sub, mul, len, qang } from '../src/math.js';

const at = (n, ...L) => Array.from({ length: n }, (_, i) => L.some(([a, b]) => i >= a && i <= b));

test('a correction is complete where it is needed and gone at both ends', () => {
  const e = fade(at(121, [55, 65]), 121, 1 / 60, 0.4);
  assert.equal(e[0], 0);
  assert.equal(e[120], 0);
  for (let i = 55; i <= 65; i++) assert.equal(e[i], 1);
  // No kink: the second difference stays that of one smooth ramp
  for (let i = 1; i < 120; i++) assert.ok(Math.abs(e[i + 1] - 2 * e[i] + e[i - 1]) < 6.5 / 24 ** 2);
});

test('without time to fade it lasts to that end, and between close places it stays', () => {
  const early = fade(at(121, [2, 20]), 121, 1 / 60, 0.4);
  assert.equal(early[0], 1);
  assert.equal(early[120], 0);
  const two = fade(at(181, [60, 65], [85, 90]), 181, 1 / 60, 0.4);
  for (let i = 60; i <= 90; i++) assert.equal(two[i], 1);
  // A loop would jump where it closes
  assert.equal(fade(at(121, [2, 20]), 121, 1 / 60, 0.4, { loop: true }), null);
});

test('while a foot stands or a tip touches, the correction does not change', () => {
  const still = at(181, [0, 40], [120, 180]),
    e = fade(at(181, [70, 90]), 181, 1 / 60, 0.8, { still });
  for (let i = 0; i <= 40; i++) assert.equal(e[i], 0);
  for (let i = 120; i <= 180; i++) assert.equal(e[i], 0);
  for (let i = 70; i <= 90; i++) assert.equal(e[i], 1);
});

for (const id of [54, 238])
  test(`the body steps aside only while it has to, scene ${id}`, () => {
    const scene = generate(id),
      {
        B,
        spec,
        clips: [S],
      } = openBody(scene.src, () => scene.glb),
      O = moveBody(B, spec, spec.clips[0], false),
      { shift, weight } = S.detours.at(-1),
      way = S.frames.map((f, i) => sub(f.p[B.body], O.frames[i].p[B.body]));
    assert.ok(len(shift) > 0.01);
    assert.ok(weight.includes(1));
    // Starts and ends where the authored motion does
    assert.ok(len(way[0]) < 1e-6 && len(way.at(-1)) < 1e-6);
    const dt = S.times[1] - S.times[0];
    for (let i = 1; i < way.length - 1; i++) {
      assert.ok(dist(way[i], mul(shift, weight[i])) < 1e-6);
      const push = len(add(sub(way[i + 1], way[i]), sub(way[i - 1], way[i]))) / dt ** 2;
      assert.ok(push < 5, `${push} m/s2 at frame ${i}`);
    }
    assert.deepEqual(checkBody(B, S).problems, []);
  });

// A round body on three legs with a trunk of n bones, reaching L forward and drop down
const trunk = (n, L, drop) => {
  const P = Array.from({ length: n + 1 }, (_, i) => [
    0,
    0.68 - drop * Math.sin(((Math.PI / 2) * i) / n),
    0.24 + (L * i) / n,
  ]);
  return body(
    [
      ['core', undefined, [0, 0.62, 0], 0.14, [0, 0.62, 0.26]],
      ...[
        [0.26, 0.15],
        [-0.26, 0.15],
        [0, -0.32],
      ].flatMap(([x, z], i) => [
        ['hip' + i, 'core', [x * 0.45, 0.57, z * 0.45], 0.055],
        ['knee' + i, 'hip' + i, [x * 1.25, 0.33, z * 1.25], 0.045],
        ['foot' + i, 'knee' + i, [x, 0.04, z], 0.04, [x, 0.04, z + 0.09]],
      ]),
      ...P.slice(0, -1).map((p, i) => [
        'nose' + i,
        i ? 'nose' + (i - 1) : 'core',
        p,
        0.035,
        i === n - 1 ? P[n] : undefined,
      ]),
    ],
    { things: [['Fruit', [0, 0.07, 1.42], 0.06]] },
  );
};
const take = (glb, rows) =>
  openBody(
    `creature from trunk.glb\nclip Take auto\nnature body organic\nposes\n0 rest\n1.4 at=0,45\n${rows}\n`,
    () => glb,
  );
test('a trunk leaves the top of a thing without folding over in one frame', () => {
  for (const yaw of [0, 25]) {
    const {
        B,
        clips: [S],
      } = take(
        trunk(9, 1.3, 0.3),
        `2 at=0,45 body=0,0,0,${yaw},8 head.to=Fruit.top\n2.5 hold\n3.2 body=0,0,0 head.to=14,105,122`,
      ),
      turn = Math.max(
        ...S.frames
          .slice(150, 162)
          .flatMap((f, i) => B.chains.head.joints.map(j => qang(f.W[j], S.frames[149 + i].W[j]))),
      );
    assert.ok(turn < 6, `${turn} degrees in one frame`);
  }
});

test('a wanted touch given in numbers is no obstacle, deeper than that it is', () => {
  const short = trunk(6, 0.9, 0.5);
  // Skin the fruit only: check is content, so nothing is changed
  const row = y => `2 at=0,45 head.to=0,${y},142\n2.5 at=0,45 hold\n3.4 at=0,45 head=0,40`;
  const near = take(short, row(18) + '\nexpect head.tip touches Fruit 2cm 2.1-2.4');
  // While it walks, the trunk may make room for a stepping leg. This is about the fruit, which it reaches after that
  const fruit = ({ clips }) => clips[0].detours.filter(d => d.end > 1.5);
  assert.deepEqual(fruit(near), []);
  const deep = take(short, row(15) + '\nexpect head.tip touches Fruit 2cm 2.1-2.4');
  assert.ok(fruit(deep).length > 0);
  for (const { B, clips } of [near, deep]) {
    const r = checkBody(B, clips[0]);
    assert.deepEqual(r.problems, []);
    assert.match(r.text, /1 of 1 met/);
  }
});

test('the report from planning is reused until a question is added', () => {
  const scene = generate(54),
    {
      B,
      clips: [S],
    } = openBody(scene.src, () => scene.glb);
  assert.equal(reportOf(B, S), S.report);
  assert.deepEqual(reportOf(B, S).text, checkBody(B, S).text);
  S.clip.expect.push({ line: 'body.y >9', a: ['body.y', '>9'] });
  assert.equal(reportOf(B, S).problems.length, 1);
});

test('clear says how deep neighbours on one bone sink into each other, not how far their points are apart', () => {
  const {
      B,
      clips: [S],
    } = take(trunk(9, 1.3, 0.3), '2 at=0,45 hold\nexpect head clear leg1.l 1cm'),
    [root, hip] = [B.chains.head.joints[0], B.chains['leg1.l'].joints[0]];
  const says = () =>
    checkBody(B, S)
      .text.split('\n')
      .find(l => / head clear /.test(l));
  assert.match(says(), /^ +OK head clear leg1.l 1cm: [\d.]+cm at least/);
  // The first link of the trunk pushed into the thigh, for a quarter of a second
  for (const f of S.frames.slice(30, 46)) f.p[root] = f.p[hip].map((v, k) => v + [0.03, 0, 0][k]);
  assert.match(
    says(),
    /^ +MISS head clear leg1.l 1cm: about [4-9]\.?\d*cm deep inside at 0\.\d+, where both start on one bone: .*`lift` and `stride`/,
  );
  // Without a distance nothing is asked beyond what the report finds anyway
  S.clip.expect[0].a.pop();
  assert.match(says(), /^ +OK/);
});
