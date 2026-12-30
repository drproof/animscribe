// Fluegel fuer Tiere: Skelett (Oberarm, Unterarm, drei Finger zu je zwei Gliedern), Flughaut, Falten und Schlag.
// Winkel: abd hebt den Fluegel, twist schwenkt ihn nach vorn, flex kippt die Vorderkante nach unten.
import { add, sub, mul, mix, lerp, norm, cross, dot, len, qmul, qaxis, qframe } from './math.js';
import { skinMesh } from './shapes.js';

const at = (p, l, phi) =>
  add(p, [l * Math.cos((phi * Math.PI) / 180), 0, l * Math.sin((phi * Math.PI) / 180)]);
const FINS = [
    [1.18, -22],
    [1.2, -55],
    [1.0, -86],
  ],
  NAMES = ['wing', 'wing1', 'fin1', 'fin1b', 'fin2', 'fin2b', 'fin3', 'fin3b'];
export const WING_JOINTS = [
  [
    'wing.',
    'spine2',
    'Wing',
    [1, 1, -1],
    [
      [-60, 60],
      [-75, 88],
      [-85, 50],
    ],
  ],
  [
    'wing1.',
    'wing.',
    'WingArm',
    [1, 1, -1],
    [
      [-35, 35],
      [-35, 35],
      [-40, 145],
    ],
  ],
  ...[1, 2, 3].flatMap(i => [
    [
      `fin${i}.`,
      'wing1.',
      `WingFinger${i}`,
      [1, 1, -1],
      [
        [-30, 30],
        [-40, 40],
        [
          [-150, 25],
          [-115, 30],
          [-85, 40],
        ][i - 1],
      ],
    ],
    [
      `fin${i}b.`,
      `fin${i}.`,
      `WingFinger${i}Tip`,
      [1, 1, -1],
      [
        [-25, 25],
        [-45, 45],
        [-35, 35],
      ],
    ],
  ]),
];
export function wingRest(J, root, size) {
  // ausgebreitete Ruhelage, waagrecht
  const e = at(root, 0.42 * size, -28),
    w = at(e, 0.62 * size, 22),
    P = { wing: root, wing1: e };
  FINS.forEach(([l, a], i) => {
    P[`fin${i + 1}`] = w;
    P[`fin${i + 1}b`] = at(w, l * size * 0.48, a);
    P[`fin${i + 1}t`] = at(at(w, l * size * 0.48, a), l * size * 0.52, a - 7);
  });
  for (const k in P) {
    J[k + '.l'] = P[k];
    J[k + '.r'] = [-P[k][0], P[k][1], P[k][2]];
  }
}
// Drehung je Gelenk fuer f = 0 (ausgebreitet) bis 1 (gefaltet): [flex, abd, twist]
const FOLD = {
  wing: [0, 62, -50],
  wing1: [0, 0, 122],
  fin1: [0, 0, -128],
  fin2: [0, 0, -93],
  fin3: [0, 0, -60],
  fin1b: [0, 0, 7],
  fin2b: [0, 0, 5],
  fin3b: [0, 0, 3],
};
export const foldAngles = f =>
  Object.fromEntries(Object.entries(FOLD).map(([k, a]) => [k, a.map((v, i) => v * (i === 1 ? f * f : f))]));

// Schlag: u = 0 oberer Umkehrpunkt. Abschlag gestreckt und schnell, Aufschlag angewinkelt; aussen laeuft alles nach.
export function flap(u, { amp = 40, mean = 10, sweep = 9, glide = 0 }) {
  const a = 1 - glide,
    w = x => {
      x = ((x % 1) + 1) % 1;
      return x < 0.55 ? x / 0.55 / 2 : 0.5 + (x - 0.55) / 0.45 / 2;
    },
    c = (x, p = 0) => Math.cos(2 * Math.PI * w(x - p)),
    s = (x, p = 0) => Math.sin(2 * Math.PI * w(x - p)),
    up = Math.max(0, -s(u, 0.04)) ** 1.5; // s > 0 im Abschlag
  const G = foldAngles(0.3 * up * a + 0.06);
  return {
    wing: [
      a * (11 * s(u) - 5),
      G.wing[1] * 0.3 + a * amp * c(u) + lerp(mean, 9, glide),
      G.wing[2] - a * sweep * c(u),
    ],
    wing1: [a * 6 * s(u, 0.05), a * (15 * c(u, 0.1) - 6 * up) - 3 * glide, G.wing1[2]],
    ...Object.fromEntries(
      [1, 2, 3].flatMap(i => [
        [`fin${i}`, [0, a * (6 * c(u, 0.13) + 9 * s(u, 0.06)) + 2 * glide, G['fin' + i][2]]],
        [`fin${i}b`, [0, a * 15 * s(u, 0.08) + 6 * glide, G[`fin${i}b`][2]]],
      ]),
    ),
  };
}
const curveK = (a, b, c, t) => (t < 0.48 ? mix(a, b, t / 0.48) : mix(b, c, (t - 0.48) / 0.52));
export function wingMeshes(J, by, H, size, cols, bodyPt) {
  // Fluegelarm mit Fingern und Flughaut, je Seite
  const out = [];
  for (const e of 'lr') {
    const P = n => J[n + '.' + e],
      I = n => by[n + '.' + e].i,
      r = v => v * H * (0.55 + 0.45 * size),
      pr = [],
      c = (n, a, b, ra, rb, col = cols.fur, k = 0.012) =>
        pr.push({ node: I(n), a, b, ra: r(ra), rb: r(rb), col, k: r(k) });
    c('wing', P('wing'), P('wing1'), 0.062, 0.042, cols.fur, 0.03);
    c('wing1', P('wing1'), P('fin1'), 0.042, 0.031, cols.fur, 0.02);
    for (const i of [1, 2, 3]) {
      c('fin' + i, P('fin' + i), P(`fin${i}b`), 0.024, 0.018);
      c(`fin${i}b`, P(`fin${i}b`), P(`fin${i}t`), 0.018, 0.0095, cols.fur, 0.004);
    }
    const d = e === 'l' ? 1 : -1,
      w = P('fin1');
    c('wing1', w, add(w, [0.03 * d * H, 0.02 * H, 0.1 * H * size]), 0.02, 0.0095, cols.dark, 0.01); // Daumenkralle
    for (const n of NAMES) {
      const nd = by[n + '.' + e];
      nd.segs = pr
        .filter(q => q.node === nd.i)
        .map(q => ({ a: sub(q.a, nd.rest), b: sub(q.b, nd.rest), ra: q.ra, rb: q.rb }));
    }
    const bone = skinMesh(pr, { cell: r(0.0145), k: r(0.012), tau: r(0.012) });
    out.push({ name: 'wingarm.' + e, mesh: bone, colored: true });
    // Flughaut: Linien von vorn nach hinten, jede als Punkte mit Gewichten, dazwischen gespannt
    const W = (...a) => {
        const m = new Map();
        for (const [n, v] of a) if (v > 1e-4) m.set(n, (m.get(n) ?? 0) + v);
        return [...m];
      },
      hip = by.hips.i,
      sp = by.spine.i,
      sp2 = by.spine2.i;
    const line = i => s => ({
      p: curveK(P('fin' + i), P(`fin${i}b`), P(`fin${i}t`), s),
      w: (t => W([I('fin' + i), 1 - t], [I(`fin${i}b`), t]))(Math.min(1, Math.max(0, (s - 0.38) / 0.2))),
    });
    const flank = s => {
      const b = bodyPt(s);
      b[0] *= d;
      return {
        p: b,
        w: W(
          [sp2, Math.max(0, 1 - s * 2.2)],
          [sp, s < 0.45 ? s * 2.2 : Math.max(0, 1 - (s - 0.45) * 1.8)],
          [hip, Math.max(0, (s - 0.45) * 1.8)],
        ),
      };
    };
    const f3 = line(3),
      mid = s => {
        const a = P('wing1'),
          z = mix(f3(1).p, flank(1).p, 0.5);
        return {
          p: mix(a, z, s),
          w: W(
            [I('wing'), 0.5 * (1 - s)],
            [I('wing1'), 0.5 * (1 - s)],
            ...f3(s).w.map(([n, v]) => [n, v * s * 0.5]),
            ...flank(1).w.map(([n, v]) => [n, v * s * 0.5]),
          ),
        };
      };
    const front = [s => ({ p: mix(P('wing'), P('wing1'), s), w: W([I('wing'), 1]) })],
      M = { pos: [], nrm: [], idx: [], J: [], W: [] },
      ns = 12,
      th = 0.0035 * H;
    const patch = (A, B, nt, sag) => {
      // zwei Lagen, damit die Haut von beiden Seiten sichtbar ist
      const grid = [];
      for (let i = 0; i <= ns; i++)
        for (let j = 0; j <= nt; j++) {
          const t = j / nt,
            k = 1 - sag * Math.sin(Math.PI * t),
            s = (i / ns) * k,
            a = A(s),
            b = B(s),
            m = new Map();
          for (const [n, v] of a.w) m.set(n, v * (1 - t));
          for (const [n, v] of b.w) m.set(n, (m.get(n) ?? 0) + v * t);
          const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4),
            sum = top.reduce((q, x) => q + x[1], 0);
          grid.push({
            p: mix(a.p, b.p, t),
            J: [0, 1, 2, 3].map(q => top[q]?.[0] ?? 0),
            W: [0, 1, 2, 3].map(q => (top[q]?.[1] ?? 0) / sum),
          });
        }
      for (const side of [1, -1]) {
        const o = M.pos.length;
        for (const g of grid) {
          M.pos.push(add(g.p, [0, side * th, 0]));
          M.nrm.push([0, side, 0]);
          M.J.push(g.J);
          M.W.push(g.W);
        }
        for (let i = 0; i < ns; i++)
          for (let j = 0; j < nt; j++) {
            const a = o + i * (nt + 1) + j,
              b = a + 1,
              c2 = a + nt + 1,
              e2 = c2 + 1;
            for (const t of [
              [a, b, c2],
              [b, e2, c2],
            ]) {
              const [x, y, z] = t.map(q => M.pos[q]),
                n = cross(sub(y, x), sub(z, x));
              if (len(n) < 1e-12) continue;
              M.idx.push(n[1] * side > 0 ? t : [t[0], t[2], t[1]]);
            }
          }
      }
    };
    patch(line(1), line(2), 7, 0.16);
    patch(line(2), f3, 7, 0.16);
    patch(f3, mid, 5, 0.08);
    patch(mid, flank, 5, 0.1);
    const lead = s => ({ p: mix(P('wing'), P('fin1'), s), w: W([I('wing'), 1 - s], [I('wing1'), s]) }),
      arm = s =>
        s < 0.45
          ? { p: mix(P('wing'), P('wing1'), s / 0.45), w: W([I('wing'), 1]) }
          : { p: mix(P('wing1'), P('fin1'), (s - 0.45) / 0.55), w: W([I('wing1'), 1]) };
    patch(lead, arm, 3, 0); // Vorderkante
    out.push({ name: 'membrane.' + e, mat: 'membrane', mesh: M });
  }
  return out;
}

// Fremde Flügel stehen in Ruhe irgendwie: hochgestellt, halb offen. Der eigene Flug ist für einen waagrecht ausgebreiteten
// Flügel geschrieben. Die Drehung je Seite, die den Flügel samt seiner Fläche in diese Lage bringt, seine Form bleibt: { 'wing.l': q }
export function wingAs(ext) {
  const J = ext.joints,
    out = {};
  for (const c of 'lr') {
    const names = ['wing.', 'wing1.', 'fin1.'].map(k => k + c),
      root = J[names[0]],
      hand = J[names[2]],
      own = [];
    for (const m of ext.meshes)
      m.pos.forEach((p, i) => {
        if (m.J[i].reduce((s, k, q) => s + (names.includes(k) ? m.W[i][q] : 0), 0) > 0.6) own.push(p);
      });
    const long = norm(sub(hand, root)),
      tip = own.reduce((a, p) => (dot(sub(p, root), long) > dot(sub(a, root), long) ? p : a), hand),
      line = norm(sub(tip, root)),
      r = sub(mul(own.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / Math.max(1, own.length)), root),
      // die Seite, zu der die Fläche hängt, ist die Hinterkante
      hang = own.length ? sub(r, mul(line, dot(r, line))) : [0, 0, -1],
      s = c === 'l' ? 1 : -1,
      phi = (-8 * Math.PI) / 180,
      q = qframe(line, len(hang) > 1e-4 ? hang : [0, 0, -1], [s * Math.cos(phi), 0, Math.sin(phi)], [0, 0, -1]);
    for (const k of names) out[k] = q;
  }
  return out;
}
// Angelegt klappt ein fremder Flügel in seiner gebauten Form nach hinten an den Körper: Netze mit Federn oder Haut aus einem
// Stück vertragen keinen scharfen Knick. turn: Winkel von wing1 (122 = ganz gefaltet, der Schlag selbst geht bis 45)
export const wingShut = turn => {
  const k = Math.min(1, Math.max(0, (turn / FOLD.wing1[2] - 0.38) / 0.62));
  return k * k * (3 - 2 * k);
};
export const shutPose = side => qmul(qaxis([0, 1, 0], side * 68), qaxis([0, 0, 1], side * -14));
