// Gehen fuer Maschinen und Vielbeiner aus eigenen Teilen: Schrittfolge aus der Lage der Fuesse, Gewicht im Rumpf.
import { prefer } from './knowledge.js';
import { sub, add, mul, dot, qrot, clamp, lerp, len, norm } from './math.js';
export const MARCH = { stride: null, lift: null, weight: 1, duty: null, sway: 1, cycles: 1, adaptive: 0 };

const herm = (a, b, va, vb, t) => {
  const t2 = t * t,
    t3 = t2 * t;
  return a * (2 * t3 - 3 * t2 + 1) + va * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + vb * (t3 - t2);
};
export function sole(n) {
  // Sohle: Mitte der tiefsten Punkte in Ruhelage
  const P = (n.samples ?? []).map(s => ({ p: add(n.rest, qrot(n.R, s.p)), r: s.r })),
    y = Math.min(...P.map(q => q.p[1] - q.r)),
    L = P.filter(q => q.p[1] - q.r < y + 0.004),
    w = i => {
      const v = L.map(q => q.p[i]);
      return (Math.min(...v) + Math.max(...v)) / 2;
    };
  return L.length ? [w(0), y, w(2)] : n.rest;
}
export function makeMarch(nodes, body, feet, opt, T) {
  const cycles = opt?.cycles ?? 1;
  if (!Number.isSafeInteger(cycles) || cycles < 1) throw new Error('cycles must be a positive integer');
  T /= cycles;
  const o = { ...MARCH, ...opt },
    n = feet.length,
    F = feet.map(f => {
      const S = sole(f),
        chain = [];
      for (let i = f.i; i >= 0 && i !== body.i; i = nodes[i].parent)
        if (nodes[i].joint === 'hinge') chain.push(nodes[i]);
      if (chain.length < 2)
        throw new Error(`march: ${f.name} needs at least two hinges between it and ${body.name}`);
      return {
        f,
        S,
        top: chain.at(-1).rest,
        roll: chain.some(c => Math.abs(c.axis[2]) > 0.5),
        yaw: chain.some(c => Math.abs(c.axis[1]) > 0.5),
        flat: f.geo && f.geo.ext[1] < 0.8 * Math.max(f.geo.ext[0], f.geo.ext[2]),
      };
    });
  const L = F.reduce((a, q) => a + q.top[1] - q.S[1], 0) / n,
    all = F.every(q => q.roll),
    duty = o.adaptive
      ? 1 - 0.72 / n
      : (o.duty ?? (n >= 5 && n % 2 ? 1 - 1 / n : n === 2 ? 0.62 : n === 4 ? 0.68 : 0.6));
  phaseFeet(F, body, L);
  const sweep = o.stride != null ? o.stride * duty : (n === 2 ? 0.62 : 0.42) * L,
    v = sweep / (duty * T),
    lift = o.lift ?? (n === 2 ? 0.17 : 0.2) * L,
    w = opt?.weight ?? (n === 2 ? prefer('biped', 'march').weight : 1),
    half = F.reduce((a, q) => a + Math.abs(q.S[0]), 0) / n,
    wrap = x => ((x % 1) + 1) % 1;
  const shift = o.adaptive ? planSupport(F, body, v * T, duty, L) : null;
  const thud = x => {
      const a = x / 0.07;
      return a * Math.exp(1 - a);
    },
    hit = u =>
      F.reduce((s, q) => {
        const x = wrap(u - q.ph);
        return s + thud(x) + thud(x + 1);
      }, 0) / Math.max(1, n / 2),
    S1 = (u, p, k = 1) => Math.sin(2 * Math.PI * (k * u - p));
  const mean = Array.from({ length: 32 }, (_, i) => hit(i / 32)).reduce((a, b) => a + b, 0) / 32;
  return {
    speed: v,
    stride: v * T * cycles,
    L,
    feet: F.map(q => ({
      ...q,
      at: u => {
        // Absetzen faellt schnell und endet mit Schwung: das macht schwer
        const x = wrap(u * cycles - q.ph),
          z0 = q.S[2] + sweep / 2 + (q.S[2] - q.S[2]);
        if (x <= duty) return { p: [q.S[0], q.S[1], z0 - v * T * x], down: true, x };
        const t = (x - duty) / (1 - duty),
          k = -v * T * (1 - duty),
          h =
            t < 0.52
              ? (a => a * a * (3 - 2 * a))(t / 0.52)
              : t < 0.62
                ? 1
                : 1 - ((t - 0.62) / 0.38) ** (1.4 + 0.6 * w);
        return { p: [q.S[0], q.S[1] + lift * h, herm(z0 - v * T * duty, z0, k, k * 0.4, t)], down: false, x };
      },
    })),
    body(u) {
      u *= cycles;
      // Rumpf: sackt nach jedem Aufsetzen ein, wandert ueber das Standbein, nickt und dreht leicht mit
      const biped = n === 2,
        dip = hit(u) - mean,
        s = all ? o.sway : 0,
        q = F.find(f => f.S[0] > 0) ?? F[0],
        ph = q.ph + duty / 2; // Mitte der Standzeit links
      const offset = shift?.(u);
      return {
        d: [
          offset?.[0] ?? s * (biped ? 0.42 * half : 0.05 * half) * Math.cos(2 * Math.PI * (u - ph)),
          -(0.045 + 0.025 * w) * L -
            0.028 * L * w * dip +
            (biped ? 0.012 * L * Math.cos(4 * Math.PI * (u - ph)) : 0),
          offset?.[1] ?? -0.012 * L * w * (hit(u - 0.03) - mean),
        ],
        a: [
          w * (biped ? 1.6 : 0.9) * (hit(u - 0.035) - mean),
          biped && F.every(f => f.yaw) ? 4 * S1(u, q.ph + 0.25) * o.sway : 0,
          s * (biped ? -1.8 : -1) * Math.cos(2 * Math.PI * (u - ph + 0.04)) * w,
        ],
      };
    },
  };
}

export function phaseFeet(F, body, L) {
  const n = F.length,
    rows = [...new Set(F.map(q => Math.round(q.S[2] / (0.15 * L))))].sort((a, b) => b - a);
  // Reihe von vorn und Seite geben den Takt: zwei Beine im Wechsel, vier im Kreuz mit Versatz, mehr im Dreifuss
  for (const q of F) {
    const row = rows.indexOf(Math.round(q.S[2] / (0.15 * L))),
      side = q.S[0] > 0 ? 0 : 1;
    q.ph =
      n === 2
        ? side * 0.5
        : n === 4
          ? (side * 0.5 + (row ? 0 : 0.25)) % 1
          : (((row + side) % 2) * 0.5 + row * 0.04) % 1;
  }
  // Odd support rings: visit alternate feet, evenly spaced in time.
  if (n >= 5 && n % 2) {
    const angle = q => Math.atan2(q.S[0] - body.rest[0], q.S[2] - body.rest[2]);
    const ring = [...F].sort((a, b) => angle(a) - angle(b));
    for (let i = 0; i < n; i++) ring[(2 * i) % n].ph = i / n;
  }
}

// Project the trunk onto the support polygon inset for the entire swing.
// All planted points translate together, so checking both endpoints suffices.
function planSupport(feet, body, stride, duty, L) {
  const n = feet.length,
    swing = (1 - duty) * n;
  if (n < 4) throw Error('Adaptive march requires at least four feet');
  const angle = q => Math.atan2(q.S[0] - body.rest[0], q.S[2] - body.rest[2]);
  const ring = [...feet].sort((a, b) => angle(a) - angle(b));
  function project(points) {
    const edges = [];
    for (const a of points)
      for (const b of points) {
        const x = b[0] - a[0],
          z = b[1] - a[1],
          len = Math.hypot(x, z);
        if (!len) continue;
        const nx = -z / len,
          nz = x / len,
          d = nx * a[0] + nz * a[1];
        if (points.every(p => nx * p[0] + nz * p[1] >= d - 1e-8))
          edges.push([nx, nz, d + 0.025 * L + (Math.abs(nz * stride) * swing) / (2 * n)]);
      }
    let x = 0,
      z = 0;
    for (let k = 0; k < 8; k++)
      for (const [nx, nz, d] of edges) {
        const push = Math.max(0, d - nx * x - nz * z);
        x += nx * push;
        z += nz * push;
      }
    return [x, z];
  }
  // Score cyclic foot orders by peak displacement and transition distance.
  let best,
    score = Infinity;
  for (let step = 1; step < n; step++) {
    const order = ring.map((_, i) => ring[(i * step) % n]);
    if (new Set(order).size < n) continue;
    const offsets = order.map((_, i) =>
      project(
        order.flatMap((f, j) => {
          if (i === j) return [];
          const elapsed = (((i - j + n) % n) - swing / 2) / n;
          return [[f.S[0] - body.rest[0], f.S[2] - body.rest[2] + stride * (duty / 2 - elapsed)]];
        }),
      ),
    );
    const cost =
      Math.max(...offsets.map(p => Math.hypot(...p))) +
      offsets.reduce((sum, [x, z], i) => {
        const prev = offsets.at(i - 1);
        return sum + Math.hypot(x - prev[0], z - prev[1]) / n;
      }, 0);
    if (cost < score) {
      score = cost;
      best = { order, offsets };
    }
  }
  best.order.forEach((f, i) => {
    f.ph = (i + swing) / n;
  });
  return u => {
    const t = (u - Math.floor(u)) * n,
      i = Math.floor(t);
    const a = best.offsets[i],
      b = best.offsets[(i + 1) % n];
    const x = clamp((t - i - swing) / (1 - swing), 0, 1);
    return a.map((v, k) => v + (b[k] - v) * x * x * (3 - 2 * x));
  };
}
