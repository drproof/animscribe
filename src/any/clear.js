// `expect tentacle clear leg1 1cm` misst nicht nur: Eine freie Kette hält den Abstand selbst ein. Sie dreht sich als Ganzes um ihre
// Wurzel, so wenig wie möglich und nur dort, wo es zu eng ist. Hält ihre Spitze gerade ein Ziel, dreht sie sich um die Linie von der
// Wurzel zur Spitze: Die Mitte weicht aus, die Spitze bleibt
import { add, sub, mul, dist, norm, len, qaxis, qrot, qmul, clamp } from '../math.js';
import { apart, skinOf, skinned } from './skin.js';
import { inside } from './things.js';
import { fade, rampFor } from './fade.js';
import { smooth } from './curves.js';

const up = [0, 1, 0];

// Welche Ketten wie weit auseinander bleiben sollen, und wann. Ohne Maß ist nichts verlangt, was `check` nicht ohnehin findet
export function wishes(B, clip, dur, pick) {
  const out = [];
  for (const { a } of clip.expect ?? []) {
    if (a?.[1] !== 'clear' || !a[2]) continue;
    const need = a
        .slice(3)
        .map(x => /^(\d*\.?\d+)cm$/.exec(x))
        .find(Boolean),
      time = a
        .slice(3)
        .map(x => /^(\d*\.?\d+)(?:-(\d*\.?\d+))?$/.exec(x))
        .find(Boolean),
      side = x =>
        x === 'body' ? [{ name: x, joints: [B.body] }] : pick(B, x.replace(/\.tip$/, ''), () => []);
    if (!need || !+need[1]) continue;
    const at = a.includes('start') ? 0 : a.includes('end') ? dur : null,
      span = at !== null ? [at, at] : time ? [+time[1], +(time[2] ?? time[1])] : [0, dur];
    for (const x of side(a[0]))
      for (const z of side(a[2]))
        if (!x.joints.some(j => z.joints.includes(j)))
          out.push({
            x,
            z,
            need: +need[1] / 100 + 0.002 * B.size,
            span,
            kin: B.J[x.joints[0]].parent === B.J[z.joints[0]].parent,
          });
  }
  return out;
}

export function keepClear(B, clip, frames, times, bendAll, pick, loop) {
  const dur = times.at(-1),
    dt = times[1] - times[0],
    // Was am selben Knochen sitzt, trennt der Körper (yield.js): Dreht sich die Kette, bleibt ihre Wurzel, wo sie ist
    W = wishes(B, clip, dur, pick).filter(w => !w.kin),
    moved = [];
  if (!W.length || !(dt > 0)) return moved;
  const skin = skinOf(B),
    things = Object.values(B.things),
    points = (f, L) => L.map(j => skin[j].map(v => skinned(B, f, v))),
    seen = new Map(),
    at = (f, j) => {
      if (!seen.has(f)) seen.set(f, []);
      return (seen.get(f)[j] ??= points(f, [j])[0]);
    },
    // Eine Kugel um die Haut jedes Knochens. Wo sich zwei Kugeln nicht nahe kommen, muss niemand rechnen
    ball = B.J.map(j => {
      const L = skin[j.i].map(v => sub(v.p, j.rest)),
        m = L.reduce((a, p) => add(a, mul(p, 1 / L.length)), [0, 0, 0]);
      return { m, r: 1.15 * L.reduce((a, p) => Math.max(a, dist(p, m)), 0) };
    }),
    mid = (f, L) => L.map(j => add(f.p[j], qrot(f.W[j], ball[j].m))),
    stands = new Set(frames.flatMap(f => (f.feet ?? []).map(x => x.c))),
    free = c =>
      c.kind &&
      c.kind !== 'spine' &&
      c.kind !== 'bit' &&
      !c.override &&
      !c.kids.length &&
      c.joints.length > 1 &&
      !stands.has(c) &&
      !c.joints.includes(B.body);
  for (const { x, z, need, span } of W) {
    if (!free(x) && !free(z)) continue;
    const near = f => {
        const [a, b] = [x.joints.map(() => []), z.joints.map(() => [])];
        const [m, n] = [mid(f, x.joints), mid(f, z.joints)];
        let any = false;
        for (const [i, j] of x.joints.entries())
          for (const [k, l] of z.joints.entries())
            if (dist(m[i], n[k]) < ball[j].r + ball[l].r + need) {
              [a[i], b[k]] = [at(f, j), at(f, l)];
              any = true;
            }
        return any ? apart(a, b, need) : need;
      },
      gaps = frames.map((f, i) =>
        times[i] < span[0] - 1e-6 || times[i] > span[1] + 1e-6 ? Infinity : near(f),
      );
    // Ein Abschnitt nach dem anderen, jeder mit seiner eigenen kleinsten Drehung
    for (let i = 0; i < frames.length; i++) {
      if (gaps[i] >= need) continue;
      let to = i;
      for (let k = i; k < frames.length && k <= to + 0.3 / dt; k++) if (gaps[k] < need) to = k;
      for (const [c, o] of [
        [x, z],
        [z, x],
      ])
        if (free(c) && aside(c, o, i, to)) {
          moved.push({ chain: c.name, from: o.name, start: times[i], end: times[to] });
          break;
        }
      i = to;
    }

    function aside(c, o, from, to) {
      const root = c.joints[0],
        others = B.J.map(j => j.i).filter(j => !c.joints.includes(j) && j !== B.J[root].parent),
        tip = sub(c.tip, B.J[c.joints.at(-1)].rest),
        bad = frames.map((_, k) => k >= from && k <= to && gaps[k] < need),
        worst = gaps.reduce((a, v, k) => (bad[k] && (a < 0 || v < gaps[a]) ? k : a), -1),
        order = [worst, ...frames.keys()],
        was = [];
      // Wie es in Bild k war: Was vorher schon enger oder tiefer lag, zählt nicht gegen den Versuch
      const before = k =>
        (was[k] ??= (() => {
          const f = frames[k],
            own = points(f, c.joints),
            rest = points(f, others),
            hold = Math.max(0, ...(f.ends ?? []).filter(e => e.c === c).map(e => e.w)),
            chord = sub(add(f.p[c.joints.at(-1)], qrot(f.W[c.joints.at(-1)], tip)), f.p[root]);
          return {
            rest,
            target: points(f, o.joints),
            other: apart(own, rest, 0.004 * B.size),
            low: Math.min(B.floor, ...own.flat().map(p => p[1])) - 0.001 * B.size,
            stuck: own.flat().filter(p => things.some(t => inside(t, p))).length,
            swing: smooth(clamp((0.995 - hold) / 0.55, 0, 1)),
            pivot: len(chord) > 1e-6 ? norm(chord) : null,
          };
        })());
      const turned = (k, q) => {
        const f = frames[k],
          g = { p: [...f.p], W: [...f.W] };
        for (const j of c.joints) {
          g.p[j] = add(f.p[root], qrot(q, sub(f.p[j], f.p[root])));
          g.W[j] = qmul(q, f.W[j]);
        }
        return g;
      };
      for (let deg = 3; deg <= 36; deg += 3) {
        const e = fade(bad, frames.length, dt, rampFor(2 * Math.sin((deg * Math.PI) / 360) * c.len, 8), {
          loop,
        });
        if (!e) return false;
        for (const axis of [null, up, B.left, B.fwd])
          candidate: for (const a of [deg, -deg]) {
            const turns = [];
            for (const k of order) {
              if (!e[k] || turns[k]) continue;
              const w = before(k);
              if (!axis && !w.pivot) continue candidate;
              const q = qaxis(axis ?? w.pivot, a * e[k] * (axis ? w.swing : 1)),
                own = points(turned(k, q), c.joints),
                flat = own.flat();
              if (
                apart(own, w.target, need) < (bad[k] ? need : Math.min(need, gaps[k])) - 1e-9 ||
                flat.some(p => p[1] < w.low) ||
                apart(own, w.rest, 0.004 * B.size) < w.other - 1e-9 ||
                (things.length && flat.filter(p => things.some(t => inside(t, p))).length > w.stuck)
              )
                continue candidate;
              turns[k] = q;
            }
            turns.forEach((q, k) => {
              const f = frames[k];
              seen.delete(f);
              bendAll(
                f,
                c,
                c.joints.map(j => qmul(q, f.W[j])),
              );
              if (times[k] >= span[0] - 1e-6 && times[k] <= span[1] + 1e-6) gaps[k] = near(f);
            });
            return true;
          }
      }
      return false;
    }
  }
  return moved;
}
