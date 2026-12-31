// Wann eine Ausweichbewegung gilt. Sie ist nur dort ganz da, wo es klemmt, und kommt und geht weich: Der Clip beginnt und endet in
// der Haltung, die in den Zeilen steht, und passt so an den Clip davor und danach
import { ease } from './curves.js';

// So lange dauert es, einen Weg (m) weich zurückzulegen, ohne stärker als acc (m/s²) zu beschleunigen
export const rampFor = (way, acc) => Math.max(0.35, Math.sqrt((5.77 * way) / acc));

// bad: Bilder, in denen es klemmt. ramp: Sekunden fürs Kommen und Gehen. still: Bilder, in denen es nicht gerade kommen oder gehen
// darf, etwa solange ein Fuß steht oder eine Spitze etwas berührt. Ergebnis: ein Gewicht je Bild, oder null, wenn es im ganzen Clip 1 wäre
export function fade(bad, n, dt, ramp, { loop = false, still = [] } = {}) {
  const pad = Math.round(0.05 / dt),
    r = Math.max(2, Math.round(ramp / dt)),
    least = Math.max(0.5 * r, 0.12 / dt);
  let W = [];
  for (let i = 0; i < n; i++) {
    if (!bad[i]) continue;
    const [a, b] = [Math.max(0, i - pad), Math.min(n - 1, i + pad)];
    if (W.length && a <= W.at(-1).b + 1) W.at(-1).b = b;
    else W.push({ a, b });
  }
  if (!W.length) return null;
  // Wie weit vor a (dir -1) oder nach b (dir 1) Platz ist, um weich zu kommen oder zu gehen. Reicht er nicht, gilt es auch noch dort,
  // wo es ruhig bleiben muss, oder bis zum Rand des Clips
  const room = (i, dir) => {
    for (;;) {
      while (still[i] && i > 0 && i < n - 1) i += dir;
      if (i <= 0 || i >= n - 1) return { at: i, r: 1 };
      let k = i;
      while (k > 0 && k < n - 1 && !still[k]) k += dir;
      const free = Math.abs(k - i);
      if (free >= least) return { at: i, r: Math.min(r, free) };
      i = k;
    }
  };
  for (let more = true; more;) {
    W = W.map(({ a, b }) => {
      const [p, q] = [room(a, -1), room(b, 1)];
      return { a: p.at, b: q.at, in: p.r, out: q.r };
    });
    // Zwei Stellen dicht hintereinander sind eine: Dazwischen lohnt kein Zurück
    const M = [];
    more = false;
    for (const w of W)
      if (M.length && w.a - M.at(-1).b < M.at(-1).out + w.in) {
        M.at(-1).b = Math.max(M.at(-1).b, w.b);
        more = true;
      } else M.push(w);
    W = M;
  }
  const e = Array.from({ length: n }, (_, i) =>
    W.reduce((m, w) => {
      const u = i < w.a ? 1 - (w.a - i) / w.in : i > w.b ? 1 - (i - w.b) / w.out : 1;
      return Math.max(m, ease(Math.max(0, u)));
    }, 0),
  );
  // Eine Schleife fängt an, wie sie aufhört
  if (e.every(v => v === 1) || (loop && e[0] !== e[n - 1])) return null;
  return e;
}
