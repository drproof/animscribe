// Rucke, die schon in einer fertigen Bewegung stecken: finden und mit der Zeile `calm VON-BIS` herausnehmen
import { add, sub, clamp, qmul, qinv, qrot, qnorm, qdot, slerp } from './math.js';
import { jerks } from './compare.js';
import { motionFor } from './motion.js';

const r2 = v => String(+v.toFixed(2)),
  soft = u => u * u * (3 - 2 * u),
  // Unterkörper und Füße bleiben, wie sie sind, sonst rutscht ein stehender Fuß
  LOWER = /^(hips|leg|knee|foot|toe)(\.|$)/,
  // m/s² bei 1,7 m Größe. Darüber liegt in unserer Sammlung höchstens 1 von 100 Bewegungen
  FREE = { head: 60, 'hand.l': 155, 'hand.r': 155 };

// at: Quelle -> { W, p } je Gelenk. windows: [{ a, b, k }] in Sekunden der Quelle
export function calmed(M, at, dur, windows) {
  const fig = M.nodes.filter(n => n.fig),
    up = n => (n.parent >= 0 ? M.nodes[n.parent] : null);
  return (t, lift) => {
    const now = at(t, lift);
    let w = 0,
      s = 0;
    for (const q of windows) {
      // Am Rand kommt und geht es weich, am Anfang und Ende des Clips wirkt es ganz
      const x = Math.min(
          q.a <= 0.01 ? 1 : (t - q.a) / 0.2 + 0.5,
          q.b >= dur - 0.01 ? 1 : (q.b - t) / 0.2 + 0.5,
        ),
        v = soft(clamp(x, 0, 1));
      if (v > w) [w, s] = [v, 0.05 * q.k];
    }
    if (w < 1e-3) return now;
    const near = [];
    for (let i = -5; i <= 5; i++) {
      const u = t + (i / 5) * 2.2 * s;
      near.push({ g: Math.exp(-0.5 * ((i / 5) * 2.2) ** 2), W: at(clamp(u, 0, dur), lift).W });
    }
    const W = { ...now.W },
      p = { ...now.p };
    for (const n of fig) {
      const old = now.W[n.name];
      if (!old) continue;
      if (!LOWER.test(n.name)) {
        const o = [0, 0, 0, 0];
        for (const q of near) {
          const v = q.W[n.name],
            k = (qdot(v, old) < 0 ? -1 : 1) * q.g;
          for (let c = 0; c < 4; c++) o[c] += k * v[c];
        }
        W[n.name] = slerp(old, qnorm(o), w);
      }
      // Die Knochen behalten ihre Länge
      const P = up(n);
      if (P && now.W[P.name] && now.p[n.name])
        p[n.name] = add(
          p[P.name],
          qrot(qmul(W[P.name], qinv(now.W[P.name])), sub(now.p[n.name], now.p[P.name])),
        );
    }
    return { W, p };
  };
}

// Kopf oder Hände ändern ihr Tempo schlagartig: nur ein Hinweis, denn bei einem Treffer gehört es so
export function joltLine(M, S, blows = []) {
  const m = S.clip?.motion;
  if (!m || S.frames.length < 12) return null;
  const spots = (F, times) => {
      const J = jerks(M, { frames: F, times }),
        out = [];
      for (const [k, free] of Object.entries(FREE))
        (J[k] ?? []).forEach((v, i, L) => {
          if (v > free * M.scale && v >= Math.max(...L.slice(Math.max(0, i - 6), i + 7)))
            if (!out.some(q => q.k === k && times[i] - q.t < 0.15)) out.push({ k, t: times[i], v });
        });
      return out;
    },
    now = spots(S.frames, S.times);
  if (!now.length) return null;
  // Steckt der Ruck schon in der Vorlage?
  let was = null;
  if (!S.clip.pace && m.cycles === 1 && !m.cut) {
    const { at } = motionFor(M, m.name);
    was = spots(
      S.times.map(t => {
        const q = at((t / S.dur) * m.dur),
          p = [],
          W = [];
        // Orte stehen nur dabei, wo sie nicht aus den Drehungen folgen
        for (const n of M.nodes) {
          const P = n.parent >= 0 ? M.nodes[n.parent] : null;
          W[n.i] = q.W[n.name] ?? (P ? W[P.i] : [0, 0, 0, 1]);
          p[n.i] = q.p[n.name] ?? (P ? add(p[P.i], qrot(W[P.i], sub(n.rest, P.rest))) : n.rest);
        }
        return { p };
      }),
      S.times,
    );
  }
  const old = q => was?.some(o => o.k === q.k && Math.abs(o.t - q.t) < 0.12),
    // Wo jemand zuschlägt, gehört der Ruck dazu
    L = now.filter(q => (was ? old(q) : true) && !blows.some(b => Math.abs(b.t - q.t) < 0.3));
  if (!L.length) return null;
  L.sort((a, b) => a.t - b.t);
  // Was dicht beieinander liegt, nimmt eine Zeile heraus
  const groups = [];
  for (const q of L) {
    const g = groups.at(-1);
    if (g && q.t - g[0].t < 0.4) g.push(q);
    else groups.push([q]);
  }
  const top = groups.sort((a, b) => Math.max(...b.map(q => q.v)) - Math.max(...a.map(q => q.v))).slice(0, 3),
    line = g =>
      `calm ${r2(Math.max(0, g[0].t - 0.17))}-${r2(Math.min(S.dur, g.at(-1).t + 0.2))}${g.some(q => q.v > 1.4 * FREE[q.k] * M.scale) ? ' 2' : ''}`;
  return `TIP JOLT already in ${m.name}: ${top
    .map(
      g =>
        `${[...new Set(g.map(q => q.k))].join(', ')} at ${r2(g[0].t)}${g.at(-1).t - g[0].t > 0.05 ? `-${r2(g.at(-1).t)}` : ''} -> \`${line(g)}\``,
    )
    .join('; ')}. Right for a hit, else that line takes the edge off`;
}
