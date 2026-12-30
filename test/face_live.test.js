// Faces: a mood opens the mouth next to a written `mouth=`, a laugh comes in bursts, the head goes along with a glance
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { poseValues } from '../src/poses.js';
import { lio } from '../examples/make-lio.mjs';

const figure = lio(),
  run = rows => {
    const M = load(`figure from Lio.glb\nclip A auto\nposes\n${rows}\n`, () => figure),
      [S] = solveAll(M),
      frame = t => Math.round((t / S.dur) * (S.frames.length - 1));
    return {
      M,
      S,
      jaw: t => S.face.play.at(frame(t)).l.jaw,
      yaw: t => poseValues(M, S.frames[frame(t)]).head[0],
    };
  };

test('a laugh opens the mouth in bursts, also when an earlier row wrote mouth=', () => {
  const { M, S, jaw } = run(
    '0 stand\n.8 stand mood=surprised mouth=.5\n1.4 hold\n2 stand mood=laugh\n3 hold\n3.8 stand mood=neutral',
  );
  assert.ok(Math.abs(jaw(1.1) - 0.5) < 0.02);
  const L = Array.from({ length: 40 }, (_, i) => jaw(2.05 + i * 0.02));
  assert.ok(Math.max(...L) > 0.6 && Math.min(...L) > 0.25, L.join(' '));
  assert.ok(Math.max(...L) - Math.min(...L) > 0.12);
  assert.ok(jaw(3.7) < 0.1);
  assert.equal(check(M, S).problems.length, 0);
});

test('the head follows a glance halfway, own numbers for the head win', () => {
  const src = more => `0 stand\n.6 stand eyes=left${more}\n1.4 hold\n2.2 stand eyes=ahead\n3 hold`,
    a = run(src('')),
    b = run(src(' head=0,0'));
  assert.ok(a.yaw(1.2) - a.yaw(0) > 8, `${a.yaw(1.2)} ${a.yaw(0)}`);
  assert.ok(Math.abs(a.yaw(2.9) - a.yaw(0)) < 3);
  assert.ok(Math.abs(b.yaw(1.2)) < 6, `${b.yaw(1.2)}`);
});
