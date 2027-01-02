import { readFileSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { openBody, checkBody } from '../../src/any/tools.js';
import { completion } from '../../src/any/command.js';
import { skinOf, skinned, capOf } from '../../src/any/skin.js';
import { inside, nearest, toRest } from '../../src/any/things.js';
import { dist } from '../../src/math.js';

const ROOT = new URL('.', import.meta.url);
const OUT = new URL('../../out/agent62/', import.meta.url);
const usage = JSON.parse(readFileSync(new URL('usage.json', ROOT), 'utf8'));

const summary = { v062: {}, vnew: {} };
for (const ver of ['v062', 'vnew']) {
  mkdirSync(new URL(ver + '/', ROOT), { recursive: true });
  const rows = Object.values(usage[ver]);
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  summary[ver].totals = {
    cliCalls: sum('cliCalls'),
    writes: sum('writes'),
    revisions: sum('revisions'),
    seconds: sum('seconds'),
    total_tokens: sum('total_tokens'),
    cache_read_tokens: sum('cache_read_tokens'),
    uncached_tokens: sum('uncached_tokens'),
  };
  summary[ver].tasks = {};
  for (let i = 1; i <= 8; i++) {
    copyFileSync(new URL(`${ver}/${i}/f.rig`, OUT), new URL(`${ver}/${i}.rig`, ROOT));
    const { B, clips } = openBody(readFileSync(new URL(`${ver}/${i}/out.glb`, OUT)));
    const s = clips[0];
    const r = checkBody(B, s);
    const verdict = completion(r).split(' ')[0];
    const skin = skinOf(B);
    let minY = Infinity;
    for (const f of s.frames)
      for (const seg of skin)
        for (const v of seg) minY = Math.min(minY, skinned(B, f, v)[1] - (B.floor ?? 0));
    const props = {};
    for (const [name, T] of Object.entries(B.things)) {
      let maxPen = 0,
        maxPenT = 0,
        minGap = Infinity;
      for (let k = 0; k < s.frames.length; k++) {
        for (const seg of skin) {
          for (const v of seg) {
            const p = toRest(T, s.frames[k], skinned(B, s.frames[k], v)),
              d = dist(p, nearest(T, p));
            if (inside(T, p)) {
              minGap = 0;
              if (d > maxPen) [maxPen, maxPenT] = [d, s.times[k]];
            } else if (d < minGap) minGap = d;
          }
        }
      }
      props[name] = {
        maxPenMm: +(maxPen * 1000).toFixed(1),
        maxPenT: +maxPenT.toFixed(2),
        minGapMm: +(minGap * 1000).toFixed(1),
      };
    }
    summary[ver].tasks[i] = {
      verdict,
      issues: r.problems.length,
      open: r.open,
      minFloorMm: +(minY * 1000).toFixed(1),
      props,
      ...usage[ver][i],
    };
  }
}
writeFileSync(new URL('audit.json', ROOT), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
