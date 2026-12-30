// Eine Waffe oder ein Werkzeug, das in der fertigen Datei an der Hand hängt: Wie schnell ist die Spitze, wann verlässt es die Hand, trifft es den eigenen Körper?
import { sub, add, len, qrot, qinv } from './math.js';
import { inThing } from './expect.js';
import { roundCone } from './shapes.js';

const r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2)),
  cm = v => +(v * 100).toFixed(1) + 'cm';

// Bereiche, in denen ok[i] gilt
const spans = (ok, T) => {
  const L = [];
  ok.forEach((v, i) => {
    if (v && !ok[i - 1]) L.push([T[i], T[i]]);
    if (v) L.at(-1)[1] = T[i];
  });
  return L.map(([a, b]) => `${r2(a)}-${r2(b)}`).join(', ');
};

export function carriedLines(M, S0) {
  const out = [],
    info = [];
  if (!M.carried?.length) return { out, info };
  const S = M.fine?.(S0) ?? S0,
    T = S.times,
    F = S.frames;
  for (const name of M.carried) {
    const n = M.by[name],
      tip = M.by[`${name}.tip`],
      hand = M.by[n.hung.bone],
      at = f => qrot(qinv(f.W[hand.i]), sub(f.p[n.i], f.p[hand.i])),
      home = at(F[0]),
      off = F.map(f => len(sub(at(f), home))),
      far = Math.max(...off),
      away = off.map(v => v > 0.08 * M.scale);
    let v = 0,
      t = 0;
    const d = Math.max(1, Math.round(0.017 / (T[1] - T[0])));
    for (let i = d; i + d < F.length; i++) {
      const w = len(sub(F[i + d].p[tip.i], F[i - d].p[tip.i])) / (T[i + d] - T[i - d]);
      if (w > v) [v, t] = [w, T[i]];
    }
    info.push(
      `${name} hangs on ${n.hung.bone}: its far end ${name}.tip is fastest at ${r2(t)} with ${r1(v)}m/s${away.some(Boolean) ? `; it leaves the hand by its own track at ${spans(away, T)}, up to ${cm(far)}` : ''}`,
    );
    const low = F.map(f => f.p[tip.i][1]),
      least = Math.min(...low);
    if (M.ground && least < -0.01 * M.scale)
      out.push(`FLOOR ${name}.tip sinks ${cm(-least)} into the floor at ${r2(T[low.indexOf(least)])}`);
    // Grob mit Kapseln suchen, dann am Netz nachmessen. Die eigene Hand und der Unterarm liegen immer an
    const tree = M.nodes.filter(
        k => k.hung && k.samples?.length && (k === n || M.nodes[k.parent] === n) && k !== tip,
      ),
      hits = [];
    for (const b of M.nodes) {
      if (!b.fig || b.finger || !b.segs?.length) continue;
      if (new RegExp(`^(hand|elbow|paw)\\.${n.hung.side}$`).test(b.name)) continue;
      const close = f =>
          Math.max(
            ...tree.flatMap(k =>
              k.samples.map(s => {
                const p = qrot(qinv(f.W[b.i]), sub(add(f.p[k.i], qrot(f.W[k.i], s.p)), f.p[b.i]));
                return s.r - Math.min(...b.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb)));
              }),
            ),
          ),
        D = S0.frames.map(close),
        L = D.map((v, i) => [v, i]).filter(([v]) => v > 0);
      if (!L.length) continue;
      const real = inThing(M, b.name, name);
      if (!real) continue;
      const best = L.sort((x, y) => y[0] - x[0])
        .slice(0, 5)
        .map(([, i]) => [real(S0.frames[i]) ?? 0, i])
        .reduce((x, y) => (y[0] > x[0] ? y : x));
      if (best[0] > 0.02 * Math.max(0.6, M.scale))
        hits.push({
          d: best[0],
          b: b.name,
          t: S0.times[best[1]],
          when: spans(
            D.map(v => v > 0),
            S0.times,
          ),
        });
    }
    hits.sort((x, y) => y.d - x.d);
    for (const h of hits.slice(0, 2))
      out.push(
        `HIT ${name}/${h.b} t=${h.when} deepest ${cm(h.d)} at ${r2(h.t)}: the thing in the hand cuts into the own body`,
      );
  }
  return { out, info };
}
