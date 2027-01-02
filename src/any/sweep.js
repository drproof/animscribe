// A tip led along a thing from one row to the next strokes its surface: two rows are enough, no hand-made arc.
// Only a path that really belongs to the surface is led. Hovering, tapping and pressing stay as written.
import { add, sub, mul, dot, dist, len, norm, clamp, mix } from '../math.js';
import { inside, nearest, toRest, toFrame, rayExit, surfaceGap } from './things.js';
import { skinned, skinOf, capOf } from './skin.js';
import { smooth } from './curves.js';

const Y = [0, 1, 0],
  AIM = 0.0013,
  EASY = 0.0024;

// Mean over neighbouring frames, twice: no corner is left where the surface has one
function soften(L, half, keep = v => v) {
  for (let round = 0; round < 2; round++)
    L = L.map((_, i) => {
      let sum = null,
        n = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(L.length - 1, i + half); k++) {
        sum = sum ? add(sum, L[k]) : L[k];
        n++;
      }
      return keep(mul(sum, 1 / n));
    });
  return L;
}

// Out of a surface the point lies on, also below and behind: a small step in each direction, the one that leads out furthest counts
const AROUND = [-1, 0, 1]
  .flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z])))
  .filter(v => len(v));
function outOf(T, p) {
  let best = null;
  for (const v of AROUND) {
    const q = add(p, mul(norm(v), 0.004)),
      n = nearest(T, q),
      d = dist(q, n);
    if (!inside(T, q) && d > (best?.d ?? 1e-5)) best = { d, n: norm(sub(q, n)) };
  }
  return (
    best?.n ??
    norm(
      sub(
        p,
        [0, 1, 2].map(k => (T.lo[k] + T.hi[k]) / 2),
      ),
    )
  );
}

// io: frames, times, spot (row numbers to a place), solve(f, i, goal, w, thing), undo(f), tipOf, chains(name),
// stiff: the tip keeps to its way even if the limb behind it ends up inside the thing
export function sweep(B, clip, c, L, to, io) {
  const { frames, times, spot } = io,
    about = (who, what) =>
      B.things[what] && io.chains(who.replace(/\.tip$/, '')).includes(c) ? B.things[what] : null,
    barred = new Set(),
    windows = [];
  for (const { a } of clip.expect ?? []) {
    if (!a?.[2]) continue;
    const T = a[0] === 'figure' ? B.things[a[2]] : about(a[0], a[2]);
    if (!T) continue;
    if (a[1] === 'clear') barred.add(T);
    const m = a
      .slice(3)
      .map(w => /^(\d*\.?\d+)-(\d*\.?\d+)$/.exec(w))
      .find(Boolean);
    if (a[1] === 'touches' && m) windows.push({ T, a: +m[1] - 0.02, b: +m[2] + 0.02 });
  }
  const things = Object.values(B.things).filter(
    T => !barred.has(T) && T.hi.every((v, k) => v > T.lo[k]) && T.hi[1] > B.floor + 0.012 * B.size,
  );
  if (!things.length) return null;
  const cap = capOf(B, c),
    bones = c.joints.flatMap(j => skinOf(B)[j] ?? []),
    skin = bones.length ? bones : cap,
    signed = (T, p) => (inside(T, p) ? -1 : 1) * dist(p, nearest(T, p)),
    gapOf = (T, f, V) =>
      surfaceGap(
        T,
        V.map(v => toRest(T, f, skinned(B, f, v))),
      ),
    // How far the middle of the tip can be from a surface its skin lies on
    reach = Math.max(io.thick, 0.008 * B.size) + 0.02 * B.size,
    dt = times[1] - times[0],
    frameAt = t => clamp(Math.round(t / dt), 0, frames.length - 1),
    said = (T, a, b) => windows.some(w => w.T === T && w.a <= a && w.b >= b),
    // A row lies on the surface if it says so, or if the skin would really be there
    known = new Map(),
    on = (T, k) => {
      const id = `${T.name} ${k}`;
      if (!known.has(id)) {
        const p = spot(L[k].v),
          i = frameAt(L[k].t),
          f = frames[i];
        let ok = Math.abs(signed(T, p)) < reach;
        if (ok && !said(T, L[k].t, L[k].t)) {
          const undo = io.solve(f, i, p, 1, T);
          ok = gapOf(T, f, cap) < 0.006 * B.size;
          undo();
        }
        known.set(id, ok);
      }
      return known.get(id);
    };
  const spans = [];
  for (const T of things) {
    let run = null;
    const end = () => {
      if (run?.moves) spans.push(run);
      run = null;
    };
    for (let k = 1; k < L.length; k++) {
      if (!L[k - 1].v || !L[k].v || !on(T, k - 1) || !on(T, k)) {
        end();
        continue;
      }
      const a = spot(L[k - 1].v),
        b = spot(L[k].v),
        way = dist(a, b),
        along = dist(nearest(T, a), nearest(T, b)),
        rest = way < 0.004 * B.size;
      // Straight into the surface is a push, far off in between is a lift
      const led =
        rest ||
        (along > 0.5 * way &&
          (said(T, L[k - 1].t, L[k].t) || signed(T, mix(a, b, 0.5)) < reach) &&
          L[k].t - L[k - 1].t > 0.05);
      if (!led) {
        end();
        continue;
      }
      run ??= { T, from: k - 1, moves: false };
      run.to = k;
      run.moves ||= !rest;
    }
    end();
  }
  if (!spans.length) return null;
  spans.sort((u, v) => u.from - v.from || v.to - u.to);
  // Two things side by side: the first span keeps its rows
  for (let k = 1; k < spans.length; k++)
    if (spans[k].from < spans[k - 1].to) {
      spans.splice(k, 1);
      k--;
    }

  for (const s of spans) {
    const T = s.T,
      centre = [0, 1, 2].map(k => (T.lo[k] + T.hi[k]) / 2),
      toRoot = sub(B.J[c.joints[0]].rest, centre),
      up = norm(add(Y, len(toRoot) > 1e-4 ? mul(norm(toRoot), 0.45) : [0, 0, 0])),
      // Out of the surface at a row
      outAt = p => {
        const d = sub(p, nearest(T, p));
        if (len(d) < 1e-4) {
          const probe = add(p, mul(up, 0.004));
          return inside(T, probe) ? outOf(T, p) : up;
        }
        return inside(T, p) ? norm(mul(d, -1)) : norm(d);
      },
      keys = L.slice(s.from, s.to + 1).map(x => ({ t: x.t, u: outAt(spot(x.v)) })),
      // Between rows on opposite sides the way leads over the outside, never through the middle
      dirAt = t => {
        const k = Math.max(
            1,
            keys.findIndex(x => x.t >= t - 1e-9),
          ),
          A = keys[k - 1],
          Z = keys[k],
          u = clamp((t - A.t) / (Z.t - A.t || 1), 0, 1),
          v = add(mix(A.u, Z.u, u), mul(up, 2 * u * (1 - u) * (1 - dot(A.u, Z.u))));
        return len(v) > 1e-3 ? norm(v) : up;
      };
    [s.a, s.b] = [keys[0].t, keys.at(-1).t];
    s.i0 = Math.ceil(s.a / dt - 1e-6);
    s.i1 = Math.min(frames.length - 1, Math.floor(s.b / dt + 1e-6));
    if (s.i1 <= s.i0) continue;
    const path = [];
    for (let i = s.i0; i <= s.i1; i++) {
      const p = toRest(T, frames[i], spot(to.v(times[i]))),
        u = dirAt(times[i]),
        within = inside(T, p),
        q = (within && rayExit(T, p, u)) || nearest(T, p),
        d = sub(p, q);
      path.push({ q, n: !within && len(d) > 1e-4 ? norm(add(norm(d), mul(u, 0.25))) : u });
    }
    const half = Math.max(1, Math.round(0.05 / dt)),
      N = soften(
        path.map(x => x.n),
        half,
        v => (len(v) > 1e-6 ? norm(v) : up),
      );
    // So tief darf das Glied hinter der Spitze die Fläche streifen, knapp unter dem, was `check` an einer Kante als Treffer zählt
    const graze = Math.min(0.0028, 0.0015 * B.size + 0.0004);
    let off = 0.5 * io.thick;
    s.led = path.map(({ q }, k) => {
      const i = s.i0 + k,
        f = frames[i],
        base = toFrame(T, f, q),
        n = norm(sub(toFrame(T, f, add(q, N[k])), base));
      let low = null,
        high = null,
        gap = 0;
      for (let round = 0; round < 8; round++) {
        const goal = add(base, mul(n, off)),
          undo = io.solve(f, i, goal, 1, T),
          short = dist(io.tipOf(f, c), goal) > 0.008 * c.len,
          g = short ? null : [gapOf(T, f, cap), gapOf(T, f, skin)];
        undo();
        if (!g || !g.every(Number.isFinite)) break;
        gap = g[0];
        // The tip lies on. Where the limb behind it is in the way, first the tip gives a little, then the limb.
        // A limb that is far inside stays there, and `check` says so, instead of losing the contact as well
        const limb = Math.max(Math.min(AIM - g[1], EASY - g[0]), -graze - g[1]),
          by = Math.max(AIM - g[0], io.stiff ? -Infinity : Math.min(limb, 0.01 * B.size - g[0]));
        if (Math.abs(by) < 0.0003) break;
        if (by > 0) low = off;
        else high = off;
        off += by;
        // Both sides known: halve instead of swinging to and fro
        if (low !== null && high !== null && (off <= low || off >= high)) off = (low + high) / 2;
        off = clamp(off, -2 * io.thick, 6 * io.thick);
      }
      return { i, q, n, off, gap };
    });
  }
  const live = spans.filter(s => s.led);
  if (!live.length) return null;

  // Where the lead begins and ends: from a row without the thing it comes and goes from outside, from a row nearby it blends
  const before = s => L[s.from - 1],
    after = s => L[s.to + 1],
    byFrame = new Map(live.flatMap(s => s.led.map(x => [x.i, { s, ...x }])));
  const ramps = [];
  for (const [k, s] of live.entries()) {
    for (const side of [-1, 1]) {
      const row = side < 0 ? before(s) : after(s);
      if (!row) continue;
      const edge = side < 0 ? s.led[0] : s.led.at(-1),
        t = times[edge.i],
        next = live[k + side],
        room = Math.abs(t - row.t),
        free = !row.v,
        span = free
          ? room
          : Math.min(
              0.25,
              next && (side < 0 ? next.to === s.from - 1 : next.from === s.to + 1) ? room / 2 : room,
            ),
        base = toFrame(s.T, frames[edge.i], edge.q),
        goal = add(base, mul(edge.n, edge.off));
      ramps.push({ s, side, t, span, free, n: edge.n, by: sub(goal, spot(to.v(t))), i: edge.i });
    }
  }
  const solved = new Map();
  for (const [i, x] of byFrame) {
    const f = frames[i],
      w = to.w(times[i]);
    if (w > 1e-4) io.solve(f, i, add(toFrame(x.s.T, f, x.q), mul(x.n, x.off)), w, x.s.T);
    solved.set(i, true);
  }
  for (let i = 0; i < frames.length; i++) {
    if (solved.has(i)) continue;
    const t = times[i],
      w = to.w(t);
    if (w <= 1e-4) continue;
    let goal = spot(to.v(t));
    for (const r of ramps) {
      const away = (t - r.t) * r.side;
      if (away <= 0 || away > r.span + 1e-6) continue;
      goal = add(goal, mul(r.by, r.free ? 1 : 1 - smooth(clamp(away / r.span, 0, 1))));
      if (r.free && !io.over) goal = add(goal, mul(norm(add(r.n, mul(Y, 0.5))), 0.35 * c.len * (1 - w)));
      r.path ??= [];
      r.path.push({ i, w, away });
    }
    solved.set(i, goal);
  }
  // On the way in and out the skin may still graze the thing. The push out of it grows and fades over time
  const rate = 1.5 * c.len,
    wide = Math.max(1, Math.round(0.06 / dt)),
    push = new Map(),
    // Pushed, but not so close to the root of the chain that it has to fold up
    pushed = (f, goal, way, by) => {
      const o = f.p[c.joints[0]],
        p = add(goal, mul(way, by)),
        d = dist(o, p),
        least = Math.min(0.45 * c.len, dist(o, goal));
      return d < least && d > 1e-6 ? add(o, mul(sub(p, o), least / d)) : p;
    },
    needFor = (r, x, way) => {
      if (x.w < 0.05) return 0;
      let need = 0;
      for (let round = 0; round < 6 && need < 0.6 * c.len; round++) {
        const f = frames[x.i],
          undo = io.solve(f, x.i, pushed(f, solved.get(x.i), way, need), x.w, r.s.T),
          g = gapOf(r.s.T, f, skin);
        undo();
        if (g >= 0.0008) break;
        need += (AIM - g) / Math.max(0.25, x.w);
      }
      return need;
    };
  for (const r of ramps) {
    if (!r.path || io.stiff) continue;
    // Along the surface's own direction, or more upwards where that is the shorter way out
    let best = null;
    for (const way of [r.n, norm(add(r.n, Y)), Y]) {
      const need = r.path.map(x => needFor(r, x, way)),
        most = Math.max(...need);
      if (!best || most < 0.8 * best.most) best = { way, need, most };
      if (best.most < 0.05 * c.len) break;
    }
    r.way = best.way;
    r.path.forEach((x, k) => (x.need = Math.min(best.need[k], 0.5 * c.len)));
    const grown = r.path.map(x => {
      // A plateau as wide as the softening below, which would otherwise cut the peak
      const most = Math.max(
        ...r.path.map(o => o.need - rate * Math.max(0, Math.abs(o.away - x.away) - 2 * wide * dt)),
      );
      return [Math.max(0, Math.min(most, rate * x.away))];
    });
    soften(grown, wide).forEach(([by], k) => {
      const x = r.path[k];
      x.push = Math.min(by, rate * x.away);
      if (!(push.get(x.i)?.by >= x.push)) push.set(x.i, { r, by: x.push });
    });
  }
  for (const [i, goal] of solved) {
    if (goal === true) continue;
    const p = push.get(i);
    io.solve(
      frames[i],
      i,
      p ? pushed(frames[i], goal, p.r.way, p.by) : goal,
      to.w(times[i]),
      p?.r.s.T ?? null,
    );
  }
  // gave: how much the tip had to leave the surface because the limb behind it was in the way
  return live.map(s => ({
    thing: s.T,
    a: s.a,
    b: s.b,
    gave: s.led.reduce((n, x, k) => (k % 3 ? n : n + Math.max(0, x.gap - 0.003)), 0) / B.size,
  }));
}
