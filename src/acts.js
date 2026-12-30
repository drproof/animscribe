// Kampf- und Koerperaktionen aus Regeln: ausholen, Gewicht verlagern, Huefte vor Schulter vor Arm, abfedern.
// Alle Haltungen sind eigene Schluesselposen in Grad, keine aufgenommenen Bewegungsdaten.
import { add, sub, clamp, lerp, qaxis, qmul, qrot } from './math.js';
import { around, yawQ } from './turn.js';
import { rebound } from './weapon.js';
import { stumbleKeys, sideKeys } from './balance.js';
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1e-9), 0, 1);
  return t * t * (3 - 2 * t);
};

// Kurve durch Schluessel [t, wert]: monoton-kubisch, an Umkehrpunkten waagrecht
function track(K) {
  K = K.filter((k, i) => i === K.length - 1 || K[i + 1][0] - k[0] > 1e-6); // gleiche Zeit: der letzte Schluessel gilt
  const n = K.length,
    d = K.slice(1).map((k, i) => (k[1] - K[i][1]) / (k[0] - K[i][0])),
    m = K.map((_, i) =>
      i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]),
    );
  return t => {
    if (t <= K[0][0]) return K[0][1];
    if (t >= K[n - 1][0]) return K[n - 1][1];
    let i = 0;
    while (K[i + 1][0] < t) i++;
    const h = K[i + 1][0] - K[i][0],
      u = (t - K[i][0]) / h,
      u2 = u * u,
      u3 = u2 * u;
    return (
      K[i][1] * (2 * u3 - 3 * u2 + 1) +
      m[i] * h * (u3 - 2 * u2 + u) +
      K[i + 1][1] * (3 * u2 - 2 * u3) +
      m[i + 1] * h * (u3 - u2)
    );
  };
}
// Ruhehaltung wie bei idle, damit die Clips ineinander uebergehen
const BASE = {
  hx: 0,
  hy: 0,
  hz: 0,
  hips: [1, 0, 0],
  torso: [2.4, 0, 0],
  neck: [-1, 0, 0],
  head: [1, 0, 0],
  ar: [2, 10, 8],
  al: [2, 10, 8],
  er: [15, 0, 0],
  el: [15, 0, 0],
  wr: [5, 0, 0],
  wl: [5, 0, 0],
  cr: [0, 0, 0],
  cl: [0, 0, 0],
  gr: 0.3,
  gl: 0.3,
  fl: [0, 0, 0, 0],
  fr: [0, 0, 0, 0],
  lie: 0,
  ready: 1,
};
const LAG = {
  torso: 0.02,
  neck: 0.035,
  head: 0.05,
  ar: 0.03,
  al: 0.05,
  er: 0.045,
  el: 0.07,
  wr: 0.06,
  wl: 0.09,
  cr: 0.02,
  cl: 0.03,
  gr: 0,
  gl: 0,
}; // Sekunden: Schwung laeuft von der Huefte nach aussen
const FLIP = {
    ar: 'al',
    al: 'ar',
    er: 'el',
    el: 'er',
    wr: 'wl',
    wl: 'wr',
    cr: 'cl',
    cl: 'cr',
    gr: 'gl',
    gl: 'gr',
    fl: 'fr',
    fr: 'fl',
  },
  MID = new Set(['hips', 'torso', 'neck', 'head']);
const mirror = P =>
  Object.fromEntries(
    Object.entries(P).map(([k, v]) => [
      FLIP[k] ?? k,
      k === 'hx'
        ? -v
        : MID.has(k)
          ? [v[0], -v[1], -v[2]]
          : k === 'fl' || k === 'fr'
            ? [v[0], v[1], v[2], -(v[3] ?? 0)]
            : v,
    ]),
  );

// keys: [t, Haltung]; fehlende Kanaele bleiben auf dem letzten Wert, null setzt auf die Ruhehaltung zurueck
function player(keys, T, out, lagK = 1) {
  const F = {};
  for (const k in BASE) {
    const vec = Array.isArray(BASE[k]),
      K = [];
    for (const [t, P] of keys) if (t === 0 || P.all || k in P) K.push([t, P[k] ?? BASE[k]]);
    const b = BASE[k],
      f = vec ? b.map((_, j) => track(K.map(([t, v]) => [t, v[j] ?? 0]))) : track(K);
    F[k] = vec ? t => f.map(g => g(t)) : f;
  }
  return t =>
    Object.fromEntries(
      Object.keys(BASE).map(k => [
        k,
        F[k](t - (t < T - 1e-9 ? (LAG[k] ?? 0) * lagK * (1 - sm(T - 0.25, T, t)) : 0)),
      ]),
    );
}
// Zielen: gesuchte Zusatzwinkel wachsen im Ausholen und gehen nach dem Treffer wieder weg
const REACH = { t2: [-56, 56], t1: [-24, 24], a0: [-52, 170], e0: [5, 140], a1: [-17, 120], c0: [-20, 23] };
const aimPose = (f, fix, t0, th, T, rear, hold) => t => {
  const q = { ...f(t) },
    w = sm(t0, th, t) * (1 - sm(th + hold, lerp(th, T, 0.9), t));
  if (w > 0)
    for (const [k, j, v] of fix.v)
      if (j === null) {
        q[k] += w * v;
        // Wer weiter vor geht, hebt hinten die Ferse mehr
        if (k === 'hz' && v > 0) q[rear] = q[rear].map((x, i) => (i === 2 ? x - 170 * w * v : x));
      } else {
        // Nicht ueber die Gelenkgrenzen hinaus zielen
        const [lo, hi] = REACH[k[0] + j] ?? [-1e9, 1e9];
        q[k] = q[k].map((x, i) => (i === j ? clamp(x + w * v, Math.min(x, lo), Math.max(x, hi)) : x));
      }
  if (q[rear][2] < -57) q[rear] = q[rear].map((x, i) => (i === 2 ? -57 : x)); // steiler stuenden die Zehen im Boden
  return q;
};
const FEET = new Set(['fl', 'fr', 'ready', 'lie']);
const blend = (a, b, w, keep) =>
  Object.fromEntries(
    Object.keys(a).map(k => [
      k,
      keep.has(k)
        ? a[k]
        : Array.isArray(a[k])
          ? a[k].map((v, j) => lerp(v, b[k][j] ?? 0, w))
          : lerp(a[k], b[k], w),
    ]),
  );
// Die Waffe bleibt am Ziel stehen oder prallt ab, wird dann auf dem Weg des Schlags zurueckgenommen und sinkt in die Ruhe
const HIPS = ['hips', 'hx', 'hy', 'hz'],
  BODY = new Set([...FEET, ...HIPS]),
  only = (q, keys) => Object.fromEntries(keys.map(k => [k, q[k]]));
function stopPose(f, plain, up, th, T, hard) {
  const back = plain(up),
    rest = plain(T),
    hold = hard ? 0.08 : 0.16,
    t1 = th + hold,
    t2 = lerp(t1, T, 0.55),
    t3 = lerp(t1, T, 0.4);
  return t => {
    if (t <= th) return f(t);
    // Huefte und Fuesse gehen gemeinsam zurueck, sobald die Waffe das Ziel verlaesst
    const go = f(t),
      hit = { ...f(th - rebound(t - th, hard)), ...only(go, [...FEET]) },
      hips = blend(only(hit, HIPS), only(go, HIPS), sm(t1, lerp(t1, T, 0.35), t), FEET);
    return { ...blend(blend(hit, back, sm(t1 - 0.05, t2, t), BODY), rest, sm(t3, T, t), BODY), ...hips };
  };
}
// Der Schlag geht durch das Ziel und wird darin kurz gebremst
const cutPose = (f, th, T) => t =>
  f(t <= th ? t : t - 0.022 * (1 - Math.exp(-(t - th) / 0.045)) * (1 - sm(th + 0.15, T, t)));
// ein Schritt: erst abheben, dann versetzen, kurz vor dem Aufsetzen schon am Ziel, damit die Sohle nicht schleift
const step = (k, t0, t1, A, B, h) =>
  [
    [0, 0],
    [0.2, 0.1],
    [0.5, 0.5],
    [0.8, 0.93],
    [1, 1],
  ].map(([u, m], i) => [
    t0 + (t1 - t0) * u,
    { [k]: A.map((v, j) => v + ((B[j] ?? 0) - v) * m + (j === 1 ? h * [0, 0.62, 1, 0.5, 0][i] : 0)) },
  ]);
const seq = K => K.sort((a, b) => a[0] - b[0]);
function toPose(q, s, foot, o, lr) {
  // [vor, hoch, Neigung, seitlich]: Zehen heben dreht um die Ferse, ueber 60 Grad Ballenstand strecken sich die Zehen wieder
  const ft = (f, [z, y, p, x = 0]) =>
    f(
      (y + (p > 0 ? 0.19 * Math.sin((p * Math.PI) / 180) : 0)) * lr,
      z * lr,
      p,
      clamp(-p, 0, 55) * (1 - sm(60, 105, -p)),
      x * lr,
    );
  const A = {
    hips: q.hips,
    neck: q.neck,
    head: q.head,
    'arm.r': [q.ar[0], q.ar[1] + o.out, q.ar[2]],
    'arm.l': [q.al[0], q.al[1] + o.out, q.al[2]],
    'elbow.r': q.er,
    'elbow.l': q.el,
    'hand.r': q.wr,
    'hand.l': q.wl,
    'clav.r': q.cr,
    'clav.l': q.cl,
  };
  for (const n of ['spine', 'spine1', 'spine2']) A[n] = q.torso.map(v => v / 3);
  return {
    angles: A,
    hipX: q.hx * lr,
    hipY: q.hy * lr,
    hipZ: q.hz * lr,
    grip: { l: q.gl, r: q.gr },
    lie: q.lie,
    ready: q.ready,
    feet: { l: ft(foot.l, q.fl), r: ft(foot.r, q.fr) },
  };
}

// Grundhaltung einer Figur (gebueckt, tief, Arme angehoben): liegt auf allen fertigen Bewegungen; g.stretch loest sie beim Absprung
export function applyStance(st, kind, g, lr) {
  const A = g.angles,
    w = (1 - (g.lie ?? 0)) * (1 - (g.stretch ?? 0)),
    h =
      (kind === 'pickup' ? 1 - 0.5 * clamp(-(g.hipY / lr + 0.1) * 4, 0, 1) : 1) *
      st.hunch *
      (1 - (g.lie ?? 0)) *
      (1 - 0.45 * (g.stretch ?? 0)),
    turn = (n, k, v) => {
      A[n] = [...(A[n] ?? [0, 0, 0])];
      A[n][k] += v;
    };
  for (const n of ['spine', 'spine1', 'spine2']) turn(n, 0, h / 3);
  turn('neck', 0, -h * 0.35);
  turn('head', 0, -h * 0.45);
  const low = kind === 'pickup' || kind === 'dodge' ? w * clamp(1 + (g.hipY / lr + 0.03) * 5, 0, 1) : w; // wer ohnehin tief geht, braucht die tiefe Grundhaltung nicht zusaetzlich
  g.hipY += st.low * lr * (1 - low);
  g.hipZ = (g.hipZ ?? 0) - (st.hunch * 0.0022 + st.low * 0.25) * lr * w;
  if (kind === 'jump') for (const c of 'lr') turn('arm.' + c, 1, st.hunch * 1.2);
  if (kind === 'sit') {
    const d = st.hunch * clamp((-g.hipY / lr) * 3, 0, 1);
    for (const c of 'lr') {
      turn('arm.' + c, 0, d * 0.4);
      turn('arm.' + c, 1, d * 0.6);
      turn('elbow.' + c, 0, d * 1.3);
    }
  } // gebueckt sitzen: Haende bleiben auf den Oberschenkeln
  const G = st.guard * w * ({ run: 0.25, jump: 0.4, stun: 0.25, death: 0.5 }[kind] ?? 1);
  if (G)
    for (const c of 'lr') {
      const a = A['arm.' + c],
        e = A['elbow.' + c],
        free =
          kind === 'hit'
            ? 0.5
            : kind === 'strike'
              ? g.ready
              : /^(jump|block|cast|greet|pickup|dodge)$/.test(kind)
                ? 1 - sm(0, 1, Math.max(Math.abs(a[0] - 2), Math.abs(a[1] - 10), Math.abs(e[0] - 15)) / 100)
                : 1;
      turn('arm.' + c, 0, 30 * G * free);
      turn('arm.' + c, 1, 12 * G * free);
      turn('arm.' + c, 2, 22 * G * free);
      turn('elbow.' + c, 0, 72 * G * free);
    }
  return g;
}

const r2 = v => Math.round(v * 100) / 100;
export const ACTS = {
  strike: {
    words: ['overhead', 'slash', 'thrust', 'kick'],
    opt: { power: 1, step: 1, height: 1, out: 0 },
    hand: true,
    at: true,
  },
  hit: { words: ['front', 'back', 'left', 'right', 'up', 'down'], opt: { power: 1, out: 0 } },
  stun: { words: [], opt: { power: 1, out: 0, droop: 0, stagger: 0, drag: 0, uneven: 0 } },
  death: { words: ['back', 'front'], opt: { out: 0 } },
  block: { words: [], opt: { power: 1, out: 0 } },
  dodge: { words: ['back', 'left', 'right'], opt: { distance: null, out: 0 } },
  stumble: { words: ['left', 'right', 'front', 'back'], opt: { distance: null, return: 0, line: 0, out: 0 } },
  sidestep: { words: ['left', 'right'], opt: { distance: null, steps: 1, out: 0 } },
  cast: { words: [], opt: { power: 1, out: 0 } },
  greet: {
    words: [],
    opt: { to: 0, times: null, power: 1, height: 1, stay: 0, out: 0 },
    hand: true,
  },
  pickup: { words: [], opt: { out: 0 }, hand: true },
  sit: { words: ['down', 'back', 'stay'], opt: { seat: null, look: 0, out: 0 } },
  turn: { words: ['left', 'right'], opt: { deg: 90, look: 1, about: 0, out: 0 } },
};

export function makeAct(kind, word, opt, T, rest, s, foot) {
  const o = { ...ACTS[kind].opt, ...opt },
    w = word ?? ACTS[kind].words[0],
    lr = rest['leg.l'][1] / 0.915,
    all = P => ({ ...P, all: true });
  const wrap = (f, info, extra) => ({
    speed: 0,
    act: true,
    drop: 0.005 * s,
    info,
    pose: u => toPose(f(u * T), s, foot, o, lr),
    ...extra,
  });
  if (kind === 'strike') {
    if (T < 0.6) throw new Error('strike needs at least 0.6s');
    if (w !== 'kick' && opt.height != null) throw new Error('height only works with strike kick');
    if (w === 'kick' && opt.at) throw new Error('at works with strike overhead|slash|thrust');
    if (w === 'kick') {
      // Tritt nach vorn: Gewicht aufs Standbein, Knie hoch, Huefte schiebt das Bein in den Stoss, schnell zurueckziehen, absetzen
      const p = clamp(o.power, 0.3, 1.5),
        hi = 0.42 + 0.22 * clamp(o.height ?? 1, 0, 1.6),
        ta = 0.15 * T,
        tb = 0.32 * T,
        tc = tb + 0.11,
        td = tc + 0.06,
        te = Math.max(td + 0.13, 0.58 * T),
        tf = Math.max(te + 0.15, 0.8 * T),
        G = {
          ar: [14, 32, -6],
          er: [92, 0, 0],
          wr: [-14, 0, 0],
          al: [54, 18, 16],
          el: [108, 0, 10],
          gr: 1,
          gl: 1,
        };
      const K = [
        [0, {}],
        [
          ta,
          {
            hx: 0.055,
            hy: -0.035,
            hz: -0.01,
            hips: [3, 0, 6],
            torso: [9, 0, 6],
            neck: [-3, 0, -4],
            head: [-3, 0, -6],
            ...G,
            ready: 0.4,
            fr: [-0.03, 0.02, -22, 0],
            fl: [0, 0, 0, 0],
          },
        ],
        [
          tb,
          {
            hx: 0.085,
            hy: -0.03,
            hz: 0.0,
            hips: [-6, 4, 10],
            torso: [14, -4, 8],
            neck: [-3, 0, -7],
            head: [-4, 0, -10],
            ...G,
            ready: 0,
            fr: [0.2, 0.44, -10, 0.02],
            fl: [0, 0, 0, 0],
          },
        ],
        [
          tc,
          {
            hx: 0.085,
            hy: -0.02,
            hz: 0.05 + 0.05 * p,
            hips: [-17 - 3 * p, 4, 22],
            torso: [10, -4, -4],
            neck: [2, 0, -6],
            head: [6, 0, -10],
            ar: [-14, 30, 4],
            er: [62, 0, 0],
            al: [48, 32, 14],
            el: [112, 0, 10],
            gr: 1,
            gl: 1,
            fr: [0.82 + 0.05 * p, hi, 34, 0.03],
          },
        ],
        [td, { hz: 0.06 + 0.05 * p, hips: [-18 - 3 * p, 4, 23], fr: [0.83 + 0.05 * p, hi, 36, 0.03] }],
        [
          te,
          {
            hx: 0.08,
            hy: -0.035,
            hz: 0.03,
            hips: [-3, 3, 12],
            torso: [14, -3, 4],
            neck: [-3, 0, -6],
            head: [-4, 0, -8],
            ...G,
            al: [44, 30, 12],
            el: [120, 0, 10],
            fr: [0.3, 0.3, -14, 0.02],
          },
        ],
        [
          tf,
          {
            hx: 0.02,
            hy: -0.05,
            hz: 0.06,
            hips: [5, 0, 8],
            torso: [12, 0, 6],
            ar: [30, 18, 12],
            er: [70, 0, -4],
            al: [36, 16, 12],
            el: [66, 0, 4],
            gr: 0.6,
            gl: 0.6,
            fr: [0.2, 0, 0, 0],
          },
        ],
        ...step('fr', tf + 0.04, T - 0.02, [0.2, 0, 0, 0], [0, 0, 0, 0], 0.035),
        [T, all({})],
      ];
      const m =
        opt.hand === 'l'
          ? seq(K).map(([t, q]) => [t, { ...mirror(q), ...(q.all && { all: true }) }])
          : seq(K);
      return wrap(
        player(m, T, o.out),
        `impact at ${(tc + 0.02).toFixed(2)}s, foot ${r2((hi + 0.1) * lr)}m high`,
        { impact: tc + 0.02, quick: true },
      );
    }
    const p = clamp(o.power, 0.3, 1.5),
      st = 0.3 * o.step,
      // Schwere Waffen: laenger ausholen, traeger beschleunigen, spaeter wieder in der Ruhe
      hv = o.heavy ?? 0,
      swing = 0.13 * (1 + 0.2 * hv),
      raw = 0.36 * T * (1 + 0.1 * hv) + 0.07 * p,
      t3 = o.grid ? Math.round((o.impact ?? raw + swing + 0.02) * o.grid) / o.grid - 0.02 : raw + swing,
      t2 = t3 - swing,
      t1 = t2 - 0.07 * p,
      t4 = t3 + 0.09 * (1 + 0.2 * hv),
      t5 = Math.max(t4 + 0.1, 0.68 * T),
      up = 0.5 * t1,
      // Beim weiten Ausfallschritt kommt hinten die Ferse hoeher
      heel = o.grid ? 1.35 + 0.9 * Math.max(0, o.step / 1.3 - 1) : 1,
      W = {
        overhead: [
          {
            hy: -0.03,
            hips: [2, 0, -6],
            torso: [4, 0, -10],
            neck: [-2, 0, 6],
            head: [0, 0, 8],
            ar: [75, 24, 0],
            er: [85, 0, 0],
            cr: [6, 6, 0],
            al: [24, 16, 8],
            el: [40, 0, 0],
          },
          {
            hy: -0.045,
            hz: -0.07,
            hips: [-7, 0, -16],
            torso: [-20, -4, -24],
            neck: [6, 0, 15],
            head: [8, 0, 20],
            ar: [146, 30, -6],
            er: [82, 0, 0],
            wr: [-24, 0, 0],
            cr: [10, 18, 0],
            al: [52, 26, 10],
            el: [48, 0, 0],
            cl: [8, 0, 0],
          },
          {
            hy: -0.13,
            hz: 0.13,
            hips: [15, 0, 14],
            torso: [36, 5, 20],
            neck: [-16, 0, -8],
            head: [-20, 0, -14],
            ar: [74, 12, 6],
            er: [10, 0, 0],
            wr: [-24, 0, 0],
            cr: [16, 0, 0],
            al: [-22, 30, 0],
            el: [52, 0, 0],
            cl: [-10, 0, 0],
          },
          {
            hy: -0.17,
            hz: 0.15,
            hips: [19, 0, 18],
            torso: [35, 7, 23],
            neck: [-18, 0, -9],
            head: [-24, 0, -16],
            ar: [66, 12, 10],
            er: [16, 0, 0],
            wr: [-34, 0, 0],
            al: [-34, 26, 0],
            el: [40, 0, 0],
          },
          {
            hy: -0.13,
            hz: 0.12,
            hips: [15, 0, 13],
            torso: [28, 5, 16],
            neck: [-14, 0, -6],
            head: [-18, 0, -12],
            ar: [58, 14, 10],
            er: [28, 0, 0],
            wr: [-14, 0, 0],
            al: [-20, 24, 0],
            el: [38, 0, 0],
          },
        ],
        slash: [
          {
            hy: -0.04,
            hips: [3, 0, -10],
            torso: [4, 0, -14],
            neck: [-2, 0, 9],
            head: [0, 0, 12],
            ar: [42, 46, 0],
            er: [70, 0, -25],
            cr: [0, 4, 0],
            al: [28, 16, 10],
            el: [48, 0, 0],
          },
          {
            hy: -0.07,
            hz: -0.05,
            hx: -0.03,
            hips: [2, 0, -26],
            torso: [-4, -5, -36],
            neck: [0, 0, 20],
            head: [2, 0, 30],
            ar: [66, 92, 0],
            er: [82, 0, -55],
            wr: [22, 0, 0],
            cr: [-14, 6, 0],
            al: [48, 6, 16],
            el: [66, 0, 0],
            cl: [10, 0, 0],
          },
          {
            hy: -0.12,
            hz: 0.1,
            hx: 0.01,
            hips: [8, 0, 18],
            torso: [16, 4, 16],
            neck: [-6, 0, -10],
            head: [-8, 0, -18],
            ar: [76, 22, 0],
            er: [8, 0, -78],
            wr: [-10, 0, 0],
            cr: [14, 0, 0],
            al: [-14, 34, 0],
            el: [62, 0, 0],
            cl: [-10, 0, 0],
          },
          {
            hy: -0.13,
            hz: 0.11,
            hx: 0.03,
            hips: [9, 0, 32],
            torso: [18, 6, 42],
            neck: [-7, 0, -18],
            head: [-9, 0, -30],
            ar: [70, -14, 0],
            er: [42, 0, -60],
            wr: [-30, 0, 0],
            cr: [18, 0, 0],
            al: [-34, 34, 0],
            el: [50, 0, 0],
          },
          {
            hy: -0.1,
            hz: 0.09,
            hx: 0.02,
            hips: [7, 0, 25],
            torso: [14, 4, 32],
            neck: [-5, 0, -13],
            head: [-7, 0, -23],
            ar: [56, -6, 0],
            er: [52, 0, -30],
            wr: [-14, 0, 0],
            al: [-24, 28, 0],
            el: [48, 0, 0],
          },
        ],
        thrust: [
          {
            hy: -0.05,
            hips: [4, 0, -8],
            torso: [6, 0, -10],
            neck: [-3, 0, 6],
            head: [-1, 0, 9],
            ar: [0, 18, 0],
            er: [80, 0, 0],
            al: [40, 12, 8],
            el: [50, 0, 0],
          },
          {
            hy: -0.1,
            hz: -0.09,
            hips: [3, 0, -22],
            torso: [2, 0, -28],
            neck: [-1, 0, 16],
            head: [1, 0, 25],
            ar: [-36, 22, 0],
            er: [116, 0, 0],
            wr: [-6, 0, 0],
            cr: [-16, 0, 0],
            al: [66, 8, 10],
            el: [34, 0, 0],
            cl: [12, 0, 0],
          },
          {
            hy: -0.17,
            hz: 0.19,
            hips: [12, 0, 22],
            torso: [18, 0, 26],
            neck: [-8, 0, -14],
            head: [-12, 0, -24],
            ar: [80, 6, 0],
            er: [6, 0, 0],
            wr: [0, 0, 0],
            cr: [22, 0, 0],
            al: [-30, 24, 0],
            el: [66, 0, 0],
            cl: [-14, 0, 0],
          },
          {
            hy: -0.18,
            hz: 0.205,
            hips: [13, 0, 24],
            torso: [20, 0, 29],
            neck: [-9, 0, -15],
            head: [-13, 0, -27],
            ar: [82, 5, 0],
            er: [4, 0, 0],
            al: [-34, 22, 0],
            el: [64, 0, 0],
          },
          {
            hy: -0.13,
            hz: 0.13,
            hips: [9, 0, 12],
            torso: [14, 0, 14],
            neck: [-6, 0, -8],
            head: [-8, 0, -13],
            ar: [52, 12, 0],
            er: [54, 0, 0],
            cr: [6, 0, 0],
            al: [-6, 18, 0],
            el: [66, 0, 0],
          },
        ],
      }[w];
    const amp = P =>
        Object.fromEntries(
          Object.entries(P).map(([k, v]) => [
            k,
            Array.isArray(v)
              ? v.map((x, j) =>
                  ['hips', 'torso', 'neck', 'head'].includes(k)
                    ? BASE[k][j] + (x - BASE[k][j]) * (0.55 + 0.45 * p)
                    : x,
                )
              : k[0] === 'h'
                ? v * (0.55 + 0.45 * p)
                : v,
          ]),
        ),
      P = W.map(amp);
    if (w === 'thrust' && o.armed)
      // Die Klinge zeigt schon beim Ausholen nach vorn und bleibt neben dem Rumpf
      for (const [i, out] of [
        [0, 8],
        [1, 16],
      ])
        P[i] = { ...P[i], wr: [-32, 0, 0], ar: [P[i].ar[0], P[i].ar[1] + out, P[i].ar[2] - 30 * i] };
    const K = [
      [0, {}],
      [up, { ...P[0], ready: 0.5, gr: 1, gl: 0.6 }],
      [t1, { ...P[1], ready: 0, gr: 1, gl: 0.7, fl: [0, 0, 0], fr: [0, 0, 0] }],
      [t2, { ...P[1], fl: [st * 0.25, st ? 0.05 : 0, 6 * !!st] }],
      [
        t3,
        {
          ...P[2],
          gr: 1,
          gl: 0.8,
          fl: [st, 0, 0],
          fr: [0, 0.03 * Math.max(0, p - 1), -20 * (0.4 + 0.6 * p) * heel],
        },
      ],
      [t4, { ...P[3], fr: [0, 0.03 * Math.max(0, p - 1), -26 * (0.4 + 0.6 * p) * heel], fl: [st, 0, 0] }],
      [t5, { ...P[4], ready: 0, gr: 1, gl: 0.5, fl: [st, 0, 0], fr: [0, 0, -16 * heel * heel] }],
      [t5 + (T - t5) * 0.5, { fl: [st * 0.5, st ? 0.045 : 0, -8 * !!st], fr: [0, 0, 0] }],
      [T, all({})],
    ];
    const m = opt.hand === 'l' ? K.map(([t, q]) => [t, { ...mirror(q), ...(q.all && { all: true }) }]) : K,
      f = player(m, T, o.out),
      th = t3 + 0.02;
    if (t1 < 0.18)
      throw new Error(`impact needs at least ${(th + 0.18 - t1 + 0.01).toFixed(2)}s to swing back`);
    if (t5 > T - 0.12)
      throw new Error(
        `strike with this weapon needs at least ${(Math.ceil((T + t5 - T + 0.2) * 10) / 10).toFixed(1)}s`,
      );
    if (!o.grid) return wrap(f, `impact at ${th.toFixed(2)}s`, { impact: th, quick: true });
    const fix = { v: [] },
      aimed = aimPose(f, fix, t1, th, T, opt.hand === 'l' ? 'fl' : 'fr', o.mode === 'through' ? 0 : 0.12),
      cut = o.mode ? cutPose(aimed, th, T) : aimed,
      g = /^(stop|bounce)$/.test(o.mode)
        ? stopPose(aimed, f, up, th, T, o.mode === 'bounce')
        : o.floor // die Waffe schlaegt nach dem Schlag auf dem Boden auf
          ? stopPose(cut, f, up, o.floor, T)
          : cut;
    return wrap(g, `impact at ${th.toFixed(2)}s`, { impact: th, quick: true, fix });
  }
  if (kind === 'hit') {
    // Stoss auf Feder und Daempfung: Rumpf sofort, Kopf und Arme schlagen nach
    if (T < 0.4) throw new Error('hit needs at least 0.4s');
    const p = clamp(o.power, 0.3, 1.6),
      V = {
        front: [-1, 0, 0],
        back: [1, 0, 0],
        left: [0, -1, 0],
        right: [0, 1, 0],
        up: [0.55, 0, -1],
        down: [-0.55, 0, 1],
      }[w],
      [f, r, v] = V,
      k = Math.min(1, T / 0.7);
    const pulse = (t, lag, rise = 0.085, over = 0.24) => {
      const x = Math.max(0, t - lag) / k;
      if (x <= 0) return 0;
      const a =
        x < rise
          ? Math.sin(((Math.PI / 2) * x) / rise) ** 1.4
          : Math.exp(-(x - rise) * 6.2) * (Math.cos((x - rise) * 9) * (1 - over) + over);
      return a * (1 - sm(T - 0.22, T, t));
    };
    const back = f < 0,
      st = 0.17 * p * k,
      t1 = 0.06 * k,
      t2 = 0.24 * k,
      t3 = T * 0.62,
      t4 = T * 0.92,
      sg = r || 0;
    const ft = (t, dz, dx) =>
      t < t1
        ? [0, 0, 0, 0]
        : t < t2
          ? (q => [dz * q, 0.04 * Math.sin(Math.PI * q), 0, dx * q])(sm(t1, t2, t))
          : t < t3
            ? [dz, 0, 0, dx]
            : t < t4
              ? (q => [dz * (1 - q), 0.035 * Math.sin(Math.PI * q), 0, dx * (1 - q)])(sm(t3, t4, t))
              : [0, 0, 0, 0];
    return wrap(
      t => {
        const a = pulse(t, 0) * p,
          b = pulse(t, 0.03) * p,
          c = pulse(t, 0.055, 0.1, 0.1) * p,
          d = pulse(t, 0.04, 0.11) * p,
          e = pulse(t, 0.07, 0.12) * p,
          hold = sm(t1, t2, t) * (1 - sm(t3, t4, t)),
          g = pulse(t, 0.1, 0.14, 0.3) * p,
          tw = back ? -14 : 10;
        const q = {
          ...BASE,
          hx: -0.075 * sg * a - 0.09 * p * sg * hold * k,
          hz: (0.085 * a + 0.1 * p * hold * k) * f,
          hy: -0.035 * g - 0.02 * hold + v * 0.05 * a - (v < 0 ? 0.1 * b : 0),
          hips: [1 + 7 * f * a, -7 * sg * a, tw * 0.4 * b * Math.abs(f) + 10 * sg * b],
          torso: [
            2.4 + (f < 0 ? 30 : 34) * f * b + (v < 0 ? 26 * b : v > 0 ? -8 * b : 0),
            -26 * sg * b,
            tw * b * Math.abs(f) + 20 * sg * b,
          ],
          neck: [-1 + 15 * f * c - (v < 0 ? -12 * c : 0) - 10 * f * (d - c), -12 * sg * c, 0],
          head: [1 + 19 * f * c + (v < 0 ? 12 * c : v > 0 ? -14 * c : 0), -16 * sg * c, 14 * sg * c],
          ar: [
            2 + (back ? 46 : -30) * d + (v < 0 ? 20 * d : 0),
            10 + 30 * d + (sg < 0 ? 14 * d : 0) + (v > 0 ? 20 * d : 0),
            8,
          ],
          al: [2 + (back ? 34 : -38) * e, 10 + 34 * e + (sg > 0 ? 14 * e : 0) + (v > 0 ? 20 * e : 0), 8],
          er: [15 + 46 * d, 0, 0],
          el: [15 + 54 * e, 0, 0],
          wr: [5 - 24 * g, 0, 0],
          wl: [5 - 28 * g, 0, 0],
          cr: [6 * f * b, 12 * b, 0],
          cl: [6 * f * b, 12 * b, 0],
          gr: 0.3 - 0.25 * d,
          gl: 0.3 - 0.25 * e,
        };
        if (f) q.fl = ft(t, st * f, 0);
        else if (r) q[r > 0 ? 'fr' : 'fl'] = ft(t, 0, -st * sg);
        return q; // Ausfallschritt
      },
      `knocked ${{ front: 'backward', back: 'forward', left: 'to its right', right: 'to its left', up: 'down', down: 'upward' }[w]}, peak at ${(0.085 * k).toFixed(2)}s`,
    );
  }
  if (kind === 'stun') {
    // Taumeln: Kopf kreist, Rumpf folgt spaeter, Arme haengen und pendeln nach
    const n = Math.max(1, Math.round(T / 2.2)),
      p = o.power,
      S = (t, k, ph) => Math.sin(2 * Math.PI * ((k * n * t) / T - ph)),
      C = (t, k, ph) => S(t, k, ph - 0.25);
    // stagger: Ausfallschritte. Kippt der Koerper zur Seite, setzt dieses Bein nach aussen und faengt ihn ab, das andere zieht nach. droop: Kopf und Schultern haengen
    const ease = x => x * x * (3 - 2 * x),
      ph = (u, a, b) => clamp((u - a) / (b - a), 0, 1),
      arc = (u, a, b) => Math.sin(Math.PI * ph(u, a, b)) ** 1.3,
      g = o.stagger,
      dr = o.droop,
      hold = (u, a, b, c, d) =>
        a < c ? ease(ph(u, a, b)) - ease(ph(u, c, d)) : 1 - ease(ph(u, c, d)) + ease(ph(u, a, b));
    const stagger = t => {
      const u = ((n * t) / T) % 1,
        l = hold(u, 0.06, 0.22, 0.8, 0.95),
        r = hold(u, 0.56, 0.72, 0.3, 0.45);
      return {
        fl: [
          0.03 + 0.11 * g * l,
          0.075 * g * arc(u, 0.06, 0.22) + 0.05 * g * arc(u, 0.8, 0.95),
          -10 * g * arc(u, 0.8, 0.95),
          0.02 + 0.13 * g * l,
        ],
        fr: [
          -0.05 + 0.12 * g * (r - 0.35),
          0.075 * g * arc(u, 0.56, 0.72) + 0.05 * g * arc(u, 0.3, 0.45),
          -10 * g * arc(u, 0.3, 0.45),
          -0.02 - 0.13 * g * r,
        ],
      };
    };
    return wrap(
      t => ({
        ...BASE,
        hx: (0.045 + 0.045 * g) * p * S(t, 1, 0),
        hz: -0.02 + 0.03 * g + 0.03 * p * C(t, 1, 0),
        hy: -0.075 - 0.035 * g + (0.012 + 0.018 * g) * p * S(t, 2, g ? 0.85 : 0.1),
        hips: [6 + 3 * dr + 3 * p * C(t, 1, 0.05), -3.5 * p * S(t, 1, 0.02), 5 * p * S(t, 1, 0.1)],
        torso: [22 + 16 * dr + 8 * p * C(t, 1, 0.1), -13 * p * S(t, 1, 0.08), 8 * p * S(t, 1, 0.16)],
        neck: [9 + 10 * dr + 9 * p * C(t, 1, 0.17), -9 * p * S(t, 1, 0.17), 4 * S(t, 1, 0.2)],
        head: [9 + 12 * dr + 12 * p * C(t, 1, 0.23), -13 * p * S(t, 1, 0.23), 9 * p * S(t, 1, 0.3)],
        ar: [14 - 11 * p * C(t, 1, 0.27), 12 + 9 * g - (6 + 7 * g) * p * S(t, 1, 0.22), 4],
        al: [10 - 11 * p * C(t, 1, 0.31), 12 + 9 * g + (6 + 7 * g) * p * S(t, 1, 0.25), 4],
        er: [16 - 8 * p * C(t, 1, 0.36), 0, 0],
        el: [14 - 8 * p * C(t, 1, 0.4), 0, 0],
        wr: [12 + 8 * C(t, 1, 0.45), 0, 0],
        wl: [12 + 8 * C(t, 1, 0.5), 0, 0],
        gr: 0.2,
        gl: 0.2,
        ...stagger(t),
      }),
      `${n} sway${n > 1 ? 's' : ''}`,
    );
  }
  if (kind === 'block') {
    // Unterarme schuetzen Kopf und Brust, der Aufprall schiebt den Koerper zurueck
    if (T < 1.1) throw new Error('block needs at least 1.1s');
    const p = clamp(o.power, 0.3, 1.6),
      t1 = 0.2,
      t2 = Math.max(0.42, 0.38 * T),
      t3 = t2 + 0.06,
      up = {
        hy: -0.075,
        hz: -0.03,
        hips: [5, 0, -14],
        torso: [15, 0, -12],
        neck: [2, 0, 9],
        head: [6, 0, 15],
        ar: [58, 17, 22],
        er: [108, 0, -30],
        wr: [-12, 0, 0],
        cr: [12, 8, 0],
        al: [74, 12, 20],
        el: [100, 0, 20],
        wl: [4, 0, 0],
        cl: [14, 8, 0],
        gr: 1,
        gl: 1,
      };
    const hit = {
      hy: -0.075 - 0.05 * p,
      hz: -0.03 - 0.07 * p,
      hips: [2, 0, -17],
      torso: [15 - 11 * p, 0, -15],
      neck: [4, 0, 9],
      head: [12, 0, 17],
      ar: [50, 19, 22],
      er: [114, 0, -30],
      al: [62, 14, 20],
      el: [110, 0, 20],
      cr: [2, 10, 0],
      cl: [2, 10, 0],
    };
    return wrap(
      player(
        seq([
          [0, {}],
          [
            t1 * 0.5,
            {
              hy: -0.04,
              hips: [3, 0, -6],
              torso: [8, 0, -5],
              ar: [40, 16, 18],
              er: [72, 0, 0],
              al: [46, 14, 16],
              el: [70, 0, 0],
              gr: 0.8,
              gl: 0.8,
            },
          ],
          [t1, up],
          [t1 + 0.1, up],
          [t2, up],
          [t3, hit],
          [t3 + 0.2, { ...up, hz: -0.05, hy: -0.085 }],
          [Math.max(t3 + 0.28, T - 0.42), up],
          [T - 0.33, { hy: -0.06 }],
          [T - 0.24, { hy: -0.05, ar: [40, 13, 18], er: [80, 0, -16], al: [48, 12, 16], el: [76, 0, 8] }],
          [T - 0.12, { hy: -0.025 }],
          [T, all({})],
          ...step('fl', 0.03, t1, [0, 0, 0, 0], [0.14, 0, 0, 0.02], 0.04),
          ...step('fr', t1, t1 + 0.16, [0, 0, 0, 0], [-0.12, 0, -8, -0.03], 0.035),
          [t3, { fr: [-0.12, 0, -14, -0.03] }],
          ...step('fl', T - 0.42, T - 0.24, [0.14, 0, 0, 0.02], [0, 0, 0, 0], 0.04),
          ...step('fr', T - 0.22, T - 0.03, [-0.12, 0, -8, -0.03], [0, 0, 0, 0], 0.035),
        ]),
        T,
        o.out,
      ),
      `guard up from ${t1.toFixed(2)}s, takes the blow at ${t2.toFixed(2)}s`,
      { impact: t2, quick: true },
    );
  }
  if (kind === 'dodge') {
    // Ausweichen: kurz in die Knie, abstossen, flach versetzen, federnd auffangen
    if (T < 0.6) throw new Error('dodge needs at least 0.6s');
    const far = 0.95 - 0.55 * clamp((Math.abs(rest['foot.r'][0]) - Math.abs(rest['leg.r'][0])) / lr, 0, 0.4);
    o.distance ??= r2(Math.min(o.reach ?? 0.6, Math.floor(far * 100) / 100 - 0.01) * lr);
    const d = o.distance / lr;
    if (!(d > 0.2 && d <= far))
      throw new Error(
        `dodge distance ${r2(0.21 * lr)}...${r2(Math.floor(far * lr * 100) / 100)} for these legs`,
      );
    const h = T / 0.9,
      a = 0.13 * h,
      b = 0.26 * h,
      c = 0.44 * h,
      e = 0.58 * h,
      g = 0.035,
      low = -0.13 - 0.05 * d;
    if (w === 'back')
      return wrap(
        player(
          seq([
            [0, {}],
            [
              a,
              {
                hy: -0.11,
                hz: -0.05,
                hips: [6, 0, 0],
                torso: [18, 0, 0],
                neck: [-6, 0, 0],
                head: [-8, 0, 0],
                ar: [-22, 16, 8],
                er: [36, 0, 0],
                al: [-22, 16, 8],
                el: [36, 0, 0],
              },
            ],
            [
              b,
              {
                hy: -0.045,
                hz: -0.42 * d,
                hips: [-2, 0, 0],
                torso: [16, 0, 0],
                neck: [-4, 0, 0],
                head: [-2, 0, 0],
                ar: [46, 34, 6],
                er: [44, 0, 0],
                al: [46, 34, 6],
                el: [44, 0, 0],
              },
            ],
            [
              c,
              {
                hy: low,
                hz: -0.93 * d,
                hips: [9, 0, 6],
                torso: [28, 0, 5],
                neck: [-10, 0, -3],
                head: [-16, 0, -5],
                ar: [58, 30, 10],
                er: [58, 0, 0],
                al: [60, 28, 10],
                el: [62, 0, 0],
              },
            ],
            [
              e,
              {
                hy: low - 0.03,
                hz: -1.0 * d,
                torso: [30, 0, 5],
                hips: [10, 0, 6],
                ar: [44, 22, 12],
                al: [46, 20, 12],
              },
            ],
            [
              T - 0.22 * h,
              {
                hy: -0.05,
                hz: -d,
                hips: [4, 0, 3],
                torso: [12, 0, 3],
                neck: [-4, 0, -2],
                head: [-4, 0, -2],
                ar: [20, 14, 10],
                er: [34, 0, 0],
                al: [20, 14, 10],
                el: [34, 0, 0],
              },
            ],
            [T, all({ hz: -d, fl: [-d, 0, 0, 0], fr: [-d, 0, 0, 0] })],
            ...step('fr', a, c, [0, 0, 0, 0], [-d - 0.16, 0, -20, -0.05], 0.085),
            [b, { fl: [0, 0, -30, 0] }],
            ...step('fl', b, e, [0, 0, -30, 0], [-d + 0.16, 0, 0, 0.04], 0.09),
            ...step('fr', T - 0.31 * h, T - 0.15 * h, [-d - 0.16, 0, -14, -0.05], [-d, 0, 0, 0], 0.035),
            ...step('fl', T - 0.16 * h, T, [-d + 0.16, 0, 0, 0.04], [-d, 0, 0, 0], 0.035),
          ]),
          T,
          o.out,
        ),
        `lands ${r2(o.distance)}m back at ${c.toFixed(2)}s`,
        { forward: -o.distance, quick: true },
      );
    const K = seq([
      [0, {}],
      [
        a,
        {
          hx: -0.05,
          hy: -0.12,
          hips: [5, -4, 0],
          torso: [14, 7, 0],
          neck: [-4, 0, 0],
          head: [-6, -2, 0],
          ar: [8, 30, 6],
          er: [52, 0, 0],
          al: [14, 14, 10],
          el: [58, 0, 0],
        },
      ],
      [
        b,
        {
          hx: 0.44 * d,
          hy: -0.06,
          hips: [4, 9, 0],
          torso: [12, 9, 0],
          neck: [-4, -5, 0],
          head: [-5, -9, 0],
          ar: [16, 52, 0],
          er: [34, 0, 0],
          al: [26, 30, 8],
          el: [62, 0, 0],
        },
      ],
      [
        c,
        {
          hx: 0.95 * d,
          hy: low,
          hips: [8, -5, 0],
          torso: [22, -9, 0],
          neck: [-7, 3, 0],
          head: [-10, 7, 0],
          ar: [26, 44, 4],
          er: [48, 0, 0],
          al: [34, 34, 8],
          el: [58, 0, 0],
        },
      ],
      [
        e,
        {
          hx: 1.02 * d,
          hy: low - 0.03,
          hips: [8, -6, 0],
          torso: [24, -8, 0],
          ar: [26, 30, 8],
          al: [30, 26, 10],
        },
      ],
      [
        T - 0.22 * h,
        {
          hx: d,
          hy: -0.05,
          hips: [3, -1, 0],
          torso: [10, -1, 0],
          neck: [-3, 0, 0],
          head: [-3, 1, 0],
          ar: [14, 14, 10],
          er: [32, 0, 0],
          al: [14, 14, 10],
          el: [32, 0, 0],
        },
      ],
      [T, all({ hx: d, fl: [0, 0, 0, d], fr: [0, 0, 0, d] })],
      ...step('fl', a, c, [0, 0, 0, 0], [0.03, 0, 0, d + 0.17], 0.085),
      [b, { fr: [0, 0, -30, 0] }],
      ...step('fr', b, e, [0, 0, -30, 0], [-0.02, 0, 0, d - 0.15], 0.06),
      ...step('fl', T - 0.31 * h, T - 0.15 * h, [0.03, 0, 0, d + 0.17], [0, 0, 0, d], 0.035),
      ...step('fr', T - 0.16 * h, T, [-0.02, 0, 0, d - 0.15], [0, 0, 0, d], 0.035),
    ]);
    return wrap(
      player(
        w === 'right' ? K.map(([t, q]) => [t, { ...mirror(q), ...(q.all && { all: true }) }]) : K,
        T,
        o.out,
      ),
      `lands ${r2(o.distance)}m to its ${w} at ${c.toFixed(2)}s`,
      { forward: 1e-9, quick: true },
    );
  }
  if (kind === 'stumble' || kind === 'sidestep') {
    const side = kind === 'sidestep',
      n = side ? o.steps : 1,
      least = side ? 0.7 * n : 1.2,
      [short, usual, far] = side
        ? [0.1 * n, 0.4 * n, 0.65 * n]
        : {
            left: [0.25, 0.5, 0.75],
            right: [0.25, 0.5, 0.75],
            front: [0.5, 0.9, 1.3],
            back: [0.3, 0.6, 0.85],
          }[w];
    if (!(n >= 1 && n % 1 === 0)) throw new Error('sidestep steps 1, 2, 3 ...');
    if (T < least) throw new Error(`${kind} needs at least ${r2(least)}s`);
    if ((o.return || o.line) && !/left|right/.test(w))
      throw new Error('return and line work with stumble left|right');
    o.distance ??= r2(usual * lr);
    const d = o.distance / lr;
    if (!(d >= short - 1e-9 && d <= far + 1e-9))
      throw new Error(`${kind} ${w} distance ${r2(short * lr)}...${r2(far * lr)} for these legs`);
    const { keys, caught } = side
        ? { keys: sideKeys(T, d, n, step) }
        : stumbleKeys(w === 'right' ? 'left' : w, T, d, !!o.return, step, !!o.line),
      K = seq(keys).map(([t, q]) =>
        w === 'right' ? [t, { ...mirror(q), ...(q.all && { all: true }) }] : [t, q],
      ),
      way = `${r2(o.distance)}m ${/left|right/.test(w) ? `to its ${w}` : w === 'back' ? 'back' : 'forward'}`;
    return wrap(
      player(K, T, o.out),
      side
        ? `steps ${way}`
        : `loses balance to the ${w}, caught at ${caught.toFixed(2)}s${o.return ? `, steps ${way} and returns` : `, ends ${way}`}`,
      { forward: w === 'front' ? o.distance : w === 'back' ? -o.distance : 1e-9, quick: true },
    );
  }
  if (kind === 'cast') {
    // Zauber: Haende sammeln an der Huefte, Koerper spannt sich, beide Handflaechen stossen nach vorn und halten
    if (T < 1) throw new Error('cast needs at least 1s');
    const p = clamp(o.power, 0.3, 1.5),
      t1 = 0.24 * T,
      t2 = 0.46 * T,
      t3 = t2 + 0.13,
      t4 = Math.max(t3 + 0.25, 0.74 * T),
      st = 0.26,
      f = q => 0.6 + 0.4 * p * q;
    return wrap(
      player(
        [
          [0, {}],
          [
            t1,
            {
              hy: -0.05,
              hz: -0.03,
              hips: [2, 0, -12],
              torso: [4, 0, -16],
              neck: [0, 0, 8],
              head: [3, 0, 14],
              ar: [6, 24, 30],
              er: [92, 0, 30],
              wr: [0, 25, 0],
              al: [34, 2, 44],
              el: [84, 0, 30],
              wl: [0, 25, 0],
              gr: 0.5,
              gl: 0.5,
            },
          ],
          [
            t2,
            {
              hy: -0.1,
              hz: -0.08,
              hips: [3, 0, -24 * f(1)],
              torso: [10, 0, -26 * f(1)],
              neck: [-1, 0, 14],
              head: [2, 0, 26],
              ar: [-16, 24, 30],
              er: [106, 0, 45],
              wr: [0, 45, 0],
              cr: [-10, 2, 0],
              al: [40, -8, 46],
              el: [92, 0, 45],
              wl: [0, 45, 0],
              cl: [12, 2, 0],
              fl: [st * 0.2, 0.035, 4],
              gr: 0.65,
              gl: 0.65,
            },
          ],
          [
            t3,
            {
              hy: -0.13,
              hz: 0.11,
              hips: [9, 0, 4],
              torso: [15 * f(1), 0, 4],
              neck: [-6, 0, -2],
              head: [-9, 0, -4],
              ar: [82, 2, 4],
              er: [14, 0, 74],
              wr: [0, 66, 0],
              cr: [16, 0, 0],
              al: [82, 2, 4],
              el: [14, 0, 74],
              wl: [0, 66, 0],
              cl: [16, 0, 0],
              fl: [st, 0, 0],
              fr: [0, 0, -18],
              gr: 0,
              gl: 0,
            },
          ],
          [
            t3 + 0.12,
            {
              hy: -0.12,
              hz: 0.09,
              hips: [6, 0, 3],
              torso: [8, 0, 3],
              ar: [84, 4, 4],
              er: [22, 0, 74],
              al: [84, 4, 4],
              el: [22, 0, 74],
              cr: [8, 0, 0],
              cl: [8, 0, 0],
              fl: [st, 0, 0],
              fr: [0, 0, -18],
            },
          ],
          [
            t4,
            {
              hy: -0.12,
              hz: 0.1,
              hips: [7, 0, 3],
              torso: [11, 0, 3],
              neck: [-5, 0, -2],
              head: [-7, 0, -3],
              ar: [82, 5, 4],
              er: [18, 0, 72],
              wr: [0, 60, 0],
              al: [82, 5, 4],
              el: [18, 0, 72],
              wl: [0, 60, 0],
              fl: [st, 0, 0],
              fr: [0, 0, -17],
            },
          ],
          [
            t4 + (T - t4) * 0.5,
            {
              hy: -0.05,
              hz: 0.05,
              hips: [3, 0, 0],
              torso: [5, 0, 0],
              ar: [36, 12, 8],
              er: [40, 0, 24],
              wr: [2, 14, 0],
              al: [34, 12, 8],
              el: [42, 0, 24],
              wl: [2, 14, 0],
              fl: [st * 0.5, 0.04, -6],
              fr: [0, 0, 0],
              gr: 0.2,
              gl: 0.2,
            },
          ],
          [T, all({})],
        ],
        T,
        o.out,
      ),
      `releases at ${t3.toFixed(2)}s, holds until ${t4.toFixed(2)}s`,
      { impact: t3 },
    );
  }
  if (kind === 'greet') {
    // Winken: erst der Blick, dann Brust und Gewicht, dann steigt die Hand mit haengendem Handgelenk; der Unterarm pendelt um den
    // Ellbogen, die Hand schleppt nach, jedes Pendeln ist etwas anders
    if (T < 1.6) throw new Error('greet needs at least 1.6s');
    const left = opt.hand === 'l',
      m = left ? -1 : 1,
      to = clamp(o.to, -100, 100) * m, // aus Sicht der rechten Hand, + = nach links
      p = clamp(o.power, 0.3, 1.6),
      hi = clamp(o.height, 0.5, 1.3),
      q = Math.abs(to) / 60,
      ta = Math.min(0.12 + 0.4 * Math.min(1, q), 0.2 * T),
      tb = ta + Math.min(0.62, 0.24 * T),
      down = o.stay ? 0 : Math.min(0.95, 0.3 * T),
      te = T - down,
      n = Math.max(1, Math.round(o.times ?? (te - tb) / 0.6)),
      beat = (te - tb) / n;
    if (beat < 0.4)
      throw new Error(`greet times ${n} needs at least ${(T + n * 0.4 - (te - tb) + 0.05).toFixed(1)}s`);
    const turn = k => ({
        hips: [1, 3.2 * lean * k, 0.18 * to * k],
        torso: [2.4 - 1.2 * k, 1.5 * k - 3.6 * lean * k, 0.46 * to * k],
      }),
      see = k => ({ neck: [-1, 0, 0.14 * to * k], head: [1 - 2 * k, 2.5 * k, 0.22 * to * k] }),
      lift = 53 + 16 * (hi - 1),
      // Gewicht: kurz auf das andere Bein, dann auf das Bein der Seite, zu der es geht; das entlastete Knie wird weich
      lean = (to > 5 ? 1 : -1) * Math.min(1, 0.55 + 0.45 * q),
      side = 0.036 * lean,
      raised = {
        ar: [44, lift, -40],
        er: [100, 0, 27],
        wr: [0, 8, 0],
        cr: [2, 13 * hi, 0],
        al: [-1, 11, 8],
        el: [18, 0, 0],
        gr: 0.08,
      },
      K = [
        [0, {}],
        [0.04 + 0.02 * q, see(0)],
        [Math.max(ta, 0.3) + 0.2, see(1.06)],
        [
          0.1 + 0.18 * Math.min(1, q),
          { ...turn(0), hips: [1, -2.4 * lean, 0], hx: -0.022 * lean, hy: -0.004 },
        ],
        [
          ta,
          {
            ar: [0, 9, 9],
            er: [16, 0, 0],
            wr: [6, 0, 0],
            cr: [0, -2, 0],
            al: [2, 10, 8],
            el: [15, 0, 0],
            gr: 0.3,
          },
        ],
        [Math.max(tb, 0.75) + 0.1, { ...turn(1), hx: side, hy: 0.002 }],
        [
          lerp(ta, tb, 0.5),
          { ar: [20, 25, -8], er: [66, 0, 10], wr: [4, -22, 0], cr: [2, 6 * hi, 0], gr: 0.25 },
        ],
        [tb, raised],
        [te, { ...raised, ...turn(1), ...see(1), hx: side * 0.85, hy: 0 }],
        ...(o.stay
          ? []
          : [
              [
                te + 0.48 * down,
                { ar: [22, 27, -10], er: [66, 0, 12], wr: [4, -14, 0], ...turn(0.62), ...see(0.8), gr: 0.2 },
              ],
              [T, all({})],
            ]),
      ],
      f = player(
        seq(left ? K.map(([t, x]) => [t, { ...mirror(x), ...(x.all && { all: true }) }]) : K),
        T,
        o.out,
      ),
      a = left ? 'al' : 'ar',
      e = left ? 'el' : 'er',
      w = left ? 'wl' : 'wr',
      plus = (v, i, d) => v.map((x, j) => (j === i ? x + d : x));
    return wrap(
      t => {
        const g = f(t),
          on =
            sm(lerp(ta, tb, 0.62), tb + 0.3 * beat, t) * (o.stay ? 1 : 1 - sm(te - 0.15, te + 0.3 * down, t));
        if (on <= 0) return g;
        // Phase je Schwung etwas ungleich, das letzte Pendeln faellt kleiner aus
        const swing = late => {
            const u = (t - tb - late) / beat,
              k = Math.floor(u),
              big = 1 + 0.12 * Math.sin(2.4 * k + 1) - 0.3 * sm(n - 1.4, n, u);
            return big * Math.sin(2 * Math.PI * (u + 0.045 * Math.sin(2.1 * u + 0.7)) - 0.6);
          },
          s1 = swing(0) * on * p,
          s2 = swing(0.17 * beat) * on * p,
          s0 = swing(-0.1 * beat) * on * p;
        return {
          ...g,
          [a]: plus(plus(plus(g[a], 2, -28 * s1), 1, 3 * s0), 0, -5 * s0),
          [e]: plus(g[e], 0, -18 * s1),
          [w]: plus(plus(g[w], 0, -27 * Math.tanh(0.8 * s2)), 1, 4 * s0),
          // die Schulter hebt sich mit jedem Schwung nach außen, die Brust geht mit
          [left ? 'cl' : 'cr']: plus(plus(g[left ? 'cl' : 'cr'], 1, 2.5 * s0), 0, 2 * s0),
          hx: g.hx - 0.004 * s0 * m,
          torso: plus(plus(g.torso, 1, -1.8 * s0 * m), 2, -1.8 * s0 * m),
          head: plus(plus(g.head, 1, 1.4 * s2 * m), 0, 0.8 * s1),
        };
      },
      `waves ${n} times ${r2(tb)}-${r2(te)}s${Math.abs(o.to) > 5 ? `, turned ${Math.abs(o.to)} to the ${o.to > 0 ? 'left' : 'right'}` : ''}${o.stay ? ', hand stays up' : ''}`,
    );
  }
  if (kind === 'pickup') {
    // Aufheben: ein Bein vor, tief in die Knie, der Arm haengt senkrecht zum Boden, die andere Hand stuetzt sich aufs Knie
    if (T < 1.4) throw new Error('pickup needs at least 1.4s');
    const t1 = 0.22 * T,
      t2 = 0.42 * T,
      t3 = 0.54 * T,
      arm =
        Math.hypot(...rest['elbow.r'].map((v, i) => v - rest['arm.r'][i])) +
        Math.hypot(...rest['hand.r'].map((v, i) => v - rest['elbow.r'][i])),
      deep = clamp((rest['arm.r'][1] - 1.32 * arm) / lr / 0.72, 0.35, 1.15),
      wide = clamp((Math.abs(rest['foot.r'][0]) - Math.abs(rest['leg.r'][0])) / lr, 0, 0.4),
      hip = 0.5 * (deep > 1 ? deep ** -5 : deep) * (1 - 0.45 * wide),
      K = [
        [0, {}],
        [
          t1 * 0.6,
          {
            hy: -0.04,
            hz: 0,
            hips: [8, 0, 4],
            torso: [12, 0, 6],
            neck: [6, 0, 0],
            head: [10, 0, -4],
            ar: [14, 12, 4],
            al: [10, 12, 6],
            fl: [0.12, 0.045, 0, 0.02],
          },
        ],
        [
          t1,
          {
            hy: -0.16,
            hz: 0.02,
            hips: [18, 0, 8],
            torso: [26, 0, 9],
            neck: [6, 0, -4],
            head: [12, 0, -6],
            ar: [40, 12 + 100 * wide, 0],
            er: [22, 0, 0],
            al: [34, 12, 8],
            el: [44, 0, 0],
            fl: [0.26, 0, 0, 0.03],
            fr: [0, 0, -14],
          },
        ],
        [
          t2,
          {
            hy: -hip,
            hz: 0.03,
            hips: [25, 0, 12],
            torso: [46 * deep, -5, 14],
            neck: [-4, 0, -6],
            head: [-4, 0, -10],
            ar: [80, 8 + 100 * wide, 0],
            er: [12, 0, 0],
            wr: [8, 0, 0],
            cr: [10, -8, 0],
            al: [62, 8, 10],
            el: [58, 0, 0],
            gr: 0.05,
            gl: 0.3,
            fl: [0.26, 0, 0, 0.03],
            fr: [-0.05, 0, -46 * deep],
          },
        ],
        [
          t3,
          {
            hy: -hip - 0.005,
            hips: [25, 0, 12],
            torso: [47 * deep, -5, 14],
            ar: [83, 8 + 100 * wide, 0],
            er: [14, 0, 0],
            gr: 1,
            fl: [0.26, 0, 0, 0.03],
            fr: [-0.05, 0, -46 * deep],
          },
        ],
        [
          0.74 * T,
          {
            hy: -0.13,
            hz: 0.05,
            hips: [12, 0, 5],
            torso: [18, 0, 5],
            neck: [4, 0, 0],
            head: [10, 0, -6],
            ar: [34, 10, 4],
            er: [66, 0, 0],
            wr: [0, 0, 0],
            cr: [0, 0, 0],
            al: [24, 12, 8],
            el: [30, 0, 0],
            gr: 1,
            fl: [0.26, 0, 0, 0.03],
            fr: [-0.02, 0, -18],
          },
        ],
        [
          0.88 * T,
          {
            hy: -0.03,
            hz: 0.02,
            hips: [3, 0, 0],
            torso: [6, 0, 0],
            head: [8, 0, -4],
            ar: [26, 9, 6],
            er: [80, 0, 0],
            al: [8, 11, 8],
            el: [18, 0, 0],
            fl: [0.12, 0.04, -4, 0.015],
            fr: [0, 0, 0],
            gr: 1,
          },
        ],
        [T, all({ ar: [18, 9, 6], er: [84, 0, 0], gr: 1 })],
      ];
    return wrap(
      player(
        opt.hand === 'l' ? K.map(([t, q]) => [t, { ...mirror(q), ...(q.all && { all: true }) }]) : K,
        T,
        o.out,
      ),
      `grips at ${t3.toFixed(2)}s, ends holding it in front of the chest`,
      { impact: t3 },
    );
  }
  if (kind === 'sit') {
    // Hinsetzen: Po nach hinten, Rumpf als Gegengewicht nach vorn, langsam absetzen, dann aufrichten; back = Fuesse ran, vorbeugen, erst dann hochdruecken; stay = sitzen und atmen
    if (T < (w === 'back' ? 1 : 1.2)) throw new Error(`sit needs at least ${w === 'back' ? 1 : 1.2}s`);
    const y0 = rest.hips[1] / lr,
      thigh = Math.hypot(...rest['knee.l'].map((v, i) => v - rest['leg.l'][i])) / lr,
      seat = o.seat ?? r2(0.485 * lr);
    if (seat < 0.3 * lr || seat > 0.75 * lr)
      throw new Error(`sit seat ${r2(0.3 * lr)}...${r2(0.75 * lr)} for these legs`);
    const hy = seat / lr + 0.13 - y0,
      hz = -Math.min(0.93 * thigh, Math.sqrt(Math.max(0.01, thigh ** 2 - Math.max(0, y0 + hy - 0.5) ** 2))),
      out = 0.03,
      L = { fl: [0.05, 0, 0, out], fr: [0.03, 0, 0, -out] };
    const SIT = {
      hx: 0,
      hy,
      hz,
      hips: [-6, 0, 0],
      torso: [9, 0, 0],
      neck: [-1, 0, 0],
      head: [0, 0, 0],
      ar: [22, 9, 16],
      al: [24, 9, 16],
      er: [51, 0, 0],
      el: [49, 0, 0],
      wr: [-14, 0, 0],
      wl: [-14, 0, 0],
      cr: [0, 0, 0],
      cl: [0, 0, 0],
      gr: 0.3,
      gl: 0.3,
      ...L,
      lie: 0,
      ready: 0,
    };
    const LEAN = {
        hy: hy * 0.52,
        hz: hz * 0.72,
        hips: [24, 0, 0],
        torso: [24, 0, 0],
        neck: [-9, 0, 0],
        head: [-8, 0, 0],
        ar: [36, 13, 12],
        al: [38, 13, 12],
        er: [30, 0, 0],
        el: [28, 0, 0],
        ...L,
      },
      TOUCH = {
        hy: hy + 0.012,
        hz: hz * 0.99,
        hips: [17, 0, 0],
        torso: [27, 0, 0],
        neck: [-9, 0, 0],
        head: [-9, 0, 0],
        ar: [38, 11, 14],
        al: [40, 11, 14],
        er: [40, 0, 0],
        el: [38, 0, 0],
        ...L,
      };
    const at = `seat top at ${r2(seat)}m, its front edge near z ${r2((hz + 0.3 * thigh + 0.06) * lr)}`,
      more = { seat: true, front: (hz + 0.3 * thigh + 0.06) * lr, fit: () => toPose(BASE, s, foot, o, lr) };
    if (w === 'stay') {
      const n = Math.max(1, Math.round(T / 3.6)),
        C = (t, k, p = 0) => Math.sin(2 * Math.PI * ((k * t) / T - p)),
        e = (t, a, b) => sm(a * T, b * T, t);
      return wrap(
        t => {
          const b = C(t, n),
            v = C(t, 1, 0.1),
            g =
              0.85 *
              o.look *
              (e(t, 0.12, 0.24) - e(t, 0.44, 0.56) - 0.7 * (e(t, 0.62, 0.72) - e(t, 0.88, 0.98)));
          return {
            ...SIT,
            hx: 0.006 * v,
            hips: [-6 - 0.4 * b, 0.8 * v, 0],
            torso: [9 - 1.4 * b, -1.2 * v, 6 * g],
            neck: [-1 + 0.5 * b, 0, 12 * g],
            head: [0.6 * b, 0.8 * v, 18 * g],
            ar: [22 + 0.5 * b, 9 + 0.6 * b, 16],
            al: [24 + 0.5 * b, 9 + 0.6 * b, 16],
            cr: [0, 1.2 * b, 0],
            cl: [0, 1.2 * b, 0],
          };
        },
        `sits and breathes, use loop; ${at}`,
        more,
      );
    }
    if (w === 'back') {
      const F2 = { fl: [-0.06, 0, 0, out], fr: [-0.1, 0, 0, -out] };
      return wrap(
        player(
          seq([
            [0, { ...SIT, all: true }],
            [
              0.16 * T,
              {
                hips: [2, 0, 0],
                torso: [18, 0, 0],
                neck: [-5, 0, 0],
                head: [-4, 0, 0],
                ar: [18, 13, 12],
                al: [20, 13, 12],
                er: [66, 0, 0],
                el: [64, 0, 0],
              },
            ],
            [
              0.36 * T,
              {
                ...TOUCH,
                hy: hy + 0.004,
                hz: hz * 0.96,
                hips: [22, 0, 0],
                torso: [32, 0, 0],
                ar: [30, 21, 6],
                al: [32, 21, 6],
                er: [58, 0, 0],
                el: [56, 0, 0],
                fl: F2.fl,
                fr: F2.fr,
              },
            ],
            [0.58 * T, { ...LEAN, hy: hy * 0.55, hz: hz * 0.55, hips: [27, 0, 0], torso: [24, 0, 0], ...F2 }],
            [
              0.8 * T,
              {
                hy: -0.05,
                hz: -0.06,
                hips: [8, 0, 0],
                torso: [10, 0, 0],
                neck: [-3, 0, 0],
                head: [-3, 0, 0],
                ar: [10, 11, 9],
                al: [10, 11, 9],
                er: [20, 0, 0],
                el: [20, 0, 0],
                ...F2,
              },
            ],
            [T, all({})],
            ...step('fl', 0.05 * T, 0.2 * T, L.fl, F2.fl, 0.025),
            ...step('fr', 0.17 * T, 0.33 * T, L.fr, F2.fr, 0.025),
            ...step('fl', 0.8 * T, 0.92 * T, F2.fl, [0, 0, 0, 0], 0.025),
            ...step('fr', 0.88 * T, T, F2.fr, [0, 0, 0, 0], 0.025),
          ]),
          T,
          o.out,
        ),
        `leaves the seat at ${(0.38 * T).toFixed(2)}s, ends like idle; ${at}`,
        more,
      );
    }
    return wrap(
      player(
        seq([
          [0, {}],
          [
            0.12 * T,
            { hy: -0.02, hz: -0.02, hips: [5, 0, 2], torso: [7, 0, 6], neck: [3, 0, 8], head: [6, 0, 10] },
          ],
          [
            0.24 * T,
            {
              hy: hy * 0.12,
              hz: hz * 0.24,
              hips: [15, 0, 0],
              torso: [15, 0, 2],
              neck: [-3, 0, 2],
              head: [0, 0, 3],
              ar: [16, 12, 10],
              al: [16, 12, 10],
              er: [22, 0, 0],
              el: [22, 0, 0],
            },
          ],
          [0.42 * T, LEAN],
          [0.64 * T, TOUCH],
          [0.72 * T, { ...TOUCH, hy: hy - 0.008, hz, hips: [10, 0, 0], torso: [24, 0, 0] }],
          [0.9 * T, { ...SIT, torso: [7, 0, 0], neck: [0, 0, 0] }],
          [T, { ...SIT, all: true }],
          ...step('fr', 0.02 * T, 0.14 * T, [0, 0, 0, 0], L.fr, 0.025),
          ...step('fl', 0.1 * T, 0.22 * T, [0, 0, 0, 0], L.fl, 0.025),
        ]),
        T,
        o.out,
      ),
      `sits at ${(0.64 * T).toFixed(2)}s; ${at}; go on with \`sit stay\` or \`sit back\``,
      more,
    );
  }
  if (kind === 'turn') {
    // Umdrehen auf der Stelle: Kopf zuerst, Brust und Huefte zusammen, der innere Fuss oeffnet, der aeussere zieht nach (Dauer, Schrittzahl und Drehrate nach 100STYLE)
    const k = w === 'right' ? -1 : 1,
      deg = o.deg,
      C = [0, 0, o.about];
    if (!(Math.abs(o.about) <= 0.4 * lr)) throw new Error(`turn ... about ${r2(-0.4 * lr)}..${r2(0.4 * lr)}`);
    if (!(deg >= 1 && deg <= 360)) throw new Error('turn left|right DEG with 1..360');
    if (T < Math.max(0.6, deg / 160))
      throw new Error(`turn ${w} ${deg} needs at least ${Math.max(0.6, deg / 160).toFixed(1)}s`);
    const inner = k > 0 ? 'l' : 'r',
      outer = k > 0 ? 'r' : 'l',
      order = Array.from({ length: 2 * Math.ceil(deg / 100) }, (_, i) =>
        (i % 2 === 1) !== o.about > 0.05 ? outer : inner,
      ),
      R = around(k * deg, T, order, o.about > 0.05 ? { apart: { [inner]: [outer, 20] } } : {}),
      lead = (u, d, m) => clamp(R.theta(u + d / T) - R.theta(u), -m, m);
    return {
      speed: 0,
      act: true,
      drop: 0.005 * s,
      turned: k * deg,
      heading: R.theta,
      pivot: o.about,
      info: `turns ${deg} degrees to the ${w} with ${R.steps} steps, ends like idle; the next clip in a chain goes on in the new direction`,
      pose: u => {
        const F = { l: R.foot('l', u), r: R.foot('r', u) },
          sw = F.l.h > 0 ? 'l' : 'r',
          h = F[sw].h,
          x = sw === 'l' ? -1 : 1,
          sp = clamp((R.theta(u + 0.02) - R.theta(u - 0.02)) / 0.04 / T / 110, -1.3, 1.3),
          a = Math.abs(sp),
          go = sm(0, 0.12, u) * (1 - sm(0.86, 1, u)),
          hd = lead(u, 0.19, 26) * o.look,
          ch = lead(u, 0.05, 8),
          st = (F[sw === 'l' ? 'r' : 'l'].a * Math.PI) / 180,
          e = 0.03 * h;
        const q = {
          ...BASE,
          hx: x * e * Math.cos(st),
          hz: -x * e * Math.sin(st) + 0.004 * a,
          hy: -0.012 * go - 0.008 * a * (1 - h),
          hips: [1 + 1.5 * go, -1.6 * x * h - 1.2 * sp, 0],
          torso: [2.4 + 1.5 * go, 1.6 * x * h, ch],
          neck: [-1, 0, (hd - ch) * 0.45],
          head: [1 + 1.5 * go, 0, (hd - ch) * 0.55],
        };
        q.al = [2 + 7 * sp + 5 * x * h, 10 + 3.5 * a, 8];
        q.ar = [2 - 7 * sp - 5 * x * h, 10 + 3.5 * a, 8];
        q.el = [15 + 6 * a, 0, 0];
        q.er = [15 + 6 * a, 0, 0];
        for (const c of 'lr') {
          const f = F[c],
            y = f.q,
            out = c === 'l' ? 1 : -1;
          q['f' + c] = [
            0.02 * f.h - (c === outer ? 0.05 : 0) * f.w,
            0.045 * f.h ** 1.2,
            f.h > 0 ? -24 * Math.sin(Math.PI * clamp(y / 0.62, 0, 1)) ** 1.2 : 0,
            out * (0.022 * f.h + (c === outer || o.about > 0.05 ? 0.05 : 0.025) * f.w),
          ];
        }
        const P = toPose(q, s, foot, o, lr);
        for (const c of 'lr') {
          const t = yawQ(F[c].a),
            f = P.feet[c],
            b = add(
              f.p,
              qrot(qmul(f.yaw, qaxis([1, 0, 0], -f.pitch)), sub(rest['toe.' + c], rest['foot.' + c])),
            );
          P.feet[c] = {
            ...f,
            p: add(add(C, qrot(yawQ(F[c].raw), sub(b, C))), qrot(t, sub(f.p, b))),
            yaw: qmul(t, f.yaw),
          }; /* Ballen bleibt stehen */
        }
        return P;
      },
    };
  }
  // Tod: getroffen, Knie geben nach, Fall, kleiner Nachprall. Am Ende liegt der Koerper still.
  if (T < 1.2) throw new Error('death needs at least 1.2s');
  const k = Math.min(1.25, T / 1.9),
    K =
      w === 'back'
        ? [
            [0, {}],
            [
              0.1 * k,
              {
                hz: -0.05,
                hy: -0.02,
                hips: [-5, 0, 4],
                torso: [-24, 0, 10],
                neck: [-8, 0, 0],
                head: [-14, 0, 0],
                ar: [34, 34, 0],
                al: [28, 38, 0],
                er: [58, 0, 0],
                el: [64, 0, 0],
                gr: 0.1,
                gl: 0.1,
              },
            ],
            [
              0.2 * k,
              {
                hz: -0.13,
                hy: -0.05,
                hips: [-4, 2, 7],
                torso: [-10, 3, 10],
                neck: [2, 0, 0],
                head: [2, 2, 0],
                ar: [40, 32, 0],
                al: [36, 36, 0],
                fr: [-0.17, 0.06, -14, -0.02],
              },
            ],
            [
              0.32 * k,
              {
                hz: -0.25,
                hy: -0.1,
                hips: [-3, 4, 8],
                torso: [14, 4, 8],
                neck: [10, 0, 0],
                head: [14, 4, 0],
                ar: [28, 26, 0],
                al: [26, 32, 0],
                er: [36, 0, 0],
                el: [40, 0, 0],
                fr: [-0.32, 0, 0, -0.03],
              },
            ],
            [
              0.5 * k,
              {
                hz: -0.42,
                hy: -0.3,
                hips: [-14, 6, 6],
                torso: [20, 7, 5],
                neck: [12, 0, 0],
                head: [18, 5, 0],
                ar: [46, 34, 0],
                al: [54, 40, 0],
                er: [26, 0, 0],
                el: [22, 0, 0],
                fl: [0.02, 0, 8, 0.01],
                fr: [-0.32, 0.006, 0, -0.03],
                lie: 0,
              },
            ],
            [
              0.68 * k,
              {
                hz: -0.64,
                hy: -0.62,
                hips: [-40, 6, 5],
                torso: [25, 5, 4],
                neck: [16, 0, 0],
                head: [20, 4, 0],
                ar: [66, 44, 0],
                al: [74, 50, 0],
                er: [18, 0, 0],
                el: [14, 0, 0],
                fl: [0.05, 0.05, 24, 0.03],
                fr: [-0.31, 0.02, 10, -0.04],
                lie: 0,
              },
            ],
            [
              0.8 * k,
              {
                hz: -0.74,
                hy: -0.8,
                hips: [-62, 4, 5],
                torso: [18, 4, 4],
                neck: [14, 0, 2],
                head: [14, 3, 2],
                ar: [64, 52, 0],
                al: [70, 58, 0],
                fl: [0.09, 0.05, 28, 0.04],
                lie: 0.6,
              },
            ],
            [
              0.95 * k,
              {
                hz: -0.78,
                hy: -0.83,
                hips: [-88, 2, 5],
                torso: [-3, 2, 3],
                neck: [-4, 0, 6],
                head: [-10, 2, 8],
                ar: [16, 60, 0],
                al: [18, 68, 0],
                er: [16, 0, 0],
                el: [12, 0, 0],
                fl: [0.13, 0.02, 24, 0.05],
                fr: [-0.28, 0, 8, -0.05],
                lie: 1,
              },
            ],
            [
              1.06 * k,
              {
                hy: -0.82,
                hips: [-84, 2, 5],
                torso: [6, 2, 3],
                neck: [5, 0, 8],
                head: [5, 3, 12],
                ar: [12, 62, 0],
                al: [14, 70, 0],
                er: [20, 0, 0],
                el: [18, 0, 0],
                fl: [0.16, 0.03, 26, 0.06],
              },
            ],
            [
              1.24 * k,
              {
                hy: -0.83,
                hz: -0.78,
                hips: [-88, 2, 5],
                torso: [-1, 2, 3],
                neck: [-2, 0, 14],
                head: [-5, 5, 24],
                ar: [4, 64, 0],
                al: [4, 72, 0],
                er: [12, 0, 0],
                el: [10, 0, 0],
                wr: [4, 0, 0],
                wl: [4, 0, 0],
                gr: 0.3,
                gl: 0.35,
                fl: [0.18, 0, 26, 0.07],
                fr: [-0.24, 0, 10, -0.07],
                lie: 1,
              },
            ],
            [1.6 * k, { head: [-6, 6, 34], fl: [0.2, 0, 28, 0.08], fr: [-0.2, 0, 12, -0.09] }],
          ]
        : [
            [0, {}],
            [
              0.1 * k,
              {
                hz: 0.04,
                hy: -0.02,
                hips: [6, 0, -4],
                torso: [26, 0, -8],
                neck: [6, 0, 0],
                head: [12, 0, 0],
                ar: [-24, 30, 0],
                al: [-30, 34, 0],
                er: [50, 0, 0],
                el: [56, 0, 0],
                gr: 0.1,
                gl: 0.1,
              },
            ],
            [
              0.32 * k,
              {
                hz: 0.02,
                hy: -0.14,
                hips: [2, 2, -4],
                torso: [10, 3, -5],
                neck: [10, 0, 0],
                head: [16, 0, 0],
                ar: [8, 18, 0],
                al: [4, 20, 0],
                er: [30, 0, 0],
                el: [34, 0, 0],
                fl: [0, 0.006, -34],
                fr: [0, 0.006, -40],
              },
            ],
            [
              0.58 * k,
              {
                hz: 0.32,
                hy: -0.4,
                hips: [6, 3, -4],
                torso: [22, 4, -5],
                neck: [12, 0, 0],
                head: [20, 3, 0],
                ar: [16, 18, 0],
                al: [12, 20, 0],
                er: [24, 0, 0],
                el: [26, 0, 0],
                fl: [0, 0.008, -58],
                fr: [0, 0.008, -64],
              },
            ],
            [
              0.8 * k,
              {
                hz: 0.46,
                hy: -0.43,
                hips: [26, 3, -4],
                torso: [28, 4, -4],
                neck: [4, 0, 0],
                head: [6, 3, 6],
                ar: [66, 28, 0],
                al: [60, 32, 0],
                er: [46, 0, 0],
                el: [50, 0, 0],
                fl: [0, 0.01, -92],
                fr: [0, 0.01, -98],
              },
            ],
            [
              1.06 * k,
              {
                hz: 0.95,
                hy: -0.8,
                hips: [84, 2, -3],
                torso: [-4, 2, -3],
                neck: [-22, 0, 12],
                head: [-18, 0, 30],
                ar: [120, 34, 0],
                al: [104, 44, 0],
                er: [66, 0, 0],
                el: [60, 0, 0],
                fl: [0, 0.035, -142],
                fr: [0, 0.035, -146],
                lie: 1,
              },
            ],
            [
              1.17 * k,
              {
                hz: 0.97,
                hy: -0.79,
                hips: [81, 2, -3],
                torso: [-14, 2, -3],
                neck: [-28, 0, 14],
                head: [-20, 0, 36],
                ar: [116, 36, 0],
                al: [98, 46, 0],
              },
            ],
            [
              1.34 * k,
              {
                hz: 0.98,
                hy: -0.8,
                hips: [87, 2, -3],
                torso: [-10, 2, -3],
                neck: [-22, 0, 20],
                head: [-20, 0, 42],
                ar: [112, 40, 0],
                al: [92, 50, 0],
                er: [60, 0, 0],
                el: [52, 0, 0],
                gr: 0.3,
                gl: 0.35,
                fl: [0, 0.035, -148],
                fr: [0, 0.035, -152],
                lie: 1,
              },
            ],
            [1.6 * k, { neck: [-22, 0, 21] }],
          ];
  return wrap(
    player(K, 1e9, o.out, 1),
    `on the ground from ${((w === 'back' ? 0.95 : 1.06) * k).toFixed(2)}s`,
    { falls: w },
  );
}
