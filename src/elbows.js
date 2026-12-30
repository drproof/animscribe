// Eine fertige Bewegung auf einer Figur mit breitem Rumpf oder kurzen Armen: Der Unterarm fährt durch den Bauch, etwa beim Klatschen.
// Der Ellbogen schwenkt dann um die Linie von der Schulter zur Hand nach außen. Reicht das nicht, gehen beide Hände gemeinsam
// ein Stück nach vorn, damit sie sich weiter genauso treffen.
import { sub, add, mul, norm, len, dot, clamp, qmul, qrot, qnorm, qaxis, qfromto } from './math.js';
import { inBody } from './expect.js';

// Vom kleinsten Eingriff zum größten: Weg der Hände in Metern, Schwenk in Grad. Weiter als 48 Grad sieht nach Flügeln aus
const TRY = [0, 1, 2, 3, 4]
  .flatMap(a => [0, 1, 2, 3, 4].map(b => [a, b]))
  .filter(([a, b]) => a + b <= 5)
  .sort((p, q) => p[0] + p[1] - q[0] - q[1])
  .map(([a, b]) => [0.015 * a, 12 * b]);

export function freeArms(M, S) {
  const { by, nodes } = M,
    T = S.times,
    F = S.frames,
    n = F.length,
    dt = T[1] - T[0],
    chest = by.spine2 ?? by.spine1 ?? by.spine,
    sides = ['l', 'r'].map(c => {
      const arm = by[`arm.${c}`],
        fore = by[`elbow.${c}`],
        hand = by[`hand.${c}`],
        deep = arm && fore && hand && inBody(M, S, `elbow.${c}`);
      if (!deep) return null;
      const under = q => {
          const r = new Set([q.i]);
          nodes.forEach((k, i) => r.has(k.parent) && r.add(i));
          return r;
        },
        [A, B, C] = [arm, fore, hand].map(under);
      return {
        arm,
        fore,
        hand,
        deep,
        out: c === 'l' ? 1 : -1,
        A: [...A].filter(i => !B.has(i)),
        B: [...B].filter(i => !C.has(i)),
        C: [...C],
      };
    });
  if (!chest || n < 3 || sides.some(s => !s)) return S;
  const ahead = f => norm(qrot(f.W[chest.i], [0, 0, 1]));
  // Hand um go verschieben, Ellbogen um deg schwenken, Längen bleiben
  const moved = (f, s, deg, go) => {
    const a = f.p[s.arm.i],
      e = f.p[s.fore.i],
      h = f.p[s.hand.i],
      L1 = len(sub(e, a)),
      L2 = len(sub(h, e)),
      old = norm(sub(h, a));
    let to = sub(add(h, go), a);
    const far = clamp(len(to), Math.abs(L1 - L2) * 1.02 + 1e-6, Math.max(len(sub(h, a)), 0.995 * (L1 + L2))),
      dir = norm(to);
    to = mul(dir, far);
    const bow = sub(sub(e, a), mul(old, dot(sub(e, a), old)));
    if (len(bow) < 1e-5) return f;
    const side = norm(qrot(qmul(qaxis(dir, deg), qfromto(old, dir)), bow)),
      x = (L1 * L1 + far * far - L2 * L2) / (2 * far),
      e1 = add(a, add(mul(dir, x), mul(side, Math.sqrt(Math.max(0, L1 * L1 - x * x))))),
      h1 = add(a, to),
      // Erst die Ebene des Arms mitdrehen, dann den Rest auf kürzestem Weg
      turn = qmul(qaxis(dir, deg), qfromto(old, dir)),
      aim = (v, w) => qnorm(qmul(qfromto(norm(qrot(turn, v)), norm(w)), turn)),
      Q1 = aim(sub(e, a), sub(e1, a)),
      Q2 = aim(sub(h, e), sub(h1, e1)),
      g = { ...f, W: [...f.W], p: [...f.p] };
    for (const i of s.A) {
      g.W[i] = qnorm(qmul(Q1, f.W[i]));
      g.p[i] = add(a, qrot(Q1, sub(f.p[i], a)));
    }
    for (const i of s.B) {
      g.W[i] = qnorm(qmul(Q2, f.W[i]));
      g.p[i] = add(e1, qrot(Q2, sub(f.p[i], e)));
    }
    for (const i of s.C) g.p[i] = add(h1, sub(f.p[i], h));
    return g;
  };
  const step = Math.max(1, Math.round(0.066 / dt)),
    limit = 0.012 * M.scale,
    push = new Array(n).fill(0),
    turns = sides.map(() => new Array(n).fill(0)),
    spread = (V, k, v) => {
      for (let i = Math.max(0, k - step + 1); i < Math.min(n, k + step); i++) V[i] = Math.max(V[i], v);
    };
  // Nach vorn dürfen die Hände nur, wenn sie beieinander sind. Eine Hand am Griff oder an der Wand bleibt dort
  const together = f => len(sub(f.p[sides[0].hand.i], f.p[sides[1].hand.i])) < 0.3 * M.scale;
  for (let k = 0; k < n; k += step)
    sides.forEach((s, j) => {
      const d0 = s.deep(F[k]);
      if (d0 <= limit) return (s.last = null);
      const z = ahead(F[k]),
        both = together(F[k]);
      let best = { d: d0, deg: 0, far: 0 };
      // Was eben noch half, hilft meist auch jetzt. Das spart fast die ganze Suche
      if (s.last && (both || !s.last.far)) {
        const d = s.deep(moved(F[k], s, s.out * s.last.deg, mul(z, s.last.far * M.scale)));
        if (d <= Math.max(0.7 * limit, 1.15 * s.last.d) && d <= 0.7 * d0) best = { ...s.last, d };
      }
      const found = best.d < d0;
      for (const [far, deg] of found ? [] : TRY) {
        if ((far && !both) || !(far || deg)) continue;
        const d = s.deep(moved(F[k], s, s.out * deg, mul(z, far * M.scale)));
        if (d < best.d - 0.001) best = { d, deg, far };
        if (d <= 0.7 * limit) break;
      }
      if (best.d > 0.7 * d0) return;
      s.last = best;
      spread(turns[j], k, best.deg);
      spread(push, k, best.far * M.scale);
    });
  if (!turns.flat().some(Boolean) && !push.some(Boolean)) return S;
  // Davor und danach weich hinein und hinaus, dazwischen nicht hin und her
  const wide = Math.max(1, Math.round(0.14 / dt)),
    at = (V, i) => V[S.loop ? ((i % (n - 1)) + n - 1) % (n - 1) : clamp(i, 0, n - 1)],
    soft = V => {
      const top = V.map((_, i) => {
        let m = 0;
        for (let k = -wide; k <= wide; k++) m = Math.max(m, at(V, i + k));
        return m;
      });
      return top.map((_, i) => {
        let a = 0,
          w = 0;
        for (let k = -wide; k <= wide; k++) {
          const g = Math.cos((Math.PI / 2) * (k / (wide + 1))) ** 2;
          a += g * at(top, i + k);
          w += g;
        }
        return a / w;
      });
    },
    far = soft(push),
    deg = turns.map(soft);
  return {
    ...S,
    frames: F.map((f, i) => {
      const go = mul(ahead(f), far[i]);
      let g = f;
      sides.forEach((s, j) => {
        if (far[i] > 1e-5 || deg[j][i] > 0.01) g = moved(g, s, s.out * deg[j][i], go);
      });
      return g;
    }),
  };
}
