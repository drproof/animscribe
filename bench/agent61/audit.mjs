import fs from 'node:fs';
import { openBody, checkBody } from '../../src/any/tools.js';
import { skinOf, skinned } from '../../src/any/skin.js';
import { inside, nearest, toRest } from '../../src/any/things.js';
import { add, sub, qrot, dist } from '../../src/math.js';
for (const id of process.argv.slice(2)) {
  const dir = 'out/' + id + '/';
  const { B, clips } = openBody(fs.readFileSync(dir + 'out.glb'));
  const skin = skinOf(B);
  for (const s of clips) {
    const frames = s.frames.map((f, i) => {
      const row = { time: s.times[i], body: f.p[B.body] };
      const points = skin.map(seg => seg.map(v => skinned(B, f, v)));
      for (const c of Object.values(B.chains)) {
        const j = c.joints.at(-1);
        row[c.name] = {
          tip: add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest))),
          low: Math.min(...points[j].map(p => p[1] - B.floor)),
        };
      }
      for (const [name, obj] of Object.entries(B.things)) {
        let min = Infinity;
        for (const seg of points)
          for (const v of seg) {
            const p = toRest(obj, f, v);
            min = Math.min(min, (inside(obj, p) ? -1 : 1) * dist(nearest(obj, p), p));
          }
        row['gap_' + name] = min;
      }
      return row;
    });
    fs.writeFileSync(dir + 'audit.json', JSON.stringify(frames));
    const report = checkBody(B, s);
    console.log(id, report.problems.length, 'issues', report.open, 'open');
    for (const name of Object.keys(B.things)) {
      const d = frames.map(r => r['gap_' + name]),
        m = Math.min(...d);
      console.log(name, Math.round(m * 10000) / 10, 'mm at', frames[d.indexOf(m)].time.toFixed(2));
    }
  }
}
