// Befunde für fertige Dateien, die man als unnatürlich sieht, ohne dass etwas ineinander steckt:
// Gelenke, die weiter abknicken als bei einem Menschen, und Hände, die beim Ausruhen knapp über Bein oder Tisch schweben.
import { sub, len, dot, qrot, qinv, qmul, qang } from './math.js';
import { under } from './expect.js';

const r2 = v => String(+v.toFixed(2)),
  deg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b) || 1)))) * 180) / Math.PI;

// Grenzen in Grad: In 303 aufgenommenen Bewegungen auf ihrer eigenen Figur liegt höchstens 1 von 150 darüber
const MAX = { hand: 105, foot: 95, back: 95 };

// Je Bild, wie weit Handgelenke, Füße und Rücken abknicken
export function bends(M, S) {
  const { by } = M,
    out = {},
    chest = by.spine2 ?? by.spine1 ?? by.spine;
  for (const c of 'lr') {
    const [e, h, m, k, f] = ['elbow', 'hand', 'middle1', 'knee', 'foot'].map(n => by[`${n}.${c}`]);
    if (e && h) {
      // Ohne Finger zeigt die Hand in der Ruhehaltung so weiter wie der Unterarm
      const tip = m ? sub(m.rest, h.rest) : sub(h.rest, e.rest);
      out[`hand.${c}`] = S.frames.map(F => deg(sub(F.p[h.i], F.p[e.i]), qrot(F.W[h.i], tip)));
    }
    if (k && f) out[`foot.${c}`] = S.frames.map(F => qang(F.W[k.i], F.W[f.i]));
  }
  if (by.hips && chest) out.back = S.frames.map(F => qang(F.W[by.hips.i], F.W[chest.i]));
  return out;
}

export function bendLines(M, S) {
  const out = {},
    tip = {
      hand: 'turn the palm back towards the line of the forearm, or bring the elbow behind the hand; in a roll let go earlier',
      foot: 'turn the foot with the shin',
      back: 'share the turn or bend with hips and legs',
    };
  for (const [name, V] of Object.entries(bends(M, S))) {
    const kind = name.split('.')[0],
      most = V.reduce((b, v, i) => (v > V[b] ? i : b), 0);
    if (V[most] <= MAX[kind]) continue;
    let a = most,
      b = most;
    while (a > 0 && V[a - 1] > MAX[kind]) a--;
    while (b < V.length - 1 && V[b + 1] > MAX[kind]) b++;
    (out[kind] ??= []).push(
      `${name} ${Math.round(V[most])}° at ${r2(S.times[most])} (t=${r2(S.times[a])}-${r2(S.times[b])})`,
    );
  }
  return Object.entries(out).map(
    ([kind, L]) => `BEND ${L.join(', ')}, people reach about ${MAX[kind] - 15}: ${tip[kind]}`,
  );
}

// Eine Hand, die mindestens .7 s ruhig 1,2 bis 5 cm über Bein oder Teil steht, sollte wohl darauf liegen
export function hoverLines(M, S) {
  const { by, scale } = M,
    out = [],
    T = S.times,
    parts = M.nodes.filter(n => !n.fig && !n.finger && n.samples?.length && n.parent < 0).map(n => n.name);
  for (const c of 'lr') {
    const hand = by[`hand.${c}`];
    if (!hand) continue;
    for (const what of [`leg.l`, 'leg.r', ...parts]) {
      const on = by[what];
      if (!on) continue;
      const P = S.frames.map(F => qrot(qinv(F.W[on.i]), sub(F.p[hand.i], F.p[on.i])));
      let best = null;
      for (let i = 0; i < P.length; ) {
        let j = i;
        while (j + 1 < P.length && len(sub(P[j + 1], P[i])) < 0.015 * scale) j++;
        if (T[j] - T[i] >= 0.7 && T[j] - T[i] > (best ? T[best[1]] - T[best[0]] : 0)) best = [i, j];
        i = Math.max(j, i + 1);
      }
      if (!best) continue;
      const near = under(M, hand.name, what),
        D = near
          ? [0.2, 0.5, 0.8].map(u => near(S.frames[Math.round(best[0] + u * (best[1] - best[0]))]))
          : [null];
      if (D.some(d => d === null || d < 0.012 * scale || d > 0.05 * scale)) continue;
      out.push(
        `HOVERS ${hand.name} rests ${(100 * Math.min(...D)).toFixed(1)}cm above ${what} t=${r2(T[best[0]])}-${r2(T[best[1]])}: lay it on, unless it is meant to float`,
      );
      break;
    }
  }
  return out;
}

// Klatschen: Beifall kommt im Mittel viermal je Sekunde, und Handgelenk und Finger geben beim Aufprall nach
export function clapLine(M, S) {
  const { by, scale } = M,
    [l, r] = ['l', 'r'].map(c => by[`hand.${c}`]);
  if (!l || !r) return null;
  const T = S.times,
    D = S.frames.map(F => len(sub(F.p[l.i], F.p[r.i])) / scale),
    hits = [];
  // Treffer: die Hände sind sich am nächsten und gehen davor und danach mindestens 6 cm auseinander
  let i = 0;
  while (i < D.length) {
    let k = i,
      far = D[i];
    for (; k < D.length && D[k] <= D[i] + 0.06; k++) if (D[k] < D[i]) i = k;
    for (let j = i; j >= 0 && T[i] - T[j] < 0.6; j--) far = Math.max(far, D[j]);
    if (k < D.length && far > D[i] + 0.06) hits.push(i);
    i = Math.max(k, i + 1);
    while (i + 1 < D.length && D[i + 1] >= D[i]) i++;
  }
  const near = Math.min(...hits.map(h => D[h])),
    claps = hits.filter(h => D[h] < near + 0.03 && D[h] < 0.28);
  let from = 0,
    best = [];
  for (let k = 1; k <= claps.length; k++)
    if (k === claps.length || T[claps[k]] - T[claps[k - 1]] > 1.2) {
      if (k - from > best.length) best = claps.slice(from, k);
      from = k;
    }
  if (best.length < 3) return null;
  const [a, b] = [best[0], best.at(-1)],
    every = (T[b] - T[a]) / (best.length - 1),
    bend = n => {
      const q = F => qmul(qinv(F.W[n.parent]), F.W[n.i]),
        L = S.frames.slice(a, b + 1).map(q);
      return Math.max(...L.map(x => qang(L[0], x)));
    },
    fingers = M.nodes.filter(n => n.finger).map(bend),
    stiff = [
      ...(Math.min(bend(l), bend(r)) < 8
        ? [`wrists (${Math.round(bend(l))}° l, ${Math.round(bend(r))}° r)`]
        : []),
      ...(fingers.length && Math.max(...fingers) < 5
        ? [`fingers (${Math.round(Math.max(...fingers))}°)`]
        : []),
    ];
  if (every < 0.4 && !stiff.length) return null;
  return `TIP CLAP ${best.length} claps, one every ${r2(every)}s${every < 0.4 ? '' : ': slow, applause is about .25s apart'}${stiff.length ? `; ${stiff.join(' and ')} stay stiff: let them swing 10-20° and lag behind the forearm` : ''}`;
}

// Kurze Schritte: Aufgenommene Menschen machen sie flach und schnell. Von Hand gebaute heben den Fuß oft hoch und lassen sich Zeit, das wirkt wie Staksen
export function stepLine(M, S) {
  const T = S.times,
    { by, scale } = M,
    found = [];
  if (!by['foot.l'] || !by['foot.r'] || !by['leg.l']) return null;
  for (const [c, d] of [
    ['l', 'r'],
    ['r', 'l'],
  ]) {
    const k = by[`foot.${c}`].i,
      o = by[`foot.${d}`].i,
      low = by[`foot.${c}`].rest[1],
      P = S.frames.map(F => F.p[k]),
      flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) / scale;
    let from = -1;
    P.forEach((p, i) => {
      const moves = p[1] > low + 0.025 * scale || (i && flat(p, P[i - 1]) / (T[i] - T[i - 1] || 1) > 0.15);
      if (moves && from < 0) from = i;
      if (moves || from < 0) return;
      const a = from,
        long = flat(p, P[a - 1] ?? p),
        high = (Math.max(...P.slice(a, i).map(q => q[1])) - low) / scale,
        time = T[i] - T[a];
      from = -1;
      if (!a) return;
      // Nur ein Schritt neben einem Fuß, der so lange steht: kein Sprung, keine Stufe, kein Tritt
      const other = S.frames.slice(a - 1, i + 1).map(F => F.p[o]),
        stands =
          Math.max(...other.map(q => q[1])) < by[`foot.${d}`].rest[1] + 0.12 * scale &&
          flat(other[0], other.at(-1)) < 0.05;
      if (stands && long > 0.08 && long < 0.35 && high > 0.08 && high < 0.25 && time > 0.42 && time < 1.2)
        found.push({
          t: T[a],
          text: `foot.${c} ${r2(T[a])}-${r2(T[i])} (${Math.round(100 * long)}cm long, ${Math.round(100 * high)}cm high)`,
        });
    });
  }
  if (!found.length) return null;
  found.sort((a, b) => a.t - b.t);
  return `TIP STEP short but high and slow: ${found
    .slice(0, 3)
    .map(f => f.text)
    .join(', ')}; people keep short steps under 8cm and .35s`;
}
