// Vierbeiner: Skelett, Koerper und regelbasierte Gangarten. Keine Bewegungsdaten, nur Geometrie, Fussfolge und Zeitregeln.
// Gelenknamen wie beim Menschen: arm/elbow/hand/paw vorn, leg/knee/foot/toe hinten (hand = Mittelhand, foot = Mittelfuss, beide stehen steil).
import { SPECIES, GAITS, COLS, LIMITS } from './knowledge.js';
import { beastMove, MOVES } from './beastmove.js';
import { WING_JOINTS, wingRest, foldAngles, flap } from './wing.js';
import { flesh, keel, headFlesh, FLESH } from './flesh.js';
import { lerp, add, sub, mul, qaxis, dot, qrot, clamp, QI, norm, len, D } from './math.js';

const TORSO = [
    [-25, 35],
    [-25, 25],
    [-20, 20],
  ],
  NECK = [
    [-50, 65],
    [-35, 35],
    [-55, 55],
  ];
//        Name     Elternteil  Ausgabename    Vorzeichen    Grenzen (Abweichung von der Ruhestellung)
const T = [
  ['hips', null, 'Hips', [1, 1, 1], null],
  ['spine', 'hips', 'Spine', [1, 1, 1], TORSO],
  ['spine1', 'spine', 'Spine1', [1, 1, 1], TORSO],
  ['spine2', 'spine1', 'Chest', [1, 1, 1], TORSO],
  ['neck', 'spine2', 'Neck', [1, 1, 1], NECK],
  ['neck1', 'neck', 'Neck1', [1, 1, 1], NECK],
  ['neck2', 'neck1', 'Neck2', [1, 1, 1], NECK],
  ['neck3', 'neck2', 'Neck3', [1, 1, 1], NECK],
  ['head', 'neck3', 'Head', [1, 1, 1], NECK],
  [
    'jaw',
    'head',
    'Jaw',
    [1, 1, 1],
    [
      [-2, 55],
      [-6, 6],
      [-3, 3],
    ],
  ],
  [
    'eye.',
    'head',
    'EyeLid',
    [1, 1, 1],
    [
      [-10, 100],
      [0, 0],
      [0, 0],
    ],
  ],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => [
    'tail' + i,
    i > 1 ? 'tail' + (i - 1) : 'hips',
    'Tail' + i,
    [-1, 1, -1],
    [
      [-70, 80],
      [-30, 30],
      [-60, 60],
    ],
  ]),
  [
    'clav.',
    'spine2',
    'Scapula',
    [-1, 1, -1],
    [
      [-35, 35],
      [-15, 20],
      [-20, 20],
    ],
  ],
  [
    'arm.',
    'clav.',
    'FrontUpLeg',
    [-1, 1, -1],
    [
      [-70, 80],
      [-36, 40],
      [-30, 30],
    ],
  ],
  [
    'elbow.',
    'arm.',
    'FrontLeg',
    [-1, 1, -1],
    [
      [-65, 100],
      [-4, 4],
      [-30, 30],
    ],
  ],
  [
    'hand.',
    'elbow.',
    'FrontFoot',
    [-1, 1, -1],
    [
      [-130, 45],
      [-25, 25],
      [-25, 25],
    ],
  ],
  [
    'paw.',
    'hand.',
    'FrontToe',
    [-1, 1, -1],
    [
      [-85, 95],
      [-15, 15],
      [-15, 15],
    ],
  ],
  [
    'leg.',
    'hips',
    'HindUpLeg',
    [-1, 1, -1],
    [
      [-65, 85],
      [-25, 45],
      [-35, 35],
    ],
  ],
  [
    'knee.',
    'leg.',
    'HindLeg',
    [1, 1, -1],
    [
      [-75, 90],
      [-4, 4],
      [-30, 30],
    ],
  ],
  [
    'foot.',
    'knee.',
    'HindFoot',
    [-1, 1, -1],
    [
      [-75, 130],
      [-25, 25],
      [-25, 25],
    ],
  ],
  [
    'toe.',
    'foot.',
    'HindToe',
    [-1, 1, -1],
    [
      [-85, 95],
      [-15, 15],
      [-15, 15],
    ],
  ],
  ...WING_JOINTS,
];
export const BJOINTS = T.flatMap(([name, parent, out, sign, lim]) =>
  name.endsWith('.')
    ? ['l', 'r'].map(c => {
        const k = c === 'l' ? 1 : -1;
        return {
          name: name + c,
          parent: parent.endsWith('.') ? parent + c : parent,
          out: (c === 'l' ? 'Left' : 'Right') + out,
          sign: [sign[0], sign[1] * k, sign[2] * k],
          lim,
        };
      })
    : [{ name, parent, out, sign, lim }],
);
export const BGROUPS = {
  torso: ['spine', 'spine1', 'spine2'],
  tail: [1, 2, 3, 4, 5, 6, 7, 8].map(i => 'tail' + i),
  necks: ['neck', 'neck1', 'neck2', 'neck3'],
};
export const WINGS = ['wing', 'wing1', 'fin1', 'fin1b', 'fin2', 'fin2b', 'fin3', 'fin3b'];

export const BEASTS = Object.keys(SPECIES);
export const WOLF = {
  wolf: true,
  h: 0.8,
  bulk: 1.15,
  head: 1.08,
  neck: 1,
  tail: 1.15,
  fur: '#7b7a78',
  belly: '#cdc6b8',
  dark: '#45444a',
}; // Hund mit Halskrause, buschiger Rute, dunklem Ruecken
export const BEAST_OPT = { h: null, legs: 1, long: 1, neck: 1, head: 1, tail: 1, bulk: 1, wings: null };
const LIMBS = ['arm', 'elbow', 'hand', 'paw', 'ptip', 'leg', 'knee', 'foot', 'toe', 'ttip'];

const SKULL = k => (k === 'horse' ? 1.08 : k === 'cat' ? 1.42 : k === 'bear' ? 1.36 : 1.24),
  JAW = {
    bear: [0, -0.018, 0.06],
    dog: [0, -0.012, 0.07],
    cat: [0, -0.006, 0.055],
    horse: [0, -0.07, 0.075],
    dragon: [0, -0.018, 0.055],
  }; // Kiefergelenk, vom Kopf aus
// Augen: Mitte vom Kopf aus, Blickrichtung (linke Seite), Halbmesser, Farbe der Iris, Schlitzpupille
const EYES = {
  human: {
    p: [0.0315, 0.083, 0.0868],
    d: [0.14, -0.02, 0.98],
    r: 0.0155,
    iris: [0.24, 0.16, 0.1],
    white: true,
    lid: -24,
  },
  dog: { p: [0.0415, 0.061, 0.131], d: [0.7, 0.22, 0.68], r: 0.0175, iris: [0.28, 0.15, 0.06] },
  wolf: { p: [0.0425, 0.061, 0.131], d: [0.7, 0.22, 0.68], r: 0.0175, iris: [0.78, 0.52, 0.12] },
  cat: { p: [0.0425, 0.054, 0.116], d: [0.45, 0.08, 0.89], r: 0.025, iris: [0.62, 0.7, 0.22], slit: true },
  bear: { p: [0.0425, 0.061, 0.131], d: [0.66, 0.2, 0.72], r: 0.0165, iris: [0.13, 0.08, 0.05] },
  horse: { p: [0.0535, -0.024, 0.11], d: [0.93, 0.1, 0.36], r: 0.019, iris: [0.13, 0.07, 0.04] },
  dragon: { p: [0.0525, 0.054, 0.11], d: [0.8, 0.22, 0.55], r: 0.0185, iris: [0.95, 0.66, 0.1], slit: true },
};
const eyeOf = f => EYES[f.wolf ? 'wolf' : f.beast] ?? EYES.dog;
export function eyeMesh(J, by, H, f, o, fur) {
  // Augapfel fest am Kopf, darueber ein Oberlid, das sich um die Querachse des Auges schliesst
  const E = f.beast ? eyeOf(f) : EYES.human,
    r = E.r * (f.beast ? o.head * SKULL(f.beast) : 1) * H,
    m = { pos: [], nrm: [], J: [], W: [], col: [], idx: [] },
    N = 32,
    dark = [0.02, 0.02, 0.025],
    lid = mul(fur, 0.82);
  const ball = (C, node, w, R, n, K, colour) => {
    // Kugelschale um die Achse w (Pol), bis zum Ring n von K
    const u = norm(Math.abs(w[1]) > 0.95 ? [1, 0, 0] : [w[2], 0, -w[0]]),
      v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]],
      b = m.pos.length;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= N; j++) {
        const a = (Math.PI * i) / K,
          q = (2 * Math.PI * j) / N,
          x = Math.sin(a) * Math.cos(q),
          y = Math.sin(a) * Math.sin(q),
          g = add(add(mul(u, x), mul(v, y)), mul(w, Math.cos(a)));
        m.pos.push(add(C, mul(g, R)));
        m.nrm.push(g);
        m.J.push([node, 0, 0, 0]);
        m.W.push([1, 0, 0, 0]);
        m.col.push(colour(x, y, a));
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < N; j++) {
        const a = b + i * (N + 1) + j,
          c = a + N + 1;
        if (i) m.idx.push([a, c, a + 1]);
        if (i < K - 1) m.idx.push([a + 1, c, c + 1]);
      }
  };
  for (const [c, k] of [
    ['l', 1],
    ['r', -1],
  ]) {
    const n = by['eye.' + c] ?? by.head,
      C = f.beast ? n.rest : add(J.head, mul([E.p[0] * k, E.p[1], E.p[2]], H)),
      d = norm([E.d[0] * k, E.d[1], E.d[2]]),
      ax = norm([d[2], 0, -d[0]]),
      up = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    if (f.beast) n.hinge = ax;
    ball(C, by.head.i, d, r, 20, 28, (x, y, a) =>
      (E.slit ? Math.abs(x) < 0.13 * (1 - Math.abs(y) / 0.68) : a < (E.white ? 0.24 : 0.42))
        ? dark
        : a < (E.white ? 0.52 : 1)
          ? E.iris
          : E.white
            ? [0.93, 0.92, 0.89]
            : dark,
    );
    ball(C, n.i, qrot(qaxis(ax, E.lid ?? -52), up[1] > 0 ? up : mul(up, -1)), r * 1.13, 8, 16, () => lid);
  }
  return m;
}
export function beastJoints(f) {
  // Regler anwenden, danach auf Widerristhoehe h bringen
  const S = SPECIES[f.beast],
    o = { ...BEAST_OPT, ...f },
    up = 0.8 * (o.legs - 1),
    H = (o.h ?? S.h) / (1 + up),
    J = {},
    z = v => v * o.long;
  const place = (k, p) => {
    let [x, y, q] = p;
    const front = /^(clav|arm|elbow|hand|paw|ptip)$/.test(k),
      anchor = front ? S.arm[2] : S.leg[2];
    if (LIMBS.includes(k)) {
      q = z(anchor) + q - anchor;
      y = y * (y > S.arm[1] - 0.01 ? 1 : o.legs) + (y > S.arm[1] - 0.01 ? up : 0);
    } else {
      y += up;
      q = k === 'clav' ? z(anchor) + q - anchor : z(q);
    }
    return [x * (1 + (o.bulk - 1) * 0.6), y, q];
  };
  for (const k of ['hips', 'spine', 'spine1', 'spine2', 'neck']) J[k] = place(k, S[k]);
  const n0 = J.neck,
    nv = k => add(n0, mul(sub(S[k], S.neck), o.neck));
  for (const k of ['neck1', 'neck2', 'neck3', 'head']) if (S[k]) J[k] = nv(k);
  J.jaw = add(J.head, mul(JAW[f.beast] ?? JAW.dog, o.head * SKULL(f.beast)));
  for (const [c, k] of [
    ['l', 1],
    ['r', -1],
  ])
    J['eye.' + c] = add(
      J.head,
      mul(
        eyeOf(f).p.map((v, i) => (i ? v : v * k)),
        o.head * SKULL(f.beast),
      ),
    );
  const ws = o.wings ?? S.wings ?? 0;
  if (ws > 0) {
    const r = S.wing ?? [0.055, S.spine2[1] + 0.06, S.spine2[2] + 0.02],
      p = place('spine2', r);
    p[2] = J.spine2[2] + r[2] - S.spine2[2];
    wingRest(J, p, ws);
  }
  for (const k of ['clav', ...LIMBS]) {
    const p = place(k, S[k]);
    if (/^(arm|leg)$/.test(k)) p[1] = S[k][1] * (k === 'arm' ? o.legs : 1) + (k === 'arm' ? 0 : up);
    J[k + '.l'] = p;
    J[k + '.r'] = [-p[0], p[1], p[2]];
  }
  const t0 = place('tail', S.tail[0]);
  t0[2] = J.hips[2] + S.tail[0][2] - S.hips[2];
  S.tail.forEach((p, i) => {
    J['tail' + (i + 1)] = add(t0, mul(sub(p, S.tail[0]), o.tail));
  });
  for (const k in J) J[k] = mul(J[k], H);
  return { J, H, o, wings: ws };
}
export function beastNodes(J, kind) {
  const out = [],
    has = new Set();
  for (const j of BJOINTS) {
    if (!J[j.name] || (/^tail\d$/.test(j.name) && !J['tail' + (+j.name[4] + 1)])) continue; // letzter Schweifpunkt ist nur die Spitze
    let p = j.parent;
    while (p && !has.has(p)) p = BJOINTS.find(q => q.name === p).parent;
    has.add(j.name);
    out.push({
      name: j.name,
      out: j.out,
      parentName: p,
      rest: J[j.name],
      R: QI,
      M: QI,
      joint: 'fig',
      sign: j.sign,
      lim: LIMITS[kind]?.[j.name.split('.')[0]] ?? j.lim,
      fig: true,
    });
  }
  return out;
}
export const beastCols = f => ({
  ...COLS[f.beast],
  ...Object.fromEntries(['fur', 'belly', 'dark', 'wing'].filter(k => f[k]).map(k => [k, f[k]])),
});
export function beastPrims(J, H, o, kind, { fur, belly, dark }, solid = false) {
  // solid: einfache Kapseln fuer Boden und Durchdringung, sonst der sichtbare Koerper
  const q = [],
    c = (node, a, b, ra, rb, col = fur, k) =>
      q.push({ node, a, b, ra: ra * H, rb: rb * H, col, ...(k != null && { k: k * H }) }),
    at = (n, x = 0, y = 0, z = 0) => add(J[n], [x * H, y * H, z * H]),
    mid = (a, b, t) => add(a, mul(sub(b, a), t));
  const horse = kind === 'horse',
    cat = kind === 'cat',
    dragon = kind === 'dragon',
    bear = kind === 'bear',
    B = o.bulk,
    R = Math.sqrt(B),
    eye = [0.03, 0.025, 0.03],
    socket = mul(fur, 0.55);
  const wolf = o.wolf,
    back = J.spine1[1] - 0.035 * H,
    fade = (a, b, x) => {
      x = clamp(x + 0.5, 0, 1);
      return a.map((v, i) => lerp(v, b[i], x));
    },
    saddle = p =>
      wolf ? fade(fur, dark, (p[1] - back - 0.012 * H * Math.sin((p[2] * 30) / H)) / (0.07 * H)) : fur,
    under = y0 => p => fade(belly, saddle(p), (p[1] - y0) / (0.035 * H)),
    by = J.spine1[1] - (cat ? 0.15 : 0.215) * H * B,
    W = horse ? 1.1 : bear ? 1.34 : cat ? 1.16 : dragon ? 1.12 : 1;
  const nr0 = horse ? 0.145 : bear ? 0.165 : cat ? 0.135 : 0.13;
  const slick = solid ? null : FLESH[kind];
  if (slick) {
    const low = J.spine1[1] - 0.33 * H * (cat ? 1.02 : 1),
      out = p => fade(horse ? fur : belly, saddle(p), (p[1] - low) / (0.12 * H)),
      sock = (P, L) => p => {
        const a = P[L.length - 4],
          b = P[L.length - 3],
          y = lerp(b[1], a[1], 0.3);
        return fade(horse ? dark : belly, fur, (p[1] - y) / (0.05 * H));
      };
    for (const l of flesh(
      J,
      H,
      o,
      kind,
      SPECIES[kind],
      {
        trunk: out,
        neck: horse
          ? fur
          : p =>
              fade(
                belly,
                fur,
                (p[1] -
                  lerp(J.neck[1], J.head[1], clamp((p[2] - J.neck[2]) / (J.head[2] - J.neck[2]), -1, 1)) +
                  0.085 * H) /
                  (0.05 * H),
              ),
        limb: sock,
        tail: horse ? dark : cat ? fur : p => fade(dark, fur, (len(sub(p, J.tail5)) - 0.12 * H) / (0.06 * H)),
      },
      wolf,
    ))
      q.push(l);
  }
  if (solid && FLESH[kind]) q.push(...keel(J, H, o, kind, SPECIES[kind]));
  if (!slick) {
    // Rumpf: Becken, Taille, Brustkorb, oben Ruecken
    const slim = kind === 'dog' || cat,
      sx = slim ? 0.032 : 0.045; // Hund und Katze: schmaler, tiefer Brustkorb und eingezogene Lenden, damit Schenkel und Ellbogen aussen vorbei koennen
    for (const x of [-sx, sx]) {
      c(
        'hips',
        at('hips', x * B * 1.15, -0.055, 0.03),
        at('hips', x * B * 1.15, -0.075, -0.075),
        (slim ? 0.11 : 0.118) * B * W,
        0.098 * B * W,
        wolf ? saddle : fur,
        0.09,
      );
      c(
        'spine',
        at('spine', x * B, horse ? -0.095 : slim ? -0.08 : -0.09, 0),
        at('spine1', x * B, horse ? -0.12 : slim ? -0.1 : -0.12, -0.06),
        (horse ? 0.112 : slim ? 0.098 : bear ? 0.108 : 0.115) * B * W,
        (horse ? 0.128 : slim ? 0.108 : 0.118) * B * W,
        under(by),
        0.09,
      );
      c(
        'spine1',
        at('spine1', x * B, horse ? -0.125 : slim ? -0.105 : -0.125, -0.06),
        at('spine2', x * B, slim ? -0.155 : -0.15, -0.06),
        (horse ? 0.128 : slim ? 0.108 : 0.118) * B * W,
        (slim ? 0.125 : 0.135) * B * W,
        under(by),
        0.09,
      );
      c(
        'spine2',
        at('spine2', x * B, slim ? -0.155 : -0.15, -0.06),
        at('spine2', x * B * 0.9, -0.13, 0.15),
        (slim ? 0.127 : 0.137) * B * W,
        (slim ? 0.112 : 0.118) * B * W,
        under(by),
        0.09,
      );
    }
    c(
      'spine2',
      at('spine2', 0, -0.11, 0.13),
      at('spine2', 0, -0.115, 0.235),
      0.14 * B * W,
      0.115 * B * W,
      fur,
      0.1,
    );
    c('spine2', at('spine2', 0, -0.04, 0.16), at('neck', 0, -0.03, 0.02), 0.125 * B * W, nr0 * R, fur, 0.1);
    c('spine2', at('spine2', 0, 0.03, 0.02), at('spine2', 0, 0.015, 0.15), 0.078 * R, 0.085 * R, fur, 0.08);
    if (cat) {
      c(
        'spine1',
        at('spine1', 0, -0.055, -0.1),
        at('spine2', 0, -0.045, -0.04),
        0.095 * R,
        0.1 * R,
        fur,
        0.08,
      );
      c(
        'spine',
        at('spine', 0, -0.05, -0.06),
        at('spine1', 0, -0.055, -0.02),
        0.095 * R,
        0.095 * R,
        fur,
        0.08,
      );
      c(
        'spine1',
        at('spine1', 0, -0.17, -0.02),
        at('spine', 0, -0.155, 0.0),
        0.1 * R,
        0.085 * R,
        belly,
        0.07,
      );
    } // Katze: gerader Ruecken, weicher Bauch
  }
  // Hals und Kopf
  const nr = horse
    ? [0.15, 0.115, 0.085]
    : bear
      ? [0.17, 0.135, 0.12]
      : cat
        ? [0.138, 0.108, 0.098]
        : [0.135, 0.118, 0.1];
  if (dragon) {
    const N = [...BGROUPS.necks, 'head'],
      rr = [0.135, 0.108, 0.092, 0.08, 0.074];
    for (let i = 0; i < 4; i++) {
      const a = i ? J[N[i]] : at('neck', 0, -0.05, -0.02),
        b = J[N[i + 1]],
        n = norm(sub(b, a));
      c(
        N[i],
        a,
        b,
        rr[i] * R,
        rr[i + 1] * R,
        p => (dot(sub(p, a), [0, -n[2], n[1]]) > 0.045 * H ? belly : fur),
        0.05,
      );
    }
  } else if (slick) {
    if (wolf)
      for (const x of [-1, 1])
        c(
          'head',
          at('head', 0.062 * x, 0.02, 0.0),
          at('head', 0.078 * x, -0.01, -0.045),
          0.058,
          0.03,
          fur,
          0.04,
        );
  } else {
    c('neck', at('neck', 0, -0.06, -0.02), J.neck1, nr[0] * R, nr[1] * R, fur, 0.07);
    c('neck1', J.neck1, J.head, nr[1] * R, nr[2] * R, fur, 0.05);
    if (wolf) {
      c('neck', at('neck', 0, -0.02, 0.0), mid(J.neck, J.neck1, 0.9), 0.143 * R, 0.12 * R, fur, 0.06);
      for (const x of [-1, 1])
        c(
          'head',
          at('head', 0.062 * x, 0.02, 0.0),
          at('head', 0.078 * x, -0.01, -0.045),
          0.058,
          0.03,
          fur,
          0.04,
        );
      c('neck', at('neck', 0, -0.13, 0.06), mid(J.neck, J.neck1, 0.8), 0.075 * R, 0.07 * R, belly, 0.06);
    }
  }
  const h = o.head * SKULL(kind),
    hd = (x, y, z) => at('head', x * h, y * h, z * h);
  // Maulinneres dunkelrot ab z0, ober- bzw. unterhalb einer schraegen Ebene von y0 (hinten) nach y1 (vorn); Zaehne an beiden Kiefern
  const red = [0.42, 0.1, 0.1],
    bone = [0.93, 0.9, 0.8],
    mouth = (a, b, ra, rb, up, col) => p => {
      const y = (p[1] - J.head[1]) / (H * h),
        z = (p[2] - J.head[2]) / (H * h),
        t = (z - a[2]) / (b[2] - a[2]),
        r = lerp(ra, rb, clamp(t, 0, 1));
      return t > 0.12 &&
        t < 1.06 &&
        Math.abs(p[0]) < 0.72 * r * H * h &&
        (y - lerp(a[1], b[1], t)) * up > 0.45 * r
        ? red
        : typeof col === 'function'
          ? col(p)
          : col;
    },
    jaws = (U, L, ur, lr, uc, lc, tl) => {
      c(
        'head',
        hd(...U[0]),
        hd(...U[1]),
        ur[0] * h,
        ur[1] * h,
        mouth(...U, ...ur, -1, uc),
        dragon ? 0.04 : 0.035,
      );
      c('jaw', hd(...L[0]), hd(...L[1]), lr[0] * h, lr[1] * h, mouth(...L, ...lr, 1, lc), 0.015);
      const q = t => add(add(mul(L[0], 1 - t), mul(L[1], t)), [0, lerp(lr[0], lr[1], t) * 0.8, 0]);
      c('jaw', hd(...q(0.3)), hd(...q(0.92)), lr[1] * 0.5 * h, lr[1] * 0.42 * h, [0.72, 0.3, 0.3], 0.002);
    };
  const teeth = (x, z0, z1, y, len, r, n) => {
    for (let i = 0; i < n; i++)
      for (const s of [-1, 1]) {
        const z = n > 1 ? lerp(z0, z1, i / (n - 1)) : z0,
          w = x * (n > 1 ? lerp(1.15, 0.75, i / (n - 1)) : 1),
          yy = y - (n > 1 ? 0.1 * (z - z0) : 0);
        c('head', hd(s * w, yy, z), hd(s * w, yy - len, z), (0.0075 * h * r) / 0.021, 0.002 * h, bone, 0.001);
        c(
          'jaw',
          hd(s * w * 0.85, yy - len * 0.55, z - len * 0.6),
          hd(s * w * 0.85, yy + len * 0.25, z - len * 0.6),
          (0.006 * h * r) / 0.021,
          0.002 * h,
          bone,
          0.001,
        );
      }
  };
  if (dragon) {
    c('head', hd(0, 0.03, 0.0), hd(0, 0.035, 0.08), 0.072 * h, 0.074 * h, fur, 0.03);
    jaws(
      [
        [0, 0.03, 0.09],
        [0, -0.002, 0.3],
      ],
      [
        [0, -0.034, 0.08],
        [0, -0.052, 0.275],
      ],
      [0.058, 0.038],
      [0.04, 0.026],
      fur,
      belly,
    );
    teeth(0.03, 0.15, 0.285, -0.026, 0.024, 0.021, 4);
    for (const x of [-1, 1]) {
      c('head', hd(0.045 * x, 0.085, -0.01), hd(0.085 * x, 0.15, -0.15), 0.024 * h, 0.017 * h, dark, 0.012);
      c('head', hd(0.085 * x, 0.15, -0.15), hd(0.1 * x, 0.225, -0.25), 0.017 * h, 0.006 * h, dark, 0.004);
      c('head', hd(0.055 * x, 0.025, 0.0), hd(0.12 * x, 0.01, -0.075), 0.02 * h, 0.006 * h, dark, 0.01);
      c('head', hd(0.034 * x, 0.083, 0.065), hd(0.03 * x, 0.06, 0.15), 0.018 * h, 0.012 * h, fur, 0.012);
      c(
        'head',
        hd(0.052 * x, 0.055, 0.105),
        hd(0.053 * x, 0.053, 0.115),
        0.0145 * h,
        0.0145 * h,
        socket,
        0.002,
      );
      c('head', hd(0.022 * x, 0.028, 0.325), hd(0.022 * x, 0.034, 0.315), 0.011 * h, 0.011 * h, dark, 0.003);
    }
    const ridge = (n, p, dir, s) => c(n, p, add(p, mul(dir, 0.075 * s * H)), 0.024 * s, 0.007, dark, 0.012),
      L = [
        ...BGROUPS.necks.map((n, i) => [
          n,
          J[n],
          J[BGROUPS.necks[i + 1] ?? 'head'],
          [0.13, 0.1, 0.088, 0.078][i],
          1,
        ]),
        ['spine2', at('spine2'), J.neck, 0.09, 0.95],
        ['spine1', at('spine1'), J.spine2, 0.06, 0.95],
        ['spine', at('spine'), J.spine1, 0.065, 0.95],
        ['hips', at('hips'), J.spine, 0.07, 0.95],
        ...BGROUPS.tail
          .slice(0, 7)
          .map((n, i) => [
            n,
            J['tail' + (i + 2)],
            J[n],
            [0.075, 0.066, 0.056, 0.046, 0.037, 0.029, 0.022][i],
            0.9 - 0.08 * i,
          ]),
      ];
    for (const [n, a, b, r, s] of L) {
      const u = norm(sub(b, a)),
        up = norm([0, u[2], -u[1]]);
      for (const t of n[0] === 'n' ? [0.3, 0.8] : [0.25, 0.75])
        ridge(n, add(mid(a, b, t), mul(up, (r - 0.004) * R * H)), norm(sub(up, mul(u, 0.75))), s);
    }
  } else if (horse) {
    const snout = (y, z) => z - J.head[2] - (y - J.head[1]) * 0.75 - 0.4 * H * h,
      muz = p => fade(fur, dark, snout(p[1], p[2]) / (0.05 * H));
    if (solid) {
      c('head', hd(0, 0.02, 0.04), hd(0, -0.07, 0.13), 0.078 * h, 0.07 * h);
      c('head', hd(0, -0.06, 0.145), hd(0, -0.225, 0.295), 0.058 * h, 0.036 * h);
    } else q.push(...headFlesh(hd, H, h, kind, 'head', muz, fur));
    c('jaw', hd(0, -0.118, 0.118), hd(0, -0.246, 0.262), 0.04 * h, 0.025 * h, muz, 0.02);
    for (const x of [-1, 1])
      c('head', hd(0.024 * x, -0.232, 0.305), hd(0.025 * x, -0.236, 0.308), 0.01 * h, 0.01 * h, eye, 0.004);
    for (let i = 0; i < 5; i++) {
      const t0 = i / 5,
        a = t0 < 0.5 ? mid(J.neck, J.neck1, t0 * 2) : mid(J.neck1, J.head, t0 * 2 - 1),
        t1 = (i + 1) / 5,
        b = t1 < 0.5 ? mid(J.neck, J.neck1, t1 * 2) : mid(J.neck1, J.head, t1 * 2 - 1),
        off = u => [0, 0.068 * H * (1 - 0.1 * u), -0.075 * H * (1 - 0.1 * u)];
      c(i < 2 ? 'neck' : 'neck1', add(a, off(t0)), add(b, off(t1)), 0.034, 0.034, dark, 0.008);
    }
    c('head', hd(0, 0.075, 0.02), hd(0, 0.03, 0.1), 0.03 * h, 0.018 * h, dark, 0.008);
  } else {
    const sn = cat ? 0.55 : bear ? 0.72 : 1;
    if (cat && !solid)
      q.push(
        ...headFlesh(
          hd,
          H,
          h,
          kind,
          'head',
          p => fade(belly, fur, (p[1] - J.head[1] - 0.012 * H * h) / (0.02 * H)),
          p => (p[2] > J.head[2] + 0.012 * H * h ? [0.8, 0.6, 0.58] : fur),
        ),
      );
    else c('head', hd(0, 0.045, 0.035), hd(0, 0.04, 0.075), (bear ? 0.1 : 0.092) * h, 0.08 * h, fur, 0.03);
    if (cat) {
      for (const x of [-1, 1])
        c(
          'head',
          hd(0.0145 * x, 0.007, 0.144),
          hd(0.0125 * x, 0.005, 0.154),
          0.0215 * h,
          0.0195 * h,
          belly,
          0.012,
        );
      c('jaw', hd(0, -0.012, 0.08), hd(0, -0.013, 0.143), 0.022 * h, 0.0145 * h, belly, 0.012);
      c('jaw', hd(0, -0.001, 0.08), hd(0, -0.002, 0.138), 0.01 * h, 0.007 * h, [0.72, 0.3, 0.3], 0.002);
    } else
      jaws(
        [
          [0, 0.024, 0.1],
          [0, 0.002, 0.1 + 0.15 * sn],
        ],
        [
          [0, -0.022, 0.08],
          [0, cat ? -0.028 : -0.034, 0.09 + 0.14 * sn],
        ],
        [wolf || bear ? 0.062 : 0.05, cat ? 0.026 : wolf || bear ? 0.041 : 0.029],
        [wolf || bear ? 0.044 : 0.034, cat ? 0.017 : wolf || bear ? 0.029 : 0.02],
        cat ? p => (p[1] < J.head[1] + 0.012 * H * h ? belly : fur) : fur,
        belly,
      );
    teeth(
      cat ? 0.013 : 0.017,
      cat ? 0.165 : 0.222,
      cat ? 0.165 : 0.222,
      cat ? -0.012 : -0.018,
      cat ? 0.016 : 0.024,
      cat ? 0.0065 : 0.009,
      1,
    );
    c(
      'head',
      hd(0, cat ? 0.023 : 0.008, cat ? 0.169 : 0.125 + 0.16 * sn),
      hd(0, cat ? 0.023 : 0.008, cat ? 0.172 : 0.128 + 0.165 * sn),
      (cat ? 0.01 : 0.02) * h,
      (cat ? 0.009 : 0.02) * h,
      cat ? [0.75, 0.45, 0.45] : eye,
      0.004,
    );
    for (const x of [-1, 1]) {
      if (bear)
        c('head', hd(0.072 * x, 0.1, 0.012), hd(0.086 * x, 0.125, 0.008), 0.034 * h, 0.03 * h, dark, 0.012);
      else if (!cat)
        c(
          'head',
          hd(0.055 * x, 0.105, 0.02),
          hd((cat ? 0.072 : 0.07) * x, cat ? 0.185 : wolf ? 0.185 : 0.205, 0.012),
          (cat ? 0.036 : wolf ? 0.042 : 0.034) * h,
          0.008 * h,
          cat ? fur : dark,
          0.014,
        );
      if (!cat)
        c(
          'head',
          hd(0.043 * x, 0.062, cat ? 0.148 : 0.132),
          hd(0.044 * x, 0.062, cat ? 0.149 : 0.134),
          (cat ? 0.017 : 0.013) * h,
          (cat ? 0.017 : 0.013) * h,
          socket,
          0.003,
        );
    }
  }
  // Schweif und Rute
  if (!slick) {
    const tr = horse
      ? [0.034, 0.052, 0.056, 0.045, 0.014]
      : dragon
        ? [0.095, 0.08, 0.068, 0.056, 0.046, 0.037, 0.028, 0.02, 0.01]
        : cat
          ? [0.05, 0.046, 0.044, 0.042, 0.032]
          : bear
            ? [0.05, 0.04, 0.025]
            : wolf
              ? [0.05, 0.066, 0.076, 0.066, 0.02]
              : [0.042, 0.042, 0.04, 0.032, 0.012];
    for (let i = 1; J['tail' + (i + 1)]; i++)
      c(
        'tail' + i,
        J['tail' + i],
        J['tail' + (i + 1)],
        tr[i - 1] * (dragon ? R : 1),
        tr[i],
        dragon
          ? (y => p => (p[1] < y(p) ? belly : fur))(p => {
              const a = J['tail' + i],
                b = J['tail' + (i + 1)],
                t = (p[2] - a[2]) / (b[2] - a[2]);
              return lerp(a[1], b[1], t) - 0.45 * lerp(tr[i - 1], tr[i], t) * H;
            })
          : horse
            ? dark
            : i === 4 && !cat
              ? dark
              : fur,
        i === 1 ? 0.04 : 0.02,
      );
    if (dragon) {
      c('hips', mid(J.hips, J.tail1, 0.4), J.tail1, 0.125 * R, 0.1 * R, fur, 0.06);
      const f = J.tail9,
        g = sub(J.tail9, J.tail8);
      for (const s of [-1, 1])
        c('tail8', f, add(f, [0.05 * s * H, 0.012 * H, g[2] * 0.35]), 0.02, 0.006, dark, 0.012);
      c('tail8', f, add(f, mul(g, 0.75)), 0.02, 0.006, dark, 0.012);
    } else if (!horse) c('tail1', mid(J.hips, J.tail1, 0.5), J.tail1, 0.06, 0.042, fur, 0.05);
    else c('hips', mid(J.hips, J.tail1, 0.5), J.tail1, 0.09, 0.034, fur, 0.05);
  }
  const lb = (0.7 + 0.3 * B) * (dragon ? 1.22 : bear ? 1.42 : 1);
  for (const e of 'lr') {
    const k = e === 'l' ? 1 : -1,
      P = n => J[n + '.' + e],
      leg = horse ? dark : fur,
      sock = (a, b) => p => (p[1] < lerp(b[1], a[1], 0.25) ? (horse ? dark : belly) : fur),
      up = (v, x, y = 0, z = 0) => add(v, [x * k * H, y * H, z * H]);
    if (!slick) {
      c(
        'clav.' + e,
        up(P('clav'), 0.02, -0.09, 0.03),
        mid(P('clav'), P('arm'), 0.85),
        0.058 * lb * W,
        0.064 * lb * W,
        fur,
        0.1,
      );
      c('arm.' + e, P('arm'), P('elbow'), 0.062 * lb * W, 0.056 * lb * W, fur, 0.1);
      c('elbow.' + e, P('elbow'), mid(P('elbow'), P('hand'), 0.45), 0.055 * lb * W, 0.038 * lb, fur, 0.035);
      c(
        'elbow.' + e,
        mid(P('elbow'), P('hand'), 0.45),
        P('hand'),
        0.038 * lb,
        0.031 * lb,
        sock(P('elbow'), P('hand')),
        0.02,
      );
      c(
        'hand.' + e,
        P('hand'),
        P('paw'),
        0.032 * lb,
        horse ? 0.029 * lb : 0.03 * lb,
        horse ? dark : belly,
        0.015,
      );
      c(
        'leg.' + e,
        up(P('leg'), -0.012, -0.01, 0.015),
        mid(P('leg'), P('knee'), 0.55),
        0.105 * lb * W,
        0.086 * lb * W,
        fur,
        0.1,
      );
      c('leg.' + e, mid(P('leg'), P('knee'), 0.55), P('knee'), 0.088 * lb * W, 0.06 * lb * W, fur, 0.05);
      c('knee.' + e, P('knee'), mid(P('knee'), P('foot'), 0.5), 0.06 * lb * W, 0.042 * lb * W, fur, 0.04);
      c(
        'knee.' + e,
        mid(P('knee'), P('foot'), 0.5),
        P('foot'),
        0.042 * lb * W,
        0.031 * lb,
        sock(P('knee'), P('foot')),
        0.03,
      );
      c(
        'foot.' + e,
        P('foot'),
        P('toe'),
        0.034 * lb,
        horse ? 0.03 * lb : 0.028 * lb,
        horse ? dark : belly,
        0.015,
      );
    }
    for (const [n, j, tip] of [
      ['hand', 'paw', 'ptip'],
      ['foot', 'toe', 'ttip'],
    ]) {
      const a = P(j),
        b = P(tip);
      if (horse) {
        const m = mid(a, b, 0.55);
        c(j + '.' + e, a, m, 0.03 * lb, 0.029 * lb, fur, 0.012);
        c(
          j + '.' + e,
          [m[0], m[1] - 0.012 * H, m[2]],
          [b[0], b[1] + 0.006 * H, b[2] - 0.012 * H],
          0.031,
          0.043,
          eye,
          0.006,
        );
      } else
        for (const x of [-0.018, 0.018])
          c(
            j + '.' + e,
            [a[0] + x * H * 0.7, a[1] - 0.012 * H, a[2]],
            [b[0] + x * H, b[1] + 0.003 * H, b[2]],
            bear ? 0.046 : 0.034,
            bear ? 0.036 : 0.029,
            dragon ? fur : belly,
            0.012,
          );
      if (bear) {
        if (j === 'toe')
          c('foot.' + e, [a[0], 0.05 * H, P('foot')[2] - 0.01 * H], a, 0.05, 0.046, belly, 0.03);
        for (const x of [-0.036, -0.012, 0.012, 0.036]) {
          const m = [b[0] + x * H, b[1] + 0.006 * H, b[2] + 0.022 * H];
          c(j + '.' + e, m, [m[0] + x * 0.1 * H, 0.012 * H, m[2] + 0.04 * H], 0.013, 0.007, dark, 0.004);
        }
      }
      if (dragon)
        for (const x of [-0.034, 0, 0.034]) {
          const m = [b[0] + x * H, b[1] + 0.004 * H, b[2] - 0.01 * H];
          c(j + '.' + e, m, [b[0] + x * 1.25 * H, 0.01 * H, b[2] + 0.062 * H], 0.017, 0.006, dark, 0.008);
        }
    }
  }
  return q;
}

// ---- Gangarten: Fussfolge (Anteil am Schritt), Bodenanteil, Tempo als Froude-Zahl, Rumpfbewegung
const sm = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
const herm = (a, b, va, vb, t) => {
  const t2 = t * t,
    t3 = t2 * t;
  return a * (2 * t3 - 3 * t2 + 1) + va * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + vb * (t3 - t2);
};
const G = 9.81;
export const BEAST_GAITS = ['walk', 'trot', 'canter', 'gallop', 'fly', 'hover'];
export const BEAST_GAIT_OPT = {
  speed: null,
  bounce: 1,
  lift: 1,
  sway: 1,
  stretch: 1,
  head: 0,
  tail: 0,
  flap: 1,
  glide: 0,
  height: null,
};
export const BEAST_GEN = {
  idle: { breath: 1, sway: 1, look: 1, tail: 1 },
  takeoff: { height: null, flap: 1 },
  land: { height: null, flap: 1 },
  roar: { power: 1, sway: 1 },
  bite: { power: 1, low: 0 },
  ...MOVES,
};
const SIDES = [
    ['foot', 'l'],
    ['foot', 'r'],
    ['hand', 'l'],
    ['hand', 'r'],
  ],
  TOE = { foot: 'toe', hand: 'paw' };

export function makeBeastGait(kind, opt, dt, rest, H, info, short = 1) {
  // info: { hoof, tip: { 'toe.l': [..] } }
  if (kind === 'idle') return beastIdle(opt, dt, rest, H);
  if (kind === 'roar' || kind === 'bite') return beastAct(kind, opt, dt, rest, H, info);
  if (MOVES[kind]) return beastMove(kind, opt, dt, rest, H, info, beastIdle);
  if (!GAITS[kind]) return makeFlight(kind, opt, dt, rest, H, info);
  const necks = BGROUPS.necks.filter(n => rest[n]),
    tails = BGROUPS.tail.filter(n => rest[n]),
    horse = info.hoof,
    g = {
      ...GAITS[kind],
      ...(horse && GAITS[kind].hoof),
      ...(info.flat && kind === 'gallop' && { duty: 0.3, fr: 4, reach: 0.62, fold: 50 }),
      ...(kind === 'gallop' && rest.tail5 && { duty: 0.26, fr: 4.5, fold: 70 }),
    },
    o = { ...BEAST_GAIT_OPT, ...opt },
    hip = rest['leg.l'][1],
    fast = kind === 'gallop' || kind === 'canter';
  const legLen = Math.min(rest['leg.l'][1], rest['arm.l'][1] * 1.15),
    v =
      o.speed ??
      Math.min(
        Math.sqrt(g.fr * G * hip),
        (g.reach * (rest.tail5 && fast ? 0.84 : 1) * legLen) / (g.duty * dt),
      ) * short,
    stride = v * dt,
    duty = g.duty,
    k = clamp((v * duty * dt) / (g.reach * legLen), 0.8, 1.25),
    L = {};
  SIDES.forEach(([f, c], i) => {
    const A = rest[f + '.' + c],
      B = rest[TOE[f] + '.' + c],
      tip = info.tip[TOE[f] + '.' + c],
      hind = f === 'foot',
      s = c === 'l' ? 1 : -1,
      r0 = sub(A, B),
      e0 = sub(tip, B),
      narrow = {
        walk: [1.05, 0.68],
        trot: [1.12, 0.55],
        canter: [0.9, 0.5],
        gallop: rest.tail5 ? [1.45, 0.4] : info.flat ? [1.55, 0.45] : [1.12, 0.42],
      }[kind][hind ? 0 : 1]; // schnelle Gaenge: hinten aussen an den Vorderbeinen vorbei
    const x0 = B[0] * narrow;
    let zc =
        (g.fore
          ? g.fore[hind ? 0 : 1]
          : hind
            ? fast
              ? 0.05 + (kind === 'gallop' && !horse ? 0.1 * (o.stretch - 1) : 0)
              : horse
                ? 0.03
                : -0.012
            : horse
              ? 0.06
              : 0.085) * H;
    const td = (info.flat ? (hind ? 1 : 5) : hind ? 11 : 13) * k,
      off = (hind ? -(g.off?.[0] ?? (horse ? 36 : 50)) : -(g.off?.[1] ?? (horse ? 40 : 56))) * k,
      fold =
        -g.fold *
        clamp((A[1] - tip[1]) / (0.15 * H), 0.35, 1) *
        (hind ? (g.hindFold ?? (horse ? 0.675 : 0.75)) : 1.28),
      curl = hind ? -32 : -45;
    // Fremde Modelle stehen oft mit vorgestreckten Vorderbeinen und nach hinten gestellten Hinterbeinen. Der Schritt gehört
    // trotzdem unter die Schulter und unter die Hüfte, sonst ist das Bein auf einer Seite schon gestreckt und der Schritt wird kurz
    if (info.foreign) {
      const over = B[2] - rest[(hind ? 'leg.' : 'arm.') + c][2] + 0.06 * H;
      zc -= Math.sign(over) * Math.max(0, Math.abs(over) - 0.04 * H);
    }
    const pitch = q => (q < 0.4 ? td * (1 - sm(0, 0.4, q)) : off * clamp((q - 0.4) / 0.6, 0, 1) ** 1.6);
    const ball = u => [x0, B[1], B[2] + zc + v * dt * (duty / 2 - u)],
      sw = 1 - duty,
      e = 1e-3,
      Z = ball(0),
      E = ball(duty),
      vz = -v * dt * sw * (g.whip ?? 1),
      pr = ((off - pitch(1 - e / duty)) / e) * sw,
      lift =
        g.lift *
        H *
        o.lift *
        (info.lift ?? 1) *
        (hind ? (g.hindLift ?? 0.95) : 1) *
        lerp(0.6, 1, Math.min(1, k));
    L[f + c] = u => {
      u = (((u - g.ph[i]) % 1) + 1) % 1;
      if (u <= duty) {
        const p = pitch(u / duty);
        return { p: add(ball(u), qrot(qaxis([1, 0, 0], -p), r0)), pitch: p, toe: -p, yaw: QI, down: true };
      }
      const t = (u - duty) / sw,
        m = hind ? 0.42 : 0.46,
        p = t < m ? herm(off, fold, pr * m, 0, t / m) : herm(fold, td, 0, 0, (t - m) / (1 - m));
      // Zehe: aufgesetzt flach, in der Luft locker nach hinten eingerollt
      const toe =
          t < 0.45 ? lerp(-off, curl, sm(0, 0.45, t)) : t < 0.55 ? curl : lerp(curl, -td, sm(0.55, 1, t)),
        tilt = p + toe,
        b = [x0 * (1 + 0.1 * Math.sin(Math.PI * t)), 0, herm(E[2], Z[2], vz, vz, t)];
      const tipY = y => y + qrot(qaxis([1, 0, 0], -tilt), e0)[1] - e0[1],
        need = (0.62 * lift + 0.01 * H) * Math.sin(Math.PI * t) ** 0.8;
      b[1] = B[1] + lift * Math.sin(Math.PI * Math.pow(t, 0.85)) ** 1.6;
      b[1] += Math.max(0, need - (tipY(b[1]) - B[1]));
      const w = qrot(qaxis([1, 0, 0], -p), r0),
        y0 = qrot(qaxis([1, 0, 0], -off), r0)[1],
        y1 = qrot(qaxis([1, 0, 0], -td), r0)[1],
        low = B[1] + lerp(y0, y1, sm(0, 1, t)) + lift * 0.35 * Math.sin(Math.PI * t) - (b[1] + w[1]);
      b[1] += (low + Math.sqrt(low * low + (0.02 * H * Math.sin(Math.PI * t)) ** 2)) / 2; // Wurzelgelenk hebt mit, es sackt beim Einrollen nicht ab
      return { p: add(b, w), pitch: p, toe, yaw: QI, down: false };
    };
  });
  const cs = (u, p, n = 1) => Math.cos(2 * Math.PI * n * (u - p)),
    half = (rest.spine2[2] - rest.hips[2]) * 0.55,
    back = rest['arm.l'][2] - rest['leg.l'][2];
  const tf = (g.ph[2] + g.ph[3]) / 2 + duty / 2 - (kind === 'canter' ? 0.05 : 0),
    air = kind === 'trot' ? 0.018 : 0.02;
  return {
    speed: v,
    stride,
    duty,
    sink: g.sink,
    beast: true,
    drop: (fast ? 0.02 : 0.008) * H,
    pose(u) {
      let bob = 0,
        pitch = 0,
        arch = 0,
        list = 0,
        turn = 0,
        nod = 0,
        roll = 0;
      if (kind === 'walk') {
        bob = 0.013 * cs(u, 0.32 + 0.23 / 2, 2);
        pitch = 1.2 * cs(u, 0.18, 2);
        list = 3.6 * cs(u, 0.82);
        turn = 6.5 * cs(u, 0.98);
        roll = 3 * cs(u, 0.05);
        nod = 4.5 * cs(u, 0.02, 2);
      }
      if (kind === 'trot') {
        bob = -0.026 * cs(u, duty / 2, 2);
        pitch = 0.5 * cs(u, 0.1, 2);
        list = 1.6 * cs(u, 0.78);
        turn = 2.6 * cs(u, 0.98);
        nod = 1.5 * cs(u, duty / 2 + 0.06, 2);
      }
      if (kind === 'canter') {
        bob = 0.03 * cs(u, 0.97);
        pitch = 5 * cs(u, tf);
        arch = 7 * cs(u, 0.97) - 1;
        nod = 5 * cs(u, tf + 0.04);
        list = 1.5;
      }
      if (kind === 'gallop') {
        bob = horse ? 0.035 * cs(u, 0.9) : 0.02 * cs(u, 0.91) + air * cs(u, 0.91, 2);
        pitch = (horse ? 5 : 6) * cs(u, tf);
        arch = (horse ? 9 : rest.tail5 ? 26 : 34) * o.stretch * cs(u, 0.95) - (horse ? 0 : 2);
        nod = (horse ? 7 : 5) * cs(u, tf + 0.05);
      }
      pitch *= k * o.bounce;
      arch *= k;
      bob *= o.bounce;
      list *= o.sway;
      turn *= o.sway * k;
      roll *= o.sway;
      const hf = pitch - arch * 0.5,
        A = { hips: [hf, list, turn] };
      for (const n of BGROUPS.torso) A[n] = [arch / 3, (-list + roll * 0.4) / 3, (-turn * 2) / 3];
      const chest = hf + arch;
      const NW =
        necks.length > 2
          ? [...necks.map((n, i) => [n, 0.65 / necks.length, i]), ['head', 0.35, necks.length]]
          : [
              ['neck', 0.45],
              ['neck1', 0.2],
              ['head', 0.35],
            ];
      for (const [n, w, i] of NW)
        A[n] = [
          -chest * w * 0.85 +
            (i === undefined
              ? nod * (n === 'head' ? -0.35 : 0.6)
              : n === 'head'
                ? (-0.9 * nod * cs(u, 0.02 - 0.16, 2)) / 1.3
                : nod * 0.45 * (i < 2 ? 1 : -0.4)) +
            (kind === 'gallop'
              ? horse || rest.tail5
                ? n === 'head'
                  ? -11
                  : 9
                : n === 'head'
                  ? -20
                  : 18
              : kind === 'canter'
                ? n === 'head'
                  ? -4
                  : 4
                : 0) *
              1 +
            (n === 'head' ? -o.head * 0.3 : -o.head * 0.35),
          0,
          turn * w + (i === undefined ? 0 : 2.5 * cs(u, 0.98 - 0.1 * i) * o.sway * (n === 'head' ? -1.4 : 1)),
        ];
      tails.forEach((n, i) => {
        const lag = 0.06 * i;
        A[n] = [
          (kind === 'gallop' && !i && tails.length < 5 && !horse ? hf * 0.9 : 0) +
            (fast ? (tails.length > 4 || horse ? -26 : -34) : kind === 'trot' ? -12 : -3) * (i ? 0.35 : 1) -
            o.tail / 4 +
            (fast ? (tails.length > 4 || horse ? 7 : 3) : 3) * cs(u, 0.2 + lag, fast ? 1 : 2) * k,
          0,
          (fast ? 3 : 6) * cs(u, 0.1 + lag) * o.sway,
        ];
        if (tails.length > 4)
          A[n] = [A[n][0] * (i ? 0.4 : 0.5), 0, (fast ? 2.5 : 5.5) * cs(u, 0.1 + 0.075 * i) * o.sway];
      });
      const feet = { l: L.footl(u), r: L.footr(u) },
        hands = { l: L.handl(u), r: L.handr(u) };
      // Schulterblatt: schwingt mit dem Bein und gleitet am Brustkorb, nach unten beim Ausgreifen, nach oben unter Last
      const shift = {};
      for (const c of 'lr') {
        const h = hands[c],
          z = clamp((h.p[2] - rest['hand.' + c][2]) / (0.36 * H), -1.2, 1.2);
        A['clav.' + c] = [z * (fast ? 21 : 19), 0, 0];
        shift['clav.' + c] = [0, (0.012 - 0.042 * z * z) * H, 0];
      }
      return {
        angles: A,
        fold: 1 - ((fast ? 0.06 : 0.02) * (1 + cs(u, 0.3, kind === 'gallop' ? 1 : 2))) / 2,
        hipX: 0.01 * H * (kind === 'walk' ? cs(u, 0.82 + 0.5) : 0) * o.sway,
        hipY: bob * H + half * Math.sin(hf * D) + half * Math.sin(arch * 0.33 * D),
        hipZ: 0,
        feet,
        hands,
        shift,
      };
    },
  };
}
// ---- Fliegen: Koerper hebt sich im Abschlag und sinkt im Aufschlag, Beine angelegt, Hals gestreckt, Kopf bleibt ruhig
const mixA = (a, b, w) => {
  const o = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    o[k] = [0, 1, 2].map(i => lerp(a[k]?.[i] ?? 0, b[k]?.[i] ?? 0, w));
  return o;
};
function airPose(u, rest, o, hover) {
  const cs = (p, n = 1) => Math.cos(2 * Math.PI * n * (u - p)),
    k = (1 - o.glide) * o.flap,
    A = {},
    necks = BGROUPS.necks.filter(n => rest[n]),
    tails = BGROUPS.tail.filter(n => rest[n]),
    long = necks.length > 2,
    P = hover ? -38 : 0,
    p = P + (hover ? 4 : 2.6) * cs(0.3) * k;
  A.hips = [p, 0, 0];
  for (const n of BGROUPS.torso) A[n] = [(hover ? 3 : 0) - 1.4 * cs(0.42) * k, 0, 0];
  const W = flap(u, {
    amp: (hover ? 46 : 40) * o.flap,
    mean: hover ? 6 : 10,
    sweep: hover ? 24 : 9,
    glide: o.glide,
  });
  for (const [n, a] of Object.entries(W)) for (const c of 'lr') A[n + '.' + c] = [...a];
  if (hover) for (const c of 'lr') A['wing.' + c][0] += 12;
  const chest = p + 3 * A.spine[0],
    S = long ? (hover ? [16, 14, 8, 2] : [19, 13, 6, -5]) : hover ? [14, 8] : [16, 6];
  let sum = chest;
  necks.forEach((n, i) => {
    A[n] = [S[i] - 1.1 * cs(0.42 + 0.05 * i) * k, 0, 0];
    sum += A[n][0];
  });
  A.head = [clamp(-sum * 0.92 + (hover ? 8 : 4) + o.head * -1, -47, 47), 0, 0];
  tails.forEach((n, i) => {
    A[n] = long
      ? [
          (i ? (hover ? 1.5 : -2.6) : hover ? 12 : -9) + 3.4 * cs(0.45 + 0.07 * i) * k,
          0,
          1.5 * Math.sin(2 * Math.PI * (u - 0.1 * i)) * o.sway * o.glide,
        ]
      : [(i ? 0 : hover ? 10 : -30) + 2 * cs(0.45 + 0.07 * i) * k, 0, 0];
  });
  for (const c of 'lr') {
    const q = c === 'l' ? 0.03 : 0; // Beine haengen an der Huefte und schwingen spaet nach
    Object.assign(
      A,
      hover
        ? {
            ['arm.' + c]: [6 + 5 * cs(0.55 + q) * k, 4, 0],
            ['elbow.' + c]: [48 + 6 * cs(0.62 + q) * k, 0, 0],
            ['hand.' + c]: [-62 + 5 * cs(0.7 + q) * k, 0, 0],
            ['paw.' + c]: [-22, 0, 0],
            ['leg.' + c]: [20 + 5 * cs(0.55 + q) * k, 4, 0],
            ['knee.' + c]: [30 + 6 * cs(0.62 + q) * k, 0, 0],
            ['foot.' + c]: [-6 - 5 * cs(0.7 + q) * k, 0, 0],
            ['toe.' + c]: [-42, 0, 0],
          }
        : {
            ['arm.' + c]: [-34 + 3 * cs(0.55 + q) * k, 0, 0],
            ['elbow.' + c]: [78 + 4 * cs(0.62 + q) * k, 0, 0],
            ['hand.' + c]: [-108 + 4 * cs(0.7 + q) * k, 0, 0],
            ['paw.' + c]: [-30, 0, 0],
            ['leg.' + c]: [-56 + 3 * cs(0.55 + q) * k, 0, 0],
            ['knee.' + c]: [14 + 4 * cs(0.62 + q) * k, 0, 0],
            ['foot.' + c]: [-34 - 4 * cs(0.7 + q) * k, 0, 0],
            ['toe.' + c]: [-52, 0, 0],
          },
    );
  }
  return {
    angles: A,
    bob: (hover ? 0.075 : 0.055) * -Math.cos(2 * Math.PI * (u - 0.1)) * k,
    surge: 0.02 * Math.sin(2 * Math.PI * (u - 0.1)) * k,
  };
}
function makeFlight(kind, opt, T, rest, H, info) {
  if (!rest['wing.l']) throw new Error(`${kind} needs wings: beast dragon, or add wings 1`);
  const o = { ...BEAST_GAIT_OPT, ...opt },
    hover = kind === 'hover',
    P0 = 0.62 * Math.sqrt(H),
    high = o.height ?? (hover ? 1.9 : 1.1) * H,
    base = { beast: true, air: true, drop: 0 };
  if (kind === 'fly' || hover) {
    const n = Math.max(1, Math.round(T / P0)),
      v = hover ? 0 : (o.speed ?? 3.6 * Math.sqrt(G * H) * 0.55);
    return {
      ...base,
      speed: v,
      stride: v * T,
      flight: true,
      info:
        o.glide >= 1
          ? `gliding at ${v.toFixed(1)}m/s`
          : `${n} wing beat${n > 1 ? 's' : ''}, ${hover ? 'on the spot' : `${o.travel ? 'travels' : 'in place, would travel'} ${(v * T).toFixed(1)}m per loop`}`,
      pose: u => {
        const a = airPose((u * n) % 1, rest, o, hover),
          s = o.glide ? Math.sin(2 * Math.PI * u) * o.glide * o.sway : 0;
        a.angles.hips[1] += 5 * s;
        return {
          angles: a.angles,
          fold: null,
          air: 1,
          hipX: -0.05 * s * H,
          hipY: high + a.bob * H,
          hipZ: a.surge * H,
        };
      },
    };
  }
  if (T < 1.2 * Math.sqrt(H))
    throw new Error(`${kind} needs at least ${(1.2 * Math.sqrt(H)).toFixed(1)}s for this size`);
  const foot = n => ({ p: rest[n], pitch: 0, toe: 0, yaw: QI, down: true }),
    stand = (h = 0, tip = -28) => {
      const f = n => {
        const q = foot(n),
          b = Math.min(1, h / (0.18 * H));
        return { ...q, p: add(q.p, [0, h * 1.02, 0]), pitch: tip * b, toe: 10 * b };
      };
      return { feet: { l: f('foot.l'), r: f('foot.r') }, hands: { l: f('hand.l'), r: f('hand.r') } };
    },
    idle0 = beastIdle({ look: 0, sway: 0, breath: 0 }, 3, rest, H).pose(0),
    foldA = f => {
      const g = {};
      for (const [k, a] of Object.entries(foldAngles(f))) for (const c of 'lr') g[k + '.' + c] = a;
      return g;
    };
  const clear = (A, k) => {
    if (k > 0)
      for (const c of 'lr') {
        const w = A['wing.' + c];
        A['wing.' + c] = [w[0], w[1] > 0 ? w[1] : w[1] * (1 - 0.75 * k), w[2]];
        for (const n of ['wing1.', 'fin1b.', 'fin2b.', 'fin3b.'])
          A[n + c] = [A[n + c][0], A[n + c][1] > 0 ? A[n + c][1] : A[n + c][1] * (1 - 0.8 * k), A[n + c][2]];
      }
  }; // in Bodennaehe schlagen die Fluegel nicht so tief
  const ground = (low, lean) => {
      const A = { ...idle0.angles, ...foldA(1) };
      A.hips = [lean, 0, 0];
      const N = BGROUPS.necks.filter(n => rest[n]);
      N.forEach(n => {
        A[n] = [(-lean * 0.5) / N.length + low * 10, 0, 0];
      });
      A.head = [-lean * 0.5 - low * 10 * N.length, 0, 0];
      return A;
    },
    L = rest['leg.l'][1] - rest['toe.l'][1];
  if (kind === 'takeoff') {
    // ducken und Fluegel heben, Absprung mit erstem Abschlag, steigen
    const t1 = clamp(0.34 * T, 0.35 * Math.sqrt(H), 0.8 * Math.sqrt(H)),
      n = Math.max(1, Math.round((T - t1) / (P0 * 0.9))),
      hop = 0.16 * Math.sqrt(H),
      P = (T - t1 - hop) / n,
      low = (info.hoof ? -0.03 : -0.13) * H,
      y = t =>
        t < t1
          ? low * sm(0, t1 * 0.85, t)
          : (x => lerp(low, high + airPose(0, rest, o).bob * H, 1 - (1 - x ** 1.12) ** 1.7))(
              (t - t1) / (T - t1),
            );
    let tl = t1;
    while (tl < T && y(tl) < 0.05 * H) tl += 0.004;
    return {
      ...base,
      speed: 0,
      stride: 0,
      info: `leaves the ground at ${tl.toFixed(2)}s, ends like gait fly at height ${high.toFixed(1)}m`,
      liftoff: tl,
      glide: u => 0.9 * sm(tl, T + 0.35 * (T - tl), u * T) ** 0.8,
      pose: u => {
        const t = u * T,
          c = sm(0, t1 * 0.85, t),
          W = sm(t1 * 0.2, t1, t),
          air = sm(tl, tl + 0.32 * Math.sqrt(H), t),
          a = airPose(t < t1 + hop ? 0 : ((t - t1 - hop) / P) % 1, rest, o),
          climb = sm(t1 * 0.9, t1 + 0.5 * P, t) * (1 - sm(T - 0.7 * P, T, t)),
          g = ground(c * (1 - sm(t1, tl, t)), (info.hoof ? 3 : 9) * c - 16 * climb),
          A = mixA(g, a.angles, air),
          wingA = mixA(foldA(1), a.angles, W);
        A.hips = [lerp(g.hips[0], a.angles.hips[0], sm(tl, T, t)), 0, 0];
        for (const k of WINGS) for (const s of 'lr') A[k + '.' + s] = wingA[k + '.' + s];
        clear(A, W * clamp(1.3 - y(t) / (0.7 * H), 0, 1));
        BGROUPS.tail.forEach(n => {
          if (rest[n]) A[n] = [A[n][0] - 5 * climb, A[n][1], A[n][2]];
        });
        return {
          angles: A,
          fold: null,
          air,
          hipX: 0,
          hipY: y(t) + a.bob * H * sm(tl, tl + P, t) * (1 - sm(T - P * 0.5, T, t)),
          hipZ: (0.03 * c * (1 - air) + a.surge * air) * H,
          ...stand(Math.max(0, y(t) - y(tl))),
        };
      },
    };
  }
  // Landen: anflaren, bremsen, aufsetzen, einfedern, Fluegel falten
  const td = 0.6 * T,
    n = Math.max(1, Math.round(td / (P0 * 0.85))),
    P = td / n,
    y0 = high + airPose(0, rest, o).bob * H,
    dip = -0.13 * H,
    sink = x => x * x * Math.exp(2 * (1 - x)), // setzt weich auf und federt erst dann ein
    y = t =>
      t < td
        ? lerp(
            y0,
            0.02 * H,
            (q => 0.45 * (1 - (1 - q) ** 1.5) + 0.55 * q)(0.35 * sm(0, 1, t / td) + (0.65 * t) / td),
          )
        : dip * sink((t - td) / (0.3 * (T - td))) * (1 - sm(td + 0.6 * (T - td), T, t)) +
          0.02 * H * (1 - sm(td, td + 0.2 * (T - td), t));
  // erst die Hinterbeine, dann die Vorderbeine
  const late = (f, a) => {
    for (const c of 'lr') f.hands[c].air = a;
    return f;
  };
  const L1 = {
    ...base,
    speed: 0,
    stride: 0,
    info: `touches down at ${td.toFixed(2)}s, ends like idle`,
    touchdown: td,
    glide: u => 1 - sm(-0.25 * td, 0.98 * td, u * T) ** 1.2, // so viel vom Reisetempo ist noch da
    pose: u => {
      const t = u * T,
        flare = sm(0, 0.45 * td, t) * (1 - sm(td * 0.9, td + 0.22 * (T - td), t)),
        f = airPose((t / P) % 1, rest, o),
        h = airPose((t / P) % 1, rest, o, true),
        a = mixA(f.angles, h.angles, sm(0, 0.5 * td, t) * (1 - 0.62 * sm(0.5 * td, td, t))),
        air = 1 - sm(td - 0.42 * Math.sqrt(H), td - 0.1 * Math.sqrt(H), t),
        W = 1 - sm(td, td + 0.8 * (T - td), t),
        c = sm(td, td + 0.25 * (T - td), t) * (1 - sm(td + 0.3 * (T - td), T, t)),
        g = ground(c, 5 * c),
        A = mixA(g, a, air),
        wingA = mixA(foldA(1), a, W);
      BGROUPS.tail.forEach((n, i) => {
        if (a[n])
          A[n] = [A[n][0] - (i < 5 ? 13 : 4) * sm(0, 0.4 * td, t) * (1 - sm(td, T, t)), A[n][1], A[n][2]];
      });
      A.hips = [lerp(g.hips[0], a.hips[0], Math.max(0, 1 - sm(td * 0.8, td + 0.15 * (T - td), t))), 0, 0];
      for (const k of WINGS) for (const s of 'lr') A[k + '.' + s] = wingA[k + '.' + s];
      clear(A, W * clamp(1.3 - y(t) / (0.7 * H), 0, 1));
      return {
        angles: A,
        fold: null,
        air,
        hipX: 0,
        hipY: y(t) + f.bob * H * sm(0, P, t) * (1 - sm(td - P, td, t)),
        hipZ: 0,
        ...late(
          stand(Math.max(0, 1.25 * (y(t) - 0.02 * H)), 0),
          1 - sm(td - 0.04 * T, td + 0.12 * (T - td), t),
        ),
      };
    },
  };
  return { ...L1, fit: () => L1.pose(1) }; // die Hoehe richtet sich nach dem Stand am Ende
}
// ---- Bruellen und Zubeissen: ausholen, vorstossen, halten, zurueck in die Ruhehaltung
function beastAct(kind, opt, T, rest, H, info) {
  const o = { ...BEAST_GEN[kind], ...opt },
    s = Math.sqrt(H),
    min = (kind === 'roar' ? 1.2 : 0.55) * s;
  if (T < min) throw new Error(`${kind} needs at least ${min.toFixed(1)}s for this size`);
  const N = BGROUPS.necks.filter(n => rest[n]),
    base = beastIdle({ look: 0, sway: 0, breath: 0, tail: 0 }, 3, rest, H).pose(0),
    p = o.power,
    sq = N.length > 2 ? 1 : 0.6,
    t1 = clamp(0.3 * T, 0.22 * s, 0.75 * s),
    t2 = t1 + clamp(0.1 * T, 0.09 * s, 0.2 * s),
    t4 = kind === 'roar' ? T - clamp(0.24 * T, 0.3 * s, 0.8 * s) : t2 + clamp(0.12 * T, 0.05 * s, 0.16 * s);
  return {
    speed: 0,
    beast: true,
    balance: true,
    act: true,
    drop: base.drop ?? 0.006 * H,
    info:
      kind === 'roar'
        ? `mouth wide open ${t2.toFixed(2)}-${t4.toFixed(2)}s`
        : `jaws snap shut at ${t2.toFixed(2)}s`,
    pose: u => {
      const t = u * T,
        wind = t < t1 ? sm(0, t1, t) : 1 - sm(t1, t2, t),
        out = t < t2 ? sm(t1, t2, t) : 1 - sm(t4, T, t),
        lag = d => {
          const x = t - d * s;
          return x < t2 ? sm(t1, t2, x) : 1 - sm(t4, T, x);
        },
        A = Object.fromEntries(Object.entries(base.angles).map(([k, a]) => [k, [...a]])),
        n = N.length,
        add3 = (k, a) => {
          A[k] = (A[k] ?? [0, 0, 0]).map((v, i) => v + a[i] * p);
        };
      if (kind === 'roar') {
        const q = out * sm(t2 * 0.9, t2 + 0.1, t),
          shake = q * (0.9 * Math.sin((t * 43) / s) + 0.6 * Math.sin((t * 71) / s + 1)),
          swing = q * o.sway * Math.sin((2 * Math.PI * (t - t2)) / Math.max(1.1 * s, t4 - t2));
        add3('hips', [-4 * sq * sq * wind + 3 * out, 0, 0]);
        add3('spine1', [-3 * sq * sq * wind + 1.5 * out, 0, 0]);
        add3('spine2', [-4 * sq * sq * wind + 3 * lag(0.03), 0, 1.5 * swing]);
        N.forEach((k, i) => {
          const low = i < n / 2;
          add3(k, [
            ((low ? -24 : 10) * wind + (low ? 30 : -14) * lag(0.03 * i)) / Math.sqrt(n / 2) + shake * 0.5,
            0,
            (13 / n) * swing,
          ]);
        });
        add3('head', [16 * wind - 20 * lag(0.05) + shake, 5 * swing, 7 * swing]);
        add3('jaw', [6 * wind + (n > 2 ? 42 : info.hoof ? 16 : 34) * lag(0.04) + 1.6 * shake, 0, 0]);
        BGROUPS.tail.forEach((k, i) => {
          if (rest[k])
            add3(k, [-(n > 2 ? 3.5 : i ? 4 : 16) * lag(0.06 + 0.03 * i), 0, 5 * swing * Math.cos(i * 0.7)]);
        });
        return {
          ...base,
          angles: A,
          fold: base.fold - p * (0.18 * wind + 0.55 * lag(0.06)) + 0.015 * shake,
          hipZ: (-0.05 * wind + 0.05 * out) * sq * H * p,
          hipY: base.hipY - (0.03 * wind + 0.035 * out) * H * p,
        };
      }
      const snap =
          t < t2 ? sm(t1 * 0.35, t1, t) * (1 - sm(t2 - 0.07, t2 + 0.07, t)) : 1 - sm(t2 - 0.07, t2 + 0.07, t),
        L = o.low,
        shake =
          t > t2 ? Math.sin(((t - t2) * 26) / s) * Math.exp((-(t - t2) * 5) / s) * sm(t2, t2 + 0.04, t) : 0;
      add3('hips', [-3 * wind + (4 + 4 * L) * out, 0, 0]);
      add3('spine2', [-4 * wind + 4 * out, 0, 0]);
      N.forEach((k, i) => {
        const low = i < n / 2;
        add3(k, [
          ((low ? -26 : 14) * wind + (low ? 30 + 26 * L : -12 + 14 * L) * lag(0.015 * i)) / Math.sqrt(n / 2),
          0,
          (5 * shake) / n,
        ]);
      });
      add3('head', [10 * wind - (18 - 10 * L) * out, 0, 8 * shake]);
      add3('jaw', [(info.hoof ? 16 : 38) * snap, 0, 0]);
      BGROUPS.tail.forEach((k, i) => {
        if (rest[k]) add3(k, [4 * lag(0.05 + 0.02 * i) * (n > 2 ? -0.7 : -1), 0, 0]);
      });
      return {
        ...base,
        angles: A,
        fold: base.fold - 0.12 * p * lag(0.04),
        hipZ: (-0.05 * wind + 0.075 * out) * sq * H * p,
        hipY: base.hipY - (0.03 * wind + (0.03 + 0.05 * L) * out) * H * p,
      };
    },
  };
}
function beastIdle(opt, dt, rest, H) {
  const shrug = u => sm(0.62, 0.7, u) * (1 - sm(0.74, 0.88, u));
  const o = { ...BEAST_GEN.idle, ...opt },
    n = Math.max(1, Math.round(dt / 3)),
    S =
      (k, p = 0) =>
      u =>
        Math.sin(2 * Math.PI * (k * u - p)),
    br = S(n),
    sw = S(1),
    look = u =>
      sm(0.12, 0.24, u) * (1 - sm(0.46, 0.58, u)) - 0.7 * sm(0.62, 0.72, u) * (1 - sm(0.88, 0.97, u)),
    foot = n => ({ p: rest[n], pitch: 0, toe: 0, yaw: QI, down: true });
  return {
    speed: 0,
    beast: true,
    balance: true,
    info: `${n} breath${n > 1 ? 's' : ''}`,
    drop: 0.006 * H,
    pose: u => {
      const b = br(u) * o.breath,
        w = sw(u) * o.sway,
        l = look(u) * o.look,
        A = {
          hips: [0, 1.2 * w, 0.8 * w],
          spine: [0, -0.4 * w, 0],
          spine1: [-0.5 * b, -0.4 * w, 0],
          spine2: [0.3 * b, -0.4 * w, -0.6 * w],
          neck: [1 - 1 * b - 3 * Math.abs(l), 0, 12 * l],
          neck1: [-0.5 * b, 0, 9 * l],
          head: [2 * Math.abs(l), 4 * l, 15 * l],
        };
      for (const n of ['neck2', 'neck3']) if (rest[n]) A[n] = [-0.8 * b, 0, 7 * look(u - 0.02) * o.look];
      const long = !!rest.tail5;
      if (long)
        BGROUPS.tail.forEach((n, i) => {
          A[n] = [
            0.8 * Math.sin(2 * Math.PI * (u - 0.06 * i)) * o.tail,
            0,
            5.5 * Math.sin(2 * Math.PI * (u - 0.08 * i)) * o.tail,
          ];
        });
      else
        BGROUPS.tail.forEach((n, i) => {
          A[n] = [
            1.5 * Math.sin(2 * Math.PI * (u * 2 - 0.1 * i)) * o.tail,
            0,
            (7 + 2 * i) * Math.sin(2 * Math.PI * (2 * u - 0.09 * i)) * o.tail,
          ];
        });
      return {
        angles: A,
        fold: 0.985 - 0.015 * br(u - 0.04) - 0.22 * shrug(u) * o.look,
        hipX: 0.012 * H * w,
        hipY: 0.002 * H * b,
        hipZ: 0,
        feet: { l: foot('foot.l'), r: foot('foot.r') },
        hands: { l: foot('hand.l'), r: foot('hand.r') },
      };
    },
  };
}
