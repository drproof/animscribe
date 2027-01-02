// Dinge, die fest in der Datei stehen: Kiste, Baum, Wand. Ketten können nach ihnen greifen, und `check` misst den Abstand
import { add, sub, mul, dot, cross, dist, clamp, qrot, qinv } from '../math.js';

// tris: Dreiecke in der Welt
export function thing(name, tris) {
  const P = tris.flat(),
    lo = [0, 1, 2].map(k => P.reduce((a, p) => Math.min(a, p[k]), Infinity)),
    hi = [0, 1, 2].map(k => P.reduce((a, p) => Math.max(a, p[k]), -Infinity));
  return { name, tris, lo, hi };
}

// Ein Ding, das sich im Clip bewegt, in Bild f: ein Punkt der Welt zurück in seine Ruhelage, und umgekehrt
export const toRest = (it, f, p) => {
  const m = f?.things?.[it.name];
  return m ? add(it.at, qrot(qinv(m.W), sub(p, m.p))) : p;
};
export const toFrame = (it, f, p) => {
  const m = f?.things?.[it.name];
  return m ? add(m.p, qrot(m.W, sub(p, it.at))) : p;
};

const onTri = (p, [a, b, c]) => {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(p, a),
    d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3 || 1)));
  const cp = sub(p, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6 || 1)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6) || 1)));
  const n = va + vb + vc || 1;
  return add(a, add(mul(ab, vb / n), mul(ac, vc / n)));
};
const box = (T, p) => p.map((v, k) => clamp(v, T.lo[k], T.hi[k]));

// Ein Baum aus Kästen um die Dreiecke: Abstand und Strahl fragen nur, was in Frage kommt, und finden genau dasselbe
// wie der Gang durch alle. Ein Streichen über eine Kuppel fragt viele Millionen Mal
const LEAF = 4,
  FEW = 16;
function tree(T) {
  if (T.tree) return T.tree;
  const M = T.tris.map(t => [0, 1, 2].map(k => (t[0][k] + t[1][k] + t[2][k]) / 3));
  const build = L => {
    const n = { lo: [0, 0, 0], hi: [0, 0, 0], a: null, b: null, L: null };
    for (let k = 0; k < 3; k++) {
      let [lo, hi] = [Infinity, -Infinity];
      for (const i of L)
        for (const p of T.tris[i]) {
          if (p[k] < lo) lo = p[k];
          if (p[k] > hi) hi = p[k];
        }
      n.lo[k] = lo;
      n.hi[k] = hi;
    }
    if (L.length <= LEAF) n.L = L;
    else {
      const w = [0, 1, 2].map(k => n.hi[k] - n.lo[k]),
        k = w.indexOf(Math.max(...w)),
        S = [...L].sort((x, y) => M[x][k] - M[y][k]),
        m = S.length >> 1;
      n.a = build(S.slice(0, m));
      n.b = build(S.slice(m));
    }
    return n;
  };
  return (T.tree = build(T.tris.map((_, i) => i)));
}
// Quadrat des Abstands zu einem Kasten
const away = (n, p) => {
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const d = p[k] < n.lo[k] ? n.lo[k] - p[k] : p[k] > n.hi[k] ? p[k] - n.hi[k] : 0;
    s += d * d;
  }
  return s;
};
// most: nur was näher liegt, sonst null
function nearestIn(T, p, most = Infinity) {
  let q = null,
    d = most,
    at = -1;
  const visit = (n, s) => {
    // Etwas Luft für Rundung: lieber einmal zu viel gefragt
    if (s > d * d * (1 + 1e-9) + 1e-18) return;
    if (n.L) {
      for (const i of n.L) {
        const x = onTri(p, T.tris[i]),
          e = dist(x, p);
        if (e < d || (e === d && i < at)) [q, d, at] = [x, e, i];
      }
      return;
    }
    const a = away(n.a, p),
      b = away(n.b, p);
    if (a <= b) {
      visit(n.a, a);
      visit(n.b, b);
    } else {
      visit(n.b, b);
      visit(n.a, a);
    }
  };
  visit(tree(T), 0);
  return q;
}
// Die Dreiecke, deren Kasten der Strahl von p aus in Richtung way trifft
function along(T, p, way) {
  const out = [],
    eps = 1e-9 * (1 + Math.max(...T.hi.map((v, k) => v - T.lo[k]))),
    visit = n => {
      let [from, to] = [0, Infinity];
      for (let k = 0; k < 3; k++) {
        const a = (n.lo[k] - eps - p[k]) / way[k],
          b = (n.hi[k] + eps - p[k]) / way[k];
        from = Math.max(from, a);
        to = Math.min(to, b);
      }
      if (from > to) return;
      if (n.L) for (const i of n.L) out.push(T.tris[i]);
      else {
        visit(n.a);
        visit(n.b);
      }
    };
  visit(tree(T));
  return out;
}

// Der nächste Punkt auf der Oberfläche. Sehr feine Netze zählen als Kasten
export function nearest(T, p) {
  if (T.tris.length > 6000) return box(T, p);
  if (T.tris.length > FEW) return nearestIn(T, p);
  let q = null,
    d = Infinity;
  for (const t of T.tris) {
    const x = onTri(p, t),
      e = dist(x, p);
    if (e < d) [q, d] = [x, e];
  }
  return q;
}

// Liegt der Punkt im Inneren? Ein Strahl nach oben schneidet die Hülle dann ungerade oft
export function inside(T, p) {
  if (p.some((v, k) => v <= T.lo[k] || v >= T.hi[k])) return false;
  if (T.tris.length > 6000) return true;
  const way = [0.0123, 1, 0.0371];
  let n = 0;
  for (const [a, b, c] of T.tris.length > FEW ? along(T, p, way) : T.tris) {
    const e1 = sub(b, a),
      e2 = sub(c, a),
      h = cross(way, e2),
      det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(p, a),
      u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1),
      v = dot(way, q) / det;
    if (v < 0 || u + v > 1) continue;
    if (dot(e2, q) / det > 0) n++;
  }
  return n % 2 === 1;
}

// `KETTE.to=Kiste` oder `KETTE.to=Kiste.top`: der Punkt, den eine Kette von ihrer Wurzel aus zuerst erreicht
// thick: wie weit die Haut an der Spitze übersteht, damit sie anliegt statt zu drücken
export function placeOn(B, name, from, thick = 0) {
  const [, n, top] = /^(.*?)(\.top)?$/.exec(name),
    T = B.things[n];
  if (!T) return null;
  if (top) {
    const [x, z] = [(T.lo[0] + T.hi[0]) / 2, (T.lo[2] + T.hi[2]) / 2],
      s = slope(T);
    return [x, s ? T.hi[1] - topGap(T, [x, T.hi[1], z]) + thick * s : T.hi[1] + thick, z];
  }
  const q = nearest(T, from),
    d = dist(q, from);
  return d > 1e-6 ? add(q, mul(sub(from, q), Math.min(1, thick / d))) : q;
}

// Eine schräge Platte: Ihre Oberseite geht als eine Ebene bis an die höchste Stelle. Zurück kommt, um wie viel dicker etwas
// senkrecht gemessen auf ihr liegt. Flache Oberseiten, Kugeln, Dächer und Schalen sind das nicht, dort gilt die höchste Stelle
export function slope(T) {
  if (T.slope !== undefined) return T.slope;
  T.slope = null;
  const wide = [0, 2].map(k => T.hi[k] - T.lo[k]),
    at = (u, v) => {
      const y = T.hi[1];
      return y - topGap(T, [T.lo[0] + u * wide[0], y, T.lo[2] + v * wide[1]]);
    },
    mid = at(0.5, 0.5),
    [a, b, c, d] = [at(0.3, 0.5), at(0.7, 0.5), at(0.5, 0.3), at(0.5, 0.7)],
    [sx, sz] = [(b - a) / 0.4, (d - c) / 0.4],
    rise = Math.abs(sx) + Math.abs(sz),
    tall = T.hi[1] - T.lo[1];
  if (
    T.tris.length <= 6000 &&
    [mid, a, b, c, d].every(Number.isFinite) &&
    rise > 0.05 * Math.max(...wide) &&
    Math.abs(a + b - 2 * mid) + Math.abs(c + d - 2 * mid) < 0.02 * rise &&
    Math.abs(mid + rise / 2 - T.hi[1]) < 0.2 * tall
  )
    T.slope = Math.hypot(1, sx / wide[0], sz / wide[1]);
  return T.slope;
}

// Steckt der Punkt in dem Ding? Wo eine Berührung gewollt ist, erst ab der Tiefe, ab der auch `check` sie meldet
export const stuck = (T, p, soft) => inside(T, p) && !(soft && dist(p, nearest(T, p)) <= soft);

// Signed vertical gap above the highest triangle under a skin sample.
// Outside the horizontal silhouette there is no support.
// Simultaneous hits on one flat face. Start in rest-tip order, prefer
// parallel paths and reserve room for each tip. Leave unplaceable contacts
// at the original target so the regular collision checks still see them.
export function spreadTop(T, contacts) {
  if (contacts.length < 2) return;
  const taken = contacts.filter(s => s.stays),
    steep = slope(T);
  for (const { p, rest, from, thick, c } of contacts
    .filter(s => !s.stays)
    .sort((a, b) => b.thick - a.thick || a.c.name.localeCompare(b.c.name))) {
    const candidates = [];
    for (const k of [0, 2]) {
      const pad = Math.min(thick, (T.hi[k] - T.lo[k]) / 2);
      candidates[k] = [
        p[k],
        Math.min(T.hi[k] - pad, Math.max(T.lo[k] + pad, rest[k])),
        ...[0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9].map(t => T.lo[k] + t * (T.hi[k] - T.lo[k])),
      ];
    }
    let best = Infinity,
      goal;
    for (const x of candidates[0])
      for (const z of candidates[2]) {
        const q = [x, steep ? T.hi[1] - topGap(T, [x, T.hi[1], z]) + thick * steep : p[1], z];
        if (!Number.isFinite(q[1])) continue;
        if (taken.some(a => dist(a.p, q) < a.thick + thick + 0.003)) continue;
        const cost =
          Math.hypot(rest[0] - x, rest[2] - z) + 0.35 * dist(p, q) + 10 * Math.max(0, dist(from, q) - c.len);
        if (cost >= best || (!steep && Math.abs(topGap(T, q) - thick) > 0.001)) continue;
        best = cost;
        goal = q;
      }
    if (goal) {
      for (const k of [0, 1, 2]) p[k] = goal[k];
    }
    taken.push({ p, thick });
  }
}

export function topGap(T, [x, y, z]) {
  if (x < T.lo[0] || x > T.hi[0] || z < T.lo[2] || z > T.hi[2]) return Infinity;
  if (T.tris.length > 6000) return y - T.hi[1];
  let gap = Infinity;
  for (const [a, b, c] of T.tris) {
    const u = b[0] - a[0],
      v = b[2] - a[2],
      s = c[0] - a[0],
      t = c[2] - a[2],
      det = u * t - v * s;
    if (Math.abs(det) < 1e-14) continue;
    const i = ((x - a[0]) * t - (z - a[2]) * s) / det,
      k = ((z - a[2]) * u - (x - a[0]) * v) / det;
    if (i >= -1e-8 && k >= -1e-8 && i + k <= 1 + 1e-8)
      gap = Math.min(gap, y - a[1] - i * (b[1] - a[1]) - k * (c[1] - a[1]));
  }
  return gap;
}

// Where a ray from p along unit vector dir exits T (furthest positive hit).
export function rayExit(T, p, dir) {
  if (T.tris.length > 6000) {
    let hi = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(dir[k]) < 1e-9) {
        if (p[k] < T.lo[k] || p[k] > T.hi[k]) return null;
      } else {
        const a = (T.lo[k] - p[k]) / dir[k],
          b = (T.hi[k] - p[k]) / dir[k];
        hi = Math.min(hi, Math.max(a, b));
      }
    }
    return Number.isFinite(hi) && hi >= 0 ? add(p, mul(dir, hi)) : null;
  }
  let far = -1;
  for (const [a, b, c] of T.tris) {
    const e1 = sub(b, a),
      e2 = sub(c, a),
      h = cross(dir, e2),
      det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(p, a),
      u = dot(s, h) / det;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = cross(s, e1),
      v = dot(dir, q) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const t = dot(e2, q) / det;
    if (t >= 0 && t > far) far = t;
  }
  return far >= 0 ? add(p, mul(dir, far)) : null;
}

// Minimum signed surface distance of a set of points (in T's rest frame).
// Negative = deepest penetration inside T; positive = smallest clearance outside T.
export function surfaceGap(T, points) {
  let gap = Infinity,
    deep = 0;
  const few = T.tris.length > FEW && T.tris.length <= 6000;
  for (const p of points) {
    const within = inside(T, p),
      // Draußen zählt nur der kleinste Abstand, drinnen nur der größte
      q = few ? nearestIn(T, p, within ? Infinity : gap) : nearest(T, p);
    if (!q) continue;
    const d = dist(p, q);
    if (within) {
      gap = 0;
      if (d > deep) deep = d;
    } else if (d < gap) gap = d;
  }
  return deep > 0 ? -deep : gap;
}
