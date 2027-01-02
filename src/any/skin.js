// Die Haut als wenige Punkte je Knochen, und wie nah sich zwei Teile kommen
import { add, sub, mul, dot, dist, norm, qrot } from '../math.js';

// Die Hautpunkte am sichtbaren Ende einer Kette: Was vom letzten Knochen aus am weitesten in seine Richtung liegt
export const capOf = (B, c) =>
  (c.cap ??= (() => {
    const j = B.J[c.joints.at(-1)],
      u = norm(sub(c.tip, j.rest)),
      L = j.skin.map(([m, v]) => ({ J: B.meshes[m].J[v], w: B.meshes[m].W[v], p: B.meshes[m].pos[v] })),
      far = Math.max(1e-9, ...L.map(v => dot(sub(v.p, j.rest), u))),
      O = L.filter(v => dot(sub(v.p, j.rest), u) > 0.88 * far),
      k = Math.max(1, Math.ceil(O.length / 60));
    return O.filter((_, i) => i % k === 0);
  })());

// Haut als wenige Punkte je Knochen, die äußersten immer dabei
export function skinOf(B) {
  if (B.few) return B.few;
  return (B.few = B.J.map(j => {
    const L = j.skin,
      P = L.map(([m, i]) => B.meshes[m].pos[i]),
      take = new Set();
    for (const d of [
      [0, -1, 0],
      [0, 1, 0],
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]) {
      let b = 0;
      P.forEach((p, i) => (b = dot(p, d) > dot(P[b], d) ? i : b));
      if (P.length) take.add(b);
    }
    const k = Math.max(1, Math.ceil(L.length / 40));
    for (let i = 0; i < L.length; i += k) take.add(i);
    return [...take].map(i => {
      const [m, v] = L[i];
      return { J: B.meshes[m].J[v], w: B.meshes[m].W[v], p: B.meshes[m].pos[v] };
    });
  }));
}
export const skinned = (B, f, v) => {
  let s = [0, 0, 0];
  v.J.forEach((j, k) => {
    if (v.w[k]) s = add(s, mul(add(f.p[j], qrot(f.W[j], sub(v.p, B.J[j].rest))), v.w[k]));
  });
  return s;
};

// Die Kugel um eine Gruppe von Punkten. Dieselbe Gruppe wird oft gefragt, gerechnet wird sie einmal
const balls = new WeakMap();
function ball(L) {
  let b = balls.get(L);
  if (!b) {
    const m = mul(L.reduce(add, [0, 0, 0]), 1 / L.length);
    balls.set(L, (b = { L, m, r: L.reduce((a, p) => Math.max(a, dist(p, m)), 0) }));
  }
  return b;
}

// Der kleinste Abstand zwischen zwei Mengen von Punkten, je Knochen eine Gruppe. Gruppen, deren Kugeln weiter auseinander liegen als
// der beste Fund, bleiben ungerechnet, einzelne Punkte ebenso. Mit limit zählt nur, was näher ist
export function apart(A, Z, limit = Infinity) {
  const [a, z] = [A, Z].map(Q => Q.filter(L => L.length).map(ball)),
    pairs = [];
  let best = limit;
  for (const x of a)
    for (const y of z) {
      const least = dist(x.m, y.m) - x.r - y.r;
      if (least < limit) pairs.push({ x: x.L, y, least });
    }
  for (const { x, y, least } of pairs.sort((p, q) => p.least - q.least)) {
    if (least >= best) break;
    const [mx, my, mz] = y.m;
    let d = best * best,
      far = (best + y.r) ** 2;
    for (const [px, py, pz] of x) {
      if ((px - mx) ** 2 + (py - my) ** 2 + (pz - mz) ** 2 > far) continue;
      for (const q of y.L) {
        const [u, v, w] = [px - q[0], py - q[1], pz - q[2]],
          n = u * u + v * v + w * w;
        if (n < d) {
          d = n;
          far = (Math.sqrt(d) + y.r) ** 2;
        }
      }
    }
    best = Math.min(best, Math.sqrt(d));
  }
  return best;
}
