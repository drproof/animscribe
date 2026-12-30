// Freier Flug: In der Luft fällt der Schwerpunkt mit 9,8 m/s². Daran hängt, wie schnell ein Sprung auf einer kleineren Figur laufen muss.
import { MASS } from './figure.js';
import { add, mul } from './math.js';
import { readMotion } from './motion.js';

const NEXT = { arm: 'elbow', elbow: 'hand', leg: 'knee', knee: 'foot' },
  LONG = 0.2; // so lange muss ein Flug dauern, sonst ist die Messung zu ungenau

// Schwerpunkt aus den Gelenken: jeder Knochen wiegt in seiner Mitte
export function massCenter(p) {
  let c = [0, 0, 0],
    sum = 0;
  for (const k of Object.keys(p)) {
    const [name, side] = k.split('.'),
      m = MASS[name],
      to = NEXT[name] && p[NEXT[name] + '.' + side];
    if (!m || !p[k]) continue;
    c = add(c, mul(to ? mul(add(p[k], to), 0.5) : p[k], m));
    sum += m;
  }
  return mul(c, 1 / sum);
}

// L: je Bild Zeit t, Höhe y des Schwerpunkts und ob die Figur etwas berührt (on), gleichmäßig in der Zeit.
// Ergebnis je Flug: von t0 bis t1 fällt sie mit g
export function flights(L) {
  const out = [];
  for (let i = 0; i < L.length; i++) {
    if (L[i].on) continue;
    let k = i;
    while (k + 1 < L.length && !L[k + 1].on) k++;
    const part = L.slice(i, k + 1),
      whole = i > 0 && k + 1 < L.length;
    i = k;
    if (!whole || part.at(-1).t - part[0].t < LONG) continue;
    // Ausgleichsparabel um die Mitte des Flugs, die ungeraden Summen sind dort null
    const mid = (part[0].t + part.at(-1).t) / 2,
      S = [0, 0, 0],
      R = [0, 0];
    for (const q of part) {
      const u = (q.t - mid) ** 2;
      S.forEach((_, e) => (S[e] += u ** e));
      R.forEach((_, e) => (R[e] += q.y * u ** e));
    }
    out.push({
      t0: part[0].t,
      t1: part.at(-1).t,
      g: (-2 * (S[0] * R[1] - S[1] * R[0])) / (S[0] * S[2] - S[1] ** 2),
    });
  }
  return out;
}

// Flüge in einem Clip auf seinem eigenen Skelett, gemessen an den Gelenken
export function clipFlights(external, name) {
  const { at, dur } = readMotion(external, name),
    J = external.joints,
    // Fehlt der Figur der Zeh, hat er zwar einen Platz in der Ruhehaltung, aber keinen Weg
    p0 = at(0).p,
    feet = ['foot.l', 'foot.r', 'toe.l', 'toe.r'].filter(k => J[k] && p0[k]),
    L = [];
  for (let i = 0; i <= Math.round(dur * 30); i++) {
    const { p } = at(Math.min(dur, i / 30));
    L.push({ t: i / 30, y: massCenter(p)[1], low: feet.map(k => p[k][1] - J[k][1]) });
  }
  // Der Boden der Aufnahme liegt dort, wo die Füße am tiefsten sind
  const floor = feet.map((_, j) => Math.min(...L.map(q => q.low[j])));
  for (const q of L) q.on = q.low.some((v, j) => v - floor[j] < 0.03 * (J.head[1] / 1.6));
  return flights(L);
}
