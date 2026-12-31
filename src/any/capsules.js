import { add, sub, mul, dot, len, dist, mix, clamp } from '../math.js';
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
export function between(a, b, c, d) {
  // Kleinster Abstand zweier Strecken
  const u = sub(b, a),
    v = sub(d, c),
    w = sub(a, c),
    [A, Bv, C, E, F] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)],
    den = A * C - Bv * Bv;
  let s = den > 1e-12 ? clamp((Bv * F - C * E) / den, 0, 1) : 0,
    t = C > 1e-12 ? clamp((Bv * s + F) / C, 0, 1) : 0;
  s = A > 1e-12 ? clamp((Bv * t - E) / A, 0, 1) : 0;
  return dist(mix(a, b, s), mix(c, d, t));
}
