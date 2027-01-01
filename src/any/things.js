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

// Der nächste Punkt auf der Oberfläche. Sehr feine Netze zählen als Kasten
export function nearest(T, p) {
  if (T.tris.length > 6000) return box(T, p);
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
  for (const [a, b, c] of T.tris) {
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
  if (top) return [(T.lo[0] + T.hi[0]) / 2, T.hi[1] + thick, (T.lo[2] + T.hi[2]) / 2];
  const q = nearest(T, from),
    d = dist(q, from);
  return d > 1e-6 ? add(q, mul(sub(from, q), Math.min(1, thick / d))) : q;
}

// Steckt der Punkt in dem Ding? Wo eine Berührung gewollt ist, erst ab der Tiefe, ab der auch `check` sie meldet
export const stuck = (T, p, soft) => inside(T, p) && !(soft && dist(p, nearest(T, p)) <= soft);

// Signed vertical gap above the highest triangle under a skin sample.
// Outside the horizontal silhouette there is no support.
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
