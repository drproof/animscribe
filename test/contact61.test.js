import { qrot, add, sub, dist } from '../src/math.js';
test('paired taps use distinct sites on one plate after export', () => {
  for (const targets of ['arm.lr.to=Klangplatte.top', 'arm.l.to=Klangplatte.top arm.r.to=Klangplatte.top']) {
    const { B, clips } = openBody(source(2).replace('arm.lr.to=Klangplatte.top', targets), () => models[1]);
    const {
      B: b,
      clips: [s],
    } = openBody(exportBody(B, clips, true));
    assert.deepEqual(checkBody(b, s).problems, []);
    const tip = (f, c) => {
      const j = c.joints.at(-1);
      return add(f.p[j], qrot(f.W[j], sub(c.tip, b.J[j].rest)));
    };
    assert.ok(s.frames.every(f => dist(tip(f, b.chains['arm.l']), tip(f, b.chains['arm.r'])) > 0.4));
  }
});
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { models } from '../bench/agent61/extra.mjs';
import { openBody, exportBody, checkBody } from '../src/any/tools.js';
const source = i => readFileSync(new URL('../bench/agent61/b/' + i + '.rig', import.meta.url), 'utf8');

test('flat feet keep the same material anchors through GLB even with no motion goals', () => {
  const src = source(3)
    .replace('nature body mech', '')
    .replace(/^expect motion.*$/gm, '');
  const { B, clips } = openBody(src, () => models[2]);
  assert.ok(!clips[0].exportIssues);
  const {
    B: b,
    clips: [s],
  } = openBody(exportBody(B, clips, true));
  assert.ok(s.clip.expect.some(e => e.a[1] === 'planted'));
  assert.deepEqual(checkBody(b, s).problems, []);
  for (const p of s.frames.at(-1).p) p[0] += 0.098;
  assert.match(checkBody(b, s).problems.join(' '), /MISS.*planted/);
});
