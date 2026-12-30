// Aus wenigen Zeilen werden Kurven: Ausholen, Ankommen, Nachschwingen je nach Art und Charakter
import { clamp, lerp } from '../math.js';

export const ease = u => u * u * u * (u * (6 * u - 15) + 10),
  smooth = u => u * u * (3 - 2 * u);

// K: [{ t, v, hit }], v eine Zahl. N: Art und Charakter. big: ab welchem Weg ausgeholt wird
// most: so stark darf das Ausholen höchstens beschleunigen, in Einheiten je s². Ein Rumpf hüpft vor dem Ducken nicht in vier Bildern hoch
// impact: Ein Treffer dieser Kette trifft auf etwas, meist den Boden unter einem Fuß. Dann steht sie sofort, statt auszulaufen
export function curve(
  K,
  N,
  { big = 5, plain = false, arc = 0, size = 1, walk = false, most = 0, impact = false } = {},
) {
  if (!K.length) return () => 0;
  if (K.every(k => Math.abs(k.v - K[0].v) < 1e-9)) return () => K[0].v;
  const n = K.length,
    apexAt = i =>
      arc > 0 && i > 0 && i < n - 1 && K[i].v > arc && K[i].v > K[i - 1].v && K[i].v >= K[i + 1].v,
    d = K.slice(1).map((k, i) => (k.v - K[i].v) / Math.max(1e-6, k.t - K[i].t)),
    stop = K.map((k, i) => !i || i === n - 1 || k.hit || N.kind === 'mech' || d[i - 1] * d[i] <= 1e-12),
    // Durch eine Zwischenzeile geht es ohne Halt
    m = K.map((_, i) => (stop[i] ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]))),
    // Eine Umkehr ist kein Halt: Wer oben ankommt und zurück will, bremst schon für den Rückweg. Ohne das stand jede Bewegung an
    // jeder Zeile still, wie an einer Haltestelle. Wo `hold` steht oder etwas getroffen wird, bleibt der Halt
    bend = K.map((k, i) => {
      if (plain || !i || i === n - 1 || k.hit || N.kind === 'mech') return 0;
      const [go, on] = [d[i - 1] / (k.t - K[i - 1].t), d[i] / (K[i + 1].t - k.t)];
      if (go * on >= 0 || apexAt(i) || apexAt(i - 1) || apexAt(i + 1)) return 0;
      return Math.sign(on) * 4.6 * Math.min(Math.abs(go), Math.abs(on));
    }),
    apex = K.map(
      (k, i) => arc > 0 && i > 0 && i < n - 1 && k.v > arc && k.v > K[i - 1].v && k.v >= K[i + 1].v,
    ),
    w = (2 * Math.PI * N.freq) / Math.sqrt(size),
    // Nachschwingen nach Zeile i: Ausschlag. In dichter Folge führt schon die nächste Zeile weiter, da bleibt kaum Zeit dafür
    ring = K.map((A, i) => {
      if (plain || !i || i === n - 1 || !stop[i] || bend[i] || !(N.over > 0)) return 0;
      // Nach einem Treffer läuft es stattdessen aus, siehe unten
      if (A.hit && N.kind !== 'mech' && !impact) return 0;
      const was = A.v - K[i - 1].v,
        f = clamp(Math.abs(was) / big, 0, 1) * clamp(0.7 / (A.t - K[i - 1].t), 0.2, 1.6) * (A.hit ? 1.8 : 1);
      return N.over * was * f * smooth(clamp(((K[i + 1].t - A.t) * w) / Math.PI - 0.35, 0, 1));
    }),
    // Es beginnt mit dem Tempo, mit dem die Zeile erreicht wird, sonst gäbe es dort einen Ruck
    late = K.map((_, i) => (apex[i] || apex[i - 1] || N.kind === 'mech' ? 0 : ring[i] * w)),
    // Wer gerade aus der anderen Richtung kommt, hat damit schon ausgeholt
    fresh = K.map((A, i) => {
      if (bend[i]) return 0;
      if (!i || i === n - 1) return 1;
      const was = A.v - K[i - 1].v,
        go = K[i + 1].v - A.v;
      if (was * go >= 0) return 1;
      const back = clamp(Math.abs(was) / Math.max(1e-6, Math.abs(go)), 0, 1);
      return 1 - back * (1 - smooth(clamp((K[i + 1].t - A.t - 0.45) / 0.6, 0, 1)));
    });
  const base = t => {
    if (t <= K[0].t) return K[0].v;
    if (t >= K[n - 1].t) return K[n - 1].v;
    let i = 0;
    while (t >= K[i + 1].t) i++;
    const A = K[i],
      B = K[i + 1],
      T = B.t - A.t,
      go = B.v - A.v,
      // Ausholen braucht seine Zeit, in wenigen Bildern wäre es ein Zucken
      time = clamp((clamp(0.22 + 0.9 * N.ant, 0.2, 0.42) * T) / 0.12, 0, 1) ** 2,
      force = plain ? 0 : clamp(Math.abs(go) / big, 0, 1) * clamp(0.9 / T, 0.25, 1.4) * time;
    const swing = y => {
      if (!ring[i]) return y;
      const x = t - A.t;
      return y + ring[i] * Math.exp(-N.damp * w * x) * Math.sin(w * x) * (1 - smooth(x / T));
    };
    let u = (t - A.t) / T,
      y;
    if (apex[i + 1]) {
      // Erst drücken die Beine, dann fliegt er
      const r = clamp(0.07 / T, 0.08, 0.35);
      y = A.v + go * (u < r ? (u * u) / r : 1 - (1 - u) ** 2 / (1 - r));
    } else if (apex[i]) y = A.v + go * u * u;
    else if (N.kind === 'mech') {
      // Anfahren, gleichmäßig fahren, bremsen
      const r = 0.16,
        s = u < r ? (u * u) / (2 * r) : u > 1 - r ? 1 - r - (1 - u) ** 2 / (2 * r) : u - r / 2;
      y = A.v + (go * s) / (1 - r);
    } else if (walk && stop[i] && stop[i + 1]) {
      // Anlaufen, gleichmäßig gehen, auslaufen
      const r = clamp(0.4 / T, 0.1, 0.5),
        run = x => x ** 3 - 0.5 * x ** 4,
        s = u < r ? r * run(u / r) : u > 1 - r ? 1 - r - r * run((1 - u) / r) : u - r / 2;
      y = A.v + (go * s) / (1 - r);
    } else {
      let pre = 0;
      if (stop[i] && N.ant * force * fresh[i] > 0.004) {
        // Erst ein Stück in die andere Richtung
        const a = clamp(0.22 + 0.9 * N.ant, 0.2, 0.42),
          back = N.ant * force * fresh[i],
          soft = most ? Math.min(1, (most * (a * T) ** 2) / (2 * Math.PI ** 2 * Math.abs(go) * back)) : 1;
        if (u < a) return swing(A.v - go * back * soft * Math.sin((Math.PI * u) / a) ** 2);
        u = (u - a) / (1 - a);
        pre = a;
      }
      const L = T * (1 - pre),
        h = B.hit ? 1 : 0;
      if (h) y = A.v + go * lerp(u * u, u ** 3, 0.5);
      else {
        // Weiches Stück mit den Geschwindigkeiten an beiden Enden (Polynom 5. Grades)
        const p = m[i] * L,
          q = (m[i + 1] + late[i + 1]) * L,
          a = bend[i] * L * L,
          b = bend[i + 1] * L * L;
        y =
          A.v +
          p * u +
          (a / 2) * u * u +
          (10 * go - 6 * p - 4 * q - 1.5 * a + 0.5 * b) * u ** 3 +
          (-15 * go + 8 * p + 7 * q + 1.5 * a - b) * u ** 4 +
          (6 * go - 3 * p - 3 * q - 0.5 * a + 0.5 * b) * u ** 5;
      }
    }
    // Wer springt, federt die Landung ab
    if (i > 1 && apex[i - 1]) {
      const was = (2 * (A.v - K[i - 1].v)) / (A.t - K[i - 1].t),
        s = (2 * Math.PI * 1.9) / Math.sqrt(size),
        x = t - A.t;
      y +=
        clamp(was / s, -40 * size, 0) *
        Math.exp(-0.5 * s * x) *
        Math.sin(s * x) *
        (1 - smooth((t - A.t) / T));
    }
    return swing(y);
  };
  // Ein Treffer kommt mit vollem Tempo an. Nur was auf etwas trifft, steht dann sofort. Alles andere läuft mit diesem Tempo ein kurzes Stück
  // weiter und kommt zurück: Der Körper fängt den Schlag ab, statt in einem Bild stillzustehen
  const hits =
    plain || impact || N.kind === 'mech'
      ? []
      : K.map((k, i) => i).filter(i => i > 0 && i < n - 1 && K[i].hit);
  if (!hits.length) return base;
  const tau = clamp(0.5 / w, 0.035, 0.13),
    thru = hits.map(i => {
      const e = 1e-3,
        v = (base(K[i].t - 1e-6) - base(K[i].t - e)) / e,
        most = (0.6 * Math.abs(K[i].v - K[i - 1].v)) / tau;
      return { i, v: clamp(v, -most, most) };
    });
  return t => {
    let y = base(t);
    for (const { i, v } of thru) {
      const x = t - K[i].t,
        T = K[i + 1].t - K[i].t;
      if (x > 0 && x < T) y += v * x * Math.exp(-x / tau) * (1 - smooth(x / T));
    }
    return y;
  };
}
// Feste Zufallszahl aus einem Namen, damit jeder Lauf dasselbe ergibt
export const hash = s => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 9973) / 9973;
};
