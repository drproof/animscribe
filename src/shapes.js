// Formen: Netz fuer die Anzeige, vorzeichenbehafteter Abstand (SDF) fuer Pruefungen
import { add, sub, mul, dot, cross, norm, len, clamp } from './math.js';

const mesh = () => ({ pos: [], nrm: [], idx: [] });
function lathe(profile, seg = 32) {
  // Segmente [r0,y0,r1,y1, glatt?]
  const m = mesh();
  for (const [r0, y0, r1, y1, n0, n1] of profile) {
    const b = m.pos.length,
      L = Math.hypot(r1 - r0, y1 - y0) || 1,
      fn = [(y1 - y0) / L, -(r1 - r0) / L];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * 2 * Math.PI,
        c = Math.cos(a),
        s = Math.sin(a),
        p = n0 || fn,
        q = n1 || fn;
      m.pos.push([r0 * c, y0, r0 * s], [r1 * c, y1, r1 * s]);
      m.nrm.push([p[0] * c, p[1], p[0] * s], [q[0] * c, q[1], q[0] * s]);
      if (i < seg) {
        const k = b + i * 2;
        if (r0 > 1e-9) m.idx.push([k, k + 1, k + 2]);
        if (r1 > 1e-9) m.idx.push([k + 1, k + 3, k + 2]);
      }
    }
  }
  return m;
}
const arc = (r, y, a0, a1, n) =>
  Array.from({ length: n }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n,
      b = a0 + ((a1 - a0) * (i + 1)) / n;
    return [
      r * Math.cos(a),
      y + r * Math.sin(a),
      r * Math.cos(b),
      y + r * Math.sin(b),
      [Math.cos(a), Math.sin(a)],
      [Math.cos(b), Math.sin(b)],
    ];
  });
function boxMesh(w, h, d) {
  const m = mesh(),
    H = [w / 2, h / 2, d / 2],
    c = Math.min(w, h, d) * 0.07;
  const quad = pts => {
    // Umlaufsinn nach aussen ausrichten
    let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const mid = mul(pts.reduce(add), 1 / pts.length);
    if (dot(n, mid) < 0) {
      pts.reverse();
      n = mul(n, -1);
    }
    const b = m.pos.length;
    pts.forEach(p => {
      m.pos.push(p);
      m.nrm.push(n);
    });
    for (let i = 2; i < pts.length; i++) m.idx.push([b, b + i - 1, b + i]);
  };
  const P = (s, ax) => s.map((v, i) => v * (H[i] - (i === ax ? 0 : c))); // Punkt der Flaeche ax an Ecke s
  for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3,
      v = (ax + 2) % 3;
    for (const s of [-1, 1])
      quad(
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([a, b]) => {
          const e = [];
          e[ax] = s;
          e[u] = a;
          e[v] = b;
          return P(e, ax);
        }),
      );
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const e = s => {
          const r = [];
          r[ax] = s;
          r[u] = a;
          r[v] = b;
          return r;
        };
        quad([P(e(-1), u), P(e(1), u), P(e(1), v), P(e(-1), v)]);
      }
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) quad([0, 1, 2].map(a => P([x, y, z], a)));
  return m;
}
function gearMesh(r, h, teeth) {
  const m = mesh(),
    t = ((Math.PI * r) / teeth) * 0.56,
    pts = [];
  for (let i = 0; i < teeth; i++)
    for (const [f, rr] of [
      [-0.27, r - t],
      [-0.21, r],
      [-0.1, r + t],
      [0.1, r + t],
      [0.21, r],
      [0.27, r - t],
    ]) {
      const a = ((i + f) / teeth) * 2 * Math.PI;
      pts.push([rr * Math.cos(a), rr * Math.sin(a)]);
    }
  const n = pts.length;
  for (const s of [-1, 1]) {
    const b = m.pos.length;
    m.pos.push([0, (s * h) / 2, 0]);
    m.nrm.push([0, s, 0]);
    for (const p of pts) {
      m.pos.push([p[0], (s * h) / 2, p[1]]);
      m.nrm.push([0, s, 0]);
    }
    for (let i = 0; i < n; i++) {
      const a = b + 1 + i,
        c = b + 1 + ((i + 1) % n);
      m.idx.push(s > 0 ? [b, c, a] : [b, a, c]);
    }
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i],
      q = pts[(i + 1) % n],
      N = norm([q[1] - p[1], 0, -(q[0] - p[0])]),
      b = m.pos.length;
    for (const [e, y] of [
      [p, -1],
      [q, -1],
      [q, 1],
      [p, 1],
    ]) {
      m.pos.push([e[0], (y * h) / 2, e[1]]);
      m.nrm.push(N);
    }
    m.idx.push([b, b + 2, b + 1], [b, b + 3, b + 2]);
  }
  return m;
}
// Zusammengesetzt aus konvexen Prismen: Umriss in der Ebene (y, z), Breite entlang X
function prisms(list) {
  const m = mesh(),
    S = [];
  let ext = [0, 0, 0];
  for (const [x0, x1, P] of list) {
    const c = mul(P.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]).concat(0), 1 / P.length),
      E = P.map((p, i) => {
        const q = P[(i + 1) % P.length],
          L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        let n = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
        if (n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) < 0) n = [-n[0], -n[1]];
        return { p, q, n };
      }),
      xm = (x0 + x1) / 2,
      hx = (x1 - x0) / 2;
    S.push(p => {
      // genauer Abstand, auch vor spitzen Kanten wie Zaehnen
      const dx = Math.abs(p[0] - xm) - hx;
      let out = -1e9,
        e2 = 1e9;
      for (const { p: a, q: b, n } of E) {
        const u = p[1] - a[0],
          v = p[2] - a[1];
        out = Math.max(out, u * n[0] + v * n[1]);
        const X = b[0] - a[0],
          Y = b[1] - a[1],
          t = Math.max(0, Math.min(1, (u * X + v * Y) / (X * X + Y * Y || 1)));
        e2 = Math.min(e2, (u - X * t) ** 2 + (v - Y * t) ** 2);
      }
      const d = out > 0 ? Math.sqrt(e2) : out;
      return d > 0 && dx > 0 ? Math.hypot(d, dx) : Math.max(d, dx);
    });
    const face = (pts, n) => {
      const b = m.pos.length;
      if (dot(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])), n) < 0) pts = [...pts].reverse();
      for (const p of pts) {
        m.pos.push(p);
        m.nrm.push(n);
        ext = ext.map((e, i) => Math.max(e, Math.abs(p[i])));
      }
      for (let i = 2; i < pts.length; i++) m.idx.push([b, b + i - 1, b + i]);
    };
    for (const { p, q, n } of E)
      face(
        [
          [x0, ...p],
          [x1, ...p],
          [x1, ...q],
          [x0, ...q],
        ],
        [0, ...n],
      );
    face(
      P.map(p => [x0, ...p]),
      [-1, 0, 0],
    );
    face(
      P.map(p => [x1, ...p]),
      [1, 0, 0],
    );
  }
  return { mesh: m, ext, sdf: p => Math.min(...S.map(f => f(p))) };
}
const slab = (a, b, t) => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]),
    n = [(-(b[1] - a[1]) / L) * t, ((b[0] - a[0]) / L) * t];
  return [a, b, [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]];
};
const cylSdf = (r, h) => p => {
  const a = Math.hypot(p[0], p[2]) - r,
    b = Math.abs(p[1]) - h / 2;
  return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0));
};
export const segPoint = (p, a, b) => {
  const ab = sub(b, a),
    t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1);
  return [add(a, mul(ab, t)), t];
};
// Rundkegel, guenstig angenaehert (Radius linear entlang der Achse)
export const roundCone = (p, a, b, ra, rb) => {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    u = p[0] - a[0],
    v = p[1] - a[1],
    w = p[2] - a[2],
    t = clamp((u * x + v * y + w * z) / (x * x + y * y + z * z || 1), 0, 1),
    i = u - x * t,
    j = v - y * t,
    k = w - z * t;
  return Math.sqrt(i * i + j * j + k * k) - (ra + (rb - ra) * t);
};

const bev = (r, h) => Math.min(r, h) * 0.08;
// ext: halbe Ausdehnung vor Achsdrehung
export const SHAPES = {
  box: {
    n: 3,
    make: ([w, h, d]) => ({
      ext: [w / 2, h / 2, d / 2],
      mesh: boxMesh(w, h, d),
      sdf: p => {
        const q = [Math.abs(p[0]) - w / 2, Math.abs(p[1]) - h / 2, Math.abs(p[2]) - d / 2];
        return Math.min(Math.max(...q), 0) + len(q.map(v => Math.max(v, 0)));
      },
    }),
  },
  cyl: {
    n: 2,
    make: ([r, h]) => {
      const c = bev(r, h),
        y = h / 2;
      return {
        ext: [r, y, r],
        mesh: lathe([
          [0, -y, r - c, -y],
          [r - c, -y, r, -y + c],
          [r, -y + c, r, y - c],
          [r, y - c, r - c, y],
          [r - c, y, 0, y],
        ]),
        sdf: cylSdf(r, h),
      };
    },
  },
  cone: {
    n: 3,
    make: ([a, b, h]) => {
      const y = h / 2;
      return {
        seg: [[0, -y, 0], [0, y, 0], a, b],
        ext: [Math.max(a, b), y, Math.max(a, b)],
        mesh: lathe([
          [0, -y, a, -y],
          [a, -y, b, y],
          [b, y, 0, y],
        ]),
        sdf: p => {
          const r = a + (b - a) * clamp(p[1] / h + 0.5, 0, 1),
            k = h / Math.hypot(h, a - b);
          return Math.max((Math.hypot(p[0], p[2]) - r) * k, Math.abs(p[1]) - y);
        },
      };
    },
  },
  tube: {
    n: 3,
    make: ([R, r, h]) => {
      const y = h / 2;
      return {
        ext: [R, y, R],
        mesh: lathe([
          [R, -y, R, y],
          [R, y, r, y],
          [r, y, r, -y],
          [r, -y, R, -y],
        ]),
        sdf: p => Math.max(Math.abs(Math.hypot(p[0], p[2]) - (R + r) / 2) - (R - r) / 2, Math.abs(p[1]) - y),
      };
    },
  },
  ball: {
    n: 1,
    make: ([r]) => ({
      ext: [r, r, r],
      mesh: lathe(arc(r, 0, -Math.PI / 2, Math.PI / 2, 16)),
      sdf: p => len(p) - r,
      axis: [[0, 0, 0], [0, 0, 0], r, r],
    }),
  },
  cap: {
    n: 2,
    make: ([r, h]) => {
      const y = Math.max(h / 2 - r, 0);
      return {
        ext: [r, y + r, r],
        mesh: lathe([...arc(r, -y, -Math.PI / 2, 0, 8), [r, -y, r, y], ...arc(r, y, 0, Math.PI / 2, 8)]),
        sdf: p => roundCone(p, [0, -y, 0], [0, y, 0], r, r),
        axis: [[0, -y, 0], [0, y, 0], r, r],
      };
    },
  },
  gear: {
    n: 3,
    make: ([r, h, t]) => ({
      ext: [r, h / 2, r],
      mesh: gearMesh(r, h, t),
      sdf: cylSdf(r - ((Math.PI * r) / t) * 0.56, h),
      samplesR: r - ((Math.PI * r) / t) * 0.56,
    }),
  },
  wedge: {
    n: 3,
    make: ([w, h, d]) =>
      prisms([
        [
          -w / 2,
          w / 2,
          [
            [-h / 2, -d / 2],
            [h / 2, -d / 2],
            [-h / 2, d / 2],
          ],
        ],
      ]),
  }, // hinten hoch, vorn flach
  tray: {
    n: 3,
    make: ([w, h, d]) => {
      const t = Math.min(w, h, d) * 0.07,
        [x, y, z] = [w / 2, h / 2, d / 2],
        R = (a, b, c, e) => [
          [a, c],
          [b, c],
          [b, e],
          [a, e],
        ];
      return prisms([
        [-x, x, R(-y, t - y, -z, z)],
        [-x, t - x, R(t - y, y, -z, z)],
        [x - t, x, R(t - y, y, -z, z)],
        [t - x, x - t, R(t - y, y, -z, t - z)],
        [t - x, x - t, R(t - y, y, z - t, z)],
      ]);
    },
  }, // oben offen
  scoop: {
    n: 3,
    make: ([w, h, d]) => {
      // Loeffel: Rueckwand hinten, Boden nach vorn, offen nach oben und vorn, mit Zaehnen
      const t = Math.min(w, h, d) * 0.05,
        [x, y, z] = [w / 2, h / 2, d / 2],
        f = z - 0.14 * d,
        L = [
          [y, -z],
          [-0.35 * h, -z],
          [-0.45 * h, -z + 0.08 * d],
          [-y, -z + 0.22 * d],
          [-y, f],
        ],
        k = Math.max(3, Math.round((w / h) * 4)),
        tw = w * 0.09;
      return prisms([
        ...L.slice(1).map((p, i) => [t - x, x - t, slab(L[i], p, -t).map(q => q)]),
        ...[
          [-x, t - x],
          [x - t, x],
        ].map(([a, b]) => [
          a,
          b,
          [L[0], L[1], L[2], L[3], [-y, f], [-y + 0.3 * h, f - 0.04 * d], [y, -z + 0.42 * d]],
        ]),
        ...Array.from({ length: k }, (_, i) => {
          const c = -x + tw / 2 + ((w - tw) * i) / (k - 1);
          return [
            c - tw / 2,
            c + tw / 2,
            [
              [-y, f - 0.02 * d],
              [-y, z],
              [-y + t * 1.6, f - 0.02 * d],
            ],
          ];
        }),
      ]);
    },
  },
  hoe: {
    n: 3,
    make: d => {
      const g = SHAPES.scoop.make(d),
        t = p => [-p[0], p[1], -p[2]];
      return {
        ...g,
        mesh: { ...g.mesh, pos: g.mesh.pos.map(t), nrm: g.mesh.nrm.map(t) },
        sdf: p => g.sdf(t(p)),
      };
    },
  }, // Tiefloeffel: oeffnet zur Maschine hin
  track: {
    n: 3,
    make: ([w, h, l]) => {
      // Raupe: Laufband laengs Z mit Stollen und Raedern
      const r = h / 2 - 0.04 * h,
        z = l / 2 - h / 2,
        arcP = (r, n) => [
          ...Array.from({ length: n + 1 }, (_, i) => {
            const a = -Math.PI / 2 + (Math.PI * i) / n;
            return [r * Math.sin(a), z + r * Math.cos(a)];
          }),
          ...Array.from({ length: n + 1 }, (_, i) => {
            const a = Math.PI / 2 + (Math.PI * i) / n;
            return [r * Math.sin(a), -z + r * Math.cos(a)];
          }),
        ];
      const O = arcP(r, 8),
        per = 4 * z + 2 * Math.PI * r,
        k = Math.round(per / (h * 0.3)),
        at = s => {
          s = ((s % per) + per) % per;
          if (s < 2 * z) return [-r, -z + s, [-1, 0]];
          s -= 2 * z;
          if (s < Math.PI * r) {
            const a = -Math.PI / 2 + s / r;
            return [r * Math.sin(a), z + r * Math.cos(a), [Math.sin(a), Math.cos(a)]];
          }
          s -= Math.PI * r;
          if (s < 2 * z) return [r, z - s, [1, 0]];
          s -= 2 * z;
          const a = Math.PI / 2 + s / r;
          return [r * Math.sin(a), -z + r * Math.cos(a), [Math.sin(a), Math.cos(a)]];
        };
      const cleat = i => {
        const [y, q, n] = at((i / k) * per),
          g = 0.04 * h,
          u = [-n[1], n[0]],
          c = 0.06 * h;
        return [
          -w / 2,
          w / 2,
          [
            [y - n[0] * g + u[0] * c, q - n[1] * g + u[1] * c],
            [y - n[0] * g - u[0] * c, q - n[1] * g - u[1] * c],
            [y + n[0] * g - u[0] * c, q + n[1] * g - u[1] * c],
            [y + n[0] * g + u[0] * c, q + n[1] * g + u[1] * c],
          ],
        ];
      };
      const wheel = (q, R) => [
          -w * 0.54,
          w * 0.54,
          Array.from({ length: 14 }, (_, i) => [
            R * Math.sin((i / 7) * Math.PI) + (q[1] ?? 0),
            q[0] + R * Math.cos((i / 7) * Math.PI),
          ]),
        ],
        nW = Math.max(1, Math.round((2 * z) / h) - 1);
      const g = prisms([
        [-w * 0.47, w * 0.47, O],
        ...Array.from({ length: k }, (_, i) => cleat(i)),
        wheel([z], r * 0.72),
        wheel([-z], r * 0.72),
        ...Array.from({ length: nW }, (_, i) =>
          wheel([-z + (2 * z * (i + 1)) / (nW + 1), -r * 0.45], r * 0.45),
        ),
      ]);
      g.ext = [w * 0.54, h / 2, l / 2];
      g.sdf = p => {
        const q = Math.max(Math.abs(p[2]) - z, 0);
        return Math.max(Math.hypot(p[1], q) - h / 2, Math.abs(p[0]) - w / 2);
      };
      return g;
    },
  },
  point: { n: 0, make: () => ({ ext: [0, 0, 0] }) },
};
const swap = { x: p => [p[1], -p[0], p[2]], z: p => [p[0], -p[2], p[1]] },
  unswap = { x: p => [-p[1], p[0], p[2]], z: p => [p[0], p[2], -p[1]] };
export function makeShape(kind, dims, axis, off) {
  // off: Mittelpunkt der Form relativ zum Drehpunkt
  const s = SHAPES[kind].make(dims),
    f = swap[axis] || (p => p),
    g = unswap[axis] || (p => p);
  const o = { ext: f(s.ext).map(Math.abs), off, kind, dims, zdir: f([0, 1, 0]), xdir: f([1, 0, 0]) };
  if (s.mesh) o.mesh = { pos: s.mesh.pos.map(p => add(f(p), off)), nrm: s.mesh.nrm.map(f), idx: s.mesh.idx };
  if (s.sdf) o.sdf = p => s.sdf(g(sub(p, off)));
  if (s.axis) {
    const [a, b, r] = s.axis;
    const n = Math.max(1, Math.ceil(len(sub(b, a)) / (r * 0.5)));
    o.samples = Array.from({ length: n + 1 }, (_, i) => ({
      p: add(f(add(a, mul(sub(b, a), i / n))), off),
      r,
    }));
    o.segs = [{ a: add(f(a), off), b: add(f(b), off), ra: r, rb: r }];
  } else if (s.mesh)
    o.samples = sampleMesh(o.mesh, Math.max(...o.ext) / 5).filter(
      q => !s.samplesR || Math.hypot(...g(sub(q.p, off)).filter((_, i) => i !== 1)) <= s.samplesR,
    );
  if (s.seg) {
    const [a, b, ra, rb] = s.seg;
    o.segs = [{ a: add(f(a), off), b: add(f(b), off), ra, rb }];
  }
  return o;
}
function sampleMesh(m, step) {
  const seen = new Map();
  for (const t of m.idx) {
    const [a, b, c] = t.map(i => m.pos[i]),
      n = Math.max(1, Math.ceil(Math.max(len(sub(a, b)), len(sub(b, c)), len(sub(a, c))) / step));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const p = add(add(mul(a, i / n), mul(b, j / n)), mul(c, (n - i - j) / n)),
          k = p.map(v => Math.round((v / step) * 3)).join();
        if (!seen.has(k)) seen.set(k, { p, r: 0 });
      }
  }
  return [...seen.values()];
}

// Glatte Haut aus Rundkegeln: Surface Nets plus automatische Gewichte
export function skinMesh(prims, { cell = 0.018, k = 0.03, tau = 0.014, soft = 0 } = {}) {
  const near = (p, q) => (q.loft ? q.dist(p) : roundCone(p, q.a, q.b, q.ra, q.rb));
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9],
    K = Math.max(k, ...prims.map(q => q.k ?? 0)),
    pad = K + 2 * cell; // Verschmelzung woelbt ueber die Einzelkoerper hinaus
  for (const q of prims)
    for (const [p, r] of q.loft
      ? [
          [q.lo, 0],
          [q.hi, 0],
        ]
      : [
          [q.a, q.ra],
          [q.b, q.rb],
        ])
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], p[i] - r - pad);
        hi[i] = Math.max(hi[i], p[i] + r + pad);
      }
  const N = lo.map((v, i) => Math.ceil((hi[i] - v) / cell) + 2),
    id = (x, y, z) => x + N[0] * (y + N[1] * z),
    F = new Float32Array(N[0] * N[1] * N[2]).fill(1);
  const at = (x, y, z) => [lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell];
  const f = (p, L = prims) => {
    let d = 1e9;
    for (const q of L) {
      const e = near(p, q);
      const kk = q.k ?? k,
        h = Math.max(kk - Math.abs(d - e), 0) / (kk || 1);
      d = Math.min(d, e) - (h * h * kk) / 4;
    }
    return d;
  };
  // blockweise: weit entfernte Koerper auslassen, leere und volle Bloecke ueberspringen
  const B = 6,
    R = (Math.sqrt(3) * B * cell) / 2;
  for (let bz = 0; bz < N[2]; bz += B)
    for (let by = 0; by < N[1]; by += B)
      for (let bx = 0; bx < N[0]; bx += B) {
        const c = at(bx + (B - 1) / 2, by + (B - 1) / 2, bz + (B - 1) / 2),
          ds = prims.map(q => near(c, q)),
          m = Math.min(...ds);
        if (m > R + K) continue;
        if (m < -1.5 * R - K) {
          for (let z = bz; z < Math.min(bz + B, N[2]); z++)
            for (let y = by; y < Math.min(by + B, N[1]); y++)
              F.fill(-1, id(bx, y, z), id(Math.min(bx + B, N[0]), y, z));
          continue;
        }
        const L = prims.filter((_, i) => ds[i] <= m + 2 * R + 2 * K);
        for (let z = bz; z < Math.min(bz + B, N[2]); z++)
          for (let y = by; y < Math.min(by + B, N[1]); y++)
            for (let x = bx; x < Math.min(bx + B, N[0]); x++) F[id(x, y, z)] = f(at(x, y, z), L);
      }
  const V = new Int32Array(F.length).fill(-1),
    pos = [],
    idx = [];
  for (let z = 0; z < N[2] - 1; z++)
    for (let y = 0; y < N[1] - 1; y++)
      for (let x = 0; x < N[0] - 1; x++) {
        const s = [0, 0, 0];
        let n = 0;
        for (let e = 0; e < 12; e++) {
          const ax = e >> 2,
            u = (ax + 1) % 3,
            v = (ax + 2) % 3,
            o = [0, 0, 0];
          o[u] = e & 1;
          o[v] = (e >> 1) & 1;
          const a = F[id(x + o[0], y + o[1], z + o[2])],
            w = [...o];
          w[ax] = 1;
          const b = F[id(x + w[0], y + w[1], z + w[2])];
          if (a < 0 !== b < 0) {
            const t = a / (a - b);
            o[ax] = t;
            s[0] += o[0];
            s[1] += o[1];
            s[2] += o[2];
            n++;
          }
        }
        if (n) {
          V[id(x, y, z)] = pos.length;
          pos.push(at(x + s[0] / n, y + s[1] / n, z + s[2] / n));
        }
      }
  for (let z = 1; z < N[2] - 1; z++)
    for (let y = 1; y < N[1] - 1; y++)
      for (let x = 1; x < N[0] - 1; x++) {
        const a = F[id(x, y, z)] < 0;
        for (let ax = 0; ax < 3; ax++) {
          const e = [0, 0, 0];
          e[ax] = 1;
          if (a === F[id(x + e[0], y + e[1], z + e[2])] < 0) continue;
          const u = [0, 0, 0],
            v = [0, 0, 0];
          u[(ax + 1) % 3] = 1;
          v[(ax + 2) % 3] = 1;
          const q = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ].map(([i, j]) => V[id(x - i * u[0] - j * v[0], y - i * u[1] - j * v[1], z - i * u[2] - j * v[2])]);
          if (!a) q.reverse();
          idx.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
        }
      }
  const nrm = [],
    J = [],
    W = [],
    col = [],
    h = cell * (soft ? 1 : 0.5);
  for (const p of pos) {
    const ds = prims.map(q => near(p, q)),
      m = Math.min(...ds),
      by = new Map(),
      // Weit entfernte Körper ändern die Fläche hier nicht
      L = prims.filter((_, i) => ds[i] <= m + 2 * K + 2 * h);
    nrm.push(
      norm(
        [0, 1, 2].map(i => {
          const a = [...p],
            b = [...p];
          a[i] += h;
          b[i] -= h;
          return f(a, L) - f(b, L);
        }),
      ),
    );
    ds.forEach((d, i) => {
      const w = Math.exp(-(d - m) / tau),
        put = (n, v) => by.set(n, Math.max(by.get(n) || 0, v));
      if (w < 0.004) return;
      if (prims[i].loft) for (const [n, v] of prims[i].share(p)) put(n, w * v);
      else put(prims[i].node, w);
    });
    const top = [...by]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .filter(e => e[1] > 0.02),
      s = top.reduce((a, e) => a + e[1], 0);
    J.push([0, 1, 2, 3].map(i => top[i]?.[0] ?? 0));
    W.push([0, 1, 2, 3].map(i => (top[i]?.[1] ?? 0) / s));
    const paint = q => (typeof q.col === 'function' ? q.col(p) : q.col);
    if (!soft) {
      col.push(paint(prims[ds.indexOf(m)]));
      continue;
    }
    let sum = 0;
    const mix = [0, 0, 0];
    ds.forEach((d, i) => {
      const w = Math.exp(-(d - m) / (prims[i].loft ? soft : soft * 0.2));
      if (w < 0.02) return;
      const c = paint(prims[i]);
      sum += w;
      for (let j = 0; j < 3; j++) mix[j] += c[j] * w;
    });
    col.push(mix.map(v => v / sum));
  }
  return { pos, nrm, idx, J, W, col };
}
