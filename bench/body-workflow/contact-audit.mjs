// Compare the visible end with the actual mesh on the declared .top holds.
import { readFileSync } from 'node:fs';
import { openBody } from '../../src/any/tools.js';
import { parseBody } from '../../src/any/parse.js';
import { skinned } from '../../src/any/skin.js';
import { nearest, inside } from '../../src/any/things.js';
import { dist, add, sub, qrot } from '../../src/math.js';

const [rig, glb] = process.argv.slice(2);
const spec = parseBody(readFileSync(rig, 'utf8'));
const { B, clips } = openBody(readFileSync(glb));
for (const clip of spec.clips) {
  const s = clips.find(q => q.name === clip.name);
  for (const [i, row] of clip.rows.entries()) {
    for (const { k, v } of row.on ?? []) {
      if (!v.endsWith('.top') || !clip.rows[i + 1]?.hold) continue;
      const c = B.chains[k.slice(0, -3)],
        t = B.things[v.slice(0, -4)],
        j = c.joints.at(-1);
      const gaps = [];
      for (const [n, f] of s.frames.entries()) {
        if (s.times[n] < row.t - 1e-6 || s.times[n] > clip.rows[i + 1].t + 1e-6) continue;
        const ds = B.J[j].skin.map(([m, r]) => {
          const mesh = B.meshes[m],
            p = skinned(B, f, { p: mesh.pos[r], J: mesh.J[r], w: mesh.W[r] });
          return (inside(t, p) ? -1 : 1) * dist(p, nearest(t, p));
        });
        gaps.push(Math.min(...ds));
      }
      if (!gaps.length) throw Error('No samples in contact window');
      const f = s.frames.at(-1);
      console.log(clip.name, {
        frames: gaps.length,
        minMM: 1000 * Math.min(...gaps),
        maxMM: 1000 * Math.max(...gaps),
        endY: add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)))[1],
      });
    }
  }
}
