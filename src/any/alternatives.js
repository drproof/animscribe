import { capsules } from './capsules.js';
import { dist } from '../math.js';

// Only act on explicit measurements and failed pose geometry. The author
// retains all targets, expectations, times and chain names.
export function* alternatives(B, c, errors) {
  for (const {
    a: [prefix, verb, key, min],
  } of c.expect) {
    if (prefix !== 'motion' || verb !== 'rise' || !(+min > 0)) continue;
    const name = key.replace(/\.tip$/, ''),
      leg = B.chains[name];
    if (leg?.kind !== 'leg' || !errors.some(p => p.includes(name))) continue;
    const rows = structuredClone(c.rows);
    const max = Math.max(0, ...rows.map(r => r.v[name]?.[1] ?? 0));
    if (!max) continue;
    for (const r of rows) {
      const angle = r.v[name]?.[1];
      if (!(angle > 0) || r.v[name + '.tip'] || r.v[name + '.to']) continue;
      r.v[name + '.tip'] = [0, (Math.max(+min + 1, leg.len * 25) * angle) / max, 0];
      delete r.v[name];
    }
    yield { rows, label: 'lift ' + name + ' vertically' };
  }
  if (!errors.some(x => x.startsWith('HIT '))) return;
  // For several converging free tips, test fractional separation towards
  // the respective rest positions. No alteration to explicit touch pairs.
  for (const row of c.rows) {
    const tips = Object.keys(row.v)
      .filter(k => k.endsWith('.to') && row.v[k].length === 3)
      .map(k => ({ k, c: B.chains[k.slice(0, -3)] }))
      .filter(v => v.c && !v.c.ground);
    const crowded = tips.filter(a =>
      tips.some(b => a !== b && dist(row.v[a.k], row.v[b.k]) < 100 * (radius(a) + radius(b))),
    );
    function radius(a) {
      return capsules(B).find(v => v.j === a.c.joints.at(-1))?.r ?? 0;
    }
    if (crowded.length < 3) continue;
    for (const scale of [0.1, 0.15, 0.2, 0.25, 0.3]) {
      const rows = structuredClone(c.rows),
        v = rows[c.rows.indexOf(row)].v;
      for (const a of crowded) {
        const rest = B.coords(a.c.tip);
        for (const axis of [0, 2]) v[a.k][axis] += scale * (100 * rest[axis] - v[a.k][axis]);
      }
      yield {
        rows,
        label: 'separate crowded tips at ' + row.t + 's by ' + Math.round(100 * scale) + '% toward rest',
      };
    }
  }
}
