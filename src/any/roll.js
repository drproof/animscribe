// Eine Kette, deren Spitze auf einem Ding liegt, darf um die Linie von ihrer Wurzel zur Spitze schwenken: Die Spitze bleibt, wo sie ist,
// nur der Bogen weicht aus. Steckt er im Ding, etwa am nahen Rand einer Kuppel, wird hier für jeden Augenblick der Winkel gesucht, der
// frei ist, und zwar so, dass er sich über die Zeit ruhig ändert.
import { add, sub, dist, len, norm, qaxis, qrot } from '../math.js';
import { inside, nearest, toRest } from './things.js';
import { skinned, skinOf } from './skin.js';

const STEP = 15,
  MOST = 12;

// Wie tief die Haut der Kette in Dingen und im Boden steckt, je Bild und Winkel, über das hinaus, was eine Berührung darf.
// Beim Suchen (air) soll der Arm etwas Luft lassen, nur das letzte Glied darf anliegen: Es folgt der Spitze
function depthOf(B, c, things, air) {
  const end = c.joints.at(-1),
    more = j => (!air ? -0.012 : j === end ? 0 : 0.02) * B.size,
    all = c.joints.flatMap(j => (skinOf(B)[j] ?? []).map(v => [v, more(j)])),
    some = all.filter((_, i) => i % Math.ceil(all.length / 90) === 0);
  return (f, tip, angles) => {
    const o = f.p[c.joints[0]],
      chord = sub(tip, o),
      P = some.map(([v, more]) => [sub(skinned(B, f, v), o), more]);
    if (len(chord) < 1e-6) return angles.map(() => 0);
    const axis = norm(chord);
    return angles.map(a => {
      const q = a ? qaxis(axis, a) : null;
      let sum = 0;
      for (const [v, more] of P) {
        const p = add(o, q ? qrot(q, v) : v);
        if (a && p[1] < B.floor - 1e-3) sum += B.floor - p[1];
        for (const T of things) {
          const r = toRest(T, f, p);
          sum += Math.max(0, (inside(T, r) ? 1 : -1) * dist(r, nearest(T, r)) + more);
        }
      }
      return sum / P.length / B.size;
    });
  };
}

export const buried = (B, c, things, frames, tipOf) => {
  const depth = depthOf(B, c, things);
  return frames.reduce((s, f, i) => (i % 3 ? s : s + depth(f, tipOf(f, c), [0])[0]), 0);
};

// Dasselbe je Bild, schon bevor sie wirklich eindringt
export const deep = (B, c, things, frames, tipOf) => {
  const depth = depthOf(B, c, things, true);
  return frames.map(f => depth(f, tipOf(f, c), [0])[0]);
};

// Was eine Funktion aus den Nachbarn jedes Bildes macht. In einer Schleife ist das letzte Bild das erste, die Nachbarn laufen darüber weg
const nearby = (L, half, loop, of) => {
    const n = L.length - 1;
    return L.map((_, i) => {
      const some = [];
      for (let k = i - half; k <= i + half; k++)
        if (loop) some.push(L[((k % n) + n) % n]);
        else if (k >= 0 && k <= n) some.push(L[k]);
      return of(some);
    });
  },
  mean = L => L.reduce((a, b) => a + b, 0) / L.length;
export const evened = (L, half, loop) => nearby(nearby(L, half, loop, mean), half, loop, mean);
export const widen = (L, half, loop) => nearby(L, half, loop, some => Math.max(...some));

// io: frames, times, tipOf, weight(i) = wie fest die Spitze an ihrem Ort ist, loop. Zurück kommt ein Winkel je Bild oder null
export function rollPath(B, c, things, { frames, times, tipOf, weight, loop }) {
  const depth = depthOf(B, c, things, true),
    every = Math.max(1, Math.round(0.1 / (times[1] - times[0]))),
    at = [];
  for (let i = 0; i < frames.length; i += every) at.push(i);
  if (at.at(-1) !== frames.length - 1) at.push(frames.length - 1);
  const angles = Array.from({ length: 2 * MOST + 1 }, (_, k) => (k - MOST) * STEP),
    cost = at.map(i =>
      weight(i) < 0.05
        ? angles.map(a => (a ? 1e6 : 0))
        : depth(frames[i], tipOf(frames[i], c), angles).map((d, k) => 4000 * d + 0.02 * Math.abs(k - MOST)),
    );
  // Eine Schleife endet mit dem Winkel, mit dem sie beginnt
  if (loop) {
    const both = cost[0].map((a, k) => a + cost.at(-1)[k]),
      pin = both.indexOf(Math.min(...both));
    for (const L of [cost[0], cost.at(-1)]) L.forEach((_, k) => k !== pin && (L[k] = 1e6));
  }
  // Der billigste Weg durch alle Augenblicke, je Schritt höchstens einen Winkel weiter
  const sum = [cost[0]],
    from = [];
  for (let n = 1; n < at.length; n++) {
    from[n] = [];
    sum[n] = angles.map((_, k) => {
      let best = Infinity;
      for (const m of [k, k - 1, k + 1]) {
        if (m < 0 || m >= angles.length) continue;
        const s = sum[n - 1][m] + 0.08 * Math.abs(m - k);
        if (s < best) [best, from[n][k]] = [s, m];
      }
      return best + cost[n][k];
    });
  }
  let k = sum.at(-1).indexOf(Math.min(...sum.at(-1)));
  const way = [];
  for (let n = at.length - 1; n >= 0; n--) {
    way[n] = angles[k];
    k = from[n]?.[k];
  }
  if (!way.some(Boolean)) return null;
  const out = evened(
    times.map((_, i) => {
      const n = Math.min(at.length - 2, Math.floor(i / every)),
        u = (i - at[n]) / (at[n + 1] - at[n]);
      return way[n] + (way[n + 1] - way[n]) * u;
    }),
    every,
    loop,
  );
  return out.map((a, i) => a * Math.min(1, weight(i) / 0.1));
}

export const turned = (o, tip, deg) =>
  Math.abs(deg) < 0.01 || dist(o, tip) < 1e-6 ? null : qaxis(norm(sub(tip, o)), deg);
