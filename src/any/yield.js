// Der Körper gibt nach, wo ein Bein beim Ausschreiten in seinen Nachbarn am selben Knochen gerät: das Knie in den Ansatz von Rüssel, Hals
// oder Schwanz. Die Ketten selbst können da nicht weg, ihre Wurzeln sitzen fest. Der Körper hebt sich und neigt sich weg, gerade so weit
// wie nötig, und kommt weich zurück. Wie ein Tier, das sich für den Schritt aufrichtet
import { add, sub, dot, qrot } from '../math.js';
import { between, capsules } from './capsules.js';
import { fade, rampFor } from './fade.js';
import { apart, skinOf, skinned } from './skin.js';

const line = (f, c) => [f.p[c.j], add(f.p[c.j], qrot(f.W[c.j], sub(c.end, c.a)))];

// Glieder zweier Ketten am selben Knochen: wie tief sie in jedem Bild über die Ruhelage hinaus ineinander stecken, und wie viel davon zu viel
// ist. Kapseln sind grob: Weniger als die halbe Dicke des dünneren Glieds zählt nicht. free: nur Glieder, die sich in Ruhe nicht berühren
export function sunk(B, frames, a, z, free = false) {
  const out = frames.map(() => ({ d: 0, over: -Infinity }));
  if (a === z || B.J[a.joints[0]].parent !== B.J[z.joints[0]].parent) return out;
  const C = capsules(B),
    rest = { p: B.J.map(j => j.rest), W: B.J.map(() => [0, 0, 0, 1]) },
    of = c => C.filter(q => c.joints.includes(q.j)),
    deep = (f, x, y) => x.r + y.r - between(...line(f, x), ...line(f, y));
  for (const x of of(a))
    for (const y of of(z)) {
      const was = deep(rest, x, y),
        least = Math.max(0.5 * Math.min(x.r, y.r), 0.02 * B.size);
      if (free && was > 0) continue;
      frames.forEach((f, i) => {
        const d = deep(f, x, y) - Math.max(0, was);
        if (d - least > out[i].over) out[i] = { d, over: d - least };
      });
    }
  return out;
}

// Alle Beine, die gehen, gegen alles, was mit ihnen am selben Knochen sitzt und kein Bein ist: je Bild, um wie viel es zu eng ist
function tight(B, S) {
  const all = Object.values(B.chains).filter(
      c => !c.sub && !c.override && c.kind !== 'bit' && c.kind !== 'spine' && !c.joints.includes(B.body),
    ),
    legs = new Set(S.frames.flatMap(f => (f.feet ?? []).map(x => x.c))),
    over = new Array(S.frames.length).fill(-Infinity),
    worst = { over: -Infinity };
  for (const a of all)
    if (legs.has(a))
      for (const z of all)
        if (!legs.has(z))
          sunk(B, S.frames, a, z, true).forEach((q, i) => {
            over[i] = Math.max(over[i], q.over);
            if (q.over > worst.over) Object.assign(worst, { over: q.over, i, a, z });
          });
  return { over, worst };
}

// move(give) rechnet den Clip mit dem Nachgeben neu: give = { y, pitch, e }, e je Bild zwischen 0 und 1. wants: verlangte Abstände aus
// `expect A clear B 1cm`, von Haut zu Haut
export function giveWay(B, S, move, wants = []) {
  const { over, worst } = tight(B, S),
    dt = S.times[1] - S.times[0],
    give = (k, z, bad) => {
      // Nase hoch, wenn der Nachbar vorn sitzt, Nase runter, wenn er hinten sitzt
      const ahead = dot(sub(B.J[z.joints[0]].rest, B.J[B.body].rest), B.fwd),
        y = k * 0.06 * B.size,
        e = fade(bad, bad.length, dt, rampFor(2 * y, 2.2), { loop: S.loop });
      return e && move({ y, pitch: Math.abs(ahead) < 0.05 * B.size ? 0 : -12 * k * Math.sign(ahead), e });
    },
    bad = over.map(v => v > 0);
  let best = { S, over: worst.over, k: 0 },
    k = 0.5;
  for (let round = 0; round < 3 && worst.over > 0; round++) {
    const T = give(k, worst.z, bad);
    if (!T) break;
    const now = tight(B, T);
    // Was reicht, ist besser als mehr. Was nicht reicht, ist umso besser, je mehr es hilft
    if (now.worst.over <= 0 ? best.over > 0 || k < best.k : now.worst.over < best.over)
      best = { S: T, over: now.worst.over, k };
    now.over.forEach((v, i) => v > 0 && (bad[i] = true));
    const next = Math.min(1.2, (1.1 * k * worst.over) / Math.max(1e-6, worst.over - now.worst.over));
    if (now.worst.over <= 0 ? k - next < 0.12 : k === 1.2) break;
    k = now.worst.over <= 0 ? next : Math.min(1.2, Math.max(next, k + 0.08));
  }
  // Bleibt ein verlangter Abstand noch zu klein, hilft etwas mehr. Nur, wenn es dann auch reicht
  const feet = new Set(S.frames.flatMap(f => (f.feet ?? []).map(x => x.c))),
    skin = skinOf(B),
    rest = { p: B.J.map(j => j.rest), W: B.J.map(() => [0, 0, 0, 1]) },
    near = (f, w) =>
      apart(...[w.x, w.z].map(c => c.joints.map(j => skin[j].map(v => skinned(B, f, v)))), w.need),
    L = wants.filter(w => w.kin && feet.has(w.x) !== feet.has(w.z) && near(rest, w) >= w.need),
    short = T =>
      T.frames.map((f, i) =>
        Math.max(
          0,
          ...L.map(w => (T.times[i] < w.span[0] || T.times[i] > w.span[1] ? 0 : w.need - near(f, w))),
        ),
      );
  if (!L.length || best.over > 0) return best.S;
  let miss = short(best.S);
  for (const k of [best.k + 0.2, best.k + 0.5]) {
    if (!miss.some(v => v > 0)) break;
    miss.forEach((v, i) => v > 0 && (bad[i] = true));
    const T = give(k, feet.has(L[0].x) ? L[0].z : L[0].x, bad);
    if (!T) break;
    miss = short(T);
    if (!miss.some(v => v > 0) && tight(B, T).worst.over <= 0) best = { S: T };
  }
  return best.S;
}
