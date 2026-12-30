// Fleisch der Vierbeiner: ein glatter Schlauch je Rumpf, Hals, Bein und Schweif mit eigenem Querschnitt an jeder Stelle, statt aneinandergesetzter Kugeln.
// Umrisse sind eigene, gerundete Festlegungen aus allgemeiner Anatomie bei Widerristhoehe 1.
import { add, sub, mul, dot, len, norm, lerp, clamp } from './math.js';
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const spl = (a, b, c, d, t) => {
  const m = (c - a) / 2,
    n = (d - b) / 2,
    u = t * t,
    v = u * t;
  return b * (2 * v - 3 * u + 1) + m * (v - 2 * u + t) + c * (3 * u - 2 * v) + n * (v - u);
};

// S: Stellen [Punkt, halbe Breite, Tiefe nach vorn/oben, Tiefe nach hinten/unten]; bones: [Gelenk, Beginn als Stelle, halbe Laenge der Ueberblendung]
export function loft(S, bones, { k, col, sub: n = 3, bend = true } = {}) {
  const R = [],
    G = (i, j) => ((i = clamp(i, 0, S.length - 1)), j < 3 ? S[i][0][j] : S[i][j - 2]);
  for (let i = 0; i < S.length - 1; i++)
    for (let q = 0; q < (i === S.length - 2 ? n + 1 : n); q++) {
      const t = q / n,
        v = [0, 1, 2, 3, 4, 5].map(j =>
          j < 3 && !bend
            ? lerp(G(i, j), G(i + 1, j), t)
            : spl(G(i - 1, j), G(i, j), G(i + 1, j), G(i + 2, j), t),
        );
      R.push({ s: i + t, p: v.slice(0, 3), w: v[3], f: v[4], b: v[5] });
    }
  for (const r of R) {
    const W = bones.map(() => 0);
    let rest = 1;
    for (let j = bones.length - 1; j >= 0; j--) {
      const [, s0, h] = bones[j],
        u = j ? clamp((r.s - s0 + h) / (2 * h), 0, 1) : 1,
        e = u * u * (3 - 2 * u);
      W[j] = rest * e;
      rest *= 1 - e;
    }
    r.W = W;
  }
  const E = R.slice(0, -1).map((a, i) => {
    const b = R[i + 1],
      d = sub(b.p, a.p),
      l = len(d) || 1e-9,
      x = mul(d, 1 / l),
      u = norm(sub([1, 0, 0], mul(x, x[0])));
    return { a, b, l, x, u, v: cross(x, u) };
  });
  const runs = [[]];
  E.forEach((s, i) => {
    if (i && dot(s.x, E[i - 1].x) < 0.92) runs.push([]);
    runs.at(-1).push(s);
  });
  for (const s of E) {
    const slope = [(s.b.w - s.a.w) / s.l, (s.b.f + s.b.b - s.a.f - s.a.b) / 2 / s.l];
    s.lean = Math.sqrt(1 + Math.max(slope[0] ** 2, slope[1] ** 2));
  }
  // Läuft je Haut einige Millionen Mal, deshalb hier Zahlen statt Vektoren
  const near = p => {
    let best;
    for (const L of runs) {
      // je gerader Abschnitt die naechste Stelle der Mittellinie, dazwischen das Minimum
      let D = 1e9,
        e,
        T = 0,
        g0 = 0,
        g1 = 0,
        g2 = 0;
      for (let i = 0; i < L.length; i++) {
        const s = L[i],
          o = s.a.p,
          x = s.x,
          r0 = p[0] - o[0],
          r1 = p[1] - o[1],
          r2 = p[2] - o[2],
          along = (r0 * x[0] + r1 * x[1] + r2 * x[2]) / s.l,
          t = along < 0 ? 0 : along > 1 ? 1 : along,
          m = t * s.l,
          a = r0 - x[0] * m,
          b = r1 - x[1] * m,
          c = r2 - x[2] * m,
          d = a * a + b * b + c * c;
        if (d < D) {
          D = d;
          e = s;
          T = t;
          g0 = a;
          g1 = b;
          g2 = c;
        }
      }
      const w = lerp(e.a.w, e.b.w, T),
        z = g0 * e.x[0] + g1 * e.x[1] + g2 * e.x[2],
        end = (e === E[0] && T === 0) || (e === E[E.length - 1] && T === 1),
        v0 = g0 * e.v[0] + g1 * e.v[1] + g2 * e.v[2],
        knee = !end && ((e === L[0] && T === 0) || (e === L[L.length - 1] && T === 1)),
        v = end || knee ? v0 : Math.sqrt(v0 * v0 + z * z) * (v0 < 0 ? -1 : 1),
        h = v > 0 ? lerp(e.a.f, e.b.f, T) : lerp(e.a.b, e.b.b, T),
        c = Math.min(w, h),
        a = g0 * e.u[0] + g1 * e.u[1] + g2 * e.u[2],
        kc = knee ? Math.min(lerp(e.a.f, e.b.f, T), lerp(e.a.b, e.b.b, T)) : c,
        y = end || knee ? z / kc : 0,
        aw = a / w,
        vh = v / h,
        q = Math.sqrt(aw * aw + vh * vh + y * y),
        m = Math.sqrt((aw / w) ** 2 + (vh / h) ** 2 + (y / kc) ** 2),
        d = (m < 1e-9 ? -c : (q * (q - 1)) / m) / e.lean;
      if (!best || d < best[0]) best = [d, e, T];
    }
    return best;
  };
  const lo = [0, 1, 2].map(i => Math.min(...R.map(r => r.p[i] - Math.max(r.w, r.f, r.b)))),
    hi = [0, 1, 2].map(i => Math.max(...R.map(r => r.p[i] + Math.max(r.w, r.f, r.b))));
  return {
    loft: true,
    k,
    col,
    lo,
    hi,
    dist: p => near(p)[0],
    share: p => {
      const [, s, t] = near(p);
      return bones.map(([node], j) => [node, lerp(s.a.W[j], s.b.W[j], t)]);
    },
  };
}

// Rumpf: [z, oben, unten, halbe Breite]; Hals: [Anteil Halsansatz bis Kopf, Breite, Nacken, Kehle]; Beine: [Knochen, Anteil, Breite, vorn, hinten]; Schweif: Halbmesser
export const FLESH = {
  horse: {
    trunk: [
      [-0.635, 0.865, 0.735, 0.045],
      [-0.585, 0.925, 0.665, 0.105],
      [-0.5, 0.975, 0.615, 0.15],
      [-0.39, 0.995, 0.59, 0.172],
      [-0.25, 0.975, 0.58, 0.176],
      [-0.1, 0.945, 0.555, 0.188],
      [0.05, 0.935, 0.53, 0.19],
      [0.17, 0.965, 0.525, 0.172],
      [0.27, 0.995, 0.535, 0.146],
      [0.37, 0.96, 0.575, 0.128],
      [0.455, 0.875, 0.64, 0.095],
    ],
    neck: [
      [-0.16, 0.085, 0.15, 0.15],
      [0.08, 0.08, 0.142, 0.185],
      [0.42, 0.068, 0.122, 0.145],
      [0.8, 0.06, 0.1, 0.108],
      [1.02, 0.054, 0.078, 0.085],
    ],
    front: [
      [0, -0.15, 0.035, 0.075, 0.07],
      [0, 0.45, 0.05, 0.095, 0.09],
      [1, 0, 0.056, 0.062, 0.085],
      [1, 0.55, 0.058, 0.062, 0.085],
      [2, 0, 0.052, 0.058, 0.072],
      [2, 0.35, 0.045, 0.05, 0.056],
      [2, 0.78, 0.031, 0.035, 0.036],
      [3, 0, 0.035, 0.038, 0.034],
      [3, 0.22, 0.026, 0.028, 0.03],
      [3, 0.6, 0.0215, 0.024, 0.029],
      [3, 0.88, 0.024, 0.027, 0.031],
      [4, 0, 0.028, 0.029, 0.035],
      [4, 0.45, 0.024, 0.026, 0.028],
    ],
    hind: [
      [0, -0.12, 0.05, 0.12, 0.13],
      [0, 0.3, 0.078, 0.125, 0.15],
      [0, 0.7, 0.078, 0.1, 0.135],
      [1, 0, 0.064, 0.066, 0.11],
      [1, 0.3, 0.052, 0.058, 0.078],
      [1, 0.7, 0.034, 0.042, 0.044],
      [1, 0.92, 0.031, 0.038, 0.04],
      [2, 0, 0.034, 0.038, 0.044],
      [2, 0.22, 0.029, 0.031, 0.037],
      [2, 0.6, 0.024, 0.026, 0.032],
      [2, 0.88, 0.026, 0.028, 0.034],
      [3, 0, 0.029, 0.03, 0.037],
      [3, 0.45, 0.025, 0.027, 0.029],
    ],
    tail: [0.034, 0.05, 0.056, 0.046, 0.016],
  },
  cat: {
    trunk: [
      [-0.665, 0.825, 0.715, 0.055],
      [-0.625, 0.885, 0.635, 0.098],
      [-0.56, 0.93, 0.565, 0.122],
      [-0.45, 0.955, 0.555, 0.128],
      [-0.3, 0.96, 0.555, 0.124],
      [-0.14, 0.955, 0.525, 0.13],
      [0.02, 0.95, 0.49, 0.138],
      [0.16, 0.96, 0.47, 0.134],
      [0.26, 0.96, 0.485, 0.124],
      [0.34, 0.935, 0.525, 0.11],
      [0.405, 0.89, 0.6, 0.086],
    ],
    neck: [
      [-0.2, 0.098, 0.11, 0.135],
      [0.1, 0.104, 0.108, 0.15],
      [0.45, 0.098, 0.1, 0.118],
      [0.85, 0.09, 0.088, 0.098],
      [1.05, 0.08, 0.076, 0.08],
    ],
    front: [
      [0, -0.1, 0.038, 0.07, 0.07],
      [0, 0.45, 0.048, 0.088, 0.085],
      [1, 0, 0.056, 0.072, 0.085],
      [1, 0.55, 0.055, 0.062, 0.078],
      [2, 0, 0.048, 0.05, 0.062],
      [2, 0.35, 0.041, 0.044, 0.046],
      [2, 0.78, 0.033, 0.035, 0.035],
      [3, 0, 0.032, 0.034, 0.034],
      [3, 0.55, 0.033, 0.034, 0.034],
      [3, 0.95, 0.036, 0.032, 0.034],
    ],
    hind: [
      [0, -0.1, 0.05, 0.11, 0.115],
      [0, 0.3, 0.07, 0.12, 0.135],
      [0, 0.7, 0.072, 0.098, 0.125],
      [1, 0, 0.062, 0.064, 0.098],
      [1, 0.3, 0.049, 0.054, 0.066],
      [1, 0.7, 0.033, 0.038, 0.038],
      [2, 0, 0.03, 0.034, 0.04],
      [2, 0.25, 0.029, 0.031, 0.034],
      [2, 0.7, 0.031, 0.031, 0.032],
      [2, 0.97, 0.035, 0.031, 0.033],
    ],
    tail: [0.044, 0.04, 0.037, 0.035, 0.027],
  },
  dog: {
    trunk: [
      [-0.6, 0.84, 0.72, 0.045],
      [-0.545, 0.91, 0.65, 0.09],
      [-0.46, 0.96, 0.61, 0.122],
      [-0.34, 0.975, 0.61, 0.124],
      [-0.21, 0.97, 0.6, 0.118],
      [-0.07, 0.96, 0.545, 0.134],
      [0.07, 0.96, 0.49, 0.146],
      [0.2, 0.985, 0.465, 0.143],
      [0.31, 0.985, 0.49, 0.13],
      [0.4, 0.935, 0.56, 0.112],
      [0.465, 0.86, 0.65, 0.075],
    ],
    neck: [
      [-0.2, 0.096, 0.115, 0.12],
      [0.08, 0.1, 0.112, 0.142],
      [0.45, 0.092, 0.1, 0.115],
      [0.85, 0.084, 0.088, 0.095],
      [1.05, 0.076, 0.074, 0.078],
    ],
    front: [
      [0, -0.1, 0.038, 0.072, 0.07],
      [0, 0.45, 0.048, 0.09, 0.085],
      [1, 0, 0.058, 0.074, 0.088],
      [1, 0.55, 0.056, 0.062, 0.08],
      [2, 0, 0.048, 0.05, 0.064],
      [2, 0.35, 0.04, 0.043, 0.045],
      [2, 0.78, 0.031, 0.034, 0.033],
      [3, 0, 0.032, 0.034, 0.033],
      [3, 0.55, 0.03, 0.031, 0.032],
      [3, 0.95, 0.033, 0.03, 0.032],
    ],
    hind: [
      [0, -0.1, 0.05, 0.11, 0.11],
      [0, 0.3, 0.072, 0.12, 0.13],
      [0, 0.7, 0.072, 0.096, 0.122],
      [1, 0, 0.06, 0.062, 0.096],
      [1, 0.3, 0.047, 0.052, 0.066],
      [1, 0.7, 0.032, 0.037, 0.038],
      [2, 0, 0.03, 0.034, 0.042],
      [2, 0.25, 0.027, 0.03, 0.034],
      [2, 0.7, 0.028, 0.029, 0.031],
      [2, 0.97, 0.032, 0.029, 0.032],
    ],
    tail: [0.042, 0.04, 0.037, 0.03, 0.013],
  },
};
export function keel(J, H, o, kind, S) {
  // schmale Kapseln an der Unterkante von Brust und Bauch: damit liegt der sichtbare Koerper auf dem Boden
  const T = FLESH[kind].trunk,
    up = 0.8 * (o.legs - 1),
    y = z => {
      const i = clamp(
          T.findIndex(t => t[0] >= z),
          1,
          T.length - 1,
        ),
        a = T[i - 1],
        b = T[i],
        t = clamp((z - a[0]) / (b[0] - a[0]), 0, 1),
        top = lerp(a[1], b[1], t),
        low = lerp(a[2], b[2], t);
      return low - (o.bulk - 1) * (top - low) * 0.35 + up;
    },
    r = 0.06,
    P = z => [0, (y(z) + r) * H, z * o.long * H],
    Z = ['spine', 'spine1', 'spine2'].map(n => S[n][2]);
  return [
    ['spine', Z[0], Z[1]],
    ['spine1', Z[1], Z[2]],
    ['spine2', Z[2], S.arm[2] - 0.02],
  ].map(([node, a, b]) => ({ node, a: P(a), b: P(b), ra: r * H, rb: r * H }));
}
export function flesh(J, H, o, kind, S, { trunk, limb, neck: nc, tail: tc }, wolf) {
  const F = FLESH[kind],
    B = o.bulk,
    wide = Math.pow(B, 0.9),
    rb = Math.sqrt(B),
    lb = 0.7 + 0.3 * B,
    up = 0.8 * (o.legs - 1),
    out = [],
    zz = q =>
      q > S.arm[2]
        ? S.arm[2] * o.long + q - S.arm[2]
        : q < S.leg[2]
          ? S.leg[2] * o.long + q - S.leg[2]
          : q * o.long;
  const T = F.trunk.map(([z, a, b, w]) => {
      const m = (a + b) / 2,
        h = (a - b) / 2;
      return [
        [0, (m + up - (B - 1) * h * 0.35) * H, zz(z) * H],
        w * wide * H,
        h * (1 + (B - 1) * 0.35) * H,
        h * (1 + (B - 1) * 0.35) * H,
      ];
    }),
    sAt = z => {
      for (let i = 0; i < T.length - 1; i++)
        if (T[i + 1][0][2] >= z) return i + clamp((z - T[i][0][2]) / (T[i + 1][0][2] - T[i][0][2]), 0, 1);
      return T.length - 1;
    };
  const s1 = sAt(J.spine[2]),
    s2 = sAt(J.spine1[2]),
    s3 = sAt(J.spine2[2]);
  out.push(
    loft(
      T,
      [
        ['hips', 0, 1],
        ['spine', s1, 0.7],
        ['spine1', s2, 0.8],
        ['spine2', s3, 0.8],
      ],
      { k: 0.05 * H, col: trunk, sub: 6 },
    ),
  );
  const nb = sub(J.neck, [0, (kind === 'horse' ? 0.075 : 0.055) * H, 0]),
    on = t =>
      t <= 0.5 ? add(nb, mul(sub(J.neck1, nb), t * 2)) : add(J.neck1, mul(sub(J.head, J.neck1), t * 2 - 1)),
    wf = wolf ? 1.12 : 1;
  out.push(
    loft(
      F.neck.map(([t, w, a, b]) => [on(t), w * rb * wf * H, a * rb * wf * H, b * rb * wf * H]),
      [
        ['spine2', 0, 0.5],
        ['neck', 1, 0.6],
        ['neck1', 2, 0.6],
        ['head', 3.6, 0.4],
      ],
      { k: 0.06 * H, col: nc, sub: 4 },
    ),
  );
  for (const e of 'lr')
    for (const [key, L] of [
      ['front', ['clav', 'arm', 'elbow', 'hand', 'paw', 'ptip']],
      ['hind', ['leg', 'knee', 'foot', 'toe', 'ttip']],
    ]) {
      const side = e === 'l' ? 1 : -1,
        P = L.map((n, i) => {
          const p = J[n + '.' + e];
          return n === 'clav' ? add(p, [side * 0.035 * wide * H, -0.05 * H, -0.04 * H]) : p;
        }),
        pts = F[key].map(([i, t, w, f, b]) => [
          add(P[i], mul(sub(P[i + 1], P[i]), t)),
          w * lb * H,
          f * lb * H,
          b * lb * H,
        ]);
      const start = L.map((_, i) => F[key].findIndex(q => q[0] === i))
        .map((s, i) => [L[i] + '.' + e, i ? s : 0, i === 0 ? 1 : 0.45])
        .filter(q => q[1] >= 0);
      out.push(
        loft(pts, start, { k: (key === 'hind' ? 0.065 : 0.055) * H, col: limb(P, L), sub: 3, bend: false }),
      );
    }
  const tl = [];
  for (let i = 1; J['tail' + i]; i++)
    tl.push([J['tail' + i], F.tail[i - 1] * (wolf ? [1.2, 1.6, 2, 2.1, 1.6][i - 1] : 1) * H]);
  const t0 = add(J.hips, mul(sub(J.tail1, J.hips), 0.55)),
    r0 = tl[0][1];
  out.push(
    loft(
      [[t0, r0 * 1.25, r0 * 1.25, r0 * 1.25], ...tl.map(([p, r]) => [p, r, r, r])],
      [['hips', 0, 0.5], ...tl.slice(0, -1).map((_, i) => ['tail' + (i + 1), i + 1, 0.5])],
      { k: 0.035 * H, col: tc, sub: 4 },
    ),
  );
  return out;
}

// Koepfe: [y, z, halbe Breite, zur Stirn, zum Kiefer] vom Kopfgelenk aus, von hinten nach vorn; Ohr: [x, y, z, halbe Breite, Dicke]
export const HEADS = {
  cat: {
    skull: [
      [0.035, -0.06, 0.05, 0.048, 0.05],
      [0.048, -0.015, 0.082, 0.068, 0.078],
      [0.052, 0.04, 0.096, 0.074, 0.088],
      [0.048, 0.08, 0.09, 0.07, 0.08],
      [0.038, 0.112, 0.07, 0.054, 0.062],
      [0.018, 0.138, 0.042, 0.03, 0.034],
      [0.012, 0.156, 0.028, 0.018, 0.02],
    ],
    ear: [
      [0.052, 0.078, 0.008, 0.05, 0.022],
      [0.064, 0.12, 0.008, 0.04, 0.014],
      [0.076, 0.158, 0.005, 0.021, 0.009],
      [0.082, 0.182, 0.002, 0.006, 0.005],
    ],
  },
  horse: {
    skull: [
      [0.055, -0.01, 0.046, 0.044, 0.055],
      [0.02, 0.045, 0.064, 0.056, 0.085],
      [-0.035, 0.098, 0.068, 0.056, 0.098],
      [-0.1, 0.155, 0.055, 0.048, 0.076],
      [-0.17, 0.222, 0.042, 0.04, 0.046],
      [-0.228, 0.28, 0.038, 0.036, 0.036],
      [-0.258, 0.308, 0.029, 0.024, 0.026],
    ],
    ear: [
      [0.04, 0.075, 0.025, 0.021, 0.017],
      [0.047, 0.115, 0.03, 0.023, 0.013],
      [0.052, 0.155, 0.034, 0.013, 0.009],
      [0.052, 0.182, 0.034, 0.004, 0.004],
    ],
  },
};
export function headFlesh(hd, H, h, kind, node, fur, tint) {
  const K = HEADS[kind],
    q = [
      loft(
        K.skull.map(([y, z, w, f, b]) => [hd(0, y, z), w * h * H, f * h * H, b * h * H]),
        [[node, 0, 1]],
        { k: 0.03 * H, col: fur, sub: 3 },
      ),
    ];
  for (const x of [-1, 1])
    q.push(
      loft(
        K.ear.map(([a, y, z, w, d]) => [hd(a * x, y, z), w * h * H, d * h * H, d * h * H]),
        [[node, 0, 1]],
        { k: 0.012 * H, col: tint, sub: 3 },
      ),
    );
  for (const e of q.slice(1)) e.ear = true;
  return q;
}
