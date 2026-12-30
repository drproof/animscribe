// Freier Fall und Mitnahme eines losen Teils: Schwerkraft, Schieben und Tragen durch bewegte Teile, Liegenbleiben auf Boden, Ladeflaeche oder anderen Teilen.
import { add, sub, mul, dot, norm, len, dist, qmul, qinv, qrot, slerp } from './math.js';
import { roundCone } from './shapes.js';

const G = 9.81,
  SUB = 10;
// Wie weit muss ein liegendes Teil angehoben werden, damit ein flacher Greifer (Schaufelboden, Gabel) darunter passt? 0, wenn Anheben nicht hilft
export function liftOver(nodes, n, holder, W, P) {
  return lift(nodes, n, holder, W, P) ?? 0;
}
export const fit = (...a) => lift(...a) !== null;
function lift(nodes, n, holder, W, P) {
  // null: passt auch angehoben nicht hinein
  if (!n.samples?.length) return 0;
  let r = holder;
  while (r.joint === 'fixed' && r.parent >= 0) r = nodes[r.parent];
  const fam = new Set([r.i]);
  for (const o of nodes) if (fam.has(o.parent) && o.joint === 'fixed') fam.add(o.i);
  const L = nodes.filter(o => fam.has(o.i) && o.sdf && o.samples?.length),
    rn = Math.max(...n.samples.map(s => len(s.p) + s.r)),
    q = qmul(W(n.i), n.R),
    pts = n.samples.map(s => [add(P(n.i), qrot(q, s.p)), s.r]);
  const deep = y =>
    Math.max(
      0,
      ...L.flatMap(o => {
        const iq = qinv(qmul(W(o.i), o.R));
        return pts.map(([w, r]) => r - o.sdf(qrot(iq, sub([w[0], w[1] + y, w[2]], P(o.i)))));
      }),
    );
  if (deep(0) < 5e-4) return 0;
  const max = 0.5 * rn;
  if (deep(max) > 1e-3) return null;
  let a = 0,
    b = max;
  for (let i = 0; i < 10; i++) {
    const m = (a + b) / 2;
    deep(m) > 5e-4 ? (a = m) : (b = m);
  }
  return b;
}
// Eine gehaltene Kugel liegt nicht dort fest, wo der Loeffel sie beruehrt: Sie rollt beim Anheben in die Mulde. Liefert den Weg dorthin im Rahmen des Halters.
export function seat(nodes, h, frames, times) {
  if (h.n.geo?.kind !== 'ball' || !h.h.geo) return false;
  let r = h.h;
  while (r.joint === 'fixed' && r.parent >= 0) r = nodes[r.parent];
  const fam = new Set([r.i]);
  for (const o of nodes) if (fam.has(o.parent) && o.joint === 'fixed') fam.add(o.i);
  const L = nodes.filter(o => fam.has(o.i) && o.sdf),
    R = h.n.geo.dims[0],
    b = h.n.i,
    k0 = times.findIndex(t => t >= h.t0 - 1e-6),
    k1 = times.findLastIndex(t => t <= h.t1 + 1e-6);
  if (!L.length || k0 < 0 || k1 - k0 < 4) return false;
  const near = (p, f) => {
    let m = { d: 1e9 };
    for (const o of L) {
      const Q = qmul(f.W[o.i], o.R),
        l = qrot(qinv(Q), sub(p, f.p[o.i])),
        d = o.sdf(l) - R;
      if (d < m.d) m = { d, o, l, Q };
    }
    return m;
  };
  const out = (p, f) => {
    for (let j = 0; j < 8; j++) {
      const c = near(p, f);
      if (c.d > -2e-4) break;
      const g = [0, 1, 2].map(i => {
        const a = [0, 0, 0];
        a[i] = 1e-4;
        return c.o.sdf(add(c.l, a)) - c.o.sdf(sub(c.l, a));
      });
      if (len(g) < 1e-7) break;
      p = add(p, mul(qrot(c.Q, norm(g)), -c.d));
    }
    return p;
  };
  const loc = (k, p) => qrot(qinv(frames[k].W[r.i]), sub(p, frames[k].p[r.i])),
    wld = (k, l) => add(frames[k].p[r.i], qrot(frames[k].W[r.i], l)),
    a = loc(k0, frames[k0].p[b]),
    way = [a];
  const km = Math.round((k0 + k1) / 2);
  let p = out(wld(km, a), frames[km]),
    from = p;
  for (let i = 0; i < 1500; i++) {
    const q = out(add(p, [0, -R * 0.02, 0]), frames[km]);
    if (dist(q, p) < R * 2e-4) break;
    p = q;
    if (dist(p, from) > 2 * R) return false;
    way.push(loc(km, p));
  } // faellt heraus: Lage bleibt eingefroren
  if (near(p, frames[km]).d > 0.02 * R) return false;
  const arm = [];
  for (let i = r.parent; i >= 0; i = nodes[i].parent)
    for (const o of nodes)
      if ((o.i === i || (o.parent === i && o.joint === 'fixed' && !fam.has(o.i))) && o.sdf) arm.push(o); // der Arm ueber dem Loeffel begrenzt, wie tief die Kugel hineinrollt
  const hits = l =>
    frames.some(
      (f, k) =>
        k > k0 &&
        k <= k1 &&
        arm.some(o => {
          const w = wld(k, l);
          return dist(w, f.p[o.i]) < 40 * R && o.sdf(qrot(qinv(qmul(f.W[o.i], o.R)), sub(w, f.p[o.i]))) < R;
        }),
    );
  if (hits(a)) return false;
  let n = way.length;
  if (hits(way[n - 1])) {
    let lo = 0,
      hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      hits(way[m]) ? (hi = m) : (lo = m);
    }
    n = lo + 1;
  }
  way.length = n;
  const s = [0];
  for (let i = 1; i < way.length; i++) s.push(s[i - 1] + dist(way[i], way[i - 1]));
  const all = s.at(-1);
  if (all < 0.02 * R) return false;
  const T = Math.min(0.45 * (h.t1 - h.t0), Math.max(0.4, Math.sqrt(all / 1.2)));
  let i = 1,
    d = null;
  for (let k = k0; k < times.length; k++) {
    if (k > k1) {
      frames[k].p[b] = add(frames[k].p[b], d);
      continue;
    }
    const u = Math.min(1, (times[k] - times[k0]) / T),
      x = all * u * u * (3 - 2 * u);
    while (i < way.length - 1 && s[i] < x) i++;
    const y = Math.min(1, (x - s[i - 1]) / (s[i] - s[i - 1] || 1)),
      l = add(way[i - 1], mul(sub(way[i], way[i - 1]), y)),
      q = out(wld(k, l), frames[k]);
    d = sub(q, frames[k].p[b]);
    frames[k].p[b] = q;
  }
  return true;
}
// Ein Abwurf gibt sein Tempo mit (speed), sonst zählt der Weg zwischen den letzten beiden Bildern
export function fall(M, nodes, n, frames, times, t0, holder, speed) {
  const k0 = times.findIndex(t => t >= t0 - 1e-6),
    S = n.samples ?? [];
  if (k0 < 0 || k0 >= times.length - 1 || !S.length) return null;
  const mine = new Set([n.i]);
  for (let i = n.i + 1; i < nodes.length; i++) if (mine.has(nodes[i].parent)) mine.add(i);
  const sdf = o => o.sdf ?? (p => Math.min(...o.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb)))),
    R = o => Math.max(...o.samples.map(s => len(s.p) + s.r)),
    rn = R(n),
    O = nodes
      .filter(o => !mine.has(o.i) && o.samples?.length && (o.sdf || o.segs))
      .map(o => ({ o, f: sdf(o), r: R(o) }));
  // eine Kugel rollt: als ein Punkt mit Radius gerechnet, bleibt auf Schraegen und schmalen Kanten nicht liegen
  const round = n.geo?.kind === 'ball',
    P = round ? [{ p: [0, 0, 0], r: n.geo.dims[0] }] : S,
    grip = round ? 0.99 : 0.8,
    flat = round ? 0.985 : 0.88;
  const hand = new Set();
  if (holder && !round) {
    let r = holder;
    while (r.joint === 'fixed' && r.parent >= 0) r = nodes[r.parent];
    hand.add(r.i);
    for (const o of nodes) if (hand.has(o.parent)) hand.add(o.i);
  }
  // Beim Abwurf liegen beide Arme noch am Ding
  if (speed)
    for (const o of nodes) if (o.fig && /^(clav|arm|elbow|hand)\.|\d\.[lr]$/.test(o.name)) hand.add(o.i);
  const W = frames[k0].W[n.i],
    q = qmul(W, n.R),
    at = (o, k, x) => ({
      p: add(mul(frames[k].p[o.i], 1 - x), mul(frames[k + 1].p[o.i], x)),
      W: slerp(frames[k].W[o.i], frames[k + 1].W[o.i], x),
    });
  const old = frames.map(f => ({ p: f.p[n.i], W: f.W[n.i] }));
  let p = old[k0].p,
    v = speed
      ? add(speed(times[k0]), [0, (G * (times[k0 + 1] - times[k0])) / SUB / 2, 0])
      : k0
        ? mul(sub(p, old[k0 - 1].p), 1 / (times[k0] - times[k0 - 1]))
        : [0, 0, 0],
    rest = null,
    land = null,
    groundHit = null,
    obstruction = null,
    last,
    clear = !hand.size,
    armsAway = speed ? times[k0] + 0.25 : 0;
  const near = k =>
    O.filter(
      ({ o, r }) =>
        Math.min(dist(p, frames[k].p[o.i]), dist(p, frames[k + 1].p[o.i])) <
        rn + r + len(v) * 0.1 + dist(frames[k].p[o.i], frames[k + 1].p[o.i]) + 0.05,
    );
  const touch = (p, L, pose, skip) => {
    // tiefste Beruehrung: Tiefe, Richtung, Partner
    let best = { d: 1e-4 };
    for (const s of P) {
      const y = p[1] + qrot(q, s.p)[1] - s.r;
      if (M.ground && skip !== null && -y > best.d) best = { d: -y, u: [0, 1, 0], o: null, c: p };
    }
    for (const e of L) {
      const { o, f, r } = e;
      if (o === skip || (!clear && hand.has(o.i))) continue;
      const A = pose.get(o);
      if (dist(p, A.p) > rn + r) continue;
      const Q = A.q,
        iq = qinv(Q);
      for (const s of P) {
        const w = add(p, qrot(q, s.p)),
          l = qrot(iq, sub(w, A.p)),
          d = s.r - f(l);
        if (d > best.d) {
          const h = 1e-4,
            g = [0, 1, 2].map(i => {
              const a = [0, 0, 0];
              a[i] = h;
              return f(add(l, a)) - f(sub(l, a));
            });
          if (len(g) > 1e-7) best = { d, u: qrot(Q, norm(g)), o, c: w };
        }
      }
    }
    return best;
  };
  const inside = (w, L, pose) =>
    (M.ground && w[1] < 0) ||
    L.some(({ o, f, r }) => {
      const A = pose.get(o);
      return dist(w, A.p) < r && f(qrot(qinv(A.q), sub(w, A.p))) < 0;
    });
  const free = (p, L, pose) =>
    L.every(({ o, f }) => {
      if (!hand.has(o.i)) return true;
      const A = pose.get(o),
        iq = qinv(A.q);
      return S.every(s => s.r - f(qrot(iq, sub(add(p, qrot(q, s.p)), A.p))) < 5e-4);
    });
  const poses = (L, k, x) =>
    new Map(
      L.map(({ o }) => {
        const A = at(o, k, x);
        return [o, { p: A.p, q: qmul(A.W, o.R) }];
      }),
    );
  for (let k = k0; k < times.length - 1; k++) {
    const T = times[k + 1] - times[k],
      f = frames[k + 1],
      L = near(k);
    if (rest) {
      // weckt auf, wenn die Unterlage kippt oder etwas anstoesst
      const d = rest.o ? qmul(f.W[rest.o.i], qinv(rest.W)) : null,
        q1 = d ? add(f.p[rest.o.i], qrot(d, rest.r)) : p,
        c = touch(q1, L, poses(L, k, 1), rest.o);
      if ((d ? qrot(d, rest.u)[1] : 1) < flat || (c.u && c.d > 5e-4)) {
        v = mul(sub(p, rest.last ?? p), 1 / T);
        rest = null;
      } else {
        rest.last = p;
        p = q1;
        put(k + 1, p, d ? qmul(d, W) : W);
        continue;
      }
    }
    const dt = T / SUB;
    for (let i = 0; i < SUB; i++) {
      const pose = poses(L, k, (i + 1) / SUB);
      v = add(v, [0, -G * dt, 0]);
      p = add(p, mul(v, dt));
      if (!clear && times[k] >= armsAway) clear = free(p, L, pose);
      for (let j = 0; j < 6; j++) {
        const c = touch(p, L, pose);
        if (!c.u) break;
        if (c.u[1] > 0.6) last = c.o ?? null;
        p = add(p, mul(c.u, c.d));
        // Erster Bodenkontakt vor dem Rutschen. land kann auch eine Hand sein.
        if (!groundHit) {
          const t = times[k] + (i + 1) * dt;
          if (!c.o) groundHit = { t, p: [...p] };
          else obstruction ??= { t, part: c.o.name };
        }
        let vs = [0, 0, 0];
        if (c.o) {
          const a = at(c.o, k, i / SUB),
            A = pose.get(c.o),
            l = qrot(qinv(A.q), sub(c.c, A.p));
          vs = mul(sub(c.c, add(a.p, qrot(qmul(a.W, c.o.R), l))), 1 / dt);
        } // Geschwindigkeit der Unterlage an der Beruehrstelle
        let e = sub(v, vs);
        const vn = dot(e, c.u),
          up = c.u[1] > 0.6;
        if (vn < 0) e = sub(e, mul(c.u, vn * (up && vn < -0.5 ? 1.2 : 1)));
        let tilt = [];
        if (up) {
          land ??= times[k] + (i + 1) * dt;
          if (round && c.o && c.u[1] > flat)
            tilt = [0, 2].filter(a =>
              [-1, 1].every(s => {
                const w = [...p];
                w[a] += s * rn * 0.6;
                w[1] -= rn * 1.06;
                return !inside(w, L, pose);
              }),
            );
        }
        const nrm = mul(c.u, dot(e, c.u));
        if (!tilt.length && !(round && j)) e = add(nrm, mul(sub(e, nrm), grip));
        if (round && up && !tilt.length && c.u[1] > flat && !j) {
          const g = mul(c.u, dot(e, c.u)),
            r = sub(e, g),
            v = len(r);
          e = add(g, mul(r, Math.max(0, 1 - (0.06 * G * dt) / (v || 1))));
        }
        for (const a of tilt) e[a] += (Math.sign(pose.get(c.o).p[a] - p[a]) || 1) * G * dt * 0.6;
        v = add(e, vs);
        if (up && c.u[1] > flat && !tilt.length && len(e) < (round ? 0.03 : 0.1) && i === SUB - 1)
          rest = { o: c.o, W: c.o && f.W[c.o.i], r: c.o && sub(p, f.p[c.o.i]), u: c.u };
      }
    }
    put(k + 1, p, W);
  }
  function put(k, p, w) {
    const f = frames[k],
      d = qmul(w, qinv(old[k].W));
    for (const i of mine) {
      f.p[i] = add(p, qrot(d, sub(f.p[i], old[k].p)));
      f.W[i] = qmul(d, f.W[i]);
    }
  }
  let on = last;
  while (on && on.joint === 'fixed' && on.parent >= 0) on = nodes[on.parent];
  return {
    n,
    t0: times[k0],
    land,
    groundHit,
    obstruction,
    on: last === undefined ? undefined : (on?.name ?? 'the ground'),
    p,
  };
}
