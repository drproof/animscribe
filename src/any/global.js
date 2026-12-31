import { add, sub, mul, dot, len, dist, norm, slerp, qfromto, qmul, qaxis, qrot, clamp } from '../math.js';
import { line, overlap, arc } from './cooperate.js';
import { capsules } from './capsules.js';
import { inside, stuck } from './things.js';
import { smooth } from './curves.js';
import { fade, rampFor } from './fade.js';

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

// Every 16th frame, then the ones between: what fails, fails early.
function sparse(n) {
  const out = new Set();
  for (let d = 16; d >= 1; d /= 2) for (let i = 0; i < n; i += d) out.add(i);
  return [...out];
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

// A bounded search over the clip. One root offset and one bend choice per
// chain, complete where the clip is blocked. They fade in before and out
// after that (fade.js), so that free poses stay as authored. Only where no
// such plan exists do they last for the whole clip. Earlier chains constrain
// the remaining branches.
export function globalPlan(B, S, check) {
  // What the body stands on is no obstacle.
  const things = Object.values(B.things).filter(t => t.hi[1] > B.floor + 0.012 * B.size);
  if (S.rows.some(r => r.on?.length || r.at) || S.frames.some(f => f.things) || !S.dur) return S;
  const F = S.frames;
  const targets = new Set(F.flatMap(f => (f.ends ?? []).map(x => x.c)));
  if (!things.length && targets.size < 2) return S;
  const skin = B.J.map(j => {
    const pts = j.skin.map(([m, i]) => sub(B.meshes[m].pos[i], j.rest));
    return { pts, r: pts.reduce((a, p) => Math.max(a, len(p)), 0) };
  });
  // A chain may touch the thing it is meant to touch.
  const met = new Map();
  for (const [c, L] of S.touches ?? []) for (const j of c.joints) met.set(j, L);
  function blocked(j, p, q) {
    const { pts, r } = skin[j];
    for (const t of things) {
      if (p.some((v, i) => v < t.lo[i] - r || v > t.hi[i] + r)) continue;
      const soft = met.get(j)?.has(t) ? 0.012 * B.size : 0;
      for (const v of pts) if (stuck(t, add(p, qrot(q, v)), soft)) return true;
    }
    return false;
  }
  // The lowest point of a link, exact only where it may reach the floor.
  function lowest(j, p, [x, y, z, w]) {
    const { pts, r } = skin[j];
    if (p[1] - r >= B.floor) return p[1] - r;
    const [a, b, c] = [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)];
    let low = Infinity;
    for (const v of pts) low = Math.min(low, a * v[0] + b * v[1] + c * v[2]);
    return p[1] + low;
  }
  const hit = new Set();
  // Frames in which something is blocked.
  const bad = new Array(F.length).fill(false);
  if (things.length)
    for (const j of B.J)
      F.forEach((f, i) => {
        if (blocked(j.i, f.p[j.i], f.W[j.i])) {
          hit.add(j.i);
          bad[i] = true;
        }
      });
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
      // A foot that stands must not turn on the spot, and no link goes deeper than it was authored.
      const stands = F.map(f => !!f.feet?.some(x => x.c === c && x.on && !x.free));
      const low = F.map((f, i) =>
        c.joints.map((j, k) => Math.min(B.floor, lowest(j, path[i][k], f.W[j])) - 0.004 * B.size),
      );
      return { c, path, w, lift, active, r, stands, low, target: targets.has(c), foot: feet.has(c) };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || Number(b.target) - Number(a.target));
  for (const { c, path } of parts)
    for (const [i, row] of S.rows.entries()) {
      if (row.v?.[c.name] && things.some(t => inside(t, path[keys[i]].at(-1)))) return S;
    }
  const moving = parts.filter(p => p.target);
  F.forEach((f, i) => {
    bad[i] ||=
      moving.some((a, k) => moving.slice(k + 1).some(b => overlap(a.path[i], b.path[i], a.r, b.r))) ||
      !!f.ends?.some(x => x.w > 0.995 && x.miss > 0.01 * B.size);
  });
  // Blocked frames first: a choice that fails there fails with and without fading.
  const order = [...new Set([...sparse(F.length).filter(i => bad[i]), ...keys, ...sparse(F.length)])];
  const dt = S.dur / (F.length - 1);
  const held = new Map(moving.map(p => [p, p.w.map(w => w > 0.995)]));
  // Slow characters take their time.
  const slow = 1 / clamp(S.natures?.body.pace ?? 1, 0.6, 1.3);
  const ramp = way => slow * rampFor(way, 12);
  const canShift = [...feet, ...targets].every(c => chains.includes(c)) && feet.size > 0;
  const rest = B.J.filter(j => !joints.has(j.i));
  let attempts = 0;
  const dead = new Set();
  for (const fading of [true, false])
    for (const shift of offsets(B.size)) {
      if (shift !== zero && !canShift) break;
      if (shift[1] < 0 && -shift[1] > 0.32 * (F[0].p[B.body][1] - B.floor)) continue;
      const name = shift.join();
      if (dead.has(name)) continue;
      // How much of the offset applies in each frame.
      const e = fading ? fade(bad, F.length, dt, slow * rampFor(len(shift), 2.2), { loop: S.loop }) : null;
      if (fading && !e) continue;
      const go = F.map((_, i) => (e ? mul(shift, e[i]) : shift));
      const stop = order.find(i => rest.some(j => blocked(j.i, add(F[i].p[j.i], go[i]), F[i].W[j.i])));
      if (stop !== undefined) {
        if (bad[stop]) dead.add(name);
        continue;
      }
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
          if (shift === zero || (e && !e[i])) return p;
          if (foot) return (cache[i] = anchor(p, go[i]));
          return (cache[i] = p.map(v => add(v, go[i])));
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
          const label = `${name} ${index} ${opt.pole ?? opt.axis ?? ''} ${opt.angle} ${opt.swing}`;
          if (dead.has(label)) continue;
          if (--budget < 0) return false;
          const way = ((Math.abs(opt.angle ?? 0) + Math.abs(opt.swing ?? 0)) * Math.PI * c.len) / 180;
          // With an offset the chain has to hold its goal as long as it lasts.
          const g = !e
            ? null
            : opt.pole
              ? fade(
                  e.map((v, i) => bad[i] || (v > 0 && held.get(part)[i] && shift !== zero)),
                  F.length,
                  dt,
                  ramp(0.35 * c.len),
                  { loop: S.loop, still: held.get(part) },
                )
              : opt.angle
                ? fade(bad, F.length, dt, ramp(way), { loop: S.loop, still: part.stands })
                : e;
          const frames = [];
          for (const i of order) {
            const p = base(i);
            if (!p) return false;
            let l = p;
            const k = g ? g[i] : 1;
            if (!k) l = p;
            else if (opt.pole) {
              // p already stands on the moved root, `old` where it was.
              const old = path[i],
                free = smooth(clamp((0.995 - w[i]) / 0.65, 0, 1)),
                goal = F[i].ends?.findLast(x => x.c === c)?.goal ?? old.at(-1),
                aim = add(old.at(-1), add(mul(go[i], free), mul(sub(goal, old.at(-1)), 1 - free)));
              l = arc(old, opt.pole, opt.angle * smooth(clamp((0.995 - w[i]) / 0.6, 0, 1)), p[0], aim);
              if (l && k < 1) l = blend(p, l, k);
            } else if (opt.swing)
              l = rotate(
                rotate(p, norm(sub(p.at(-1), p[0])), k * opt.angle),
                opt.axis,
                k * opt.swing * part.lift[i],
              );
            else if (opt.angle) l = rotate(p, opt.axis ?? norm(sub(p.at(-1), p[0])), k * opt.angle);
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
                l === old
                  ? F[i].W[j]
                  : qmul(qfromto(sub(old[k + 1], old[k]), sub(l[k + 1], l[k])), F[i].W[j]);
              if ((l !== old && lowest(j, l[k], q) < part.low[i][k]) || blocked(j, l[k], q)) {
                if (bad[i] && !opt.swing) dead.add(label);
                continue candidate;
              }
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
        const p = f.p.map(v => add(v, go[i])),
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
        return { ...f, p, W, ends, mid: add(f.mid, go[i]), off: add(f.off, go[i]) };
      });
      const plan = {
        ...S,
        frames,
        detours: [
          ...S.detours,
          {
            shift,
            weight: e ?? F.map(() => 1),
            chains: chosen.map(q => ({ name: q.part.c.name, ...q.opt })),
            start: 0,
            end: S.dur,
          },
        ],
      };
      if (!check(B, plan).problems.length) return plan;
      if (++attempts % 4 === 0) break;
    }
  return S;
}
