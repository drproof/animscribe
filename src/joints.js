// Gelenkwinkel und Anker in Ruhe- und Weltkoordinaten.
import { add, sub, mul, dot, cross, norm, clamp, qmul, qrot, qaxis, D } from './math.js';
import { ANCH } from './parse.js';

// Zahnstellung zweier Zahnraeder in Zahnteilungen: 0 = Zahn sitzt mitten in der Luecke
export function gearFit(a, b, f) {
  const dir = (n, d) => qrot(f.W[n.i], qrot(n.R, d)),
    ctr = n => add(f.p[n.i], dir(n, n.geo.off)),
    ax = dir(a, a.geo.zdir),
    c = sub(ctr(b), ctr(a));
  const ph = (n, c, T) => {
    const u = dir(n, n.geo.xdir),
      l = norm(sub(c, mul(ax, dot(c, ax))));
    return (Math.atan2(dot(cross(l, u), ax), dot(l, u)) / (2 * Math.PI)) * T;
  };
  const e = ph(a, c, a.geo.dims[2]) + ph(b, mul(c, -1), b.geo.dims[2]) - 0.5;
  return { ax, e: e - Math.round(e) };
}
export const restAnchor = (n, a) =>
  a === 'end' && n.geo?.end
    ? add(n.rest, qrot(n.R, n.geo.end))
    : a && n.geo
      ? add(
          n.rest,
          qrot(
            n.R,
            add(
              n.geo.off,
              ANCH[a].map((v, i) => v * n.geo.ext[i]),
            ),
          ),
        )
      : n.rest;
export const localAnchor = (n, a) => sub(restAnchor(n, a), n.rest); // im Ruhe-Raum relativ zum Drehpunkt
export const worldAnchor = (n, f, a, off = [0, 0, 0]) =>
  add(f.p[n.i], qrot(f.W[n.i], add(localAnchor(n, a), qrot(n.R, off))));
export const figE = (n, a) =>
  n.hinge
    ? qaxis(n.hinge, a[0])
    : qmul(
        qmul(qaxis([1, 0, 0], n.sign[0] * a[0]), qaxis([0, 0, 1], n.sign[1] * a[1])),
        qaxis([0, 1, 0], n.sign[2] * a[2]),
      );
export function figAngles(n, q) {
  if (n.hinge) return [(2 * Math.atan2(dot(q, n.hinge), q[3])) / D, 0, 0];
  const c = qrot(q, [1, 0, 0]),
    y = qrot(q, [0, 1, 0]),
    z = qrot(q, [0, 0, 1]),
    b = -Math.asin(clamp(y[0], -1, 1));
  return [
    (Math.atan2(y[2], y[1]) / D) * n.sign[0],
    (b / D) * n.sign[1],
    (Math.atan2(z[0], c[0]) / D) * n.sign[2],
  ];
}

// Dieselbe Drehung hat zwei Winkeltripel, dazu volle Umdrehungen. Zählt das, was am wenigsten über die Grenzen geht.
export function nearLimits(n, a) {
  if (!n.lim || n.hinge) return a;
  const wrap = (v, [lo, hi]) => {
      const m = (lo + hi) / 2;
      return v - 360 * Math.round((v - m) / 360);
    },
    over = L => L.reduce((s, v, k) => s + Math.max(0, n.lim[k][0] - v, v - n.lim[k][1]), 0),
    [p, q] = [a, [a[0] + 180, 180 - a[1], a[2] + 180]].map(L => L.map((v, k) => wrap(v, n.lim[k])));
  return over(q) < over(p) - 1e-6 ? q : p;
}
