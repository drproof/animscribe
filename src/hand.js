// Hände der eingebauten Figur: Fingergelenke, Haut und das Greifen eines Gegenstands.
import {
  add,
  sub,
  mul,
  cross,
  dot,
  dist,
  norm,
  mix,
  clamp,
  qaxis,
  qinv,
  qmul,
  qnorm,
  qrot,
  qfromto,
  slerp,
  D,
} from './math.js';
import { skinMesh } from './shapes.js';
import { palmFrame } from './weapon.js';
import { wantsShapes } from './fingers.js';
import { opposition, approach, fitDigits } from './opposition.js';

// Fingergelenke in Metern bei 1,75 m Größe: entlang der Hand, nach unten aus der Handfläche, zur Daumenseite. Das letzte ist die Fingerspitze.
const HAND = {
  thumb: [
    [0.02, 0.008, 0.021],
    [0.05, 0.017, 0.043],
    [0.077, 0.021, 0.058],
    [0.1, 0.022, 0.067],
  ],
  index: [
    [0.086, 0, 0.026],
    [0.127, 0.001, 0.031],
    [0.151, 0.003, 0.034],
    [0.171, 0.005, 0.036],
  ],
  middle: [
    [0.089, -0.001, 0.006],
    [0.134, 0, 0.008],
    [0.162, 0.002, 0.009],
    [0.183, 0.004, 0.01],
  ],
  ring: [
    [0.085, 0, -0.014],
    [0.126, 0.001, -0.016],
    [0.152, 0.003, -0.018],
    [0.172, 0.005, -0.019],
  ],
  pinky: [
    [0.077, 0.002, -0.032],
    [0.108, 0.003, -0.039],
    [0.127, 0.005, -0.043],
    [0.144, 0.007, -0.047],
  ],
};
// Halbe Dicke an Grundgelenk, Mitte, Endglied und Spitze
const THICK = {
  thumb: [0.0145, 0.0115, 0.01, 0.0085],
  index: [0.0105, 0.009, 0.008, 0.007],
  middle: [0.0105, 0.0092, 0.0082, 0.0072],
  ring: [0.0103, 0.0088, 0.0078, 0.0068],
  pinky: [0.0092, 0.0077, 0.0069, 0.006],
};
const NAME = {
    unreal: (f, i, c) => `${f}_0${i}_${c}`,
    vrm: (f, i, c) =>
      (c === 'l' ? 'left' : 'right') +
      (f === 'pinky' ? 'Little' : f[0].toUpperCase() + f.slice(1)) +
      (f === 'thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal'])[i - 1],
    mixamo: (f, i, c) =>
      `mixamorig:${c === 'l' ? 'Left' : 'Right'}Hand${f[0].toUpperCase() + f.slice(1)}${i}`,
  },
  place = (J, c, s) => {
    const out = norm(sub(J['hand.' + c], J['elbow.' + c]));
    return ([a, d, z]) => add(J['hand.' + c], add(mul(out, a * s), [0, -d * s, z * s]));
  };

export const fingerName = (naming, id) => {
  const [, f, i, c] = /^([a-z]+)(\d)\.([lr])$/.exec(id);
  return NAME[naming ?? 'mixamo'](f, i, c);
};

export function fingerJoints(J, s) {
  const out = {};
  for (const c of 'lr') {
    const at = place(J, c, s);
    for (const [f, L] of Object.entries(HAND))
      L.forEach((p, i) => (i < 3 ? (out[f + (i + 1) + '.' + c] = at(p)) : 0));
  }
  return out;
}

// Handteller als Körper am Gelenk hand.*, auch für die Prüfung auf Berührung
export function palmPrims(J, s, c, col) {
  const at = place(J, c, s),
    q = (a, b, ra, rb, k) => ({
      node: 'hand.' + c,
      a: at(a),
      b: at(b),
      ra: ra * s,
      rb: rb * s,
      col,
      k: k * s,
    });
  return [
    q([0.012, 0, 0.004], HAND.index[0], 0.0215, 0.0125, 0.012),
    q([0.012, 0, 0.002], HAND.middle[0], 0.0215, 0.0128, 0.012),
    q([0.012, 0, -0.002], HAND.ring[0], 0.021, 0.0125, 0.012),
    q([0.012, 0, -0.005], HAND.pinky[0], 0.0205, 0.0115, 0.012),
    // Daumenballen
    q([0.022, 0.006, 0.016], HAND.thumb[1], 0.017, 0.0125, 0.012),
  ];
}

// Haut: Handteller und jeder Finger als eigenes Netz, damit benachbarte Finger nicht zusammenwachsen
export function handMesh(J, by, s, c, col) {
  const at = place(J, c, s),
    hand = by['hand.' + c].i,
    size = { cell: 0.0052 * s, k: 0.005 * s, tau: 0.0035 * s },
    H = J['hand.' + c],
    wrist = {
      node: hand,
      a: mix(H, J['elbow.' + c], 0.12),
      b: add(H, mul(sub(H, J['elbow.' + c]), 0.03)),
      ra: 0.024 * s,
      rb: 0.0245 * s,
      col,
      k: 0.014 * s,
    },
    parts = [
      skinMesh([wrist, ...palmPrims(J, s, c, col).map(q => ({ ...q, node: hand }))], {
        ...size,
        tau: 0.01 * s,
      }),
    ];
  for (const [f, L] of Object.entries(HAND)) {
    const P = L.map(at),
      r = THICK[f].map(v => v * s),
      root = mix(P[0], H, 0.25);
    parts.push(
      skinMesh(
        [
          { node: hand, a: root, b: P[0], ra: r[0] * 0.95, rb: r[0], col },
          ...[0, 1, 2].map(i => ({
            node: by[f + (i + 1) + '.' + c].i,
            a: P[i],
            b: P[i + 1],
            ra: r[i],
            rb: r[i + 1],
            col,
          })),
        ],
        size,
      ),
    );
  }
  const all = { pos: [], nrm: [], J: [], W: [], col: [], idx: [] };
  for (const m of parts) {
    const n = all.pos.length;
    for (const k of ['pos', 'nrm', 'J', 'W', 'col']) if (m[k]) all[k].push(...m[k]);
    all.idx.push(...m.idx.map(t => t.map(i => i + n)));
  }
  return all;
}

// Die eingebaute Figur bekommt Fingerknochen, sobald eine Zeile sie braucht
export const wantsFingers = m =>
  m.figure.fingers !== undefined
    ? !!m.figure.fingers
    : m.clips.some(
        c =>
          wantsShapes(c) ||
          c.tracks.some(t => /^grip\.[lr]$/.test(t.node ?? '')) ||
          [...c.holds, ...c.grips].some(h => /^hand\.[lr]$/.test(h.by)),
      );

// Drehung eines Fingerglieds aus seinen Winkeln. Der Daumen dreht sich an der Wurzel zusätzlich unter die Handfläche.
export const fingerTurn = (n, angles, a = angles[n.name], share = 1) => {
  const q = qaxis(n.finger.axis, a);
  return n.finger.roll ? qmul(qaxis(n.finger.roll, (angles['roll.' + n.finger.c] ?? 0) * share), q) : q;
};

// So weit reicht der Daumen beim Greifen: Wurzel, Mitte, Endglied, dazu das Drehen unter die Handfläche
const THUMB = [
  [-25, 50],
  [-5, 50],
  [-5, 65],
  [-10, 80],
];

// Finger schließen, bis jedes Glied anliegt. gap(p) = Abstand eines Punktes der Ruhelage zur Oberfläche des Gegenstands.
// ends sammelt auf Wunsch die Enden der geschlossenen Glieder samt halber Dicke.
export function closeFingers(by, side, gap, external, ends = []) {
  const angles = {},
    free = [],
    all = [];
  for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
    const J = [1, 2, 3].map(i => by[f + i + '.' + side]).filter(Boolean);
    if (!J.length) continue;
    const R = J.map(n => n.rest),
      last = R.length > 1 ? sub(R.at(-1), R.at(-2)) : mul(sub(R[0], by['hand.' + side].rest), 0.3);
    R.push(add(R.at(-1), mul(last, 0.85)));
    const thick = J.map((n, i) => {
      if (n.thick) return n.thick;
      const d = [];
      for (const m of external?.meshes ?? [])
        m.pos.forEach((p, k) => {
          if (!m.J[k].some((j, q) => j === n.name && m.W[k][q] > 0.6)) return;
          const u = sub(R[i + 1], R[i]),
            t = clamp(dot(sub(p, R[i]), u) / dot(u, u), 0, 1);
          d.push(dist(p, add(R[i], mul(u, t))));
        });
      d.sort((a, b) => a - b);
      return (n.thick = d.length > 5 ? d[d.length >> 1] : 0.3 * dist(R[i], R[i + 1]));
    });
    const thumb = f === 'thumb',
      size = dist(R[0], R[1]) + dist(R[1], R.at(-1)),
      range = J.map((n, i) => (thumb ? THUMB[i] : [n.finger.lo, n.finger.hi])),
      base = J.map(n => qrot(qinv(n.M), n.finger.axis)),
      roll = thumb && J[0].finger.roll && qrot(qinv(J[0].M), J[0].finger.roll),
      // Punkte des Fingers für einen Satz Winkel, der letzte Wert ist das Drehen des Daumens
      chain = a => {
        const P = [R[0]];
        let X = roll ? qaxis(roll, a[J.length]) : [0, 0, 0, 1];
        J.forEach((_, i) => {
          X = qmul(X, qaxis(base[i], a[i]));
          P.push(add(P[i], qrot(X, sub(R[i + 1], R[i]))));
        });
        return P;
      },
      a = J.map((_, i) => clamp(i === 2 && !thumb ? 20 : 0, ...range[i]));
    if (roll) a.push(0);
    // Erst nacheinander schließen
    J.forEach((n, i) => {
      for (; a[i] < range[i][1]; a[i] += 2) {
        const P = chain(a);
        let d = 1e9;
        for (let k = 4; k <= 6; k++) d = Math.min(d, gap(mix(P[i], P[i + 1], k / 6)));
        if (d <= 0.8 * thick[i]) break;
      }
      if (a[i] >= range[i][1] && !thumb) free.push([n.name, i]);
      a[i] = Math.min(a[i], range[i][1]);
    });
    // Dann alle Glieder zusammen so legen, dass keines eintaucht oder absteht
    if (thumb || !free.some(([n]) => J.some(j => j.name === n))) {
      const span = roll ? [...range, THUMB[3]] : range,
        start = [...a],
        // Der Daumen stellt sich den Fingern gegenüber: unter die Handfläche statt daneben
        under = roll && norm(cross(roll, sub(R.at(-1), by['hand.' + side].rest))),
        [near, far] = ['index1.', 'pinky1.'].map(k => by[k + side]?.rest),
        beside = near && far && { dir: norm(sub(near, far)), at: mix(near, far, 0.8) },
        cost = b => {
          const P = chain(b);
          let s = 0;
          J.forEach((_, i) => {
            for (const u of [0.4, 0.7, 1]) {
              const e = (gap(mix(P[i], P[i + 1], u)) - 0.85 * thick[i]) / size;
              s += e < 0 ? 8 * e * e : Math.min(e, 0.4) ** 2 * (0.5 + i / 2);
            }
          });
          if (roll) {
            const tip = P.at(-1);
            s += 4e-6 * Math.max(0, b.at(-1) - 50) ** 2 - (0.04 * dot(sub(tip, P[0]), under)) / size;
            // Er bleibt auf der Seite des Zeigefingers und schlägt nicht zum kleinen Finger hinüber
            if (beside) s += 2 * Math.max(0, dot(sub(beside.at, tip), beside.dir) / size) ** 2;
          }
          // Mittel- und Endglied beugen sich gemeinsam, der Rest bleibt nah an der ersten Lösung
          if (b.length > 2 && J.length > 2) s += (roll ? 9e-6 : 3e-6) * (b[2] - 0.6 * b[1]) ** 2;
          return s + (roll ? 0 : 3e-7 * b.reduce((q, v, k) => q + (v - start[k]) ** 2, 0));
        },
        settle = from => {
          let a = from,
            c = cost(a);
          for (let step = 16; step >= 1; step /= 2)
            for (let round = 0, better = true; better && round < 6; round++) {
              better = false;
              for (let k = 0; k < a.length; k++)
                for (const d of [step, -step]) {
                  const b = [...a];
                  b[k] = clamp(b[k] + d, ...span[k]);
                  const e = cost(b);
                  if (e < c - 1e-9) {
                    a = b;
                    c = e;
                    better = true;
                  }
                }
            }
          return { a, c };
        },
        // Der Daumen hat mehrere Möglichkeiten, die beste zählt
        tries = [
          start,
          ...(roll && J.length > 2
            ? [0, 30, 60].flatMap(r => [-15, 10, 35].map(first => [first, 15, 15, r]))
            : []),
        ].map(settle);
      a.splice(0, a.length, ...tries.reduce((x, y) => (y.c < x.c - 1e-9 ? y : x)).a);
    }
    J.forEach((n, i) => (angles[n.name] = a[i]));
    if (roll) angles['roll.' + side] = a[J.length];
    all.push(() =>
      chain([...J.map(n => angles[n.name]), a[J.length] ?? 0])
        .slice(1)
        .forEach((p, i) => ends.push({ p, r: thick[i] })),
    );
  }
  // Ein Finger, der ins Leere greift, legt sich neben die anderen, statt sich zur Faust zu ballen
  const loose = new Set(free.map(([k]) => k));
  for (const [k, i] of free) {
    const L = ['index', 'middle', 'ring', 'pinky']
      .map(f => f + (i + 1) + '.' + side)
      .filter(q => q in angles && !loose.has(q))
      .map(q => angles[q]);
    if (L.length) angles[k] = Math.min(angles[k], Math.max(...L) + 8);
  }
  for (const f of all) f();
  return angles;
}

const ease = u => {
  const v = clamp(u, 0, 1);
  return v * v * (3 - 2 * v);
};

// Gegenstand samt fest verbundener Teile
export const things = (nodes, n) => {
  const ids = new Set([n.i]);
  for (const k of nodes) if (ids.has(k.parent)) ids.add(k.i);
  return nodes.filter(k => ids.has(k.i) && k.sdf);
};

// Abstand eines Punktes im Raum zur Oberfläche des Gegenstands in einem fertigen Bild
export const surface = (parts, f) => {
  const L = parts.map(n => ({ n, q: qinv(qmul(f.W[n.i], n.R)), p: f.p[n.i] }));
  return p => Math.min(...L.map(({ n, q, p: o }) => n.sdf(qrot(q, sub(p, o)))));
};

// Handmaß für diesen Gegenstand: Mitte, halbe Dicke, Greifpunkt vor der Handfläche
export function gripFrame(M, h) {
  const parts = things(M.nodes, h.n),
    box = h.n.geo?.ext ?? [0.03, 0.03, 0.03],
    size = [...box].sort((a, b) => a - b),
    // ext sind halbe Maße. Zwischen Daumen und Fingern liegt die mittlere Kantenlänge
    r = size[1];
  const f = palmFrame(M.by, h.h.name.at(-1), M.scale, Math.min(r, 0.05 * M.scale), M.external);
  const opposed = opposition(M, h, { parts });
  return {
    opposed,
    parts,
    r,
    // Mitte des Gegenstands gegenüber dem Handgelenk
    tip: add(mul(f.out, f.along), mul(f.palm, f.skin + r)),
    mid: qrot(h.n.R, h.n.geo?.off ?? [0, 0, 0]),
    long:
      size[2] > 1.6 * size[1]
        ? qrot(
            h.n.R,
            [0, 1, 2].map(i => (box[i] === size[2] ? 1 : 0)),
          )
        : null,
    ...f,
  };
}

// Von der Handfläche weg, so weit wie der Gegenstand dick ist
const awayFrom = (g, W, s) => mul(qrot(W, g.palm), -Math.min(g.r + 0.02 * s, 0.09 * s));

// Lage der Hand (X Drehung, p Handgelenk), in der der Gegenstand gut in ihr liegt. Ausgangspunkt ist ihre jetzige Lage.
// Mit to: wie die Hand steht, wenn sie den Gegenstand dort ablegt.
export function gripPose(M, h, F, to) {
  const g = h.grip,
    n = h.n,
    H = h.h,
    f = { W: M.nodes.map((_, i) => F.W[i]), p: to ? F.p.map((p, i) => (i === n.i ? to : p)) : F.p },
    c = add(f.p[n.i], qrot(f.W[n.i], g.mid)),
    gap = surface(g.parts, f),
    dir = v => qrot(f.W[H.i], v);
  if (g.opposed) return approach(g, h, f, c);
  let q = [0, 0, 0, 1];
  const bend = (from, to, most) => {
      const a = Math.acos(clamp(dot(from, to), -1, 1)) / D;
      if (a < 0.1) return;
      const t = qfromto(from, to);
      q = qnorm(qmul(a > most ? slerp([0, 0, 0, 1], t, most / a) : t, q));
    },
    now = v => qrot(q, dir(v));
  // Längliches liegt quer zu den Fingern
  if (g.long) {
    const l = qrot(f.W[n.i], g.long),
      up = now(g.up);
    bend(up, dot(l, up) < 0 ? mul(l, -1) : l, g.r < 0.025 * M.scale ? 28 : 22); // Dickes darf schräg in der Hand liegen, so weit knickt das Handgelenk nicht
  }
  // Was niedrig auf dem Boden oder einem Tisch liegt, wird von oben gegriffen: Unter ihm ist kein Platz für die Finger
  const under = supportOf(M, h, f, c, gap);
  if (under !== null && c[1] - under < g.r + 0.035 * M.scale) {
    const p = now(g.palm),
      flat = norm([p[0], 0, p[2]]),
      want = h.tilt ?? 0.75;
    if (-p[1] < want && Math.hypot(p[0], p[2]) > 1e-3)
      bend(p, norm([flat[0] * Math.sqrt(1 - want * want), -want, flat[2] * Math.sqrt(1 - want * want)]), 80);
  }
  // Rundes lässt sich von jeder Seite fassen, dabei zählt, wo das Handgelenk am wenigsten knickt
  if (h.turn) q = qnorm(qmul(qaxis(g.long ? qrot(f.W[n.i], g.long) : [0, 1, 0], h.turn), q));
  const palm = now(g.palm);
  // Von der Mitte zur Handfläche hin bis zur Oberfläche
  let s = 0;
  while (s < 0.4 * M.scale && gap(sub(c, mul(palm, s))) < 0) s += 0.002;
  const spot = extra => add(f.p[H.i], add(mul(now(g.out), g.along), mul(palm, g.skin + s + extra)));
  // Kleines auf dem Boden fassen die Fingerspitzen: Die Hand bleibt so hoch, dass die gekrümmten Finger nicht eintauchen
  if (under !== null && !to && h.extra === undefined) {
    h.extra = 0;
    for (; h.extra < 0.07 * M.scale; h.extra += 0.006 * M.scale) {
      const shift = sub(c, spot(h.extra)),
        world = p => add(add(f.p[H.i], shift), qrot(qmul(q, f.W[H.i]), sub(p, H.rest))),
        ends = [];
      closeFingers(M.by, H.name.at(-1), p => gap(world(p)), M.external, ends);
      if (Math.min(...ends.map(e => world(e.p)[1] - 0.6 * e.r)) > under - 0.012 * M.scale) break;
    }
  }
  return {
    X: qmul(q, F.X[H.i]),
    p: to ? sub(to, qrot(qmul(q, F.W[H.i]), h.rel.p)) : add(f.p[H.i], sub(c, spot(h.extra ?? 0))),
    arc: awayFrom(g, qmul(q, f.W[H.i]), M.scale),
  };
}

// Langes (Stange, Geländer, Stiel) wird dort gegriffen, wo die Hand es am leichtesten erreicht
export function slideGrip(M, h, F) {
  const g = h.grip;
  if (!g.long) return;
  const c = add(F.p[h.n.i], qrot(F.W[h.n.i], g.mid)),
    l = qrot(F.W[h.n.i], g.long),
    hand = add(F.p[h.h.i], qrot(F.W[h.h.i], g.tip)),
    // Einen kurzen Griff fasst man in der Mitte
    half = Math.max(...h.n.geo.ext),
    long = clamp((half - 0.15 * M.scale) / (0.25 * M.scale), 0, 1),
    room = Math.max(0, half - 0.05 * M.scale) * long;
  g.mid = add(g.mid, mul(g.long, clamp(dot(sub(hand, c), l), -room, room)));
}

// Festhalten: Die Hand bleibt am Griff, auch wenn er sich bewegt
export const clingPose = (h, F, s) => ({
  arc: awayFrom(h.grip, qmul(F.W[h.n.i], h.cling.W), s),
  X: qmul(qmul(F.W[h.n.i], h.cling.W), qinv(h.h.M)),
  p: add(F.p[h.n.i], qrot(F.W[h.n.i], h.cling.p)),
});

// Höhe dessen, worauf der Gegenstand liegt, oder null
function supportOf(M, h, f, c, gap) {
  let y = c[1];
  while (y > c[1] - 0.6 * M.scale && gap([c[0], y, c[2]]) < 0) y -= 0.002;
  if (y < 0.02) return 0;
  const own = new Set(h.grip.parts.map(n => n.i)),
    rest = M.nodes.filter(n => !n.fig && n.sdf && !own.has(n.i));
  if (!rest.length) return null;
  const around = surface(rest, f);
  return around([c[0], y - 0.01, c[2]]) < 0.005 ? y : null;
}

const yaw = ([x, , z]) => Math.atan2(x, z) / D;
const follow = (a, b) => 0.8 * (((yaw(b) - yaw(a) + 540) % 360) - 180);

// Nur nahe, waagerechte und feste Ablagen unter dem Ziel. Die Eingabe h.to
// bleibt erhalten, auch wenn derselbe Clip erneut gelöst wird.
export function planPlacement(M, h, f, shoulder, kept = false) {
  const g = h.n.geo,
    start = f.p[h.n.i],
    R = qmul(f.W[h.n.i], h.n.R),
    upright = q => qrot(q, [0, 1, 0])[1] > 1 - 1e-8;
  if (!upright(R) || g.off.some(v => v !== 0)) return null;
  const turn = clamp(follow(sub(start, shoulder), sub(h.to, shoulder)), -20, 20),
    end = qmul(qaxis([0, 1, 0], turn), R);
  let best = null;
  for (const n of M.nodes) {
    if (n.fig || n.parent !== -1 || n.joint !== 'fixed' || n.geo?.kind !== 'box') continue;
    const table = qmul(f.W[n.i], n.R);
    if (!upright(table)) continue;
    const [x, y, z] = n.geo.ext,
      centre = add(f.p[n.i], qrot(table, n.geo.off)),
      height = centre[1] + y + g.ext[1],
      drop = h.to[1] - height;
    if (drop < -1e-6 || drop > 0.15 * M.scale || (best && height <= best.p[1])) continue;
    const inv = qinv(table),
      local = qrot(inv, sub(h.to, centre)),
      axis = qrot(qmul(inv, end), [1, 0, 0]),
      c = Math.abs(axis[0]),
      s = Math.abs(axis[2]),
      [a, , b] = g.ext,
      dx = g.kind === 'ball' ? a : a * c + b * s,
      dz = g.kind === 'ball' ? b : a * s + b * c;
    if (Math.abs(local[0]) + dx > x + 1e-6 || Math.abs(local[2]) + dz > z + 1e-6) continue;
    best = { p: [h.to[0], height, h.to[2]], turn, support: n.name };
  }
  if (best && kept) best.p = [...h.to];
  // Konservativer horizontaler Hüllkreis auch während der Drehung.
  // Hindernisse zwischen Start und Ziel verlangen einen früheren Hub.
  if (best) {
    const radius = g.kind === 'ball' ? g.ext[0] : Math.hypot(g.ext[0], g.ext[2]),
      delta = sub(best.p, start),
      span = delta[0] ** 2 + delta[2] ** 2;
    for (const n of M.nodes) {
      if (n.fig || n.parent !== -1 || n.joint !== 'fixed' || n.geo?.kind !== 'box' || n.name === best.support)
        continue;
      const Q = qmul(f.W[n.i], n.R);
      if (!upright(Q) || span < 1e-8) continue;
      const centre = add(f.p[n.i], qrot(Q, n.geo.off)),
        d = sub(centre, start),
        u = (d[0] * delta[0] + d[2] * delta[2]) / span;
      if (u <= 0 || u >= 1) continue;
      const at = mix(start, best.p, u),
        [x, y, z] = n.geo.ext,
        rise = centre[1] + y + g.ext[1] - at[1];
      if (
        rise <= 0 ||
        rise > 0.28 * M.scale ||
        Math.hypot(at[0] - centre[0], at[2] - centre[2]) > radius + Math.hypot(x, z)
      )
        continue;
      best.clearance = Math.max(best.clearance ?? 0, rise + 0.025 * M.scale);
    }
  }
  return best;
}

// Unterwegs: Der Gegenstand hebt ab, zieht im Bogen zu seinem neuen Ort und bleibt aufrecht wie am Anfang
export function carryPose(h, u, s, shoulder) {
  const A = h.start,
    s1 = u * u * u * (10 - 15 * u + 6 * u * u),
    way = sub(h.place?.p ?? h.to, A.p),
    lift = clamp(0.3 * Math.hypot(way[0], way[2]), 0.05 * s, 0.18 * s),
    arc = Math.sin(Math.PI * s1) ** 0.8,
    ramp = clamp(Math.min(s1, 1 - s1) / 0.2, 0, 1),
    height = h.place?.clearance
      ? Math.max(lift, h.place.clearance) * ramp * ramp * (3 - 2 * ramp)
      : lift * arc,
    p = add(add(A.p, mul(way, s1)), [0, height, 0]),
    // Beim Gegenhalt ist die Hand am Objekt gebunden. Auch Quader dürfen dann
    // um die Hochachse mitdrehen, damit das Handgelenk nicht seitlich abknickt.
    from = (h.from ??= shoulder),
    turn = h.place
      ? s1 * h.place.turn
      : !h.carry || h.grip?.opposed || /^(cyl|cone|ball|cap)$/.test(h.n.geo?.kind)
        ? follow(sub(A.p, from), sub(p, shoulder))
        : 0,
    W = qmul(qmul(qaxis([0, 1, 0], turn), A.W), qinv(h.rel.W));
  return { X: qmul(W, qinv(h.h.M)), p: sub(p, qrot(W, h.rel.p)), arc: awayFrom(h.grip, W, s) };
}

// Becher, Glas, Dose: steht aufrecht und ist nicht viel höher als breit. So etwas trägt niemand am hängenden Arm, es liefe aus
export function staysLevel(h, W, s) {
  if (h.level !== undefined) return h.level > 0;
  const { kind, dims } = h.n.geo ?? {};
  if (!/^(cyl|cone)$/.test(kind)) return false;
  const [r, high] = dims;
  return high > 2 * r && high < 9 * r && high < 0.32 * s && qrot(W, [0, 1, 0])[1] > 0.97;
}

// Unterwegs mit so einem Ding: Es bleibt aufrecht vor dem Körper, der Unterarm liegt waagerecht, zuletzt geht es an seinen neuen Ort.
// body = { p, W } der Hüfte, since und left = Sekunden seit dem Nehmen und bis zum Abstellen
export function levelPose(h, body, since, left, s) {
  const A = h.start,
    ease = v => {
      const u = clamp(v, 0, 1);
      return u * u * u * (10 - 15 * u + 6 * u * u);
    },
    f = qrot(body.W, [0, 0, 1]),
    yaw = Math.atan2(f[0], f[2]) / D,
    Q = qaxis([0, 1, 0], yaw);
  h.base ??= { yaw, p: qrot(qinv(Q), sub(A.p, body.p)) };
  const W0 = qmul(qaxis([0, 1, 0], yaw - h.base.yaw), A.W),
    side = h.h.name.at(-1) === 'l' ? 1 : -1,
    own = sub(mul([side * 0.17, 0.17, 0.33], s), qrot(qmul(qinv(Q), W0), h.grip.mid)),
    u = ease(since / 0.9),
    // Erst anheben, dann heranziehen
    near = add(mix(h.base.p, own, u), [0, 0.07 * s * Math.sin(Math.PI * u), 0]);
  let p = add(body.p, qrot(Q, near));
  if (h.to) {
    const v = ease(1 - left / 0.9);
    p = add(mix(p, h.to, v), [0, 0.07 * s * Math.sin(Math.PI * v), 0]);
  }
  const W = qmul(W0, qinv(h.rel.W));
  return { X: qmul(W, qinv(h.h.M)), p: sub(p, qrot(W, h.rel.p)), arc: awayFrom(h.grip, W, s) };
}

// `hold DING hand.r von-bis`: Die Finger öffnen sich auf dem Weg zum Gegenstand, liegen beim Zugreifen an und lösen sich beim Loslassen.
// Läuft über die fertigen Bilder, denn an den Fingern hängt sonst nichts.
export function graspFingers(M, clip, frames, times) {
  const { by, nodes } = M;
  for (const h of [...clip.holds, ...(clip.grips ?? [])].sort((a, b) => a.t0 - b.t0)) {
    const c = h.h.name.at(-1),
      hand = h.h,
      fingers = nodes.filter(n => n.finger?.c === c),
      at = times.findIndex(t => t >= h.t0 - 1e-6),
      parts = things(nodes, h.n);
    if (!/^hand\.[lr]$/.test(hand.name) || !fingers.length || at < 0 || !parts.length) continue;
    const f0 = frames[at],
      gap = surface(parts, f0),
      closed = closeFingers(
        by,
        c,
        p => gap(add(f0.p[hand.i], qrot(f0.W[hand.i], sub(p, hand.rest)))),
        M.external,
      ),
      joint = n => +n.name.at(-3),
      open = n =>
        Math.max(n.finger.lo, closed[n.name] - (n.name[0] === 't' ? 24 : [26, 22, 14][joint(n) - 1])),
      start = h.t0 > 1e-6,
      end = h.t1 < times.at(-1) - 1e-6;
    h.fingers = closed;
    // Lage in der Hand für die Prüfung
    const g = (h.grip ??= gripFrame(M, h)),
      spot = add(hand.rest, add(mul(g.out, g.along), mul(g.palm, g.skin)));
    const opposed =
      g.opposed && fitDigits(M, h, p => gap(add(f0.p[hand.i], qrot(f0.W[hand.i], p))), HAND, THICK);
    h.palmGap = gap(add(f0.p[hand.i], qrot(f0.W[hand.i], sub(spot, hand.rest)))) - (h.extra ?? 0);
    // Je Finger seine Glieder samt Platz in der Liste
    const digits = Object.values(
      fingers.reduce((o, n, i) => ((o[n.name.slice(0, -3)] ??= []).push([n, i]), o), {}),
    );
    frames.forEach((f, k) => {
      const t = times[k],
        // shape: Anteil der Greifhaltung gegenüber der übrigen Bewegung, shut: wie weit die Hand dabei geschlossen ist
        shape = Math.min(
          start ? ease((t - h.t0 + 0.6) / 0.35) : 1,
          end ? 1 - ease((t - h.t1 - 0.15) / 0.45) : 1,
        );
      if (shape <= 0) return;
      const old = fingers.map(n => {
        const X = i => qmul(f.W[i], qinv(nodes[i].M));
        return qmul(qinv(X(n.parent)), X(n.i));
      });
      const lay = (n, i, curl) => {
        // Der Daumen legt sich zuletzt an und löst sich zuerst
        const late = n.name[0] === 't' ? 0 : 0.03,
          shut = Math.min(
            start ? ease((t - h.t0 + 0.2 + late) / 0.2) : 1,
            end ? 1 - ease((t - h.t1 - late) / 0.18) : 1,
          ),
          a = open(n) + (closed[n.name] - open(n)) * Math.max(shut, curl),
          fold =
            opposed && n.parent !== hand.i
              ? Math.min(start ? ease((t - h.t0 + 0.32) / 0.21) : 1, end ? ease((h.t1 + 0.37 - t) / 0.22) : 1)
              : 1,
          q = opposed
            ? slerp(old[i], opposed[n.name], shape * fold)
            : slerp(old[i], fingerTurn(n, closed, a, 0.8 + 0.2 * shut), shape),
          up = nodes[n.parent],
          X = qmul(f.W[up.i], qinv(up.M));
        if (opposed && n.parent === hand.i) {
          const opening = Math.max(start ? ease((h.t0 - t) / 0.09) : 0, end ? ease((t - h.t1) / 0.13) : 0);
          const thumb = n.name.startsWith('thumb');
          const active = !g.opposed.lateral || thumb || n.name.startsWith('pinky');
          const spread = active ? (thumb ? -28 : 28) * opening * shape : 0;
          const axis = qrot(hand.M, g.opposed.lateral ? [1, 0, 0] : cross(g.opposed.down, g.opposed.out));
          f.W[n.i] = qnorm(qmul(qmul(X, qmul(qaxis(axis, spread), q)), n.M));
        } else f.W[n.i] = qnorm(qmul(qmul(X, q), n.M));
        f.p[n.i] = add(f.p[up.i], qrot(f.W[up.i], sub(n.rest, up.rest)));
      };
      for (const L of digits) {
        const put = curl => L.forEach(([n, i]) => lay(n, i, curl)),
          deep = () => {
            const n = L.at(-1)[0],
              up = nodes[n.parent];
            return (
              f.p[n.i][1] + qrot(f.W[n.i], mul(sub(n.rest, up.rest), 0.85))[1] - 0.6 * (n.thick ?? 0) < 0
            );
          };
        put(0);
        // Offene Finger tauchen nicht in den Boden, sie bleiben so weit gebeugt wie nötig
        if (!M.ground || !deep()) continue;
        let lo = 0,
          hi = 1;
        for (let r = 0; r < 6; r++) {
          const m = (lo + hi) / 2;
          put(m);
          if (deep()) lo = m;
          else hi = m;
        }
        put(hi);
      }
    });
  }
}
