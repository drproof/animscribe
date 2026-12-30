import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';

// Hocke mit den Händen vor dem Körper als fertige Bewegung
const src = load(
    'figure h 1.8\nclip Heben 3\nhips.y 0:0 1:-.42 1.8:-.42 3:0\nhips.z 0:0 1:-.12 1.8:-.12 3:0\nhips.flex 0:0 1:40 1.8:40 3:0\nspine.flex 0:0 1:25 1.8:25 3:0\nspine1.flex 0:0 1:20 1.8:20 3:0\nplant foot.lr\n',
  ),
  glb = Buffer.from(writeGLB(src, solveAll(src))),
  scene = line => {
    const M = load(
        `figure h 1.8\nmotions from c.glb Heben\npart Kiste box .4,.25,.25 at 0,.125,.45 free\nok hand.lr Kiste\nclip B auto\nmotion Heben\nplant foot.lr\n${line}Kiste.y 0:0 1.4:0 2.6:.9\nKiste.z 0:0 1.4:0 2:.05 2.6:-.05\nik hand.l 1:@Kiste+.22,.05,-.05 3:@Kiste+.22,.05,-.05\nik hand.r 1:@Kiste+-.22,.05,-.05 3:@Kiste+-.22,.05,-.05\n`,
        () => glb,
      ),
      S = solveAll(M).find(s => s.name === 'B');
    return { M, S, issues: check(M, S).problems };
  };

test('bodyik keeps hands on the box and frees the elbows', () => {
  const plain = scene(''),
    body = scene('bodyik Kiste\n'),
    bad = L => L.filter(l => /^(LIMIT|HIT|REACH)/.test(l)).length;
  assert.ok(bad(body.issues) <= bad(plain.issues), body.issues.join('\n'));
  const f = body.S.frames[45],
    p = n => f.p[body.M.by[n].i];
  for (const [n, x] of [
    ['hand.l', 0.22],
    ['hand.r', -0.22],
  ])
    assert.ok(Math.hypot(p(n)[0] - p('Kiste')[0] - x, p(n)[1] - p('Kiste')[1] - 0.05) < 0.02);
});

test('bodyik says what it needs', () => {
  assert.throws(() => scene('bodyik Nix\n'), /"Nix" does not exist/);
  assert.throws(() => scene('bodyik\n'), /use once: bodyik BOX/);
});
