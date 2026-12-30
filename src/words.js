// Haltungen in Worten für die Posentabelle. Längen in Beinlängen (Hüfte) und Armlängen (Hände), Winkel in Grad, alles für die rechte Hand.
import { dist, mix, qaxis, qrot } from './math.js';
// hips: seitlich, hoch, vor, turn, lean, tilt. chest, head: turn, lean, tilt. Beides kommt zur Ausgangshaltung dazu.
// hand, free: Platz der handelnden und der anderen Hand ab ihrer Schulter, x nach außen, y hoch, z vor.
export const WORDS = {
  stand: {},
  crouch: { hips: [0, -0.24, 0, 0, 6], chest: [0, 20], head: [0, -8] },
  low: { hips: [0, -0.42, 0, 0, 10], chest: [0, 30], head: [0, -14] },
  windup: {
    hips: [0, -0.1, -0.12, -30, 0, 4],
    chest: [-58, 4, 6],
    hand: [0.55, -0.12, -0.28],
    free: [-0.1, -0.12, 0.72],
  },
  overhead: {
    hips: [0, 0.02, -0.1, -18, -6],
    chest: [-34, -14],
    head: [0, -6],
    hand: [0.22, 0.62, -0.2],
    free: [0.1, 0.05, 0.7],
  },
  thrust: {
    hips: [0, -0.2, 0.42, 24, 6],
    chest: [42, 24],
    hand: [-0.12, -0.1, 0.95],
    free: [0.42, -0.4, -0.5],
    step: true,
  },
  chop: {
    hips: [0, -0.2, 0.3, 18, 8],
    chest: [30, 38],
    hand: [-0.2, -0.45, 0.72],
    free: [0.4, -0.5, -0.4],
    step: true,
  },
  slash: {
    hips: [0, -0.12, 0.25, 30],
    chest: [58, 12, 6],
    hand: [-0.75, -0.25, 0.5],
    free: [0.5, -0.4, -0.35],
    step: true,
  },
  punch: {
    hips: [0, -0.08, 0.2, 26],
    chest: [44, 10],
    hand: [-0.12, 0.02, 0.98],
    free: [0.05, -0.18, 0.35],
    step: true,
  },
  pull: {
    hips: [0, -0.1, -0.22, -16, -6],
    chest: [-36, -10],
    hand: [0.4, -0.3, -0.1],
    free: [0.25, -0.2, 0.62],
  },
  guard: { hips: [0, -0.07, 0, -14, 3], chest: [-16, 10], hand: [0, -0.18, 0.42], free: [-0.02, -0.1, 0.6] },
  reach: { hips: [0, -0.04, 0.1, 8, 4], chest: [16, 14], hand: [0, 0, 0.95] },
  point: { chest: [12, 2], hand: [0.08, 0.02, 0.97] },
  raise: { chest: [0, -6], head: [0, -10], hand: [0.18, 0.9, 0.1] },
  wave: { chest: [6, 0, 3], head: [4, 0, 5], hand: [0.42, 0.42, 0.3] },
  carry: { chest: [0, -4], hand: [-0.05, -0.42, 0.5], free: [-0.05, -0.42, 0.5] },
  cheer: {
    hips: [0, 0.01, 0],
    chest: [0, -12],
    head: [0, -14],
    hand: [0.38, 0.85, 0.1],
    free: [0.38, 0.85, 0.1],
  },
  cover: {
    hips: [0, -0.16, -0.08, 0, 8],
    chest: [0, 26],
    head: [0, 20],
    hand: [-0.22, 0.38, 0.3],
    free: [-0.22, 0.38, 0.3],
  },
  recoil: {
    hips: [0, -0.06, -0.2, 0, -8],
    chest: [10, -18],
    head: [0, -14],
    hand: [0.35, -0.2, 0.45],
    free: [0.45, -0.15, 0.35],
  },
  bow: { hips: [0, -0.02, -0.08, 0, 20], chest: [0, 48], head: [0, 30] },
  // Kontakte: Was aufliegt, setzt poses.js auf den Boden, hier steht nur die Haltung dazu
  kneel: { hips: [0, 0, -0.4, 0, 4], chest: [0, 8], on: 'knee' },
  support: { hips: [0, 0, 0, 0, 14], chest: [0, 26], head: [0, -4], on: 'hand' },
  lookleft: { head: [48, 0], chest: [10] },
  lookright: { head: [-48, 0], chest: [-10] },
};

const Y = [0, 1, 0];
// Worte einer Zeile in Werte umsetzen. at und face gelten weiter, bis eine spätere Zeile sie ändert
export function worded(M, rest, row, state) {
  const { by } = M,
    out = {},
    at = row.v?.at,
    face = row.v?.face?.[0];
  if (at) state.at = at;
  if (face !== undefined) state.face = face;
  if (!row.words?.length && !row.on && !at && face === undefined) return out;
  const long = L => 100 * (dist(by[L[0]].rest, by[L[1]].rest) + dist(by[L[1]].rest, by[L[2]].rest)),
    leg = long(['leg.l', 'knee.l', 'foot.l']),
    arm = long(['arm.l', 'elbow.l', 'hand.l']),
    plus = { hips: [0, 0, 0, 0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0] };
  for (const { word, side, k } of row.words ?? []) {
    const w = WORDS[word],
      m = side === 'l' ? -1 : 1,
      // Drehen und Neigen spiegeln sich mit der Seite, Beugen nicht
      flip = [m, 1, 1, m, 1, m];
    (w.hips ?? []).forEach((v, i) => (plus.hips[i] += v * k * flip[i] * (i < 3 ? leg : 1)));
    for (const p of ['chest', 'head']) (w[p] ?? []).forEach((v, i) => (plus[p][i] += v * k * [m, 1, m][i]));
    for (const [p, c] of [
      ['hand', side],
      ['free', side === 'l' ? 'r' : 'l'],
    ])
      if (w[p])
        out['hand.' + c] = mix(
          rest['hand.' + c],
          [w[p][0] * (c === 'l' ? arm : -arm), w[p][1] * arm, w[p][2] * arm],
          Math.min(1.3, k),
        );
  }
  const go = qrot(qaxis(Y, state.face), plus.hips.slice(0, 3)),
    from = rest.hips;
  out.hips = [
    state.at[0] + from[0] + go[0],
    from[1] + go[1],
    state.at[1] + from[2] + go[2],
    from[3] + state.face + plus.hips[3],
    from[4] + plus.hips[4],
    from[5] + plus.hips[5],
  ];
  for (const p of ['chest', 'head']) out[p] = rest[p]?.map((v, i) => v + plus[p][i] + (i ? 0 : state.face));
  if (row.beside)
    out['hand.' + row.beside] ??= [(row.beside === 'l' ? 0.35 : -0.35) * arm, -0.62 * arm, 0.35 * arm];
  // Ohne ein Wort für die Hände bleiben sie, wo sie am Körper sind
  for (const c of ['r', 'l']) out['hand.' + c] ??= rest['hand.' + c];
  return out;
}

// Zeilen, die nur eine Haltung nennen (`idle`, `CLIP@.5`, mit Ort und Blickrichtung): Dort muss jedes Gelenk genau so stehen wie in der Datei
export function pureRows(rows, mine = /./) {
  const plain = [];
  for (const [i, r] of rows.entries()) {
    const own =
      [r.v, r.plus].some(v => Object.keys(v ?? {}).some(k => !/^(at|face)$/.test(k) && mine.test(k))) ||
      (r.more ?? []).some(([k]) => mine.test(k)) ||
      !!r.on ||
      !!r.words?.length;
    plain[i] = !own && (r.hold ? !!plain[i - 1] : !!r.name && r.name !== 'same');
  }
  return plain;
}
