import { add, sub, mul, dot, len, dist, norm, qfromto, qmul, qaxis, qrot, clamp } from '../math.js';
import { line, overlap, arc } from './cooperate.js';
import { capsules } from './capsules.js';
import { inside } from './things.js';
import { smooth } from './curves.js';

const zero = [0, 0, 0],
  up = [0, 1, 0];

// Split at the knee. Rotate the two rigid subchains, preserving the old
// bending plane and the exact world endpoint. Reject unreachable stances.
function anchor(p, delta) {
  const k = Math.floor((p.length - 1) / 2),
    o = add(p[0], delta),
    tip = p.at(-1);
  const a = dist(p[0], p[k]),
    b = dist(p[k], tip),
    d = dist(o, tip);
  if (!k || d < 1e-7 || d > a + b || d < Math.abs(a - b)) return;
  const u = norm(sub(tip, o)),
    v = sub(p[k], p[0]),
    side = sub(v, mul(u, dot(v, u)));
  if (len(side) < 1e-7) return;
  const x = (a * a - b * b + d * d) / (2 * d);
  const knee = add(add(o, mul(u, x)), mul(norm(side), Math.sqrt(Math.max(0, a * a - x * x))));
  const first = qfromto(v, sub(knee, o)),
    second = qfromto(sub(tip, p[k]), sub(tip, knee));
  return p.map((t, i) => (i < k ? add(o, qrot(first, sub(t, p[0]))) : add(knee, qrot(second, sub(t, p[k])))));
}

function rotate(p, axis, angle) {
  const q = qaxis(axis, angle);
  return p.map(t => add(p[0], qrot(q, sub(t, p[0]))));
}

function* offsets(size) {
  yield zero;
  for (const d of [0.025, 0.05, 0.08, 0.115]) {
    for (const v of [
      [0, -1, 0],
      [1, -0.28, 0],
      [-1, -0.28, 0],
      [0, -0.28, 1],
      [0, -0.28, -1],
      [0, 1, 0],
    ])
      yield mul(v, size * d);
  }
}

// A bounded whole-clip search. Use one root offset and one bend choice per
// chain across every frame. Earlier chains constrain the remaining branches.
export function globalPlan(B, S, check) {
  const things = Object.values(B.things);
  if (S.rows.some(r => r.on?.length || r.at) || S.frames.some(f => f.things) || !S.dur) return S;
  const F = S.frames;
  const targets = new Set(F.flatMap(f => (f.ends ?? []).map(x => x.c)));
  if (!things.length && targets.size < 2) return S;
  const skin = B.J.map(j => {
    const pts = j.skin.map(([m, i]) => sub(B.meshes[m].pos[i], j.rest));
    return { pts, r: pts.reduce((a, p) => Math.max(a, len(p)), 0) };
  });
  function blocked(j, p, q) {
    const { pts, r } = skin[j];
    for (const t of things) {
      if (p.some((v, i) => v < t.lo[i] - r || v > t.hi[i] + r)) continue;
      for (const v of pts) if (inside(t, add(p, qrot(q, v)))) return true;
    }
    return false;
  }
  const hit = new Set();
  if (things.length) for (const j of B.J) if (F.some(f => blocked(j.i, f.p[j.i], f.W[j.i]))) hit.add(j.i);
  if (!hit.size && (targets.size < 2 || !check(B, S).problems.some(p => /^(HIT|REACH) /.test(p)))) return S;
  const feet = new Set(F.flatMap(f => (f.feet ?? []).map(x => x.c)));
  const chains = Object.values(B.chains).filter(
    c =>
      !c.sub &&
      !c.override &&
      !c.kids.length &&
      !c.joints.includes(B.body) &&
      (feet.has(c) || targets.has(c) || c.joints.some(j => hit.has(j))),
  );
  if (!chains.length) return S;
  const joints = new Set(chains.flatMap(c => c.joints));
  if (chains.some(c => c.joints.some((j, k) => B.J[j].kids.some(child => child !== c.joints[k + 1]))))
    return S;
  const radii = new Map(capsules(B).map(x => [x.j, x.r]));
  const keys = S.rows.map(r => Math.round((r.t / S.dur) * (F.length - 1)));
  const order = [...new Set([...keys, ...F.keys()])];
  const parts = chains
    .map(c => {
      const path = F.map(f => line(B, c, f));
      const w = F.map(f => Math.max(0, ...(f.ends ?? []).filter(x => x.c === c).map(x => x.w)));
      const lift = F.map(f => {
        const u = clamp(f.feet?.find(x => x.c === c)?.free ?? 0, 0, 1);
        return smooth(4 * u * (1 - u));
      });
      const active = c.joints.some(j => hit.has(j));
      const r = c.joints.map(j => radii.get(j) ?? 0);
      return { c, path, w, lift, active, r, target: targets.has(c), foot: feet.has(c) };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || Number(b.target) - Number(a.target));
  for (const { c, path } of parts)
    for (const [i, row] of S.rows.entries()) {
      if (row.v?.[c.name] && things.some(t => inside(t, path[keys[i]].at(-1)))) return S;
    }
  const moving = parts.filter(p => p.target);
  const canShift = [...feet, ...targets].every(c => chains.includes(c)) && feet.size > 0;
  const rest = B.J.filter(j => !joints.has(j.i));
  let attempts = 0;
  for (const shift of offsets(B.size)) {
    if (shift !== zero && !canShift) break;
    if (shift[1] < 0 && -shift[1] > 0.32 * (F[0].p[B.body][1] - B.floor)) continue;
    if (rest.some(j => F.some(f => blocked(j.i, add(f.p[j.i], shift), f.W[j.i])))) continue;
    const chosen = [];
    let budget = 160;
    function solve(index) {
      if (index === parts.length) return true;
      const part = parts[index],
        { c, path, w, active, target, foot } = part;
      const cache = [];
      function base(i) {
        if (cache[i]) return cache[i];
        const p = path[i];
        if (shift === zero) return p;
        if (foot) return (cache[i] = anchor(p, shift));
        if (target) return p;
        return (cache[i] = p.map(v => add(v, shift)));
      }
      const options = target && shift !== zero ? [] : [{}];
      if (target && !foot && c.joints.length >= 3) {
        const high = path.reduce((s, p) => s + p.at(-1)[1] - p[0][1], 0) >= 0 ? 1 : -1;
        for (const angle of [12, 22, 32, 0])
          for (const sign of [high, -high])
            for (const tilt of [0, 0.65, -0.65]) options.push({ pole: norm([tilt, sign, 0]), angle });
      } else if (active && !target) {
        for (const angle of [12, -12, 25, -25, 40, -40, 55, -55, 72, -72]) {
          if (foot) {
            options.push({ angle, swivel: true });
            if (part.lift.some(x => x > 0))
              for (const axis of [B.left, B.fwd, up])
                for (const swing of [24, -24, 42, -42]) options.push({ angle, axis, swing });
          } else for (const axis of [up, B.left, B.fwd]) options.push({ angle, axis });
        }
      }
      candidate: for (const opt of options) {
        if (--budget < 0) return false;
        const frames = [];
        for (const i of order) {
          const p = base(i);
          if (!p) return false;
          let l = p;
          if (opt.pole) {
            const free = smooth(clamp((0.995 - w[i]) / 0.65, 0, 1));
            const goal = F[i].ends?.findLast(x => x.c === c)?.goal ?? p.at(-1);
            const aim = add(p.at(-1), add(mul(shift, free), mul(sub(goal, p.at(-1)), 1 - free)));
            l = arc(
              p,
              opt.pole,
              opt.angle * smooth(clamp((0.995 - w[i]) / 0.6, 0, 1)),
              add(p[0], shift),
              aim,
            );
          } else if (opt.swing)
            l = rotate(rotate(p, norm(sub(p.at(-1), p[0])), opt.angle), opt.axis, opt.swing * part.lift[i]);
          else if (opt.angle) l = rotate(p, opt.axis ?? norm(sub(p.at(-1), p[0])), opt.angle);
          if (!l) continue candidate;
          if (
            target &&
            moving.length > 1 &&
            chosen.some(q => q.part.target && overlap(l, q.frames[i].l, part.r, q.part.r))
          )
            continue candidate;
          const W = [];
          for (const [k, j] of c.joints.entries()) {
            const old = path[i];
            const q =
              l === old ? F[i].W[j] : qmul(qfromto(sub(old[k + 1], old[k]), sub(l[k + 1], l[k])), F[i].W[j]);
            if (blocked(j, l[k], q)) continue candidate;
            W.push(q);
          }
          frames[i] = { l, W };
        }
        chosen.push({ part, frames, opt });
        if (solve(index + 1)) return true;
        chosen.pop();
      }
      return false;
    }
    if (!solve(0)) continue;
    const frames = F.map((f, i) => {
      const p = f.p.map(v => add(v, shift)),
        W = [...f.W];
      for (const q of chosen)
        q.part.c.joints.forEach((j, k) => {
          p[j] = q.frames[i].l[k];
          W[j] = q.frames[i].W[k];
        });
      const ends = f.ends?.map(x => {
        const j = x.c.joints.at(-1);
        const tip = add(p[j], qrot(W[j], sub(x.c.tip, B.J[j].rest)));
        return { ...x, miss: dist(tip, x.goal) };
      });
      return { ...f, p, W, ends, mid: add(f.mid, shift), off: add(f.off, shift) };
    });
    const plan = {
      ...S,
      frames,
      detours: [
        ...S.detours,
        { shift, chains: chosen.map(q => ({ name: q.part.c.name, ...q.opt })), start: 0, end: S.dur },
      ],
    };
    if (!check(B, plan).problems.length) return plan;
    if (++attempts >= 4) break;
  }
  return S;
}
