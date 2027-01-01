// Der Körper gibt nach, wo ein Bein beim Ausschreiten in seinen Nachbarn am selben Knochen gerät: das Knie in den Ansatz von Rüssel, Hals
// oder Schwanz. Die Ketten selbst können da nicht weg, ihre Wurzeln sitzen fest. Der Körper hebt sich und neigt sich weg, gerade so weit
// wie nötig, und kommt weich zurück. Wie ein Tier, das sich für den Schritt aufrichtet
import { add, sub, dot, qrot } from '../math.js';
import { between, capsules, kin } from './capsules.js';
import { ease } from './curves.js';
import { rampFor } from './fade.js';
import { apart, skinOf, skinned } from './skin.js';

const line = (f, c) => [f.p[c.j], add(f.p[c.j], qrot(f.W[c.j], sub(c.end, c.a)))];

// Glieder zweier Ketten am selben Knochen: wie tief sie in jedem Bild über die Ruhelage hinaus ineinander stecken, und wie viel davon zu viel
// ist. Kapseln sind grob: Weniger als die halbe Dicke des dünneren Glieds zählt nicht. free: nur Glieder, die sich in Ruhe nicht berühren
export function sunk(B, frames, a, z, free = false, plan = false) {
  const out = frames.map(() => ({ d: 0, over: -Infinity }));
  if (a === z || B.J[a.joints[0]].parent !== B.J[z.joints[0]].parent) return out;
  const C = capsules(B),
    rest = { p: B.J.map(j => j.rest), W: B.J.map(() => [0, 0, 0, 1]) },
    of = c => C.filter(q => c.joints.includes(q.j)),
    deep = (f, x, y) => x.r + y.r - between(...line(f, x), ...line(f, y));
  for (const x of of(a))
    for (const y of of(z)) {
      const was = deep(rest, x, y),
        // Weiter außen zählt, was auch `check` als HIT meldet
        far = free && !kin(B.J, x.j, y.j),
        // The checker tolerates capsule error. Plan for actual separation instead,
        // without requesting more space than the skeleton has at rest.
        least = plan
          ? -Math.min(0.002, 0.04 * Math.min(x.r, y.r), Math.max(0, -was))
          : Math.max((far ? 0.33 : 0.5) * Math.min(x.r, y.r), (far ? 0.0075 : 0.02) * B.size);
      if (free && was > 0 && !plan) continue;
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
          // A stationary pose or a hand-authored foot lift is not a stride.
          sunk(B, S.frames, a, z, true, S.walking).forEach((q, i) => {
            over[i] = Math.max(over[i], q.over);
            if (q.over > worst.over) Object.assign(worst, { over: q.over, i, a, z });
          });
  return { over, worst };
}

// Wie viel Nachgeben in welchem Bild: q sagt, was ein Bild braucht, das Ergebnis reicht überall dafür, kommt und geht aber weich und wippt
// zwischen zwei engen Stellen nicht zurück
function swell(q, dt, y, loop) {
  const n = q.length,
    last = n - 1,
    half = Math.max(1, Math.round(0.06 / dt)),
    pad = Math.round(0.05 / dt) + half,
    long = v => Math.max(2, Math.round(rampFor(2 * v * y, 2.2) / dt)),
    // Bild i, auch über die Naht einer Schleife hinweg. Außerhalb eines Clips gibt es keines
    at = i => (loop ? ((i % last) + last) % last : i >= 0 && i <= last ? i : -1),
    R = long(Math.max(...q)),
    reach = (v, f, out) =>
      v.map((_, i) => {
        let m = v[i];
        for (let d = -R; d <= R; d++) m = f(m, at(i + d) < 0 ? out : v[at(i + d)]);
        return m;
      }),
    wide = reach(q, Math.max, 0),
    need = reach(wide, Math.min, 0).map((v, i) => Math.max(v, q[i])),
    e = new Array(n).fill(0);
  need.forEach((v, j) => {
    if (!(v > 0)) return;
    const r = long(v);
    for (const dir of [-1, 1]) {
      // Ist der Rand selbst frei, beginnt oder endet der Clip genau wie geschrieben, auch wenn der Weg dorthin kurz ist
      const way = loop ? Infinity : dir < 0 ? j : last - j,
        flat = need[dir < 0 ? 0 : last] > 0 && way - pad < Math.max(0.5 * r, 0.12 / dt),
        hold = flat ? Infinity : Math.min(pad, Math.floor(way / 3)),
        ramp = Math.max(1, Math.min(r, way - hold));
      for (let d = 0; d <= Math.min(last, hold + ramp); d++) {
        const i = at(j + dir * d);
        if (i < 0) break;
        e[i] = Math.max(e[i], v * (d <= hold ? 1 : ease(1 - (d - hold) / ramp)));
      }
    }
  });
  let out = e;
  for (let round = 0; round < 2; round++)
    out = out.map((_, i) => {
      const h = loop ? half : Math.min(half, i, last - i);
      let sum = 0;
      for (let d = -h; d <= h; d++) sum += out[at(i + d)];
      return sum / (2 * h + 1);
    });
  return out;
}

// move(give) rechnet den Clip mit dem Nachgeben neu: give = { y, pitch, e }, e je Bild das Vielfache davon. wants: verlangte Abstände aus
// `expect A clear B 1cm`, von Haut zu Haut
export function giveWay(B, S, move, wants = []) {
  const { over, worst } = tight(B, S),
    dt = S.times[1] - S.times[0],
    MOST = 1.2,
    y = 0.06 * B.size,
    give = (q, z) => {
      // Nase hoch, wenn der Nachbar vorn sitzt, Nase runter, wenn er hinten sitzt
      const ahead = dot(sub(B.J[z.joints[0]].rest, B.J[B.body].rest), B.fwd),
        pitch = Math.abs(ahead) < 0.05 * B.size ? 0 : -12 * Math.sign(ahead),
        gave = { y, pitch, e: swell(q, dt, y, S.loop), leg: worst.a, from: z };
      return Object.assign(move(gave), { gave });
    },
    sum = e => e.reduce((a, v) => a + v, 0);
  let best = { S, over: worst.over, e: over.map(() => 0) };
  if (worst.over > 0) {
    let q = over.map(v => (v > 0 ? 0.1 + (0.5 * v) / worst.over : 0));
    for (let round = 0; round < 3; round++) {
      const T = give(q, worst.z),
        now = tight(B, T),
        { e } = T.gave,
        // So viel bringt eine Einheit, gemessen dort, wo es am engsten ist
        per = Math.max(0.02 * worst.over, (worst.over - now.over[worst.i]) / Math.max(1e-6, e[worst.i]));
      // Was reicht, ist besser als mehr. Was nicht reicht, ist umso besser, je mehr es hilft
      if (now.worst.over <= 0 ? best.over > 0 || sum(e) < sum(best.e) : now.worst.over < best.over)
        best = { S: T, over: now.worst.over, e };
      const next = over.map((v, i) => {
        if (v <= 0 && now.over[i] <= 0) return 0;
        const own = e[i] > 0.1 ? (v - now.over[i]) / e[i] : per;
        return Math.min(MOST, (1.1 * Math.max(v, now.over[i])) / Math.max(0.5 * per, Math.min(2 * per, own)));
      });
      // Reicht es und ginge es kaum mit weniger, ist es gut
      if (now.worst.over <= 0 ? sum(q) - sum(next) < 0.12 * sum(q) : q.every((v, i) => next[i] <= v + 0.01))
        break;
      q = next;
    }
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
  const bad = miss.map(() => false);
  for (const more of [0.2, 0.5]) {
    if (!miss.some(v => v > 0)) break;
    miss.forEach((v, i) => v > 0 && (bad[i] = true));
    const T = give(
      best.e.map((v, i) => v + (bad[i] ? more : 0)),
      feet.has(L[0].x) ? L[0].z : L[0].x,
    );
    miss = short(T);
    if (!miss.some(v => v > 0) && tight(B, T).worst.over <= 0) best = { S: T, e: T.gave.e };
  }
  return best.S;
}
