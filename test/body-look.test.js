// What checks could not see in the ten blind runs, and pictures could
import test from 'node:test';
import assert from 'node:assert/strict';
import { snake, prober, walker } from './creatures.js';
import { openBody, loadBody, exportBody, checkBody } from '../src/any/tools.js';
import { bodyGuide } from '../src/any/guide.js';
import { skinned } from '../src/any/skin.js';
import { nearest, inside } from '../src/any/things.js';
import { dist, qmul, qinv } from '../src/math.js';

const play = (glb, lines) => openBody(`creature from m.glb\n${lines}`, () => glb);
const turn = (B, f, j) =>
  (2 * Math.acos(Math.min(1, Math.abs(qmul(qinv(f.W[B.J[j].parent]), f.W[j])[3]))) * 180) / Math.PI;
const button = (x, y, z) => [`Knob${x}`, [x / 100, y / 100, z / 100], 0.05];

test('a slow walk on long legs takes the steps it counts, not one leap per leg', () => {
  const { B, clips } = play(
    walker(),
    'nature body mech\nclip Go auto\nposes\n0 rest\n2.4 at=0,100\n2.9 hold',
  );
  const S = clips[0];
  for (const c of B.legs) {
    const L = S.steps.get(c);
    assert.ok(L.length >= 2, `${c.name} takes ${L.length} step`);
    let p = c.foot;
    for (const s of L) {
      assert.ok(dist(s.to, p) < 0.8, `${c.name} leaps ${dist(s.to, p)} m`);
      p = s.to;
    }
  }
  assert.match(checkBody(B, S).text ?? checkBody(B, S).info.join('\n'), /2 steps per leg/);
});
test('a rearing snake leaves its resting tail without a kink and looks ahead', () => {
  const { B, clips } = play(
    snake(),
    'nature body organic\nclip Up auto\nposes\n0 rest\n1.2 spine.to=8,68,34\n1.8 hold',
  );
  const f = clips[0].frames[Math.round(1.5 / clips[0].times[1])],
    L = B.chains.spine.joints;
  assert.ok(turn(B, f, L[0]) < 35, `${turn(B, f, L[0])}° at the first joint`);
  assert.ok(Math.max(...L.map(j => turn(B, f, j))) < 50);
});
test('a flat tip rests on the button instead of in it, also in the exported file', () => {
  const glb = prober({ things: [['Button', [0.25, 0.9, 0.75], 0.05]] }),
    { B, clips } = play(
      glb,
      'nature body mech\nclip Press auto\nposes\n0 rest\n1 spine.to=Button.top\n1.5 hold\n2.5 rest\nexpect spine.tip touches Button 1-1.5',
    ),
    O = openBody(Buffer.from(exportBody(B, clips, true))),
    S = O.clips[0],
    T = O.B.things.Button;
  S.frames.forEach((f, i) => {
    if (S.times[i] < 1 - 1e-6 || S.times[i] > 1.5 + 1e-6) return;
    const gap = Math.min(
      ...O.B.J[O.B.chains.spine.joints.at(-1)].skin.map(([m, k]) => {
        const M = O.B.meshes[m],
          p = skinned(O.B, f, { p: M.pos[k], J: M.J[k], w: M.W[k] });
        return (inside(T, p) ? -1 : 1) * dist(p, nearest(T, p));
      }),
    );
    assert.ok(gap > 0 && gap < 0.0016, `${(1000 * gap).toFixed(2)} mm at ${S.times[i].toFixed(2)}`);
  });
});
test('out of reach while staying in place: one answer names every row and is right', () => {
  const rows = (a, b) =>
      `nature body organic\nclip Strike auto\nposes\n0 rest\n1.2 spine.to=8,68,34\n1.6 spine.to=${a}\n1.8 spine.to=${b}\n3 rest`,
    first = play(snake(), rows('0,38,95', '0,36,95')),
    reach = checkBody(first.B, first.clips[0]).problems.filter(p => p.startsWith('REACH'));
  assert.equal(reach.length, 1);
  const [a, b] = [...reach[0].matchAll(/spine\.to=([-\d,]+)`? in row/g)].map(m => m[1]);
  assert.ok(a && b, reach[0]);
  const next = play(snake(), rows(a, b));
  assert.deepEqual(checkBody(next.B, next.clips[0]).problems, []);
});
test('the guide names reach limits that hold, so that no round is lost on them', () => {
  const page = bodyGuide(loadBody(snake()), 'm.glb'),
    L = [...page.matchAll(/Z (\d+) at height (\d+)/g)].map(m => [+m[1], +m[2]]);
  assert.equal(L.length, 3);
  for (const [z, y] of L) {
    const at = d => {
      const q = play(snake(), `clip A auto\nposes\n0 rest\n1 spine.to=0,${y},${z + d}\n1.4 hold\n2.5 rest`);
      return checkBody(q.B, q.clips[0]).problems.some(p => p.startsWith('REACH'));
    };
    assert.equal(at(0), false, `${y},${z} is said to be in reach`);
    assert.equal(at(12), true, `${y},${z + 12} is said to be out of reach`);
  }
});
test('with several objects the guide takes the nearest, names the others and accepts a choice', () => {
  const B = loadBody(prober({ things: [button(-60, 40, 150), button(25, 90, 75), button(10, 60, 130)] })),
    page = bodyGuide(B, 'm.glb');
  assert.match(page, /\.to=Knob25\.top/);
  assert.match(page, /Also there: .*Knob-60/);
  assert.match(bodyGuide(B, 'm.glb', 'Knob10'), /\.to=Knob10\.top/);
  assert.throws(() => bodyGuide(B, 'm.glb', 'Nope'), /no object "Nope".*Knob25/);
});
