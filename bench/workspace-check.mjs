import { readFileSync } from 'node:fs';
import { anatomy } from './anatomies.mjs';
import { parse } from '../src/parse.js';

// Audit both populations together. Each population must contain the same
// 1000 family/ID slots, but no rig may occur twice, even across populations.
const sources = new Set();
function audit(file, holdout, target) {
  const rows = readFileSync(file, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map(line => JSON.parse(line))
    .sort((a, b) => a.id - b.id);
  if (rows.length !== 1000) throw Error('Expected 1000 rows in ' + file);
  const stats = { holdout, target, passed: 0, strict: 0, changed: 0, failed: [], strideMismatch: [] };
  for (const [id, r] of rows.entries()) {
    const { src, family, legs } = anatomy(id, holdout);
    if (
      r.id !== id ||
      r.holdout !== holdout ||
      !r.workspace ||
      r.family !== family ||
      r.legs !== legs ||
      sources.has(src)
    )
      throw Error('Wrong or repeated input at ' + id + ' in ' + file);
    sources.add(src);
    const stride = parse(src).clips[0].march.opt.stride;
    if (!Number.isFinite(r.stride) || Math.abs(r.stride - stride) > 1e-8) stats.strideMismatch.push(id);
    if (r.stage === 'done' && r.clean && r.faithful) {
      stats.passed++;
      if (r.slip <= 0.01 && r.rest === 0) stats.strict++;
    } else stats.failed.push(id);
    if (r.plan && r.plan !== 'original') stats.changed++;
  }
  if (stats.passed < target || stats.strideMismatch.length) process.exitCode = 1;
  return stats;
}
const reference = audit(process.argv[2], false, 990),
  holdout = audit(process.argv[3], true, 950);
console.log(JSON.stringify({ reference, holdout, unique: sources.size }, null, 2));
