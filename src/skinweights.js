// Welcher Knochen welche Haut bewegt. Jeder Punkt wird vom nächsten Knochen gewärmt, den er durch das Innere des Körpers sieht, und die
// Wärme verteilt sich über die Oberfläche (Gleichgewicht nach Baran und Popović 2007, hier selbst geschrieben). So zieht ein
// Bein nicht am Nachbarbein, und an Gelenken geht die Haut weich über
import { add, sub, mul, dot, cross, dist, clamp } from './math.js';

// Strahlen gegen viele Dreiecke: ein Baum aus Kästen
export function rayTree(P, tris) {
  const ids = Uint32Array.from(tris, (_, i) => i),
    mid = tris.map(t => mul(add(add(P[t[0]], P[t[1]]), P[t[2]]), 1 / 3)),
    nodes = [];
  const build = (a, b) => {
    const lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (let i = a; i < b; i++)
      for (const v of tris[ids[i]])
        for (let k = 0; k < 3; k++) {
          if (P[v][k] < lo[k]) lo[k] = P[v][k];
          if (P[v][k] > hi[k]) hi[k] = P[v][k];
        }
    const n = { lo, hi, a, b, l: -1, r: -1 },
      me = nodes.push(n) - 1;
    if (b - a > 6) {
      const s = hi.map((v, k) => v - lo[k]),
        k = s.indexOf(Math.max(...s)),
        half = (a + b) >> 1;
      ids.subarray(a, b).sort((x, y) => mid[x][k] - mid[y][k]);
      n.l = build(a, half);
      n.r = build(half, b);
    }
    return me;
  };
  build(0, tris.length);
  // f(t, Dreieck, geht hinein) für jeden Treffer; gibt f wahr zurück, ist Schluss
  const cast = (o, d, max, f) => {
    const stack = [0];
    while (stack.length) {
      const n = nodes[stack.pop()];
      let t0 = 0,
        t1 = max;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        if (Math.abs(d[k]) < 1e-15) {
          if (o[k] < n.lo[k] || o[k] > n.hi[k]) t1 = -1;
          continue;
        }
        const x = (n.lo[k] - o[k]) / d[k],
          y = (n.hi[k] - o[k]) / d[k];
        t0 = Math.max(t0, Math.min(x, y));
        t1 = Math.min(t1, Math.max(x, y));
      }
      if (t0 > t1) continue;
      if (n.l >= 0) {
        stack.push(n.l, n.r);
        continue;
      }
      for (let i = n.a; i < n.b; i++) {
        const [A, B, C] = tris[ids[i]],
          e1 = sub(P[B], P[A]),
          e2 = sub(P[C], P[A]),
          h = cross(d, e2),
          det = dot(e1, h);
        if (Math.abs(det) < 1e-18) continue;
        const s = sub(o, P[A]),
          u = dot(s, h) / det;
        if (u < 0 || u > 1) continue;
        const q = cross(s, e1),
          v = dot(d, q) / det;
        if (v < 0 || u + v > 1) continue;
        const t = dot(e2, q) / det;
        if (t > 0 && t < max && f(t, ids[i], det > 0)) return true;
      }
    }
    return false;
  };
  return {
    all(o, d) {
      const L = [];
      cast(o, d, 1e9, (t, i, into) => void L.push({ t, into }));
      return L.sort((a, b) => a.t - b.t);
    },
    // Ist zwischen zwei Punkten Haut im Weg?
    blocked: (a, b) => cast(a, sub(b, a), 1, () => true),
  };
}

const nearOn = ([a, b], p) => {
  const d = sub(b, a),
    l = dot(d, d);
  return l < 1e-12 ? a : add(a, mul(d, clamp(dot(sub(p, a), d) / l, 0, 1)));
};

// Wie dick das Fleisch um einen Knochen ist. Ein Rumpf ist dick, ein Bein dünn: Ohne dieses Maß nähme das Bein, das dem Bauch näher
// ist als das Rückgrat, den Bauch mit
function thickness(ray, segs, size) {
  const L = [];
  for (const [a, b] of segs) {
    const d = sub(b, a),
      l = Math.hypot(...d),
      w = l > 1e-9 ? mul(d, 1 / l) : [0, 1, 0],
      u0 = cross(w, Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]),
      u = mul(u0, 1 / Math.hypot(...u0)),
      v = cross(w, u);
    for (const t of [0.15, 0.5, 0.85])
      for (let k = 0; k < 12; k++) {
        const g = (k * Math.PI) / 6 + 0.1,
          h = ray.all(add(a, mul(d, t)), add(mul(u, Math.cos(g)), mul(v, Math.sin(g)))).find(x => !x.into);
        if (h) L.push(h.t);
      }
  }
  // Oben im Rumpf geht ein Bein nach drei Seiten in ihn über, die nahe Wand zählt
  return L.length ? Math.max(L.sort((x, y) => x - y)[Math.floor(L.length * 0.35)], 0.01 * size) : 0.05 * size;
}

export function weights(M, bones, ray) {
  const { P, tris, N } = M,
    n = P.length,
    size = Math.max(...M.hi.map((v, k) => v - M.lo[k])),
    notes = [];
  // Flächen und Kanten: der Kotangens-Laplace
  const area = new Float64Array(n),
    edge = Array.from({ length: n }, () => new Map());
  for (const t of tris) {
    const A = Math.hypot(...cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]])));
    for (let k = 0; k < 3; k++) {
      const [i, j, o] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]],
        cot = clamp(dot(sub(P[i], P[o]), sub(P[j], P[o])) / Math.max(A, 1e-14), -5, 20) / 2;
      area[i] += A / 6;
      edge[i].set(j, (edge[i].get(j) ?? 0) + cot);
      edge[j].set(i, (edge[j].get(i) ?? 0) + cot);
    }
  }
  // Der nächste Knochen, den ein Punkt sieht
  const thick = bones.map(b => b.segs.map(s => thickness(ray, [s], size))),
    heat = new Float64Array(n),
    near = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const from = sub(P[i], mul(N[i], 2e-4 * size)),
      L = bones
        .map(b => {
          // d zählt in Dicken des Knochens, die Wärme danach in Metern
          return b.segs
            .map((s, k) => {
              const q = nearOn(s, P[i]),
                m = dist(q, P[i]),
                w = sub(s[1], s[0]),
                l = Math.hypot(...w),
                t = l > 1e-9 ? dot(sub(P[i], s[0]), w) / l : 0,
                // Über ein Gelenk hinaus greift ein Knochen nicht weit: Dort beginnt der nächste. Sonst nähme ein dicker Kopf den Hals mit
                over = t < 0 && b.start ? -t : t > l && b.stop ? t - l : 0;
              return { b, q, m, d: Math.hypot(m, 2 * over) / thick[b.i][k] };
            })
            .reduce((x, y) => (y.d < x.d ? y : x));
        })
        .sort((x, y) => x.d - y.d);
    const seen = L.find(x => dot(sub(x.q, P[i]), N[i]) < 0 && !ray.blocked(from, x.q));
    // Weit hinter dem nächsten Knochen sieht ein Punkt oft einen ganz fremden, den nimmt er nicht
    if (!seen || seen.d > 2.5 * L[0].d + 0.5) continue;
    near[i] = L.filter(x => x.d <= seen.d * 1.0001 && x.d >= seen.d * 0.9999).map(x => x.b.i);
    heat[i] = 1 / Math.max(seen.m, 2e-3 * size) ** 2;
  }
  // Zusammenhängende Stücke
  const piece = new Int32Array(n).fill(-1),
    pieces = [];
  for (let i = 0; i < n; i++) {
    if (piece[i] >= 0) continue;
    const L = [i];
    piece[i] = pieces.length;
    for (let k = 0; k < L.length; k++) for (const j of edge[L[k]].keys()) if (piece[j] < 0) L.push(j) && (piece[j] = piece[i]);
    pieces.push(L);
  }
  // Schwach besetzte Kopplungen dürfen nicht negativ werden, sonst entstehen negative Gewichte
  const start = new Uint32Array(n + 1),
    col = [],
    val = [],
    diag = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (const [j, w] of edge[i]) {
      const v = Math.max(w, 1e-4);
      col.push(j);
      val.push(v);
      diag[i] += v;
    }
    diag[i] += area[i] * heat[i] + 1e-12;
    start[i + 1] = col.length;
  }
  const cols = Uint32Array.from(col),
    vals = Float64Array.from(val),
    apply = (x, y) => {
      for (let i = 0; i < n; i++) {
        let s = diag[i] * x[i];
        for (let k = start[i]; k < start[i + 1]; k++) s -= vals[k] * x[cols[k]];
        y[i] = s;
      }
    };
  // Je Knochen ein Gleichungssystem, gelöst mit konjugierten Gradienten
  const top = Array.from({ length: n }, () => []);
  for (const b of bones) {
    const rhs = new Float64Array(n);
    let any = false;
    for (let i = 0; i < n; i++)
      if (near[i].includes(b.i)) {
        rhs[i] = (area[i] * heat[i]) / near[i].length;
        any = true;
      }
    if (!any) continue;
    const x = new Float64Array(n),
      r = rhs.slice(),
      z = r.map((v, i) => v / diag[i]),
      p = z.slice(),
      q = new Float64Array(n);
    let rz = 0,
      goal = 0;
    for (let i = 0; i < n; i++) rz += r[i] * z[i];
    goal = rz * 1e-12;
    for (let it = 0; it < 4000 && rz > goal; it++) {
      apply(p, q);
      let pq = 0;
      for (let i = 0; i < n; i++) pq += p[i] * q[i];
      const a = rz / pq;
      let next = 0;
      for (let i = 0; i < n; i++) {
        x[i] += a * p[i];
        r[i] -= a * q[i];
        z[i] = r[i] / diag[i];
        next += r[i] * z[i];
      }
      const k = next / rz;
      rz = next;
      for (let i = 0; i < n; i++) p[i] = z[i] + k * p[i];
    }
    for (let i = 0; i < n; i++) if (x[i] > 0.004) top[i].push([b.i, x[i]]);
  }
  // Stücke, die keinen Knochen sehen, etwa ein Augapfel im Kopf: Sie gehen mit der Haut, die ihnen am nächsten ist
  const lone = pieces.filter(L => L.every(i => !heat[i])),
    fed = [];
  for (const L of pieces) if (!lone.includes(L)) fed.push(...L);
  if (!fed.length) throw new Error('no joint lies inside the model, look at the picture again: `animscribe points`');
  const step = Math.ceil(fed.length / 4000),
    some = fed.filter((_, k) => k % step === 0);
  for (const L of lone) {
    const at = i => some.reduce((a, j) => (dist(P[j], P[i]) < dist(P[a], P[i]) ? j : a), some[0]),
      far = Math.max(...[0, 1, 2].map(k => Math.max(...L.slice(0, 5e4).map(i => P[i][k])) - Math.min(...L.slice(0, 5e4).map(i => P[i][k]))));
    if (far > 0.25 * size) for (const i of L) top[i] = top[at(i)].slice();
    else {
      // Kleines bleibt starr
      const sum = new Map(),
        s = Math.ceil(L.length / 30);
      for (let k = 0; k < L.length; k += s) for (const [b, w] of top[at(L[k])]) sum.set(b, (sum.get(b) ?? 0) + w);
      for (const i of L) top[i] = [...sum];
    }
  }
  if (lone.length) notes.push(`${lone.length} separate piece${lone.length > 1 ? 's' : ''} (eyes, buttons, ...) go with the skin beside them`);
  const most = bones.map(() => 0),
    J = [],
    W = [];
  for (let i = 0; i < n; i++) {
    const L = top[i].sort((a, b) => b[1] - a[1]).slice(0, 4),
      s = L.reduce((a, x) => a + x[1], 0);
    if (!s) throw new Error('a point of the skin found no bone');
    for (const [b, w] of L) most[b] = Math.max(most[b], w / s);
    J.push([0, 1, 2, 3].map(k => L[k]?.[0] ?? 0));
    W.push([0, 1, 2, 3].map(k => (L[k]?.[1] ?? 0) / s));
  }
  return { J, W, most, notes, pieces: pieces.length, unseen: heat.reduce((a, h) => a + !h, 0) };
}
