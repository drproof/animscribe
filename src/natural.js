// natural: Nachschwingen gekeyter Gelenke und kleine Unregelmaessigkeiten. Fuesse und Ziele von plant und ik bleiben genau.
import { lerp } from './math.js';
const HZ = {
  hips: 11,
  spine: 9,
  spine1: 8,
  spine2: 7,
  clav: 7,
  neck: 5.5,
  neck1: 5,
  neck2: 4.5,
  neck3: 4,
  head: 4.2,
  arm: 5.5,
  elbow: 4.4,
  hand: 3.6,
  leg: 9,
  knee: 8,
  foot: 7,
  tail1: 3.5,
  tail2: 3,
  tail3: 2.7,
  tail4: 2.5,
  wing: 5,
  wing1: 4.2,
};
const NOISE = {
  hips: 0.35,
  spine: 0.4,
  spine1: 0.4,
  spine2: 0.5,
  clav: 0.6,
  neck: 0.9,
  neck1: 0.7,
  neck2: 0.6,
  neck3: 0.6,
  head: 1.5,
  arm: 1.3,
  elbow: 1.8,
  hand: 2.2,
  tail1: 1.2,
  tail2: 1.6,
  tail3: 2,
  tail4: 2.2,
};
const base = n => n.split('.')[0];
// Kurve durch eine gedaempfte Feder schicken: aussen spaeter und mit leichtem Ueberschwingen
export function spring(f, name, dur, loop, k) {
  const w = (2 * Math.PI * (HZ[base(name)] ?? 6)) / lerp(0.5, 1, Math.min(2, k)),
    z = 0.62,
    dt = 1 / 240,
    n = Math.round(dur / dt),
    h = dur / n;
  let x = [...f(0)],
    v = x.map(() => 0),
    out;
  for (let c = 0; c < (loop ? 3 : 1); c++) {
    out = [[...x]];
    for (let i = 1; i <= n; i++) {
      const g = f(i * h);
      x = x.map((p, j) => {
        v[j] += (w * w * (g[j] - p) - 2 * z * w * v[j]) * h;
        return p + v[j] * h;
      });
      out.push([...x]);
    }
  }
  return t => {
    const s = Math.min(Math.max(t / h, 0), n),
      i = Math.min(n - 1, Math.floor(s));
    return out[i].map((a, j) => lerp(a, out[i + 1][j], s - i));
  };
}
// ruhiges Rauschen aus wenigen Schwingungen, schliesst an der Schleifennaht
export function noise(name, dur, loop, k) {
  const A = NOISE[base(name)];
  if (!A) return null;
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296;
  const W = [0, 1, 2].map(() =>
      [0.23, 0.41, 0.73].map((f, i) => ({
        w: loop ? Math.max(1, Math.round(f * dur + rnd() * 0.9)) / dur : f * (0.8 + 0.4 * rnd()),
        p: rnd(),
        a: [0.6, 0.4, 0.22][i],
      })),
    ),
    s = [0.6, 0.45, 1];
  return t => {
    const e = loop ? 1 : Math.min(1, t / 0.3, (dur - t) / 0.3);
    return W.map(
      (L, j) =>
        A *
        k *
        s[j] *
        Math.max(0, e) *
        L.reduce((q, o) => q + o.a * Math.sin(2 * Math.PI * (o.w * t + o.p)), 0),
    );
  };
}
