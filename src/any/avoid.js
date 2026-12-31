import { cooperate } from './cooperate.js';
// Between authored rows, rotate a free chain around its root. The same
// rotation on every link keeps its shape and all internal joint angles.
import { add, sub, dist, norm, len, qaxis, qrot, qmul, clamp } from '../math.js';
import { inside, stuck } from './things.js';
import { smooth } from './curves.js';
import { fade, rampFor } from './fade.js';

const Y = [0, 1, 0];

export function avoid(
  B,
  frames,
  times,
  rows,
  chains,
  bendAll,
  contacts = new Set(),
  touches = new Map(),
  loop = false,
) {
  // What the body stands on is no obstacle.
  const things = Object.values(B.things).filter(
    it => it.hi.every((v, k) => v > it.lo[k]) && it.hi[1] > B.floor + 0.012 * B.size,
  );
  const detours = cooperate(
    B,
    frames,
    times,
    chains.filter(c => !contacts.has(c)),
    bendAll,
    things,
    loop,
  );
  if (!things.length) return detours;
  for (const c of chains) {
    if (c.override || c.kids.length || c.joints.includes(B.body) || c.kind === 'bit') continue;
    const root = c.joints[0],
      end = c.joints.at(-1),
      tip = sub(c.tip, B.J[end].rest);
    // Material points in the local coordinates of the chain's bones.
    const skin = [];
    for (const j of c.joints) {
      const joint = B.J[j],
        stride = Math.max(1, Math.ceil(joint.skin.length / 48));
      for (let k = 0; k < joint.skin.length; k += stride) {
        const [m, i] = joint.skin[k];
        skin.push([j, sub(B.meshes[m].pos[i], joint.rest)]);
      }
    }
    if (!skin.length) continue;
    const met = touches.get(c),
      into = (it, p) => stuck(it, p, met?.has(it) ? 0.012 * B.size : 0);
    for (let k = 1; k < rows.length; k++) {
      const start = rows[k - 1].t,
        duration = rows[k].t - start;
      if (rows[k].hold || duration < 0.25) continue;
      const path = [];
      const first = Math.max(0, Math.floor(start / (times[1] - times[0])));
      const last = Math.min(times.length, Math.ceil(rows[k].t / (times[1] - times[0])) + 1);
      const interval = frames.slice(first, last);
      const near = things.filter(it =>
        interval.some(f => {
          const base = f.p[root];
          const closest = base.map((v, a) => clamp(v, it.lo[a], it.hi[a]));
          return dist(base, closest) < c.len * 1.25;
        }),
      );
      if (!near.length) continue;
      for (let i = first; i < last; i++) {
        const u = (times[i] - start) / duration;
        if (u <= 0 || u >= 1) continue;
        const f = frames[i],
          base = f.p[root],
          foot = f.feet?.find(x => x.c === c);
        const locked = (foot?.on && !foot.free) || f.ends?.some(x => x.c === c && x.w > 0.995);
        const weight = locked ? 0 : Math.min(u, 1 - u) * duration;
        const points = skin.map(([j, v]) => add(sub(f.p[j], base), qrot(f.W[j], v)));
        const low = base[1] + Math.min(...points.map(v => v[1])) - B.floor;
        const free =
          c.kind === 'leg'
            ? smooth(clamp((low - Math.min(0.01 * B.size, 0.03 * c.len)) / (0.06 * c.len), 0, 1))
            : 1;
        const chord = add(sub(f.p[end], base), qrot(f.W[end], tip));
        path.push({ f, base, weight, free, points, pivot: len(chord) > 1e-6 ? norm(chord) : null });
      }
      if (!path.some(p => p.weight && p.free)) continue;
      // Fade to zero on either side of planted feet and explicit contacts.
      const dt = times[1] - times[0];
      for (let i = 1; i < path.length; i++)
        path[i].weight = Math.min(path[i].weight, path[i - 1].weight + dt);
      for (let i = path.length - 2; i >= 0; i--)
        path[i].weight = Math.min(path[i].weight, path[i + 1].weight + dt);
      for (const p of path) p.weight = smooth(Math.min(1, p.weight / 0.22));
      const rotation = ({ pivot, free, weight }, axis, deg, swivel) => {
        const swing = qaxis(axis, deg * weight * free);
        return swivel && pivot && free < 1 ? qmul(swing, qaxis(pivot, deg * weight * (1 - free))) : swing;
      };
      const hits = (axis, deg, swivel) => {
        for (const sample of path) {
          const { base, weight, points } = sample;
          if (!weight) continue;
          const q = deg ? rotation(sample, axis, deg, swivel) : null;
          for (const v of points) {
            const p = add(base, q ? qrot(q, v) : v);
            if (q && p[1] < Math.min(B.floor, base[1] + v[1]) - 0.001 * B.size) return true;
            for (const it of near) if (into(it, p)) return true;
          }
        }
        return false;
      };
      if (!hits(Y, 0)) continue;
      search: for (const swivel of c.kind === 'leg' ? [false, true] : [false])
        for (let a = 5; a <= 45; a += 5)
          for (const axis of [Y, B.left, B.fwd])
            for (const deg of [a, -a]) {
              if (hits(axis, deg, swivel)) continue;
              for (const sample of path) {
                const { f, weight } = sample;
                if (!weight) continue;
                const q = rotation(sample, axis, deg, swivel);
                bendAll(
                  f,
                  c,
                  c.joints.map(j => qmul(q, f.W[j])),
                );
              }
              detours.push({ chain: c.name, start, end: rows[k].t, axis, deg, swivel });
              break search;
            }
    }
    // Named object contacts have their own surface approach in reachTo.
    // Do not reinterpret intentional skin contact as a blocked free pose.
    if (contacts.has(c)) continue;
    // A collision spanning a key needs one continuous correction across rows.
    // Keep planted tips stationary by rotating around the base-to-tip chord.
    const keys = rows.map(r => Math.round((r.t / times.at(-1)) * (frames.length - 1)));
    const hit = f =>
      skin.some(([j, v]) => {
        const p = add(f.p[j], qrot(f.W[j], v));
        return things.some(t => into(t, p));
      });
    const blocked = keys.filter(i => frames[i] && hit(frames[i]));
    if (!blocked.length) continue;
    const fixed = [];
    for (const [i, r] of rows.entries()) {
      if (!Object.keys(r.v ?? {}).some(k => k === c.name || k.startsWith(c.name + '.'))) continue;
      const f = frames[keys[i]];
      if (!f) continue;
      const endpoint = add(f.p[end], qrot(f.W[end], tip));
      // An explicitly placed tip inside a wall is an unsatisfiable request.
      if (blocked.includes(keys[i]) && !things.some(t => inside(t, endpoint))) continue;
      let last = i;
      while (rows[last + 1]?.hold) last++;
      fixed.push([times[keys[i]], times[keys[last]]]);
    }
    const path = frames.map((f, i) => {
      const base = f.p[root],
        chord = add(sub(f.p[end], base), qrot(f.W[end], tip));
      const weight = fixed.reduce(
        (w, [a, b]) => Math.min(w, smooth(clamp(Math.max(a - times[i], times[i] - b) / 0.4, 0, 1))),
        1,
      );
      const target = Math.max(0, ...(f.ends ?? []).filter(x => x.c === c).map(x => x.w));
      const foot = f.feet?.find(x => x.c === c);
      const swing = foot?.on
        ? smooth(clamp(foot.free || 0, 0, 1))
        : smooth(clamp((0.995 - target) / 0.55, 0, 1));
      return { base, f, weight, swing, pivot: len(chord) > 1e-6 ? norm(chord) : null };
    });
    // First only around the frames that are blocked, fading in and out, so
    // that free poses stay as written. Then, if that fails, all clip long.
    const bad = frames.map(hit),
      dt = times[1] - times[0],
      order = [...new Set([...blocked, ...keys, ...frames.keys()])].filter(i => path[i]),
      dead = new Set();
    searchKeys: for (const pass of [0, 1])
      for (let a = 5; a <= 45; a += 5) {
        const e = pass
          ? null
          : fade(bad, frames.length, dt, rampFor(2 * Math.sin((a * Math.PI) / 360) * c.len, 12), { loop });
        if (!pass && !e) continue;
        for (const axis of [null, Y, B.left, B.fwd])
          candidate: for (const deg of [a, -a]) {
            const key = `${axis} ${deg}`;
            if (pass && dead.has(key)) continue;
            const turns = [];
            for (const i of order) {
              const { base, f, swing, pivot } = path[i],
                weight = path[i].weight * (e ? e[i] : 1);
              if (!axis && !pivot) continue candidate;
              const turn = qaxis(axis ?? pivot, deg * weight * (axis ? swing : 1));
              const q =
                axis && pivot && c.kind === 'leg' && swing < 1
                  ? qmul(turn, qaxis(pivot, deg * weight * (1 - swing)))
                  : turn;
              turns[i] = q;
              for (const [j, v] of skin) {
                const rel = add(sub(f.p[j], base), qrot(f.W[j], v));
                const p = add(base, qrot(q, rel));
                if (
                  p[1] < Math.min(B.floor, base[1] + rel[1]) - 0.001 * B.size ||
                  things.some(t => into(t, p))
                ) {
                  // Blocked where the correction is complete: no fade helps.
                  if (!e || e[i] === 1) dead.add(key);
                  continue candidate;
                }
              }
            }
            frames.forEach((f, i) =>
              bendAll(
                f,
                c,
                c.joints.map(j => qmul(turns[i], f.W[j])),
              ),
            );
            detours.push({
              chain: c.name,
              start: 0,
              end: times.at(-1),
              axis,
              deg,
              swivel: !axis,
              keys: blocked,
              fades: !!e,
            });
            break searchKeys;
          }
      }
  }
  return detours;
}
