// Eine aufgenommene Gangschleife lenken: Tempo ändern und um eine Kurve biegen. Aufgesetzte Füße wandern dabei genau mit dem Boden,
// Körper und Arme behalten ihre Bewegung. Neigung und Vorauslaufen von Kopf und Brust wie bei `curve` in turn.js.
import { reach } from './bridge.js';
import { add, sub, mul, qmul, qinv, qrot, qaxis, qnorm, qdot, slerp, clamp } from './math.js';
import { yawQ } from './turn.js';
const D = Math.PI / 180,
  mean = V => mul(V.reduce(add, [0, 0, 0]), 1 / V.length);

// Fertige Schleife, die vorwärts geht: So sieht sie für den Weg aus wie ein eigener Gang. Sonst unverändert
export function asGait(M, S) {
  if (!S.motion || !S.loop || S.gait || M.beast || !((S.move || 0) > 0.05) || !M.by['leg.l']) return S;
  const leg = M.by['leg.l'].rest[1],
    hip = mean(S.frames.map(f => f.p[M.by.hips.i]))[1],
    kind = S.move > 0.75 * Math.sqrt(9.81 * leg) ? 'run' : hip < 0.85 * M.by.hips.rest[1] ? 'sneak' : 'walk';
  return {
    ...S,
    recorded: true,
    gait: { speed: S.move, stride: S.motion.stride, info: '' },
    clip: { ...S.clip, gait: { kind, opt: {} } },
  };
}

// f: Tempo gegenüber der Aufnahme, w: Grad je Sekunde, + nach links
export function steer(M, S, f = 1, w = 0) {
  if (f === 1 && !w) return { ...S };
  const { nodes, by } = M,
    kids = i => {
      const s = new Set([i]);
      for (let j = i + 1; j < nodes.length; j++) if (s.has(nodes[j].parent)) s.add(j);
      return [...s];
    },
    body = kids(by.hips.i),
    below = Object.fromEntries(
      ['hips', 'spine', 'spine1', 'spine2', 'neck', 'head', 'foot.l', 'foot.r']
        .filter(n => by[n])
        .map(n => [n, kids(by[n].i)]),
    ),
    legs = ['l', 'r'].map(c => ['leg', 'knee', 'foot', 'toe'].map(n => by[`${n}.${c}`])),
    inLeg = new Set(legs.flatMap(c => kids(c[0].i))),
    // Langsamer geht man mit kürzeren und selteneren Schritten zugleich
    step = f ** 0.6,
    calm = clamp(1 - 0.7 * (1 - step), 0.4, 1.15),
    dur = (S.dur * step) / f,
    v = S.move * f,
    k = (w * D) / v,
    W = Math.abs(w),
    sg = Math.sign(w),
    run = S.clip.gait.kind === 'run',
    lean = ((run ? 0.4 : 0.7) * Math.atan((v * W * D) / 9.81) * sg) / D,
    head = sg * (run ? 26 * (1 - Math.exp(-W / 45)) : 20 * (1 - Math.exp(-W / 22))),
    chest = sg * (W ? Math.min(20, 0.16 * W + 1) : 0),
    hip = 0.115 * w,
    H = by.hips.rest[1],
    at = mean(S.frames.map(f => f.p[by.hips.i])),
    local = (f, j) => qmul(qinv(f.W[nodes[j].parent]), f.W[j]),
    // Mittlere Haltung der Schleife: Bei kleinen Schritten schwingen auch Arme und Rumpf weniger
    mid = new Map(
      body
        .filter(j => j !== by.hips.i && !inLeg.has(j))
        .map(j => {
          const q0 = local(S.frames[0], j),
            s = [0, 0, 0, 0];
          for (const x of S.frames.slice(1)) {
            const q = local(x, j),
              g = qdot(q, q0) < 0 ? -1 : 1;
            q.forEach((c, i) => (s[i] += g * c));
          }
          return [j, qnorm(s)];
        }),
    ),
    spread = (n, list) => list.filter(x => by[x]).map(x => [x, n / list.filter(y => by[y]).length]);
  const frames = S.frames.map(old => {
    const g = { ...old, W: [...old.W], p: [...old.p] },
      turn = (name, q) => {
        const o = g.p[by[name].i];
        for (const j of below[name]) {
          g.p[j] = add(o, qrot(q, sub(g.p[j], o)));
          g.W[j] = qmul(q, g.W[j]);
        }
      };
    const h = old.p[by.hips.i];
    g.p[by.hips.i] = add(
      [at[0] + (h[0] - at[0]) * calm, at[1] + (h[1] - at[1]) * calm, h[2]],
      [Math.tan(lean * D) * H * 0.75, 0, 0],
    );
    g.W[by.hips.i] = qmul(qmul(yawQ(hip), qaxis([0, 0, 1], -lean)), old.W[by.hips.i]);
    for (const j of body) {
      if (j === by.hips.i) continue;
      const u = nodes[j].parent,
        q = local(old, j);
      g.W[j] = qnorm(qmul(g.W[u], mid.has(j) ? slerp(mid.get(j), q, calm) : q));
      g.p[j] = add(g.p[u], qrot(g.W[u], qrot(qinv(old.W[u]), sub(old.p[j], old.p[u]))));
    }
    if (w) {
      for (const [n, a] of spread(1, ['spine', 'spine1', 'spine2']))
        turn(n, qmul(yawQ((chest - hip) * a), qaxis([0, 0, 1], 0.15 * lean * a)));
      for (const [n, a] of spread(1, ['neck', 'head']))
        turn(n, qmul(yawQ((head - chest) * a), qaxis([0, 0, 1], 0.6 * lean * a)));
    }
    for (const c of legs) {
      const [, , foot, toe] = c,
        ball = old.p[toe.i],
        z = at[2] + (ball[2] - at[2]) * step,
        d = k * z,
        up = clamp((ball[1] - toe.rest[1]) / (0.05 * H), 0, 1),
        t = w ? qmul(yawQ(d / D), qaxis([0, 0, 1], -0.6 * lean * up)) : [0, 0, 0, 1],
        to =
          Math.abs(k) > 1e-6
            ? add([1 / k, 0, 0], qrot(yawQ(d / D), [ball[0] - 1 / k, 0, 0]))
            : [ball[0], 0, z],
        goal = add([to[0], ball[1], to[2]], qrot(t, sub(old.p[foot.i], ball))),
        q = qmul(qmul(t, old.W[foot.i]), qinv(g.W[foot.i]));
      turn(foot.name, q);
      reach(g, c, goal, kids);
    }
    return g;
  });
  return {
    ...S,
    frames,
    dur,
    times: S.times.map(t => (t * step) / f),
    move: v,
    spin: w,
    belt: S.belt?.map(x => x * f),
    gait: { ...S.gait, speed: v, stride: S.gait.stride * step },
    motion: { ...S.motion, stride: S.motion.stride * step },
  };
}
