import { makeLeap } from './leap.js';
import { fingerName } from './hand.js';
import { armSwing, trunk, breathAt } from './upperbody.js';
// Humanoides Skelett (eigene Proportionen), Knochennamen fuer Mixamo/Unreal/VRM, regelbasierter Gang.
// Gehen und Rennen vorwaerts folgen gemessenen Mittelwerten (gait_data.js), alles andere nur Geometrie und Zeitregeln.
import { ACTS, makeAct, applyStance } from './acts.js';
import { onLine } from './balance.js';
import { GAIT, QS, TS, SIDE } from './gait_data.js';
import { STYLE } from './style_data.js';
import {
  lerp,
  add,
  sub,
  mul,
  qaxis,
  qrot,
  qmul,
  qinv,
  qfromto,
  QI,
  clamp,
  norm,
  D,
  cross,
  dot,
} from './math.js';

const M = 'mixamorig:';
const side = (l, r) => ({ l, r });
//        Name    Elternteil  Position (m bei 1.75 m)  Mixamo         Unreal        VRM   Vorzeichen(flex,abd,twist)  Grenzen
const T = [
  ['hips', null, [0, 0.96, 0], 'Hips', 'pelvis', 'hips', [1, 1, 1], null],
  [
    'spine',
    'hips',
    [0, 1.06, -0.005],
    'Spine',
    'spine_01',
    'spine',
    [1, 1, 1],
    [
      [-20, 35],
      [-20, 20],
      [-20, 20],
    ],
  ],
  [
    'spine1',
    'spine',
    [0, 1.17, -0.012],
    'Spine1',
    'spine_02',
    'chest',
    [1, 1, 1],
    [
      [-15, 30],
      [-20, 20],
      [-20, 20],
    ],
  ],
  [
    'spine2',
    'spine1',
    [0, 1.29, -0.012],
    'Spine2',
    'spine_03',
    'upperChest',
    [1, 1, 1],
    [
      [-15, 30],
      [-20, 20],
      [-25, 25],
    ],
  ],
  [
    'neck',
    'spine2',
    [0, 1.45, -0.012],
    'Neck',
    'neck_01',
    'neck',
    [1, 1, 1],
    [
      [-35, 40],
      [-30, 30],
      [-45, 45],
    ],
  ],
  [
    'head',
    'neck',
    [0, 1.54, 0.005],
    'Head',
    'head',
    'head',
    [1, 1, 1],
    [
      [-35, 30],
      [-25, 25],
      [-45, 45],
    ],
  ],
  [
    'clav.',
    'spine2',
    [0.055, 1.41, -0.005],
    'Shoulder',
    'clavicle',
    'Shoulder',
    [-1, 1, -1],
    [
      [-20, 25],
      [-10, 35],
      [-20, 20],
    ],
  ],
  [
    'arm.',
    'clav.',
    [0.175, 1.41, -0.012],
    'Arm',
    'upperarm',
    'UpperArm',
    [-1, 1, -1],
    [
      [-60, 180],
      [-20, 180],
      [-90, 90],
    ],
  ],
  [
    'elbow.',
    'arm.',
    [0.455, 1.41, -0.012],
    'ForeArm',
    'lowerarm',
    'LowerArm',
    [-1, 1, -1],
    [
      [0, 150],
      [-3, 3],
      [-90, 90],
    ],
  ],
  [
    'hand.',
    'elbow.',
    [0.7, 1.41, -0.012],
    'Hand',
    'hand',
    'Hand',
    [-1, 1, -1],
    [
      [-40, 30],
      [-80, 70],
      [-10, 10],
    ],
  ], // Handgelenk: seitlich zur Speiche 30, zur Elle 40, beugen 80, strecken 70
  [
    'leg.',
    'hips',
    [0.092, 0.915, 0],
    'UpLeg',
    'thigh',
    'UpperLeg',
    [-1, 1, -1],
    [
      [-35, 125],
      [-30, 60],
      [-55, 55],
    ],
  ],
  [
    'knee.',
    'leg.',
    [0.095, 0.5, 0.006],
    'Leg',
    'calf',
    'LowerLeg',
    [1, 1, -1],
    [
      [0, 150],
      [-3, 3],
      [-30, 30],
    ],
  ],
  [
    'foot.',
    'knee.',
    [0.095, 0.088, -0.015],
    'Foot',
    'foot',
    'Foot',
    [-1, 1, -1],
    [
      [-60, 40],
      [-30, 30],
      [-30, 30],
    ],
  ],
  [
    'toe.',
    'foot.',
    [0.1, 0.028, 0.115],
    'ToeBase',
    'ball',
    'Toes',
    [-1, 1, -1],
    [
      [-35, 65],
      [-5, 5],
      [-5, 5],
    ],
  ],
];
export const JOINTS = T.flatMap(r =>
  r[0].endsWith('.')
    ? ['l', 'r'].map(s => {
        const k = s === 'l' ? 1 : -1,
          L = s === 'l' ? 'Left' : 'Right';
        return {
          name: r[0] + s,
          parent: r[1].endsWith('.') ? r[1] + s : r[1],
          pos: [r[2][0] * k, r[2][1], r[2][2]],
          mixamo: M + L + r[3],
          unreal: r[4] + '_' + s,
          vrm: (s === 'l' ? 'left' : 'right') + r[5],
          sign: [r[6][0], r[6][1] * k, r[6][2] * k],
          lim: r[7],
        };
      })
    : [
        {
          name: r[0],
          parent: r[1],
          pos: r[2],
          mixamo: M + r[3],
          unreal: r[4],
          vrm: r[5],
          sign: r[6],
          lim: r[7],
        },
      ],
);
export const NAMINGS = ['mixamo', 'unreal', 'vrm'];
export const GROUPS = { torso: ['spine', 'spine1', 'spine2'] };

// Namensabgleich fuer fremde Skelette
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const fingerKeys = (f, i, c) => {
  const S = c === 'l' ? 'left' : 'right',
    v = (f === 'thumb' ? ['metacarpal', 'proximal', 'distal'] : ['proximal', 'intermediate', 'distal'])[
      i - 1
    ];
  return [`${S}hand${f}${i}`, `${f}0${i}${c}`, `${S}${f === 'pinky' ? 'little' : f}${v}`];
};
const key = s =>
  s
    .toLowerCase()
    .replace(/^.*[:|]/, '')
    .replace(/^mixamorig\d*/, '')
    .replace(/[^a-z0-9]/g, '');
export function matchBones(names) {
  const map = {};
  for (const n of NAMINGS) {
    const m = {};
    for (const j of JOINTS) {
      const i = names.findIndex(x => key(x) === key(j[n]));
      if (i >= 0) m[j.name] = i;
    }
    if (Object.keys(m).length > Object.keys(map).length) Object.assign(map, m);
  }
  // Die eigenen Namen, wie `animscribe guide rig` sie vergibt
  const own = {};
  for (const j of JOINTS) {
    const i = names.findIndex(x => x === j.name || (j.name === 'spine2' && x === 'chest'));
    if (i >= 0) own[j.name] = i;
  }
  if (Object.keys(own).length > Object.keys(map).length) {
    for (const k of Object.keys(map)) delete map[k];
    Object.assign(map, own);
  }
  for (const f of FINGERS)
    for (const c of 'lr')
      for (let i = 1; i <= 3; i++) {
        const K = fingerKeys(f, i, c),
          at = names.findIndex(x => K.includes(key(x)));
        if (at >= 0 && map['hand.' + c] !== undefined) map[f + i + '.' + c] = at;
      }
  return map;
}

// joints: {name:{pos}} im Raum, Ruhepose beliebig (T- oder A-Pose). Ergebnis: Knoten mit Ausrichtung auf haengende Arme.
export function humanoidNodes(J, s, naming = 'mixamo', external = false) {
  const out = [],
    by = {};
  for (const j of JOINTS) {
    if (!J[j.name]) continue;
    let p = j.parent;
    while (p && !J[p]) p = JOINTS.find(q => q.name === p).parent;
    const n = {
      name: j.name,
      out: j[naming],
      parentName: p,
      rest: J[j.name],
      R: QI,
      M: QI,
      joint: 'fig',
      sign: j.sign,
      lim: j.lim,
      fig: true,
    };
    out.push(n);
    by[n.name] = n;
  }
  for (const c of 'lr') {
    const dir = (a, b) => norm(sub(by[b].rest, by[a].rest));
    by['arm.' + c].M = qfromto(dir('arm.' + c, 'elbow.' + c), [0, -1, 0]);
    const f = qmul(
      qfromto(qrot(by['arm.' + c].M, dir('elbow.' + c, 'hand.' + c)), [0, -1, 0]),
      by['arm.' + c].M,
    );
    by['elbow.' + c].M = f;
    by['hand.' + c].M = f;
    if (external) {
      // X- und O-Beine fremder Figuren: 0 Grad heisst auch hier gestreckt nach unten
      const t = qfromto(dir('leg.' + c, 'knee.' + c), [0, -1, 0]);
      by['leg.' + c].M = t;
      by['knee.' + c].M = qmul(qfromto(qrot(t, dir('knee.' + c, 'foot.' + c)), [0, -1, 0]), t);
      by['leg.' + c].X0 = qinv(t);
      by['knee.' + c].X0 = qinv(by['knee.' + c].M);
      by['foot.' + c].X0 = QI; // Grundstellung, solange nichts das Bein bewegt
    }
  }
  // Finger fremder Figuren: Beugeachse aus Fingerrichtung und Handflaeche, Grundbeugung wird herausgerechnet
  for (const c of 'lr') {
    const h = J['hand.' + c],
      m = J['middle1.' + c],
      a = J['index1.' + c],
      z = J['pinky1.' + c] ?? J['ring1.' + c];
    if (!m || !a || !z) continue;
    const d = norm(sub(m, h)),
      k = norm(sub(z, a)),
      pn = mul(norm(cross(d, k)), c === 'l' ? -1 : 1);
    for (const f of FINGERS) {
      let axis,
        prev = d;
      for (let i = 1; i <= 3; i++) {
        const id = f + i + '.' + c,
          p = J[id];
        if (!p) break;
        const q = J[f + (i + 1) + '.' + c],
          dir = q ? norm(sub(q, p)) : prev;
        if (i === 1) axis = norm(cross(dir, f === 'thumb' ? norm(add(pn, mul(k, 0.7))) : pn));
        const at0 = f === 'thumb' ? 0 : Math.atan2(dot(cross(prev, dir), axis), dot(prev, dir)) / D,
          [lo, hi] =
            f === 'thumb'
              ? [0, [18, 30, 40][i - 1]]
              : [
                  [0, 78],
                  [5, 95],
                  [3, 55],
                ][i - 1],
          n = {
            name: id,
            out: external ? id : fingerName(naming, id),
            parentName: i === 1 ? 'hand.' + c : f + (i - 1) + '.' + c,
            rest: p,
            R: QI,
            M: by['hand.' + c].M,
            joint: 'fig',
            sign: [1, 1, 1],
            lim: null,
            fig: true,
            finger: {
              c,
              axis: qrot(by['hand.' + c].M, axis),
              lo: lo - at0,
              hi: hi - at0,
              // Fächer: positiv spreizt weg vom Mittelfinger
              ...(i === 1 &&
                f !== 'thumb' && {
                  fan: qrot(
                    by['hand.' + c].M,
                    mul(pn, dot(cross(pn, d), k) > 0 === (f !== 'index') ? 1 : -1),
                  ),
                }),
              // Der Daumen dreht sich um die Längsachse der Hand unter die Handfläche
              ...(id.startsWith('thumb1') && {
                roll: qrot(by['hand.' + c].M, mul(d, dot(cross(d, mul(k, -1)), pn) < 0 ? -1 : 1)),
              }),
            },
          };
        out.push(n);
        by[id] = n;
        prev = dir;
      }
    }
  }
  return out;
}

// Faust um einen Griff der Dicke r: Handruecken, Finger als Bogen um den Griff, Daumen darueber
function fist(c, node, H, ad, r, s, skin) {
  const at = (along, down, thumb) => add(H, mul(add(add(mul(ad, along), [0, -down, 0]), [0, 0, thumb]), s)),
    y = 0.013 + r, // Mitte des Griffs unter der Handflaeche
    R = r + 0.009;
  for (const z of [-0.026, -0.009, 0.009, 0.026]) {
    c(node, at(0.02, 0, z * 0.6), at(0.085, 0, z), 0.018, 0.0125, skin, 0.012);
    const ring = a => at(0.085 + R * Math.sin(a), y - R * Math.cos(a), z);
    for (const [a, b] of [
      [0.35, 1.5],
      [1.5, 2.7],
      [2.7, 3.9],
    ])
      c(node, ring(a), ring(b), 0.0105, 0.0095, skin, 0.008);
  }
  c(node, at(0.02, 0, 0.018), at(0.05, y * 0.6, 0.042), 0.017, 0.0125, skin, 0.012);
  c(node, at(0.05, y * 0.6, 0.042), at(0.082, y + R, 0.036), 0.0125, 0.0095, skin, 0.008);
}

// Koerper aus Rundkegeln relativ zu den Gelenken: dient als Haut, Kollisionskoerper und Massenverteilung
export function bodyPrims(P, s, cols, held = {}, fingers = false) {
  const q = [],
    o = (n, x = 0, y = 0, z = 0) => add(P[n], [x * s, y * s, z * s]);
  const c = (node, a, b, ra, rb, col, k) =>
    q.push({ node, a, b, ra: ra * s, rb: rb * s, col, ...(k != null && { k: k * s }) });
  const { skin, top, pants, shoe, hair } = cols,
    up = (a, b, t) => add(a, mul(sub(b, a), t));
  c('hips', o('hips', -0.055, -0.01), o('hips', 0.055, -0.01), 0.105, 0.105, pants, 0.06);
  c('spine', o('spine', -0.05, 0.04, 0.005), o('spine', 0.05, 0.04, 0.005), 0.098, 0.098, top, 0.07);
  c('spine1', o('spine1', -0.06, 0.04, 0.008), o('spine1', 0.06, 0.04, 0.008), 0.103, 0.103, top, 0.07);
  c('spine2', o('spine2', -0.085, 0.02, 0.008), o('spine2', 0.085, 0.02, 0.008), 0.108, 0.108, top, 0.07);
  c('neck', o('neck', 0, -0.02, 0), o('head', 0, 0.02, 0), 0.053, 0.05, skin, 0.04);
  const hy = P.head[1] + 0.085 * s,
    hz = P.head[2];
  const hcol = p => ((p[1] - hy) * 0.9 - (p[2] - hz) * 0.95 > -0.012 * s ? hair : skin);
  c('head', o('head', 0, 0.105, -0.008), o('head', 0, 0.098, 0.02), 0.092, 0.086, hcol, 0.02);
  c('head', o('head', 0, 0.03, 0.022), o('head', 0, 0.028, 0.04), 0.054, 0.046, skin, 0.05);
  c('head', o('head', 0, 0.006, 0.052), o('head', 0, 0.002, 0.066), 0.036, 0.026, skin, 0.03);
  c('head', o('head', 0, 0.092, 0.096), o('head', 0, 0.068, 0.108), 0.009, 0.015, skin, 0.012);
  for (const e of 'lr') {
    const k = e === 'l' ? 1 : -1,
      A = P['arm.' + e],
      E = P['elbow.' + e],
      H = P['hand.' + e],
      ad = norm(sub(H, E));
    c('clav.' + e, o('clav.' + e, 0.02 * k, -0.02), up(P['clav.' + e], A, 0.8), 0.058, 0.05, top, 0.05);
    c('arm.' + e, A, up(A, E, 0.55), 0.057, 0.045, top, 0.03);
    c('arm.' + e, up(A, E, 0.55), E, 0.044, 0.037, skin, 0.012);
    c('elbow.' + e, E, up(E, H, 0.3), 0.037, 0.039, skin, 0.02);
    c('elbow.' + e, up(E, H, 0.3), H, 0.039, 0.026, skin, 0.02);
    const palm = add(H, mul(ad, 0.055 * s)),
      f = [0, 0, 1];
    if (fingers) {
      // Die Hand bekommt ein eigenes, feineres Netz, siehe hand.js
    } else if (held[e]) {
      fist(c, 'hand.' + e, H, ad, held[e] / s, s, skin);
    } else {
      for (const z of [-0.02, 0.004, 0.026])
        c(
          'hand.' + e,
          add(add(H, mul(ad, 0.02 * s)), mul(f, z * s * 0.7)),
          add(add(palm, mul(ad, 0.095 * s)), mul(f, z * s)),
          0.02,
          0.012,
          skin,
          0.012,
        );
      c(
        'hand.' + e,
        add(H, mul(f, 0.02 * s)),
        add(add(H, mul(ad, 0.07 * s)), mul(f, 0.062 * s)),
        0.016,
        0.011,
        skin,
        0.015,
      );
    }
    const L = P['leg.' + e],
      K = P['knee.' + e],
      F = P['foot.' + e],
      B = P['toe.' + e];
    c('leg.' + e, add(L, [0, -0.01 * s, -0.004 * s]), K, 0.082, 0.053, pants, 0.025);
    c('knee.' + e, K, up(K, F, 0.3), 0.053, 0.055, pants, 0.02);
    c('knee.' + e, add(up(K, F, 0.3), [0, 0, -0.006 * s]), up(K, F, 0.93), 0.053, 0.042, pants, 0.02);
    const heel = heelOf(F, s),
      b = B[1];
    c('foot.' + e, up(K, F, 0.97), F, 0.036, 0.038, shoe, 0.015);
    c('foot.' + e, heel, F, 0.034, 0.036, shoe, 0.02);
    for (const x of [-0.018, 0.018]) {
      c('foot.' + e, heel, [B[0] + x * s, b, B[2]], 0.034, b / s, shoe, 0.03);
      c(
        'toe.' + e,
        [B[0] + x * s, b, B[2]],
        [B[0] + x * 0.7 * s, b * 0.85, B[2] + 0.068 * s],
        b / s,
        (b * 0.85) / s,
        shoe,
        0.02,
      );
    }
    c('foot.' + e, F, up(F, B, 0.6), 0.036, 0.032, shoe, 0.03);
  }
  return q;
}
// Ohren, Brauen und Lippen als eigenes, feineres Netz am Kopf
export function facePrims(P, s, { skin, hair }) {
  const q = [],
    c = (a, b, ra, rb, col) =>
      q.push({
        node: 'head',
        a: add(P.head, mul(a, s)),
        b: add(P.head, mul(b, s)),
        ra: ra * s,
        rb: rb * s,
        col,
      }),
    lip = [skin[0] * 0.84, skin[1] * 0.66, skin[2] * 0.64];
  for (const x of [-1, 1]) {
    c([0.084 * x, 0.068, 0.002], [0.088 * x, 0.096, -0.008], 0.009, 0.0145, skin);
    c([0.017 * x, 0.1085, 0.1035], [0.047 * x, 0.107, 0.0905], 0.0055, 0.0035, hair);
  }
  c([-0.018, 0.0285, 0.0925], [0.018, 0.0285, 0.0925], 0.0055, 0.0055, lip);
  c([-0.012, 0.0205, 0.0935], [0.012, 0.0205, 0.0935], 0.0062, 0.0062, lip);
  return q;
}
export const heelOf = (F, s) => [F[0], 0.034 * s, F[2] - 0.028 * s];
// Massenanteile der Segmente (gerundet)
export const MASS = {
  hips: 0.14,
  spine: 0.11,
  spine1: 0.11,
  spine2: 0.12,
  neck: 0.02,
  head: 0.07,
  arm: 0.027,
  elbow: 0.016,
  hand: 0.006,
  leg: 0.1,
  knee: 0.045,
  foot: 0.012,
  toe: 0.003,
};

export const GAIT_DEFAULT = {
  speed: null,
  arms: 1,
  bounce: 1,
  lean: 0,
  lift: 1,
  width: 1,
  sway: 1,
  out: 0,
  line: 0,
};
const herm = (a, b, va, vb, t) => {
  const t2 = t * t,
    t3 = t2 * t;
  return a * (2 * t3 - 3 * t2 + 1) + va * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + vb * (t3 - t2);
};
const sm = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

// Gemessene Kennkurven beim Tempo v: Fourierreihen fuer den Koerper, Stuetzstellen fuer den Fuss. Ueber dem gemessenen Bereich wird vorsichtig fortgesetzt, die mittlere Haltung bleibt dabei stehen
const TAU = 2 * Math.PI,
  four = p => u => {
    let y = p[0];
    for (let k = 1; 2 * k < p.length; k++)
      y += p[2 * k - 1] * Math.cos(TAU * k * u) + p[2 * k] * Math.sin(TAU * k * u);
    return y;
  };
const spline = (X, Y, d0, d1) => {
  const n = X.length,
    d = Y.map((y, i) =>
      i === 0
        ? d0
        : i === n - 1
          ? d1
          : (((Y[i] - Y[i - 1]) / (X[i] - X[i - 1])) * (X[i + 1] - X[i]) +
              ((Y[i + 1] - Y[i]) / (X[i + 1] - X[i])) * (X[i] - X[i - 1])) /
            (X[i + 1] - X[i - 1]),
    );
  return x => {
    let i = 1;
    while (i < n - 1 && x > X[i]) i++;
    const h = X[i] - X[i - 1];
    return herm(Y[i - 1], Y[i], d[i - 1] * h, d[i] * h, clamp((x - X[i - 1]) / h, 0, 1));
  };
};
export const styleOf = s => STYLE[String(s).split('.')[0]],
  moodOf = o => Math.min(styleOf(o.style)?.max ?? 9, o.mood ?? styleOf(o.style)?.std ?? 1);
export function measured(kind, v, style, mood = 1) {
  // style: gemessener Stil, mood seine Staerke
  const D = GAIT[kind],
    w = clamp(v, D.v[0], D.v[1] * 1.25),
    calm = { walk: 1.3, run: 1.8, walkBack: 0.9 }[kind],
    at = ([a, b], body) => a.map((x, i) => x + b[i] * (body && !i ? Math.min(w, calm) : w)),
    F0 = Object.fromEntries(Object.entries(D.foot).map(([k, m]) => [k, at(m)])),
    body = Object.fromEntries(
      Object.entries(D.body).map(([k, m]) => {
        const p = at(m, true);
        return [k, Object.assign(four(p), { mean: p[0], p })];
      }),
    ),
    Y = style && styleOf(style),
    plus = (a, b) => a.map((x, i) => x + mood * (b[i] ?? 0));
  if (Y) {
    const own = { ...body };
    for (const k in Y.body) {
      const b0 = own[k.replace('_r', '')]?.p,
        p0 = b0
          ? k.endsWith('_r')
            ? b0.map((x, i) => x * (i % 4 === 1 || i % 4 === 2 ? -1 : 1))
            : b0
          : Y.body[k].map(() => 0), // _r: rechter Arm, im normalen Gang eine halbe Phase versetzt
        p = plus(p0, Y.body[k]);
      body[k] = Object.assign(four(p), { mean: p[0], p, base: p0[0] });
    }
  }
  const foot = d => {
    const F = d ? Object.fromEntries(Object.entries(F0).map(([k, a]) => [k, plus(a, d[k])])) : F0;
    if (d) F.duty[0] = clamp(F.duty[0], 0.44, 0.8);
    // Sohle liegt in Standmitte flach: Messversatz abziehen, davor nur Ferse, danach nur Ballen
    const tip = !!Y?.tip,
      z = (tip ? F0 : F).st[QS.indexOf(0.2)],
      st = F.st.map((y, i) =>
        tip
          ? Math.min(0, y - z)
          : QS[i] < 0.2
            ? Math.max(0, y - z)
            : QS[i] > 0.2
              ? Math.min(0, y - z + 2.5 * (1 - sm(4, 14, z - y)))
              : 0,
      ),
      sw = F.sw.map(y => y - z),
      duty = F.duty[0],
      n = QS.length,
      m = TS.length;
    sw[0] = st[n - 1];
    sw[m - 1] = st[0];
    const s0 =
        ((sw[1] - sw[0]) / (TS[1] * (1 - duty)) + (st[n - 1] - st[n - 2]) / ((1 - QS[n - 2]) * duty)) / 2,
      s1 = ((st[1] - st[0]) / (QS[1] * duty) + (sw[m - 1] - sw[m - 2]) / ((1 - TS[m - 2]) * (1 - duty))) / 2;
    return {
      duty,
      T: F.T[0],
      mid: F.mid[0],
      trk: F.trk[0],
      sy: F.sy,
      st: spline(QS, st, s1 * duty, s0 * duty),
      sw: spline(TS, sw, s0 * (1 - duty), s1 * (1 - duty)),
      off: st[n - 1],
      rz: spline(TS, F.rz, 0, 0),
      ry: spline(TS, F.ry, 0, 0),
    };
  };
  return {
    v: w,
    lo: D.v[0],
    ...foot(Y?.foot),
    Ta: D.foot.T[0][0],
    Tb: D.foot.T[1][0],
    body,
    ...(Y && {
      style: Y,
      reach: Y.reach && 0.9975 + (Y.reach - 0.9975) * mood,
      ...(Y.footR && { r: foot(Y.footR), ph: 0.5 + (Y.ph - 0.5) * mood, flip: String(style).endsWith('.r') }),
    }),
  };
}

export const GENERATORS = {
  walk: GAIT_DEFAULT,
  run: GAIT_DEFAULT,
  idle: { breath: 1, sway: 1, width: 1, out: 0, shift: 0, look: 0, drag: 0, uneven: 0 },
  jump: { height: 0.4, forward: 0, depth: 1, arms: 1, out: 0, run: null, speed: null },
};
const G0 = 9.81;
const curve = (K, t) => {
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++)
    if (t <= K[i][0]) {
      const u = sm(K[i - 1][0], K[i][0], t);
      return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * u;
    }
  return K.at(-1)[1];
};
// Fuss ueber den Ballen fuehren: Lage des Ballens und Neigung ergeben den Knoechel
function footFrom(rest, c, s, w) {
  const F = rest['foot.' + c],
    B = rest['toe.' + c],
    k = c === 'l' ? 1 : -1,
    yaw = qaxis([0, 1, 0], 6 * k),
    rel = p => qrot(yaw, sub(p, [F[0], 0, F[2]])),
    a0 = rel(F),
    b0 = rel(B),
    x0 = F[0] * w;
  return (dy, dz, pitch, toe, dx = 0) => ({
    p: add(
      [x0 + dx + b0[0], b0[1] + dy, F[2] + b0[2] + dz],
      qrot(qmul(yaw, qaxis([1, 0, 0], -pitch)), qrot(qinv(yaw), sub(a0, b0))),
    ),
    pitch,
    toe,
    yaw,
    down: dy < 1e-4,
  });
}
// Nachziehen: weiter aussen liegende Glieder folgen spaeter (drag, Einheit .06 s). uneven: Takt mal schneller, mal langsamer. Beides nur fuer Schleifen.
const LAG = {
  spine1: 0.3,
  spine2: 0.6,
  neck: 1.2,
  head: 2,
  'clav.l': 0.8,
  'clav.r': 1,
  'arm.l': 1.6,
  'arm.r': 2,
  'elbow.l': 2.8,
  'elbow.r': 3.2,
  'hand.l': 4.2,
  'hand.r': 4.8,
};
function loose(pose, T, drag, uneven) {
  const warp = u =>
      u + uneven * (0.09 * Math.sin(2 * Math.PI * u) + 0.035 * Math.sin(4 * Math.PI * u + 1.3) - 0.0337),
    at = u => pose(((warp(u) % 1) + 1) % 1);
  return u => {
    const g = at(u);
    if (drag)
      for (const [n, k] of Object.entries(LAG))
        if (g.angles[n]) g.angles[n] = at(u - (k * drag * 0.06) / T).angles[n];
    return g;
  };
}
function makeIdle(opt, T, rest, s) {
  const o = { ...GENERATORS.idle, ...(opt.look && { shift: opt.look, drag: 1, breath: 1.2 }), ...opt },
    L = { l: footFrom(rest, 'l', s, o.width), r: footFrom(rest, 'r', s, o.width) },
    n = Math.max(1, Math.round(T / 3.6)),
    S =
      (k, p = 0) =>
      u =>
        Math.sin(2 * Math.PI * (k * u - p)),
    br = S(n),
    sw = S(1),
    hd = S(1, 0.15),
    upper = o.upper ?? 1,
    glance = u =>
      (sm(0.1, 0.2, u) - sm(0.42, 0.56, u) - 0.8 * (sm(0.66, 0.76, u) - sm(0.88, 0.98, u))) * o.look;
  return {
    speed: 0,
    info: `${n} breath${n > 1 ? 's' : ''}`,
    balance: true,
    drop: 0.005 * s,
    pose: u => {
      // shift: Gewicht ruht erst auf dem einen, dann auf dem anderen Bein. look: Blick wandert und verweilt
      const st = 1 - 2 * (sm(0.02, 0.2, u) - sm(0.5, 0.68, u)),
        q = st * o.shift,
        k = glance(u),
        b = br(u) * o.breath,
        w = sw(u) * o.sway,
        A = {
          hips: [1, 1.2 * w, 0],
          neck: [-1, 0, 2.5 * hd(u) * o.sway],
          head: [1 - 0.6 * b, 0, 3 * hd(u) * o.sway],
        };
      for (const x of GROUPS.torso) A[x] = [0.8 - 0.7 * b, -0.4 * w, 0];
      for (const c of 'lr') {
        A['clav.' + c] = [0, 1.5 * b, 0];
        A['arm.' + c] = [2 + b, 10 + o.out + 0.8 * b, 8];
        A['elbow.' + c] = [15 + b, 0, 0];
        A['hand.' + c] = [5, 0, 0];
      }
      const plus = (n, a, b, c) => {
        A[n] = [A[n][0] + a, A[n][1] + b, A[n][2] + c];
      };
      if (q) {
        plus('hips', 0, -4 * q, -4.5 * q);
        for (const x of GROUPS.torso) plus(x, 0.3 * Math.abs(q), 1.9 * q, 0.6 * q);
        plus('neck', 0, -0.8 * q, 1 * q);
        for (const c of 'lr') {
          const e = c === 'l' ? q : -q;
          plus('arm.' + c, -2 * e, -2.5 * e + 4 * Math.abs(q), 0);
          plus('clav.' + c, 0, -1.5 * e, 0);
          plus('elbow.' + c, 3 * Math.abs(q) - 2 * e, 0, 0);
        }
      }
      if (o.look) {
        // Kopf zuerst, dann Hals, Brustkorb und Arme. Die letzte Rückdrehung
        // setzt sich bei Bedarf über die Schleifengrenze hinweg fort.
        const sample = delay => lerp(k, glance((u - clamp(delay / T, -0.04, 0.05) + 1) % 1), upper);
        const gaze = sample(-0.085),
          chest = sample(0.14),
          arms = sample(0.23);
        plus('head', 3 * Math.abs(gaze), 3 * gaze, 20 * gaze);
        plus('neck', 0, 0, 11 * sample(0.035));
        plus('spine2', 0, 0, 5 * chest);
        plus('spine1', 0, 0, 3 * chest);
        for (const c of 'lr') {
          const sign = c === 'l' ? 1 : -1;
          plus('arm.' + c, 5 * sign * arms, 2 * Math.abs(arms), 0);
          plus('elbow.' + c, 7 * Math.max(0, sign * arms) + 3 * Math.abs(arms), 0, 0);
          plus('hand.' + c, 2 * sign * (k - arms), 0, 0);
        }
      }
      if (upper) {
        const breath = delay => o.breath * breathAt(u, n, T, delay);
        const chest = breath(0.04);
        const shoulder = breath(0.12);
        const hand = breath(0.24);
        plus('spine', upper * (0.7 * b - 0.25 * breath(0)), 0, 0);
        plus('spine1', upper * 0.7 * (b - chest), 0, 0);
        plus('spine2', upper * (0.7 * b - 1.15 * chest), 0, 0);
        plus('neck', upper * 0.9 * chest, 0, 0);
        plus('head', upper * (0.6 * b + 0.75 * shoulder), 0, 0);
        for (const c of 'lr') {
          plus('clav.' + c, 0, upper * (1.7 * shoulder - 1.5 * b), -upper * shoulder);
          plus('arm.' + c, upper * (0.65 * hand - b), 0, upper * shoulder);
          plus('elbow.' + c, upper * (1.8 * hand - b), 0, 2 * upper * hand);
          plus('hand.' + c, upper * hand, upper * hand, 0);
        }
      }
      return {
        angles: A,
        hipX: (0.014 * w + 0.042 * q) * s,
        hipY: (0.002 * b - 0.004 * Math.abs(q)) * s,
        hipZ: 0,
        feet: { l: L.l(0, 0, 0, 0), r: L.r(0, 0, 0, 0) },
      };
    },
  };
}
// Sprung: Absprunggeschwindigkeit und Flugzeit folgen aus der Hoehe und dem Fallgesetz
function makeJump(opt, T, rest, s) {
  const { low = 0, ...own } = opt,
    o = { ...GENERATORS.jump, ...own },
    k = Math.min(s, rest['leg.l'][1] / 0.915),
    lo = low * k,
    a = Math.min(0.085 * k, o.height * 0.5),
    h = o.height - a,
    v0 = Math.sqrt(2 * G0 * h),
    a2 = 0.03 * k,
    v1 = Math.sqrt(2 * G0 * (h + a - a2)),
    Tf = (v0 + v1) / G0,
    d = Math.max(0.05 * k, 0.24 * k * o.depth - lo),
    d2 = Math.max(0.05 * k, 0.22 * k * o.depth - lo),
    tp = (2 * (d + a + lo)) / v0,
    ta = (2 * (d2 + a2 + lo)) / v1,
    left = T - tp - Tf - ta;
  if (!(o.height >= 0.02 && o.height <= 1.5)) throw new Error('jump height .02..1.5');
  if (left < 0.45)
    throw new Error(
      `jump: ${T}s is too short for height ${o.height}, use at least ${Math.ceil((T - left + 0.45) * 10) / 10}s`,
    );
  const t1 = left * 0.55,
    t2 = t1 + tp,
    t3 = t2 + Tf,
    t4 = t3 + ta,
    L = { l: footFrom(rest, 'l', s, 1), r: footFrom(rest, 'r', s, 1) },
    D0 = o.forward,
    z2 = 0.03 * s + D0 * 0.12,
    z3 = D0 * 0.88 - 0.03 * s,
    vx = (z3 - z2) / Tf,
    zb = -0.115 * k;
  const seg = (t, t0, te, p, q, vp, vq) => herm(p, q, vp * (te - t0), vq * (te - t0), (t - t0) / (te - t0));
  const hy = t =>
    t < t1
      ? -d * sm(0, t1, t)
      : t < t2
        ? seg(t, t1, t2, -d, a, 0, v0)
        : t < t3
          ? a + v0 * (t - t2) - (G0 * (t - t2) ** 2) / 2
          : t < t4
            ? seg(t, t3, t4, a2, -d2, -v1, 0)
            : -d2 * (1 - sm(t4, T, t));
  const hz = t =>
    t < t1
      ? zb * sm(0, t1, t)
      : t < t2
        ? seg(t, t1, t2, zb, z2, 0, vx)
        : t < t3
          ? z2 + vx * (t - t2)
          : t < t4
            ? seg(t, t3, t4, z3, D0 + zb, vx, 0)
            : D0 + zb * (1 - sm(t4, T, t));
  const flex = [
      [0, 2],
      [t1, 30],
      [t2, 2],
      [t2 + Tf * 0.55, 4],
      [t3, 10],
      [t4, 26],
      [T, 2],
    ],
    arm = [
      [0, 2],
      [t1, -42],
      [t2 + Tf * 0.2, 125],
      [t3, 55],
      [t4, 15],
      [T, 2],
    ],
    elb = [
      [0, 14],
      [t1, 22],
      [t2, 35],
      [t3, 30],
      [t4, 30],
      [T, 14],
    ];
  return {
    speed: 0,
    forward: D0,
    drop: 0.005 * s,
    info: `airborne ${Tf.toFixed(2)}s at t=${t2.toFixed(2)}-${t3.toFixed(2)}, takeoff ${v0.toFixed(1)}m/s`,
    pose: u => {
      const t = u * T,
        f = curve(flex, t),
        y = hy(t),
        fl = clamp((t - t2) / Tf, 0, 1),
        air = t > t2 && t < t3,
        A = { hips: [f * 0.8, 0, 0], neck: [-f * 0.45, 0, 0], head: [-f * 0.45, 0, 0] };
      for (const x of GROUPS.torso) A[x] = [f * 0.3, 0, 0];
      const pitch =
          t < t1 + tp * 0.35
            ? 0
            : t < t2
              ? -48 * sm(t1 + tp * 0.2, t2 + tp * 0.15, t)
              : air
                ? lerp(-48 * sm(t1 + tp * 0.2, t2 + tp * 0.15, t2), -16, sm(0, 1, fl))
                : -16 * (1 - sm(t3, t3 + ta * 0.55, t)),
        toe = air ? lerp(-pitch, 4, Math.sin(Math.PI * fl)) : -pitch;
      const dy = air ? y - lerp(a, a2, fl) + 0.05 * s * Math.sin(Math.PI * fl) ** 2 : 0,
        dz = D0 * sm(0, 1, fl);
      for (const c of 'lr') {
        A['arm.' + c] = [2 + (curve(arm, t) - 2) * o.arms, 9 + o.out, 6];
        A['elbow.' + c] = [curve(elb, t), 0, 0];
      }
      return {
        angles: A,
        hipX: 0,
        hipY: y,
        hipZ: hz(t),
        stretch: sm(t1, t2, t) * (1 - sm(t3, t4, t)),
        feet: { l: L.l(dy, dz, pitch, toe), r: L.r(dy, dz, pitch, toe) },
      };
    },
  };
}
// Seitwaerts: das vordere Bein setzt nach aussen, das andere zieht nach, ohne zu kreuzen. Beide stehen gut die halbe Zeit.
function makeStrafe(o, T, rest, s) {
  const lr = rest['leg.l'][1] / 0.915,
    k = o.word === 'right' ? -1 : 1,
    duty = 0.6,
    v = o.speed ?? Math.min(1.1 * Math.sqrt(lr), (0.56 * lr) / T),
    a = (v * T * duty) / 2,
    fx = Math.abs(rest['foot.l'][0]),
    w = Math.max(0.85 * fx, a + 0.075 * lr) * o.width - fx,
    L = { l: footFrom(rest, 'l', s, 1), r: footFrom(rest, 'r', s, 1) },
    S = (n, p) => u => Math.sin(2 * Math.PI * (n * u - p));
  const foot = (u, x0) => {
    u = ((u % 1) + 1) % 1;
    if (u < duty) return [x0 + k * (a - v * T * u), 0, 0];
    const q = (u - duty) / (1 - duty),
      m = -v * T * (1 - duty);
    return [
      x0 + k * herm(-a, a, m, m, q),
      0.055 * lr * o.lift * Math.sin(Math.PI * q) ** 1.5,
      -16 * Math.sin(Math.PI * Math.min(1, q * 1.6)) * (1 - q),
    ];
  };
  const lead = k > 0 ? 'l' : 'r',
    b = S(2, 0.1),
    m = S(1, 0.05),
    e = S(2, 0.3);
  return {
    speed: 0,
    side: k * v,
    stride: v * T,
    drop: 0.035 * lr,
    pose: u => {
      const A = {
          hips: [3, k * (2 + 2 * m(u) * o.sway), k * 5],
          neck: [-2, 0, 0],
          head: [-2, -k * 1.5 * m(u), -k * 4],
        },
        feet = {};
      for (const x of GROUPS.torso) A[x] = [2 + o.lean / 3, -k * (0.6 + 0.8 * m(u) * o.sway), -k * 0.4];
      for (const c of 'lr') {
        const f = c === lead,
          y = f ? 0 : 0.5,
          [x, h, p] = foot(u + y, (c === 'l' ? 1 : -1) * w);
        feet[c] = L[c](h, 0, p, -p * 0.7, x);
        A['arm.' + c] = [12 + 5 * o.arms * e(u + y / 2), 15 + o.out + 4 * o.arms * b(u), 12];
        A['elbow.' + c] = [46 + 6 * o.arms * b(u - 0.06), 0, 0];
        A['hand.' + c] = [6, 0, 0];
        A['clav.' + c] = [2, 1, 0];
      }
      return {
        angles: A,
        hipX: k * 0.012 * lr * o.sway * m(u),
        hipY: 0.012 * lr * o.bounce * b(u),
        hipZ: -0.02 * lr,
        feet,
      };
    },
  };
}
// Seitwaerts nach Messwerten: ruhig ein Nachstellschritt, schnell ein Galopp, bei dem kurz beide Fuesse in der Luft sind
const EL = Array.from({ length: 11 }, (_, i) => i / 10);
function makeSide(o, T, rest, s) {
  const lr = rest['leg.l'][1] / 0.915,
    rt = Math.sqrt(lr),
    k = o.word === 'right' ? -1 : 1,
    v = o.speed ?? (T < 0.8 ? Math.min(1.7 * rt, (0.9 * lr) / T) : Math.min(0.85 * rt, (0.66 * lr) / T)),
    hop = v / rt > 0.92,
    Q = SIDE[hop ? 'hop' : 'step'],
    w = clamp(v / rt, Q.v[0], Q.v[1]),
    at = ([a, b]) => a.map((x, i) => x + b[i] * w),
    B = {},
    hw = rest['foot.l'][0] / 0.095;
  for (const [c, m] of Object.entries(Q.body)) {
    const p = Array.isArray(m[0]) ? at(m) : m;
    B[c] = Object.assign(four(p), { mean: p[0] });
  }
  const L = { l: footFrom(rest, 'l', s, 1), r: footFrom(rest, 'r', s, 1) },
    legs = {},
    ph = at(Q.ph)[0];
  for (const e of 'lr') {
    // e: l ist immer das vordere Bein, c der Koerperteil dazu
    const f = Q.foot[e],
      c = k > 0 ? e : e === 'l' ? 'r' : 'l',
      d = e === 'l' ? 1 : -1,
      duty = at(f.duty)[0],
      a = (v * T * duty) / 2,
      m = v * T * (1 - duty),
      side = c === 'l' ? 1 : -1,
      x0 = d * k * at(f.x)[0] * lr * o.width - rest['foot.' + c][0],
      z0 = at(f.z)[0] * lr,
      up = Math.max(at(f.lift)[0], 0.036) * lr * o.lift,
      st = f.st.map((y, i) => (i > 2 && i < 7 ? 0 : y)),
      sw = [...f.sw];
    sw[0] = st[10];
    sw[10] = st[0];
    const e0 = (((st[10] - st[9]) * 10) / duty) * (1 - duty),
      e1 = (((st[1] - st[0]) * 10) / duty) * (1 - duty),
      St = spline(EL, st, (st[1] - st[0]) * 10, (st[10] - st[9]) * 10),
      Sw = spline(EL, sw, e0, e1),
      Y = spline(EL, f.y, 6, -6);
    legs[c] = u => {
      u = (((u - (e === 'l' ? 0 : ph)) % 1) + 1) % 1;
      if (u < duty) {
        const p = St(u / duty);
        return L[c](0, z0, p, Math.max(0, -p), x0 + k * (a - v * T * u));
      }
      const q = (u - duty) / (1 - duty),
        p = Sw(q);
      return L[c](
        Math.max(Y(q), 0.78 * Math.sin(Math.PI * q) ** 0.5) * up,
        z0,
        p,
        Math.max(0, -p) * (1 - 0.6 * Math.sin(Math.PI * q)),
        x0 + k * herm(-a, a, -m, -m, q),
      );
    };
  }
  return {
    speed: 0,
    side: k * v,
    stride: v * T,
    drop: 0,
    reach: hop ? 0.985 : 0.996,
    cadence: at(Q.T)[0] * rt,
    measured: hop ? 'hop' : 'step',
    pose: u => {
      const lean = B.lean(u) + o.lean,
        tilt = (B.lean.mean + o.lean) * 0.3,
        yaw = k * B.pel_yaw(u),
        list = k * B.pel_list(u) * o.sway,
        sy = k * B.sho_yaw(u),
        sl = k * B.sho_list(u) * o.sway,
        ty = (lean - tilt) / 1.7,
        A = { hips: [tilt, list, yaw + 5 * k] },
        sum = tilt + 3 * ty;
      for (const n of GROUPS.torso) A[n] = [ty, (sl - list) / 3, (sy - yaw) / 3];
      A.neck = [-sum * 0.45, -sl * 0.4, -sy * 0.5 - 2 * k];
      A.head = [-sum * 0.45 + 2, -sl * 0.4, -sy * 0.5 - 2 * k];
      for (const e of 'lr') {
        const c = k > 0 ? e : e === 'l' ? 'r' : 'l',
          f = B['arm_flex_' + e],
          b = B['arm_abd_' + e],
          j = B['elbow_' + e],
          sw = g => g.mean + (g(u) - g.mean) * o.arms;
        A['arm.' + c] = [sw(f) + sum, soft(sw(b), hop ? 15 : 6.5) + o.out, 7];
        A['elbow.' + c] = [soft(sw(j), 5), 0, 0];
        A['hand.' + c] = [4, 0, 0];
        A['clav.' + c] = [0, 0, 0];
      }
      return {
        angles: A,
        hipX: k * B.hipX(u) * lr * o.sway,
        hipY: B.hipY(u) * lr * o.bounce,
        hipZ: 0,
        feet: { l: legs.l(u), r: legs.r(u) },
      };
    },
  };
}
// Koerperhaltung aus den Kennkurven: Becken, Rumpf und Arme sind im Raum gemessen und werden hier auf die Gelenke verteilt
const soft = (x, lo) => lo + (x - lo + Math.hypot(x - lo, 3)) / 2; // weiche Untergrenze: Arme streifen den Rumpf nicht
function bodyAt(Q, u, o, lr, period, running) {
  const upper = (o.upper ?? 1) * (o.style === 'robot' ? 1 - Math.min(1, moodOf(o)) : 1);
  const side = new Set(['hipX', 'pel_yaw', 'pel_list', 'sho_yaw', 'sho_list', 'head_yaw', 'head_roll']),
    B = !Q.flip
      ? Q.body
      : Object.fromEntries(
          Object.entries(Q.body).map(([k, f]) => [
            k,
            side.has(k) ? Object.assign(x => -f(x), { mean: -f.mean }) : f,
          ]),
        ),
    lean = B.lean(u) + o.lean,
    tilt =
      B.pel_pitch(u) - (B.pel_pitch.base ?? B.pel_pitch.mean) + ((B.lean.base ?? B.lean.mean) + o.lean) * 0.3,
    yaw = B.pel_yaw(u),
    list = B.pel_list(u) * o.sway,
    tz = (B.sho_yaw(u) - yaw) / 3,
    tx = (B.sho_list(u) * o.sway - list) / 3,
    ty = (lean - tilt) / 1.7; // Neigung zaehlt von der Huefte zum Hals, die drei Wirbel tragen dazu .8, .57 und .33 bei
  const A = { hips: [tilt, list, yaw] },
    up = tilt + 3 * ty;
  for (const n of GROUPS.torso) A[n] = [ty, tx, tz];
  A.neck = [-up * 0.45, -B.sho_list(u) * o.sway * 0.4, -B.sho_yaw(u) * 0.5];
  A.head = [-up * 0.45 + 2, -B.sho_list(u) * o.sway * 0.4, -B.sho_yaw(u) * 0.5]; // der Kopf bleibt ruhig
  if (B.head_pitch) {
    const h = [B.head_pitch(u) - 0.1 * (B.lean.mean - B.lean.base), B.head_roll(u) * o.sway, B.head_yaw(u)];
    for (const n of ['neck', 'head']) A[n] = A[n].map((x, i) => x + h[i] / 2);
  } // Stil: wohin der Kopf gegen den normalen Gang schaut
  for (const c of 'lr') {
    const far = (c === 'r') !== !!Q.flip,
      own = far && B.elbow_r,
      w = far && !own ? u + 0.5 : u,
      [AF, AB, EL] = ['arm_flex', 'arm_abd', 'elbow'].map(n => B[own ? n + '_r' : n]),
      k = AF(w) - AF.mean,
      bend = soft(EL.mean + (EL(w) - EL.mean) * o.arms, 5);
    A['arm.' + c] = [AF.mean + k * o.arms + up, soft(AB.mean + (AB(w) - AB.mean) * o.arms, 6.5) + o.out, 7];
    A['elbow.' + c] = [Q.style ? 140 - soft(140 - bend, 0) : bend, 0, 0];
    A['hand.' + c] = [4, 0, 0];
    A['clav.' + c] = [k * 0.12 * o.arms, 0, 0];
    if (upper && o.arms) armSwing(A, c, AF, EL, w, period, upper * clamp(o.arms, 0, 1.2), running, o.out);
  }
  if (upper) trunk(A, B, u, period, upper, o, running);
  return { angles: A, hipY: B.hipY(u) * lr * o.bounce, hipX: B.hipX(u) * lr * o.sway };
}
export const SNEAK = { hunch: 26, low: 0.11, guard: 0.5 };
// Kein Schritt gleicht dem anderen: Rumpf, Kopf und Arme schwanken von Doppelschritt zu Doppelschritt in der Art, wie es beim normalen Gehen gemessen ist (Grad, Armschwung als Anteil). `natural 1` nimmt davon das 1.8-fache: Vergleich 16, gewaehlt: die unregelmaessigste Fassung. Die Fuesse bleiben genau.
const VARY = {
  lean: 1.4,
  side: 1,
  chest: 2.5,
  nod: 2.2,
  look: 3.5,
  'swing.l': 0.25,
  'swing.r': 0.25,
  'elbow.l': 1.2,
  'elbow.r': 1.2,
  'out.l': 0.6,
  'out.r': 0.6,
};
function vary(P, t, n, k, B) {
  const w = {},
    a = P.angles,
    plus = (g, x, y, z) => {
      a[g] = add(a[g], [x, y, z]);
    };
  Object.keys(VARY).forEach((c, j) => {
    w[c] =
      1.8 *
      k *
      VARY[c] *
      0.82 *
      [0.12, 0.27, 0.42].reduce(
        (s, f, m) =>
          s + Math.sin(TAU * ((Math.max(1, Math.round(f * n)) * t) / n + (j * 5 + m * 3 + 1) * 0.618)),
        0,
      );
  });
  for (const g of GROUPS.torso)
    plus(g, w.lean / GROUPS.torso.length, w.side / GROUPS.torso.length, w.chest / GROUPS.torso.length);
  plus('head', w.nod - w.lean, -w.side, w.look - w.chest);
  for (const c of 'lr') {
    a['arm.' + c] = add(a['arm.' + c], [
      (a['arm.' + c][0] - B.arm_flex.mean) * Math.max(-0.6, w['swing.' + c]),
      Math.max(-0.4, w['out.' + c]) + 0.2 * Math.abs(w.chest),
      0,
    ]);
    plus('elbow.' + c, w['elbow.' + c], 0, 0);
  }
}
export function makeGait(kind, opt, T0, rest, s, toeLen = {}, stance, rules = false) {
  if (kind === 'sneak') {
    const v =
      opt.speed ??
      Math.min(0.75 * Math.sqrt(rest['leg.l'][1] / 0.915), ((0.62 * rest['leg.l'][1]) / 0.915 / T0) * 1.25);
    return makeGait(
      'walk',
      { arms: 0.45, bounce: 0.35, lift: 3.2, width: 1.15, sway: 1.3, ...opt, speed: v },
      T0,
      rest,
      s,
      toeLen,
      stance && stance.hunch > 5 ? { ...stance, hunch: stance.hunch + 8, low: stance.low + 0.05 } : SNEAK,
      true,
    );
  }
  if (opt.back) {
    // rueckwaerts: Ballen zuerst, Ferse zuletzt, also ein Gang nach vorn, von hinten nach vorn gelesen. Gehen folgt den Messwerten; Rennen und Geduckte bleiben beim Regelgang, der im Vergleich besser gefiel
    const { back, ...o } = opt,
      lr = rest['leg.l'][1] / 0.915,
      run = kind === 'run',
      old = run || rules === true || stance?.hunch > 5,
      G = makeGait(
        kind,
        {
          ...(old && { arms: 0.7 }),
          ...o,
          speed: o.speed ?? Math.min((run ? 1.9 : 0.95) * Math.sqrt(lr), ((run ? 1.4 : 1.05) * lr) / T0),
          ...(old && { lean: (o.lean ?? 0) - (run ? 5 : 1) }),
        },
        T0,
        rest,
        s,
        toeLen,
        stance,
        old || 'Back',
      ),
      p = G.pose;
    return { ...G, speed: -G.speed, pose: u => p(1 - u) };
  }
  if (stance) {
    const G = makeGait(
        kind,
        kind === 'jump' ? { ...opt, low: stance.low } : opt,
        T0,
        rest,
        s,
        toeLen,
        undefined,
        stance.hunch > 5 || rules,
      ),
      pose = G.pose,
      lr = rest['leg.l'][1] / 0.915;
    const as = G.ride ? 'run' : kind;
    return {
      ...G,
      drop: (G.drop ?? 0) + stance.low * lr,
      ...(G.fit && { fit: u => applyStance(stance, 'run', G.fit(u), lr) }),
      pose: (u, i) => applyStance(stance, as, pose(u, i), lr),
    };
  }
  if (opt.line && !ACTS[kind]) {
    const { line, apart = 0, ...o } = opt,
      lr = rest['leg.l'][1] / 0.915;
    if (kind !== 'walk' || o.style) throw new Error('line is for a plain `gait walk`, without style');
    if (!(line > 0 && line <= 2)) throw new Error('line 0..2 (1 = balancing, 2 = about to fall)');
    return onLine(
      makeGait(
        kind,
        {
          ...o,
          width: 0,
          arms: 0,
          upper: 0,
          speed: o.speed ?? Math.min(0.5 * Math.sqrt(lr), (0.95 * lr) / T0),
        },
        T0,
        rest,
        s,
        toeLen,
        undefined,
        rules,
      ),
      line,
      lr,
      apart,
    );
  }
  if (opt.drag || opt.uneven) {
    const { drag = 0, uneven = 0, ...rest0 } = opt,
      G = makeGait(kind, rest0, T0, rest, s, toeLen, undefined, rules);
    return { ...G, pose: loose(G.pose, T0, drag, uneven) };
  }
  if (ACTS[kind])
    return makeAct(kind, opt.word, opt, T0, rest, s, {
      l: footFrom(rest, 'l', s, 1),
      r: footFrom(rest, 'r', s, 1),
    });
  if (kind === 'strafe') return (rules ? makeStrafe : makeSide)({ ...GAIT_DEFAULT, ...opt }, T0, rest, s);
  if (kind === 'idle') return makeIdle(opt, T0, rest, s);
  if (kind === 'jump' && opt.run)
    return makeLeap({ height: 0.2, ...opt }, T0, rest['leg.l'][1] / 0.915, (T, speed) =>
      makeGait(
        'run',
        { ...(opt.runOpt ?? {}), ...(speed && { speed }), ...(opt.out && { out: opt.out }) },
        T,
        rest,
        s,
        toeLen,
        undefined,
        rules,
      ),
    );
  if (kind === 'jump') return makeJump(opt, T0, rest, s);
  const run = kind === 'run',
    o = { ...GAIT_DEFAULT, ...opt },
    dt = T0,
    lr = rest['leg.l'][1] / 0.915,
    hw = rest['leg.l'][0] / 0.095, // Beinlaenge und Hueftbreite gegen die Standardfigur
    sty = o.style && styleOf(o.style),
    mood = moodOf(o),
    vs = (a, b) => (sty ? Math.max(0.12, a + (b - a) * mood) : a),
    v =
      o.speed ??
      Math.min(
        vs(run ? 3 : 1.3, sty?.v * 1.25) * Math.sqrt(lr),
        (vs(run ? 2.3 : 1.45, sty?.v * sty?.T) * lr) / dt,
      ),
    Q1 =
      rules === true && !sty
        ? null
        : measured(kind + (rules === true ? '' : rules || ''), v / Math.sqrt(lr), o.style, mood),
    duty1 = Q1 ? Q1.duty : run ? 0.3 : 0.61;
  const back = rules === 'Back',
    w = o.width,
    cosn = (u, p) => Math.cos(2 * Math.PI * (u - p));
  const stride = v * dt;
  const legs = {},
    cl = Math.max(s, 1); // Bodenfreiheit: auch kleine Figuren heben den Fuss sichtbar
  for (const c of 'lr') {
    const second = (c === 'r') !== !!Q1?.flip,
      Q = second && Q1?.r ? Q1.r : Q1,
      phase = second ? 1 - (Q1?.ph ?? 0.5) : 0,
      duty = Q ? Q.duty : duty1,
      hs = Q ? Q.st(0) : run ? 6 : 20,
      off = Q ? Q.off : run ? -52 : -48;
    const F = rest['foot.' + c],
      B = rest['toe.' + c],
      hz = toeLen.heel?.[c],
      ownHeel =
        !(hz < F[2] - 0.01 * s && hz > F[2] - 0.25 * s) || Math.abs(hz - F[2] + 0.067 * s) < 0.012 * s,
      // Die abgeflachte Schuhsohle reicht hinter das Zentrum der Fersenkugel.
      H = ownHeel
        ? add(heelOf(F, s), [0, 0, Q ? -0.023 * s : 0])
        : [F[0], 0.03 * s, Math.min(F[2], hz + 0.03 * s)],
      k = c === 'l' ? 1 : -1,
      yaw = qaxis([0, 1, 0], 6 * k);
    const x0 = Math.max((Q ? Q.trk : run ? 0.035 : 0.06) * hw, 0.35 * Math.abs(F[0])) * w * k,
      rel = p => qrot(yaw, sub(p, [F[0], 0, F[2]])),
      a0 = rel(F),
      h0 = rel(H),
      b0 = rel(B);
    const zc = Q ? Q.mid * lr : (run ? -0.1 : -0.08) * s;
    const pitchSt = Q
      ? Q.st
      : q => (q < 0.14 ? hs * (1 - sm(0, 0.14, q)) : off * Math.pow(clamp((q - 0.5) / 0.5, 0, 1), 1.7));
    const pose = (z, pitch) => {
      const piv = pitch > 0 ? h0 : b0,
        roll = pitch > 0 ? -H[1] * pitch * D : 0,
        base = add([x0 + piv[0], piv[1], z + piv[2]], qrot(yaw, [0, 0, roll]));
      return add(base, qrot(qmul(qmul(yaw, qaxis([1, 0, 0], -pitch)), qinv(yaw)), sub(a0, piv)));
    };
    const st = u => {
      const q = u / duty,
        pt = pitchSt(q);
      return { p: pose(zc + v * dt * (duty / 2 - u), pt), pitch: pt };
    };
    // Schwungphase am Fussballen fuehren: er steht beim Abheben still, so schleifen die Zehen nicht nach
    const b2a = pitch => qrot(qmul(yaw, qaxis([1, 0, 0], -pitch)), qrot(qinv(yaw), sub(a0, b0))),
      ball = u => {
        const q = st(u);
        return sub(q.p, b2a(q.pitch));
      };
    const e = 1e-3,
      sw = 1 - duty,
      mid = run ? -32 : -6,
      A = ball(duty),
      A1 = ball(duty - e),
      Z = ball(0),
      Z1 = ball(e),
      pr = (((off - st(duty - e).pitch) / e) * sw) / 2;
    const va = A.map((p, i) => ((p - A1[i]) / e) * sw),
      vz = Z.map((p, i) => ((Z1[i] - p) / e) * sw);
    if (Q) {
      va[1] = (sty ? Math.max(Q.sy[0], 0.42 * sm(1.35, 1.5, v / Math.sqrt(lr))) : Q.sy[0]) * lr;
      vz[1] = sty ? Math.min(Q.sy[1] * 1.2, -0.26) * lr : Q.sy[1] * lr * (back ? 1.6 : 1);
    } else {
      va[1] += (run ? 0.5 : 0.14) * s;
      vz[1] -= (run ? 0.42 : 0.24) * s;
    }
    legs[c] = u => {
      u = (u + phase) % 1;
      let r,
        toe,
        down = u <= duty;
      if (down) {
        r = st(u);
        toe = Math.max(0, -r.pitch);
      } else {
        const t = (u - duty) / sw,
          lift = (run ? 0.1 : 0.012) * s * (Q ? o.lift - 1 : o.lift) * Math.sin(Math.PI * t) ** 2;
        const pt = Q ? Q.sw(t) : t < 0.5 ? herm(off, mid, pr, 12, t * 2) : herm(mid, hs, 12, 0, t * 2 - 1),
          p = add(
            [0, 1, 2].map(i => herm(A[i], Z[i], va[i], vz[i], t)),
            b2a(pt),
          );
        p[1] += lift;
        if (Q) {
          p[1] += Q.ry(t) * lr;
          p[2] += Q.rz(t) * (Z[2] - A[2]);
          const d =
              (sty ? 0.03 : back ? 0.03 : 0.02) *
                cl *
                Math.sin(Math.PI * t) ** (sty ? 0.6 : back ? 0.5 : 0.7) -
              (sub(p, b2a(pt))[1] - b0[1]),
            e = 0.004 * s * Math.sin(Math.PI * t);
          p[1] += (d + Math.hypot(d, e)) / 2;
        } // Schuhe brauchen etwas mehr Bodenfreiheit als der gemessene Ballen
        toe = -off * (1 - (Q ? sm(0, 0.4, t) : sm(0.06, 0.5, t)));
        if (Q) {
          // Zehenspitze frei halten: kurz nach dem Abheben bleiben die Zehen gebeugt, danach hebt sich der Fuss etwas mehr
          const L = (toeLen[c] > 0.02 * s ? toeLen[c] : 0.068 * s) + 0.012 * s,
            gap = () => (sub(p, b2a(pt))[1] - b0[1] - 0.014 * cl * sm(0, 0.09, t)) / L;
          toe += 14 * Math.sin(Math.PI * t) ** 2;
          const d = (Math.sin(clamp(-pt - toe, 0, 90) * D) - gap()) * L,
            e = 0.006 * s;
          p[1] += (sm(0.08, 0.4, t) * (1 - sm(0.8, 1, t)) * (d + Math.hypot(d, e))) / 2;
          toe = Math.max(toe, Math.min(62, -pt - gap() / D));
        }
        if (toeLen[c] && !Q)
          p[1] += Math.max(
            0,
            (run ? 0.05 : 0.012) * s * Math.sin(Math.PI * t) +
              toeLen[c] * Math.sin((-pt - toe) * D) -
              (sub(p, b2a(pt))[1] - B[1]),
          ); // lange Zehen fremder Figuren schleifen sonst
        if (Q && !back) {
          // Bei langen Laufschritten das Bein im Schwung stärker anwinkeln.
          // Sonst zwingt der vorgestreckte Fuß das Becken für den ganzen Zyklus nach unten.
          if (run) {
            const tuck = 0.21 * sm(1.95, 2.7, stride / lr);
            p[2] *= 1 - tuck * sm(0, 0.25, t) * (1 - sm(0.84, 1, t));
          }
          // Am Boden dem Standfuß folgen. Erst in der Luft zur freien Schwungbahn wechseln.
          const toeOff = 1 - (1 - sm(0, 0.35, t)) ** 3;
          const release = toeOff * (1 - sm(run ? 0.91 : 0.8, 1, t));
          if (release < 1) {
            const planted = pose(zc + stride * (duty / 2 - (t < 0.5 ? u : u - 1)), pt);
            for (const axis of [0, 2]) p[axis] = lerp(planted[axis], p[axis], release);
          }
        }
        r = { p, pitch: pt };
      }
      // Das Knie folgt der Fußrichtung unabhängig von der Beugung im Sprunggelenk.
      return { ...r, toe, yaw, down, ...(Q && { pole: qrot(yaw, [0, 0, 1]) }) };
    };
  }
  return {
    speed: v,
    stride,
    duty: duty1,
    ...(Q1 && { reach: Q1.reach ?? (run ? 0.984 : 0.9975), cadence: Q1.T * Math.sqrt(lr), measured: kind }), // gemessen: Knie im Gehen fast gestreckt, im Rennen nie
    pose(u, i = 0) {
      if (Q1) {
        const P = { ...bodyAt(Q1, u, o, lr, dt, run), feet: { l: legs.l(u), r: legs.r(u) } },
          n = o.cycles ?? 1;
        // Beim Joggen das Knie schon vor dem Aufsetzen beugen. Die Lastübernahme
        // verteilt sich so auf den Anflug und die erste Hälfte der Stützphase.
        if (run) {
          const contact = Math.abs(u - Math.round(2 * u) / 2);
          P.hipY -= 0.008 * lr * o.bounce * (1 - sm(1.6, 2.2, v / Math.sqrt(lr))) * (1 - sm(0, 0.1, contact));
        }
        if (o.vary && n > 1) vary(P, i + u, n, o.vary, Q1.body);
        if (!sty?.wob || n < 2) return P;
        // Torkeln: die Bahn schwankt ueber mehrere Schritte, jeder Fuss setzt dort auf, wohin der Koerper gerade treibt, der Rumpf kippt und faengt sich
        const [wx, ws, wl] = sty.wob,
          swing = (t, a, b) => (Math.sin(TAU * (t / n + a)) + 0.75 * Math.sin(TAU * ((2 * t) / n + b))) / 1.4,
          path = t => wx * mood * lr * swing(t, 0, 0.3),
          t = i + u;
        for (const c of 'lr') {
          const d = c === 'l' ? 0 : 0.5,
            q = Math.floor(t + d),
            f = t + d - q,
            x = lerp(path(q - d + 0.3), path(q - d + 1.3), sm(duty1, 0.96, f));
          P.feet[c].p = add(P.feet[c].p, [x, 0, 0]);
        }
        P.hipX += path(t + 0.12);
        const a = P.angles,
          sd = ws * mood * swing(t, 0.55, 0.1),
          le = wl * mood * swing(t, 0.2, 0.75);
        for (const g of GROUPS.torso) a[g] = add(a[g], [le / 1.7, -sd / 1.7, 0]);
        a.head = add(a.head, [le * 0.5, sd * 0.4, 0]);
        return P;
      }
      const P = {},
        amp = clamp(v / 1.3 / Math.sqrt(lr), 0.3, 1.6),
        lo = run ? duty1 / 2 : (duty1 - 0.5) / 2 - 0.03,
        am = o.arms * amp;
      P.hipY = -(run ? 0.03 : 0.023 * amp) * s * o.bounce * Math.cos(4 * Math.PI * (u - lo));
      P.hipX = (run ? 0.012 : 0.022) * s * o.sway * cosn(u, duty1 / 2);
      const yaw = -7 * amp * cosn(u, 0),
        list = 3.5 * o.sway * cosn(u, 0.2),
        lean = o.lean + (run ? 9 : 2);
      const A = (P.angles = { hips: [lean * 0.3, list, yaw] });
      const cnt = [lean * 0.25, -list * 0.45, -yaw * 0.75];
      for (const n of GROUPS.torso) A[n] = cnt;
      A.neck = [-lean * 0.4, list * 0.15, -(yaw * -1.25) / 2];
      A.head = [-lean * 0.45 + 3, list * 0.15, -(yaw * -1.25) / 2];
      for (const c of 'lr') {
        const g = (c === 'l' ? 1 : -1) * -cosn(u, 0.03),
          g2 = (c === 'l' ? 1 : -1) * -cosn(u, 0.07);
        A['arm.' + c] = run ? [-6 + 30 * o.arms * g, 14 + o.out, 8] : [1 + 18 * am * g, 7 + o.out, 6];
        A['elbow.' + c] = run ? [88 + 14 * g2, 0, 0] : [15 + 8 * am * (1 + g2), 0, 0];
        A['hand.' + c] = [run ? 5 : 4 + 4 * g2, 0, 0];
        A['clav.' + c] = [3 * am * g, 0, 0];
      }
      P.feet = { l: legs.l(u), r: legs.r(u) };
      return P;
    },
  };
}
