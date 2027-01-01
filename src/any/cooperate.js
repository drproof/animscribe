import {
  add,
  sub,
  mul,
  dist,
  norm,
  len,
  dot,
  qrot,
  qmul,
  qfromto,
  qaxis,
  cross,
  clamp,
  slerp,
} from '../math.js';
import { between, capsules } from './capsules.js';
function nearBox(t, v, r) {
  let d = 0;
  for (let k = 0; k < 3; k++) d += (v[k] - clamp(v[k], t.lo[k], t.hi[k])) ** 2;
  return d <= r * r;
}
import { smooth } from './curves.js';
import { fade, rampFor } from './fade.js';

const up = [0, 1, 0];
function line(B, c, f) {
  const j = c.joints.at(-1);
  return [...c.joints.map(i => f.p[i]), add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)))];
}
function overlap(a, b, r, s) {
  for (let i = 0; i < r.length; i++)
    for (let j = 0; j < s.length; j++) if (between(a[i], a[i + 1], b[j], b[j + 1]) < r[i] + s[j]) return true;
  return false;
}
// Construct a planar bend of the requested chord length. Turning each successive
// link by the same angle gives a continuous branch even for unequal lengths.
function arc(points, pole, angle, base = points[0], goal = points.at(-1)) {
  const chord = sub(goal, base),
    d = len(chord);
  const axis = cross(chord, pole);
  if (len(axis) < 1e-6) return;
  const dir = qrot(qaxis(norm(axis), angle), norm(chord));
  const side = norm(sub(pole, mul(dir, dot(pole, dir))));
  const lengths = points.slice(1).map((p, i) => dist(p, points[i]));
  let lo = 0,
    hi = 4 / lengths.length,
    offset = 0,
    step;
  for (let k = 0; k < 23; k++) {
    step = (lo + hi) / 2;
    // cos and sin of i * step, turned on from link to link
    const [cs, sn] = [Math.cos(step), Math.sin(step)];
    let x = 0,
      y = 0,
      a = 1,
      b = 0;
    for (const l of lengths) {
      x += l * a;
      y += l * b;
      const n = a * cs - b * sn;
      b = b * cs + a * sn;
      a = n;
    }
    if (x * x + y * y > d * d) lo = step;
    else hi = step;
    offset = Math.atan2(y, x);
  }
  const path = [base];
  lengths.forEach((l, i) => {
    const t = offset - i * step;
    path.push(add(path.at(-1), add(mul(dir, l * Math.cos(t)), mul(side, l * Math.sin(t)))));
  });
  if (dist(path.at(-1), add(base, mul(dir, d))) > 1e-5) return;
  return path;
}
// From one shape of a chain to another, link by link, lengths kept.
function blend(a, b, w) {
  const out = [b[0]];
  for (let k = 1; k < a.length; k++) {
    const [u, v] = [sub(a[k], a[k - 1]), sub(b[k], b[k - 1])];
    out.push(add(out[k - 1], qrot(slerp([0, 0, 0, 1], qfromto(u, v), w), u)));
  }
  return out;
}

export function cooperate(B, frames, times, chains, bendAll, things, loop = false) {
  const targets = new Set(frames.flatMap(f => (f.ends ?? []).map(x => x.c)));
  const free = chains.filter(
    c =>
      targets.has(c) &&
      !c.override &&
      !c.kids.length &&
      c.joints.length >= 3 &&
      !c.joints.includes(B.body) &&
      !frames.some(f => f.feet?.some(x => x.c === c && x.on)),
  );
  const plans = [];
  if (free.length < 2) return plans;
  const radius = new Map(capsules(B).map(x => [x.j, x.r]));
  const used = new Set();
  for (const [i, a] of free.entries())
    for (const b of free.slice(i + 1)) {
      if (used.has(a) || used.has(b)) continue;
      const pair = [a, b],
        r = pair.map(c => c.joints.map(j => radius.get(j) ?? 0));
      const lines = frames.map(f => pair.map(c => line(B, c, f)));
      const crossed = lines.map(p => overlap(...p, ...r));
      if (!crossed.some(Boolean)) continue;
      const boxed = lines.map(p =>
        p.some((l, h) => l.some(v => things.some(t => nearBox(t, v, Math.max(...r[h]))))),
      );
      const blocked = boxed.some(Boolean);
      // Around the crossing only, if that works, so that both start and end as written. A tip that has arrived stays.
      const e = fade(
        crossed.map((v, k) => v || boxed[k]),
        frames.length,
        times[1] - times[0],
        rampFor(0.35 * Math.max(a.len, b.len), 12),
        { loop, still: frames.map(f => !!f.ends?.some(x => pair.includes(x.c) && x.w > 0.995)) },
      );
      const order = lines.reduce((v, p) => v + p[0].at(-1)[1] - p[1].at(-1)[1], 0) >= 0 ? 1 : -1;
      const weights = frames.map(f =>
        pair.map(c => {
          const w = Math.max(0, ...(f.ends ?? []).filter(x => x.c === c).map(x => x.w));
          return smooth(clamp((0.995 - w) / 0.45, 0, 1)) * (blocked ? 1 : smooth(Math.min(1, w * 4)));
        }),
      );
      const first = [...new Set([...[...lines.keys()].filter(k => crossed[k] || boxed[k]), ...lines.keys()])];
      search: for (const w of e ? [e, null] : [null])
        for (const deg of [0, 5, 10, 16, 23, 30])
          candidate: for (const sign of [order, -order]) {
            const paths = [];
            for (const k of first) {
              const p = lines[k];
              const next = p.map((l, h) => {
                if (w && !w[k]) return l;
                const bent = arc(l, mul(up, h ? -sign : sign), deg * weights[k][h]);
                return bent && w && w[k] < 1 ? blend(l, bent, w[k]) : bent;
              });
              if (next.some(l => !l) || overlap(...next, ...r)) continue candidate;
              for (const [h, l] of next.entries())
                for (const [j, v] of l.entries()) {
                  if (v[1] < B.floor || things.some(t => nearBox(t, v, r[h][Math.min(j, r[h].length - 1)])))
                    continue candidate;
                }
              paths[k] = next;
            }
            frames.forEach((f, k) =>
              pair.forEach((c, h) => {
                const p = lines[k][h],
                  l = paths[k][h];
                bendAll(
                  f,
                  c,
                  c.joints.map((j, m) => qmul(qfromto(sub(p[m + 1], p[m]), sub(l[m + 1], l[m])), f.W[j])),
                );
              }),
            );
            pair.forEach(c => used.add(c));
            plans.push({
              chain: a.name,
              partner: b.name,
              start: 0,
              end: times.at(-1),
              deg,
              sign,
              fades: !!w,
            });
            break search;
          }
    }
  return plans;
}
export { line, overlap, arc, blend };
