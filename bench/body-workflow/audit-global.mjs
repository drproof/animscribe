// Revisit every gain, including the actual support points and exported motion.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { generate } from './stress-scenes.mjs';
import { openBody, exportBody, checkBody } from '../../src/any/tools.js';
import { moveBody } from '../../src/any/move.js';
import { dist, len, add, sub, qrot } from '../../src/math.js';

const read = file => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
const prior = read(process.argv[2]);
const current = read(process.argv[3]);
assert.equal(prior.length, current.length);
const totals = { gains: 0, shifted: 0, maxShift: 0, maxSupportDrift: 0, supportSamples: 0, exportIssues: [] };
for (const [i, row] of current.entries()) {
  assert.equal(row.id, prior[i].id);
  assert.equal(row.seed, prior[i].seed);
  if (!row.after.clean || prior[i].after.clean) continue;
  const scene = generate(row.id, row.seed);
  const { B, spec, clips: [S] } = openBody(scene.src, () => scene.glb);
  assert.deepEqual(checkBody(B, S).problems, []);
  const base = moveBody(B, spec, spec.clips[0], false);
  const delta = len(S.detours.at(-1).shift);
  totals.gains++;
  if (delta > 0) totals.shifted++;
  totals.maxShift = Math.max(totals.maxShift, delta);
  for (const [k, f] of S.frames.entries()) {
    for (const { c, on, free } of f.feet ?? []) {
      if (!on || free) continue;
      const j = c.joints.at(-1);
      const tip = frame => add(frame.p[j], qrot(frame.W[j], sub(c.tip, B.J[j].rest)));
      totals.maxSupportDrift = Math.max(totals.maxSupportDrift, dist(tip(f), tip(base.frames[k])));
      totals.supportSamples++;
    }
  }
  const file = openBody(exportBody(B, [S], true));
  const problems = checkBody(file.B, file.clips[0]).problems;
  if (problems.length) totals.exportIssues.push({ id: row.id, problems });
}
console.log(JSON.stringify(totals, null, 2));
