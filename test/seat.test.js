import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { add, qmul, qrot } from '../src/math.js';

// Zwei Clips, wie sie aus einem Bewegungsgenerator kommen: jeder beginnt an seinem eigenen Ort und schaut in seine eigene Richtung
const M0 = load('figure h 1.8\nclip Down 2.7\nsit\nclip Up 1.6\nsit back\nclip Stand 3 loop\nidle\n'),
  S0 = solveAll(M0),
  moved = (S, p, deg) => {
    const a = (deg * Math.PI) / 360,
      q = [0, Math.sin(a), 0, Math.cos(a)];
    return {
      ...S,
      frames: S.frames.map(f => ({ ...f, W: f.W.map(w => qmul(q, w)), p: f.p.map(x => add(qrot(q, x), p)) })),
    };
  },
  file = (p, deg) => Buffer.from(writeGLB(M0, [S0[0], moved(S0[1], p, deg), S0[2]]));
const CHAIR = `part Chair box .44,.04,.42 at 0,.485,-.42
ok hips Chair
ok leg.lr Chair
`;
const scene = (glb, line) => {
  const M = load(`figure h 1.8\nmotions from lib.glb all\n${CHAIR}clip Scene 7\n${line}\n`, () => glb),
    S = solveAll(M);
  return { M, S, s: S.find(x => x.name === 'Scene') };
};
const steps = (M, s) =>
  s.frames.slice(1).map((f, i) => {
    const h = M.by.hips.i;
    return Math.hypot(f.p[h][0] - s.frames[i].p[h][0], f.p[h][2] - s.frames[i].p[h][2]);
  });

test('a seated clip that starts elsewhere joins where the figure sits, turned or not', () => {
  for (const [p, deg] of [
    [[0.06, 0, 0.4], 0],
    [[-0.5, 0, 0.7], 90],
    [[0.3, 0, -0.2], 180],
  ]) {
    const { M, s } = scene(file(p, deg), 'chain Down Up Stand');
    assert.ok(Math.max(...steps(M, s)) < 0.04, `${deg} degrees: body skips ${Math.max(...steps(M, s))}m`);
    assert.deepEqual(check(M, s).problems, []);
    const end = s.frames.at(-1),
      look = qrot(end.W[M.by.hips.i], [0, 0, 1]);
    assert.ok(
      Math.hypot(end.p[M.by.hips.i][0], end.p[M.by.hips.i][2]) < 0.06,
      `${deg}: ends at ${end.p[M.by.hips.i]}`,
    );
    assert.ok(look[2] > 0.97, `${deg}: looks ${look}`);
  }
});

test('the seat carries the body, without a seat BALANCE says so', () => {
  const { M, S } = scene(file([0, 0, 0], 0), 'chain Down Up Stand');
  for (const s of S) assert.doesNotMatch(check(M, s).text, /BALANCE/, s.name);
  const bare = load('figure h 1.8\nmotions from lib.glb all\n', () => file([0, 0, 0], 0));
  assert.match(
    check(
      bare,
      solveAll(bare).find(s => s.name === 'Down'),
    ).text,
    /BALANCE .* sitting\? put a part under the hips/,
  );
});

test('check reports a body that skips or slips across the seat', () => {
  const { M, s } = scene(file([0, 0, 0], 0), 'chain Down Up Stand'),
    at = s.times.findIndex(t => t > 2.65),
    skip = {
      ...s,
      frames: s.frames.map((f, i) =>
        i < at ? f : { ...f, p: f.p.map((x, k) => (M.nodes[k].name === 'Chair' ? x : add(x, [0, 0, 0.4]))) },
      ),
    };
  assert.match(check(M, skip).text, /JUMP the whole body skips 40/);
  const slide = load(`figure h 1.8
part Bench box .44,.04,1.2 at 0,.485,-.42
ok hips Bench
ok leg.lr Bench
clip Slip 4
sit
+hips.z 2.6:0 3.4:.2
`);
  assert.match(check(slide, solveAll(slide)[0]).text, /SLIDE hips slip \d+(\.\d)?cm across the seat/);
});
