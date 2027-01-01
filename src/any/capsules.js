import { add, sub, mul, dot, len, dist, clamp } from '../math.js';
// Jeder Knochen als Kapsel, so dick wie seine Haut
export function capsules(B) {
  if (B.caps) return B.caps;
  return (B.caps = B.J.map(j => {
    const kid = j.kids.length
        ? j.kids.reduce((a, k) => (dist(B.J[k].rest, j.rest) > dist(B.J[a].rest, j.rest) ? k : a), j.kids[0])
        : -1,
      end = kid >= 0 ? B.J[kid].rest : j.tip,
      a = j.rest,
      ab = sub(end, a),
      L = len(ab),
      d = j.skin
        .map(([m, i]) => B.meshes[m].pos[i])
        .map(p => dist(p, add(a, mul(ab, L ? clamp(dot(sub(p, a), ab) / (L * L), 0, 1) : 0))))
        .sort((x, y) => x - y);
    return d.length ? { j: j.i, a, end, r: d[Math.floor(0.4 * d.length)] } : null;
  }).filter(Boolean));
}
// Nachbarn im Skelett berühren sich immer
export function kin(J, a, b) {
  const up = (i, n) => (n && i >= 0 ? [i, ...up(J[i].parent, n - 1)] : []),
    of = up(b, 4);
  return up(a, 4).some(x => of.includes(x));
}
// Kleinster Abstand zweier Strecken. Läuft sehr oft, deshalb ohne Felder für jeden Zwischenschritt
export function between(a, b, c, d) {
  const u0 = b[0] - a[0],
    u1 = b[1] - a[1],
    u2 = b[2] - a[2],
    v0 = d[0] - c[0],
    v1 = d[1] - c[1],
    v2 = d[2] - c[2],
    w0 = a[0] - c[0],
    w1 = a[1] - c[1],
    w2 = a[2] - c[2],
    A = u0 * u0 + u1 * u1 + u2 * u2,
    Bv = u0 * v0 + u1 * v1 + u2 * v2,
    C = v0 * v0 + v1 * v1 + v2 * v2,
    E = u0 * w0 + u1 * w1 + u2 * w2,
    F = v0 * w0 + v1 * w1 + v2 * w2,
    den = A * C - Bv * Bv;
  let s = den > 1e-12 ? clamp((Bv * F - C * E) / den, 0, 1) : 0;
  const t = C > 1e-12 ? clamp((Bv * s + F) / C, 0, 1) : 0;
  s = A > 1e-12 ? clamp((Bv * t - E) / A, 0, 1) : 0;
  return Math.hypot(w0 + s * u0 - t * v0, w1 + s * u1 - t * v1, w2 + s * u2 - t * v2);
}
