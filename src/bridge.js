// Uebergang zwischen zwei fertigen Clips: beide laufen weiter, waehrend ueberblendet wird. Gangarten gehen im selben Takt ueber, Fuesse bleiben am Boden haften oder machen einen kleinen Schritt.
import { arc, swing, yawQ } from './turn.js';
import { route } from './path.js';
import {
  add,
  sub,
  mul,
  dot,
  cross,
  len,
  dist,
  norm,
  mix,
  lerp,
  clamp,
  qmul,
  qinv,
  qrot,
  qfromto,
  qaxis,
  slerp,
  qnorm,
  QI,
  qang,
  D,
} from './math.js';

const GO = [0.2, 0.5],
  HALT = [0.28, 0.5];
const s5 = x => {
    x = clamp(x, 0, 1);
    return x * x * x * (x * (6 * x - 15) + 10);
  },
  s3 = x => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
// Reihenfolge im Koerper: Blick und Becken gehen voran, Arme und Haende folgen
const LAG = {
  hips: 0,
  leg: 0,
  knee: 0,
  foot: 0,
  toe: 0,
  paw: 0,
  head: 0,
  neck: 0.02,
  neck1: 0.02,
  spine: 0.04,
  spine1: 0.07,
  spine2: 0.1,
  clav: 0.12,
  arm: 0.14,
  elbow: 0.19,
  hand: 0.24,
};
const lagOf = (n, beast) =>
  beast && /^(arm|elbow|hand|paw)/.test(n) ? 0 : (LAG[n.split('.')[0]] ?? (/^tail/.test(n) ? 0.2 : 0.1));
// Lage eines Clips zu einer beliebigen Zeit; Schleifen laufen weiter, einmalige Clips halten ihr Ende
function at(S, t) {
  const N = S.frames.length - 1;
  if (S.loop) t = ((t % S.dur) + S.dur) % S.dur;
  const x = clamp(t / S.dur, 0, 1) * N,
    i = Math.min(N - 1, Math.floor(x)),
    k = x - i,
    a = S.frames[i],
    b = S.frames[i + 1];
  return { k, a, b };
}
const strideOf = S => S.gait?.stride ?? S.motion?.stride ?? 0;
const cyclic = S => S.loop && Math.abs(strideOf(S)) > 0 && !S.gait?.flight;

// Dreht sich ein Clip um (turn), wird er fuer den Uebergang so zurueckgedreht, dass die Figur zur Zeit t wieder nach vorn schaut
const headAt = (S, t) => (S.gait?.heading ? S.gait.heading(clamp(t / S.dur, 0, 1)) : 0);
// Abheben und Landen nehmen das Tempo des Flugs daneben auf, statt in der Luft stehenzubleiben
const paceOf = (S, near, t) =>
  S.gait?.glide ? S.gait.glide(clamp(t / S.dur, 0, 1)) * (near?.move || 0) : S.move || 0;
// Drehtempo in Grad pro Sekunde: wer mitten aus einer Drehung kommt oder in sie hineingeht, dreht im Uebergang schon oder noch mit
const rateAt = (S, t) => {
  const a = Math.max(0, t - 0.02),
    b = Math.min(S.dur, t + 0.02);
  return S.gait?.heading && b - a > 0.03 ? (headAt(S, b) - headAt(S, a)) / (b - a) : 0;
};
function faced(M, S, t) {
  const a = headAt(S, t);
  if (Math.abs(a) < 1e-6 && Math.abs(rateAt(S, t)) < 1) return S;
  // mitten in der Drehung dreht der Uebergang selbst weiter: jedes Bild fuer sich nach vorn, sonst zaehlte die Drehung doppelt
  const mid = Math.abs(rateAt(S, t)) >= 1,
    face = S.frames.map((_, i) => {
      const h = mid ? headAt(S, (i / (S.frames.length - 1)) * S.dur) : a;
      return { q: yawQ(-h), o: swing(S.gait.pivot ?? 0, h) };
    }),
    on = M.nodes.map(n => rooted(M.nodes, n) || S.clip.holds.some(h => h.n === n));
  return {
    ...S,
    spin: rateAt(S, t),
    onSpot: true,
    frame0: S.frames[0],
    frames: S.frames.map((f, k) => ({
      ...f,
      W: f.W.map((w, i) => (on[i] ? qmul(face[k].q, w) : w)),
      p: f.p.map((p, i) => (on[i] ? qrot(face[k].q, sub(p, face[k].o)) : p)),
    })),
    gait: { ...S.gait, heading: null, side: (-rateAt(S, t) * (S.gait.pivot ?? 0) * Math.PI) / 180 }, // der Drehpunkt liegt nicht unter der Mitte
  };
}
// Weg, den ein einmaliger Clip selbst zuruecklegt (Sprung nach vorn): der Fuss, der sich am wenigsten bewegt hat
function walked(M, S, t) {
  const F = M.by.hips?.fig ? FEET(M).map(c => c[3].i) : [];
  if (S.loop || S.onSpot || S.gait?.glide || !F.length) return [0, 0, 0];
  const x = at(S, t),
    d = F.map(i => sub(mix(x.a.p[i], x.b.p[i], x.k), (S.frame0 ?? S.frames[0]).p[i])).sort(
      (a, b) => Math.hypot(a[0], a[2]) - Math.hypot(b[0], b[2]),
    )[0];
  /* bleibt ein Fuss stehen, ist es nur eine andere Haltung */ return Math.hypot(d[0], d[2]) >
    0.12 * M.by.hips.rest[1]
    ? [d[0], 0, d[2]]
    : [0, 0, 0];
}
// Fertige Bewegungen aus einer Datei beginnen oft woanders, als die vorige aufhört: im Sitzen einen halben Meter weiter vorn, nach
// einer Drehung in anderer Richtung. Dann wird die Figur nicht dorthin geschoben, sondern B beginnt dort, wo A steht oder sitzt.
function offset(M, A, tA, B, tB) {
  const gone = walked(M, A, tA),
    same = { p: gone, a: 0 };
  if (!(A.motion || B.motion) || !M.by.hips?.fig || cyclic(A) || A.gait?.glide || B.gait?.glide) return same;
  const H = M.by.hips.rest[1],
    look = (S, t) => {
      const x = at(S, t),
        pos = i => mix(x.a.p[i], x.b.p[i], x.k),
        q = slerp(x.a.W[M.by.hips.i], x.b.W[M.by.hips.i], x.k),
        z = qrot(q, [0, 0, 1]);
      return {
        hips: pos(M.by.hips.i),
        feet: FEET(M).map(c => pos(c[2].i)),
        up: qrot(q, [0, 1, 0])[1] > 0.5,
        yaw: (Math.atan2(z[0], z[2]) * 180) / Math.PI,
      };
    },
    a = look(A, tA),
    b = look(B, tB),
    flat = (u, v) => Math.hypot(u[0] - v[0], u[2] - v[2]),
    shift = gone => p => sub(p, gone),
    turn = a.up && b.up ? ((((a.yaw - b.yaw + 180) % 360) + 360) % 360) - 180 : 0,
    turned = Math.abs(turn) > 35 ? turn : 0,
    low = Math.max(a.hips[1], b.hips[1]) < 0.8 * H,
    moved = shift(gone),
    off = flat(moved(a.hips), b.hips),
    step = Math.min(...a.feet.map((f, i) => flat(moved(f), b.feet[i])));
  // im Sitzen zählt jeder Zentimeter, im Stehen gleicht ein kleiner Schritt den Unterschied aus
  if (!turned && (low ? off < 0.01 * H : off < 0.12 * H || (!cyclic(B) && step < 0.12 * H))) return same;
  const mid = x => {
      const L = low || cyclic(B) ? [x.hips] : [x.hips, ...x.feet];
      return mul(L.reduce(add, [0, 0, 0]), 1 / L.length);
    },
    p = sub(mid(a), qrot(yawQ(turned), mid(b)));
  return { p: [p[0], 0, p[2]], a: turned };
}
const rooted = (nodes, n) => {
  while (n.parent >= 0) n = nodes[n.parent];
  return !!n.fig;
};

export function bridge(M, clip, A, B, fail) {
  if (A.gait?.heading) A = faced(M, A, clip.bridge.tA ?? A.dur);
  if (B.gait?.heading) B = faced(M, B, clip.bridge.tB ?? 0);
  for (const S of [A, B])
    if (S.gait?.ride) fail(`\`${S.name}\` needs no bridge: ${S.gait.info.split('; ')[1]}`);
  for (const S of [A, B])
    if (S.clip.gait?.opt.travel || S.clip.march?.opt.travel || S.clip.motion?.travel)
      fail(`bridge needs \`${S.name}\` in place, without travel`);
  const { tA, tB } = clip.bridge,
    cost = r =>
      8 * (r.close ?? 0) +
      r.worst +
      4 * r.miss +
      0.3 * r.steps * M.scale +
      (Math.max(0, r.fast - 420) / 420) ** 2 * 0.3 * M.scale,
    seek = (len, go) => {
      const c = Array.from({ length: 16 }, (_, i) => ({ t: (len * i) / 16, c: 0 }));
      for (const x of c) x.c = cost(go(x.t, 15).quality);
      c.sort((a, b) => a.c - b.c);
      let best = null;
      for (const x of c.slice(0, 5)) {
        const S = go(x.t, clip.fps),
          k = cost(S.quality);
        if (!best || k < best.k) best = { S, k };
      }
      return best.S;
    }; // 16 Einstiege grob, die besten 5 im vollen Takt
  if (tA > A.dur || tB > B.dur)
    fail(`bridge @time must lie inside the clip: ${A.name} ${A.dur}s, ${B.name} ${B.dur}s`);
  const start = tA ?? (A.loop ? 0 : A.dur),
    fig = M.by.hips?.fig,
    hy = (S, t) => at(S, t).a.p[M.by.hips.i][1];
  if (
    fig &&
    !(A.gait?.glide || B.gait?.glide) &&
    Math.abs(hy(A, start) - hy(B, tB ?? 0)) > (A.gait?.squat || B.gait?.squat ? 0.5 : 0.3) * M.by.hips.rest[1]
  )
    fail(
      `${A.name} and ${B.name} meet at different heights (standing, sitting, lying): use the ready-made way down or up (sit, lie, sit back, death, rise) and bridge to its standing end`,
    );
  if (tA === null && cyclic(A) && !cyclic(B))
    return seek(A.dur, (t, fps) => make(M, clip, A, B, t, tB ?? 0, false, fps)); // Anhalten: den Fuss abwarten, mit dem es am ruhigsten geht
  if (tB !== null || !cyclic(B)) return make(M, clip, A, B, start, tB ?? 0, false);
  if (cyclic(A) && fig && !M.beast && (A.gait?.side || B.gait?.side))
    return seek(1, (d, fps) => make(M, clip, A, B, start, d, true, fps)); // seitwaerts zaehlt der Abstand der Fuesse, nicht nur der Takt
  if (
    cyclic(A) &&
    A.name === B.name &&
    A.clip.gait?.kind === B.clip.gait?.kind &&
    Math.abs(A.dur - B.dur) < 1e-6
  )
    return make(M, clip, A, B, start, 0, true); // derselbe Gang, nur mit Bogen
  if (cyclic(A)) {
    const n = 24,
      r = Array.from({ length: n }, (_, i) => i / n)
        .map(d => ({ d, e: offbeat(M, A, B, d) }))
        .sort((a, b) => a.e - b.e)[0];
    return make(M, clip, A, B, start, r.d, true);
  } // gleicher Takt: Versatz suchen, bei dem dieselben Fuesse stehen
  return seek(B.dur, (t, fps) => make(M, clip, A, B, start, t, false, fps));
}
const FEET = M =>
  (M.beast
    ? [
        ['leg', 'knee', 'foot', 'toe'],
        ['arm', 'elbow', 'hand', 'paw'],
      ]
    : [['leg', 'knee', 'foot', 'toe']]
  )
    .flatMap(c => ['.l', '.r'].map(s => c.map(n => M.by[n + s])))
    .filter(c => c.every(Boolean));
function offbeat(M, A, B, d) {
  let e = 0;
  const F = FEET(M),
    H = M.by.hips.i;
  for (let k = 0; k < 24; k++) {
    const a = at(A, (k / 24) * A.dur),
      b = at(B, (k / 24 + d) * B.dur);
    for (const c of F) {
      const i = c[2].i,
        q = (x, S) => {
          const p = sub(mix(x.a.p[i], x.b.p[i], x.k), mix(x.a.p[H], x.b.p[H], x.k));
          return [p[1], p[2] / Math.max(0.2, strideOf(S))];
        },
        u = q(a, A),
        v = q(b, B);
      e += (u[0] - v[0]) ** 2 + 0.5 * (u[1] - v[1]) ** 2;
    }
  }
  return e;
}

function make(M, clip, A, B, tA, tB, sync, fps = clip.fps) {
  const { nodes, by } = M,
    gone = offset(M, A, tA, B, tB),
    back = yawQ(-gone.a),
    T = clip.dur,
    N = Math.max(2, Math.round(T * fps)),
    dt = T / N,
    times = Array.from({ length: N + 1 }, (_, i) => i * dt),
    fig = !!by.hips?.fig,
    H = M.beast ? M.scale : fig ? 1.09 * by.head.rest[1] : 1,
    W0 = u => s5(u / 0.76);
  // Zeiten in beiden Clips: im Takt laufen beide mit derselben, gleitenden Schrittfolge
  const go = !cyclic(A) && cyclic(B) && M.ground,
    halt = cyclic(A) && !cyclic(B) && M.ground,
    rate = u => (go ? s3((u - GO[0]) / GO[1]) : halt ? 1 - s3((u - HALT[0]) / HALT[1]) : 1); // Losgehen: erst Gewicht verlagern, dann kommt der Takt in Gang; Anhalten: der Takt laeuft aus
  let TA = times.map(t => tA + t),
    TB = times.map(t => tB - (T - t));
  if (go || halt) {
    const I = [0];
    for (let i = 1; i <= N; i++) I.push(I[i - 1] + rate((i - 0.5) / N) * dt);
    if (halt) TA = I.map(x => tA + x);
    else TB = I.map(x => tB - (I[N] - x));
  }
  if (sync) {
    let f = 0;
    const P = [tA / A.dur];
    for (let i = 1; i <= N; i++) {
      f = lerp(1 / A.dur, 1 / B.dur, W0((i - 0.5) / N));
      P.push(P[i - 1] + f * dt);
    }
    TA = P.map(p => p * A.dur);
    TB = P.map(p => (p + tB) * B.dur);
  }
  const vA = A.move || 0,
    vB = B.move || 0,
    v = times.map((t, i) => {
      const u = i / N,
        w = W0(u);
      if (A.gait?.glide || B.gait?.glide) return lerp(paceOf(A, B, TA[i]), paceOf(B, A, TB[i]), w);
      return go ? vB * w * rate(u) + vA * (1 - w) : halt ? vA * (1 - w) * rate(u) + vB * w : lerp(vA, vB, w);
    }),
    side = times.map((t, i) => lerp(A.gait?.side ?? 0, B.gait?.side ?? 0, W0(i / N))),
    wA = A.spin || 0,
    wB = B.spin || 0,
    spin = times.map((t, i) => {
      const u = i / N,
        w = W0(u);
      return go ? wB * w * rate(u) + wA * (1 - w) : halt ? wA * (1 - w) * rate(u) + wB * w : lerp(wA, wB, w);
    }),
    turned = spin.slice(1).reduce((s, x, i) => s + ((x + spin[i]) / 2) * dt, 0);
  const loose = nodes.map(n => n.joint === 'free' && n.parent < 0),
    carry = nodes.map((n, i) => {
      // freie Teile, die in beiden Clips gleich an einer Hand oder am Halter sitzen, bleiben dort
      if (!loose[i]) return -1;
      const rel = (S, f, h) => ({
          q: qmul(qinv(f.W[h]), f.W[i]),
          p: qrot(qinv(f.W[h]), sub(f.p[i], f.p[h])),
        }),
        hs = [...A.clip.holds, ...B.clip.holds].filter(h => h.n === n).map(h => h.h.i);
      return (
        hs.find(h => {
          const a = rel(A, at(A, tA).a, h),
            b = rel(B, at(B, tB).a, h);
          return dist(a.p, b.p) < 0.02 && qang(a.q, b.q) < 5;
        }) ?? -1
      );
    });
  const frames = times.map((t, i) => {
    const u = i / N,
      a = at(A, TA[i]),
      b = at(B, TB[i]),
      f = { W: [], p: [], S: (u < 0.5 ? a.a : b.a).S };
    const w = n => s5((u - lagOf(n, M.beast)) / 0.76);
    nodes.forEach((n, j) => {
      const h = carry[j] >= 0 ? carry[j] : n.parent,
        k = n.fig ? w(n.name) : h >= 0 && carry[j] < 0 && nodes[h].fig ? w(nodes[h].name) : W0(u),
        loc = x => {
          const g = y => ({
              q: h < 0 ? y.W[j] : qmul(qinv(y.W[h]), y.W[j]),
              p: h < 0 ? y.p[j] : qrot(qinv(y.W[h]), sub(y.p[j], y.p[h])),
            }),
            c = g(x.a),
            d = g(x.b);
          return { q: slerp(c.q, d.q, x.k), p: mix(c.p, d.p, x.k) };
        },
        c = loc(a),
        d = loc(b);
      if (h < 0 && n.fig) {
        c.p = qrot(back, sub(c.p, gone.p));
        c.q = qmul(back, c.q);
      }
      const q = qnorm(slerp(c.q, d.q, k)),
        p = mix(c.p, d.p, k);
      if (h > j) {
        f.late = true;
        f.W[j] = n.parent < 0 ? q : QI;
        f.p[j] = p;
        return;
      }
      f.W[j] = h < 0 ? q : qnorm(qmul(f.W[h], q));
      f.p[j] = h < 0 ? p : add(f.p[h], qrot(f.W[h], p));
    });
    return f;
  });
  const quality = { worst: 0, miss: 0, steps: 0 };
  if (fig && M.ground) plant();
  if (fig && !M.beast) {
    const a = by['foot.l'].i,
      b = by['foot.r'].i;
    quality.close = Math.max(
      0,
      ...frames.map(f =>
        Math.abs(f.p[a][2] - f.p[b][2]) < 0.15 * H ? 0.06 * H - (f.p[a][0] - f.p[b][0]) : 0,
      ),
    );
  } // Fuesse, die sich treffen oder kreuzen
  quality.fast =
    Math.max(
      ...frames.slice(1).map((f, i) =>
        Math.max(
          0,
          ...(fig
            ? FEET(M)
                .flat()
                .map(n => qang(f.W[n.i], frames[i].W[n.i]))
            : []),
        ),
      ),
    ) * fps;
  const gait = {
    speed: 0,
    act: true,
    bridge: true,
    quick: true,
    info: `leaves \`${A.name}\` at ${r2(tA % (A.loop ? A.dur : 1e9))}s, then start \`${B.name}\` at ${r2(((TB[N] % B.dur) + B.dur) % B.dur)}s${vA || vB ? `; speed ${r2(vA)} to ${r2(vB)}m/s, move it ${r2(v.slice(1).reduce((s, x, i) => s + ((x + v[i]) / 2) * dt, 0))}m` : ''}${Math.abs(turned) > 0.5 ? `, turn it ${r2(turned)} degrees` : ''}${gone.p[0] || gone.p[2] || gone.a ? `; move the figure ${r2(Math.hypot(gone.p[0], gone.p[2]))}m${gone.a ? ` and turn it ${r2(gone.a)} degrees` : ''} when the bridge starts: that is where \`${A.name}\` ends` : ''}${quality.steps ? `, ${quality.steps} small step${quality.steps > 1 ? 's' : ''}` : ''}`,
  };
  return {
    name: clip.name,
    dur: T,
    loop: false,
    clip,
    times,
    frames,
    notes: quality.miss > 0.012 * H ? [{ k: 'REACH', n: 'foot', t: 0, v: quality.miss, x: {} }] : [],
    gait,
    march: null,
    drops: [],
    move: 0,
    belt: v,
    beltX: side,
    beltR: spin,
    restPose: A.restPose,
    quality,
    gone,
    leave: tA,
    enter: TB[N],
    // sanft anhalten, außer es geht gleich in einen Schlag oder Sprung
    halt:
      cyclic(A) &&
      !cyclic(B) &&
      M.ground &&
      !/^(strike|swipe|hit|block|dodge|jump|leap|stumble|death|cast)$/.test(B.clip.gait?.kind)
        ? { kind: A.clip.gait?.kind ?? 'walk', stride: A.dur / (A.clip.gait?.opt.cycles || 1) }
        : null,
  };

  function plant() {
    const F = FEET(M),
      kids = i => {
        const s = new Set([i]);
        for (let j = i + 1; j < nodes.length; j++) if (s.has(nodes[j].parent)) s.add(j);
        return [...s];
      },
      shell = new Map(
        FEET(M)
          .flat()
          .filter(n => /^(foot|toe|hand|paw)\./.test(n.name))
          .map(n => {
            const q = n.hull ?? n.samples ?? [];
            const k = q.length > 40 ? q.filter((_, i) => i % Math.ceil(q.length / 40) === 0) : q;
            return [n, k.length ? k : [{ p: [0, 0, 0], r: 0 }]];
          }),
      ),
      low1 = (f, n) => {
        let y = 1e9;
        const q = qmul(f.W[n.i], n.R);
        for (const s of shell.get(n)) y = Math.min(y, f.p[n.i][1] + qrot(q, s.p)[1] - s.r);
        return y;
      },
      floor0 = c => Math.min(low1(A.restPose, c[2]), low1(A.restPose, c[3])),
      high = (f, c) => Math.min(low1(f, c[2]), low1(f, c[3])) - (c.f0 ??= floor0(c));
    const lift = (S, t, c) => {
        const x = at(S, t);
        return lerp(high(x.a, c), high(x.b, c), x.k);
      },
      eps = (M.beast ? 0.02 : 0.012) * H,
      // Die Figur bleibt an ihrem Ort und dreht sich nicht
      still =
        !M.beast && !spin.some(x => Math.abs(x) > 2) && ![...v, ...side].some(x => Math.abs(x) > 0.03 * H),
      plan = F.map(c => {
        const h = times.map((_, i) =>
            lerp(Math.max(0, lift(A, TA[i], c)), Math.max(0, lift(B, TB[i], c)), W0(i / N)),
          ),
          on = h.map(y => y < eps),
          at = (f, n, s) => add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), s.p)),
          slip = i => {
            let y = 1e9,
              best = null;
            for (const n of [c[2], c[3]])
              for (const s of shell.get(n) ?? []) {
                const v = at(frames[i], n, s)[1] - s.r + at(frames[i - 1], n, s)[1] - s.r;
                if (v < y) {
                  y = v;
                  best = [n, s];
                }
              }
            const p = at(frames[i], ...best),
              q = at(frames[i - 1], ...best);
            /* der Punkt der Sohle, der gerade aufliegt */ const w =
              (((spin[i] + spin[i - 1]) / 2) * dt * Math.PI) / 180;
            return [
              p[0] - q[0] + ((side[i] + side[i - 1]) / 2) * dt + (w * (p[2] + q[2])) / 2,
              p[2] - q[2] + ((v[i] + v[i - 1]) / 2) * dt - (w * (p[0] + q[0])) / 2,
            ];
          },
          o = times.map(() => null),
          up = times.map(() => 0);
        if (!M.beast)
          for (let i = 1; i < N; i++) {
            let j = i;
            while (j < N && on[j] && Math.hypot(...slip(j)) > 0.6 * H * dt) j++;
            if (j - i > 2 && i > 1) for (let k = i; k < j; k++) on[k] = false;
            i = Math.max(i, j - 1);
          } // flach, aber schnell: der Fuss schwingt
        const seg = [];
        on.forEach((x, i) => {
          if (x && !on[i - 1]) seg.push([i, i]);
          if (x) seg.at(-1)[1] = i;
        });
        if (!M.beast)
          for (let k = seg.length - 1; k >= 0; k--) {
            const g = seg[k],
              fast = i => Math.hypot(...slip(i)) > 0.6 * H * dt;
            while (g[1] > g[0] && fast(g[1])) g[1]--;
            while (g[0] < g[1] && fast(g[0] + 1)) g[0]++;
            if (g[0] > 0 && g[1] < N && (g[1] - g[0]) * dt < 0.09) seg.splice(k, 1);
          } // wer schon schwingt oder nur streift, steht nicht
        let hop = null;
        for (const [a, b] of seg) {
          const all = a * dt < 0.15 && b === N;
          /* setzt der Fuss gleich am Anfang auf und bleibt stehen, haftet er dort und macht spaeter einen Schritt */ if (
            b > N - 5 &&
            a > N - b &&
            !all
          ) {
            o[b] = [0, 0];
            for (let i = b; i > a; i--) {
              const s = slip(i);
              o[i - 1] = [o[i][0] + s[0], o[i][1] + s[1]];
            }
          } else {
            o[a] = [0, 0];
            for (let i = a + 1; i <= b; i++) {
              const s = slip(i);
              o[i] = [o[i - 1][0] - s[0], o[i - 1][1] - s[1]];
            }
          }
          if (all) {
            for (let i = 0; i < a; i++) o[i] = [0, 0];
            hop = Math.hypot(...o[N]);
            // Auch wer nur die Fußspitze woandershin dreht, hebt den Fuß dafür an, statt ihn unter Last zu drehen
            if (still && c[3]) {
              const way = f => sub(f.p[c[3].i], f.p[c[2].i]),
                [p, q] = [way(frames[0]), way(frames[N])];
              hop = Math.max(hop, Math.hypot(p[0] - q[0], p[2] - q[2]));
            }
            continue;
          }
          const R = (dist(c[1].rest, c[0].rest) + dist(c[2].rest, c[1].rest)) * 0.998,
            far = i => {
              const f = frames[i],
                h = f.p[c[0].i],
                p = add(f.p[c[2].i], [o[i][0], 0, o[i][1]]),
                g = Math.hypot(p[0] - h[0], p[2] - h[2]);
              return g >= R || h[1] - p[1] - Math.sqrt(R * R - g * g) > 0.035 * H;
            }; // Bein zu kurz fuer den Haftpunkt: Fuss loest sich frueher oder setzt spaeter auf
          if (b === N) {
            let i = a;
            while (i < N && far(i)) o[i++] = null;
          } else {
            let i = b;
            while (i > a && far(i)) o[i--] = null;
          }
        }
        return { c, h, o, up, hop, seg, on: o.map(Boolean) };
      });
    // Fuesse, die nie abheben und doch woanders hinmuessen, machen nacheinander einen Schritt
    const P = plan.filter(q => q.hop !== null).sort((a, b) => b.hop - a.hop),
      L = P.filter(q => q.hop > 0.022 * H);
    quality.steps = L.length;
    const shift = times.map(() => [0, 0]);
    P.forEach(q => {
      const k = L.indexOf(q),
        n = L.length,
        [x0, x1] =
          k < 0
            ? [0, 1]
            : n === 1
              ? [0.2, 0.75]
              : n === 2
                ? [
                    [0.06, 0.5],
                    [0.46, 0.92],
                  ][k]
                : ([
                    [0.05, 0.42],
                    [0.2, 0.57],
                    [0.42, 0.8],
                    [0.56, 0.94],
                  ][k] ?? [0.1, 0.9]),
        rise = k < 0 ? 0 : clamp(0.02 * H + 0.18 * q.hop, 0.02 * H, 0.07 * H);
      // Ort und Richtung des Fußes ändern sich nur, solange er in der Luft ist
      const foot = q.c[2].i,
        yaw = f => {
          const d = sub(f.p[q.c[3].i], f.p[foot]);
          return Math.atan2(d[0], d[2]);
        },
        turn = x => Math.atan2(Math.sin(x), Math.cos(x)),
        step = k >= 0 && still && q.c[3],
        [y0, y1] = step ? [yaw(frames[0]), yaw(frames[N])] : [0, 0],
        [p0, p1] = [frames[0].p[foot], frames[N].p[foot]];
      times.forEach((_, i) => {
        const g = s3((i / N - x0) / (x1 - x0));
        q.o[i] = mul3(q.o[i], 1 - g);
        if (step) {
          const p = frames[i].p[foot];
          q.o[i] = [lerp(p0[0], p1[0], g) - p[0], lerp(p0[2], p1[2], g) - p[2]];
          (q.turn ??= [])[i] = turn(y0 + g * turn(y1 - y0) - yaw(frames[i]));
        }
        if (k >= 0) {
          const z = Math.sin(Math.PI * clamp((i / N - x0) / (x1 - x0), 0, 1)) ** 1.3;
          q.up[i] = rise * z;
          const x =
            -Math.sign(q.c[2].rest[0]) *
            (M.beast ? 0.015 : 0.022) *
            H *
            Math.sin(Math.PI * clamp((i / N - x0 + 0.06) / (x1 - x0 + 0.06), 0, 1));
          shift[i][0] += x;
          shift[i][1] -= 0.012 * H * z;
        }
      });
    });
    // Schwung zu kurz: der Fuss loest sich frueher und laeuft gleichmaessig zum naechsten Aufsetzen
    for (const q of plan) {
      const need = Math.round((M.beast ? 0.24 * Math.sqrt(M.scale / 0.8) : 0.3) / dt),
        pos = k => [frames[k].p[q.c[2].i][0], frames[k].p[q.c[2].i][2]];
      for (let k = 1; k <= N; k++)
        if (!q.o[k] && q.o[k - 1]) {
          let a = k - 1,
            b = k;
          while (b <= N && !q.o[b]) b++;
          if (b > N || b - a >= need) {
            k = b;
            continue;
          }
          const other = plan.find(x => x !== q && x.c[2].name[0] === q.c[2].name[0]);
          while (a > 1 && b - a < need && other.o[a - 1] && q.o[a - 1]) {
            q.o[a] = null;
            q.on[a--] = false;
          }
          while (b < N && b - a < need && other.o[b] && q.o[b + 1]) {
            q.o[b] = null;
            q.on[b++] = false;
          }
          const u = pos(a).map((v, i) => v + q.o[a][i]),
            z = pos(b).map((v, i) => v + (q.o[b]?.[i] ?? 0));
          q.o[b] ??= [0, 0];
          for (let j = a + 1; j < b; j++) {
            const g = (j - a) / (b - a),
              p = pos(j);
            q.o[j] = [lerp(u[0], z[0], s3(g)) - p[0], lerp(u[1], z[1], s3(g)) - p[1]];
            q.up[j] = Math.max(0, 0.035 * H * Math.sin(Math.PI * g) - q.h[j]);
          }
          k = b;
        }
    }
    if (go && fig && !M.beast) {
      const lift = q => q.on.findIndex(x => !x),
        [a, b] = plan.map(q => {
          const k = lift(q);
          return k < 0 ? 1e9 : k;
        }),
        k = Math.min(a, b);
      if (k > 1 && k < 1e9) {
        const x = Math.sign(plan[a < b ? 1 : 0].c[2].rest[0]) * 0.028 * H * Math.min(1, T / 0.9),
          land = Math.min(N, k + Math.round(0.3 / dt));
        times.forEach((_, i) => {
          shift[i][0] += x * (i <= k ? s3(i / k) : 1 - s3((i - k) / (land - k)));
        });
      }
    } // Gewicht aufs Standbein, bevor der andere Fuss abhebt
    for (const q of plan) {
      let last = null;
      q.o.forEach((x, i) => {
        if (x) {
          if (last !== null && i - last > 1)
            for (let k = last + 1; k < i; k++) {
              const g = (k - last) / (i - last);
              q.o[k] = lerp2(q.o[last], x, s3(g));
              q.up[k] = Math.max(
                q.up[k],
                Math.min(0.045 * H, 0.012 * H * (i - last)) * Math.sin(Math.PI * g) - q.h[k],
              );
            }
          /* im Schwung bleibt der Fuss sicher ueber dem Boden */ last = i;
        }
      });
      const a = q.o.findIndex(Boolean),
        z = q.o.findLastIndex(Boolean);
      if (a < 0) q.o.fill([0, 0]);
      else {
        const rise = (k, g, n) => {
          q.up[k] = Math.max(q.up[k], Math.min(0.04 * H, 0.012 * H * n) * Math.sin(Math.PI * g) - q.h[k]);
        };
        for (let k = 0; k < a; k++) {
          q.o[k] = mul3(q.o[a], s3(k / a));
          if (k) rise(k, k / a, a);
        }
        for (let k = z + 1; k <= N; k++) {
          const g = (k - z) / (N - z);
          q.o[k] = mul3(q.o[z], 1 - s3(g));
          if (k < N) rise(k, g, N - z);
        }
      }
    }
    const goals = frames.map((f, i) => {
      if (shift[i][0] || shift[i][1])
        for (const j of kids(by.hips.i)) f.p[j] = add(f.p[j], [shift[i][0], shift[i][1], 0]);
      const goal = plan.map(q => {
        const y = q.h[i] + q.up[i] - high(f, q.c) + 0;
        return add(f.p[q.c[2].i], [q.o[i][0] - shift[i][0], y, q.o[i][1]]);
      });
      let low = 0; // reicht ein Bein nicht, sinkt das Becken etwas
      plan.forEach((q, k) => {
        const [a, b, c] = q.c,
          R = Math.max(
            (dist(b.rest, a.rest) + dist(c.rest, b.rest)) * (M.beast ? 0.997 : 0.98),
            Math.min(dist(f.p[c.i], f.p[a.i]), (dist(b.rest, a.rest) + dist(c.rest, b.rest)) * 0.9995),
          ),
          d = sub(goal[k], f.p[a.i]),
          g = Math.hypot(d[0], d[2]);
        if (len(d) > R && g < R) low = Math.max(low, -Math.sqrt(R * R - g * g) - d[1]);
      });
      return { goal, low: Math.min(low, 0.05 * H) };
    });
    const peak = goals.map((_, i) => Math.max(...goals.slice(Math.max(0, i - 2), i + 3).map(g => g.low))),
      soft = peak.map((_, i) => {
        const q = peak.slice(Math.max(0, i - 2), i + 3);
        return (q.reduce((a, b) => a + b, 0) / q.length) * Math.min(1, (6 * Math.min(i, N - i)) / N);
      }); // Becken sinkt weich, nicht von Bild zu Bild
    frames.forEach((f, i) => {
      const { goal } = goals[i],
        low = soft[i];
      if (low > 0) for (const j of kids(by.hips.i)) f.p[j] = add(f.p[j], [0, -low, 0]);
      if (i && i < N)
        plan.forEach((q, k) => {
          quality.worst = Math.max(quality.worst, Math.hypot(...q.o[i]));
          const m = reach(f, q.c, goal[k], kids);
          if (q.turn) {
            const r = qaxis([0, 1, 0], q.turn[i] / D),
              c = f.p[q.c[2].i];
            for (const j of kids(q.c[2].i)) {
              f.p[j] = add(c, qrot(r, sub(f.p[j], c)));
              f.W[j] = qmul(r, f.W[j]);
            }
          }
          if (q.on[i]) quality.miss = Math.max(quality.miss, m);
        });
    });
  }
}
// Eine Handlung im Gehen oder Rennen: die Beine laufen im Takt weiter, Oberkoerper und Arme fuehren die Handlung aus, das Becken geht halb mit; der Treffer faellt mit dem Aufsetzen des Gegenfusses zusammen
const OVER = ['strike', 'cast', 'block', 'hit', 'greet'],
  stepIn = (M, A, K, C) =>
    A === C &&
    cyclic(A) &&
    !M.beast &&
    M.by.hips?.fig &&
    M.by['foot.l'] &&
    /^(walk|run|sneak|strafe)$/.test(A.clip.gait?.kind) &&
    OVER.includes(K.clip.gait?.kind) &&
    K.clip.gait.opt.word !== 'kick' &&
    !K.clip.gait.opt.at &&
    !K.loop &&
    !K.clip.holds.length;
const lands = (M, A, c) => {
  const h = M.by.hips.i,
    f = M.by['foot.' + c].i,
    z = A.frames.map(q => q.p[f][2] - q.p[h][2]);
  return A.times[z.indexOf(Math.max(...z))] + 0.03 * A.dur;
};
function overlay(M, name, A, K, a0) {
  const { nodes, by } = M,
    H = by.hips,
    s = M.scale,
    N = K.frames.length - 1,
    T = K.dur,
    kids = i => {
      const q = new Set([i]);
      for (let j = i + 1; j < nodes.length; j++) if (q.has(nodes[j].parent)) q.add(j);
      return [...q];
    },
    below = kids(H.i),
    legs = [...'lr'].map(c => ['leg.', 'knee.', 'foot.'].map(n => by[n + c])),
    leg = new Set(legs.flatMap(L => kids(L[0].i))),
    top = below.filter(i => i !== H.i && !leg.has(i)),
    fade = Math.min(0.32, 0.3 * T),
    jolt = K.clip.gait.kind === 'hit',
    out = jolt ? 0.65 * T : 1.15 * fade;
  const frames = K.frames.map((x, i) => {
    const t = K.times[i],
      g = at(A, a0 + t),
      f = {
        S: x.S ?? g.a.S,
        W: nodes.map((_, j) => slerp(g.a.W[j], g.b.W[j], g.k)),
        p: nodes.map((_, j) => mix(g.a.p[j], g.b.p[j], g.k)),
      },
      k = s3(t / (jolt ? 0.07 : fade)) * (1 - s3((t - T + out) / out));
    if (k <= 0) return f;
    const G = { W: f.W.slice(), p: f.p.slice() },
      C = f.p[H.i],
      turn = slerp(QI, x.W[H.i], 0.5 * k),
      dy = [0, Math.min(0, x.p[H.i][1] - K.frames[0].p[H.i][1]) * 0.4 * k, 0],
      feet = legs.map(L => kids(L[2].i));
    for (const j of below) {
      f.W[j] = qmul(turn, f.W[j]);
      f.p[j] = add(add(C, qrot(turn, sub(f.p[j], C))), dy);
    }
    legs.forEach((L, q) => {
      reach(f, L, G.p[L[2].i], kids);
      const d = sub(f.p[L[2].i], G.p[L[2].i]);
      for (const j of feet[q]) {
        f.W[j] = G.W[j];
        f.p[j] = add(G.p[j], d);
      }
    });
    for (const j of top) {
      const n = nodes[j],
        P = n.parent,
        own = (W, i = j) => qmul(qinv(W[P]), W[i]),
        l = Math.min(1, k * 1.0);
      f.W[j] = qmul(f.W[P], slerp(own(G.W), own(x.W), l));
      if (n.name === 'head') f.W[j] = slerp(f.W[j], G.W[j], jolt ? 0 : 0.55 * k);
      const r0 = sub(n.rest, nodes[P].rest);
      f.p[j] = n.fig
        ? add(f.p[P], qrot(f.W[P], r0))
        : add(f.p[P], qrot(f.W[P], qrot(qinv(x.W[P]), sub(x.p[j], x.p[P]))));
    }
    return f;
  });
  const v = K.times.map(() => A.move || 0);
  return {
    ...K,
    name,
    frames,
    notes: [],
    belt: v,
    beltX: K.times.map(() => A.gait?.side ?? 0),
    beltR: K.times.map(() => A.spin || 0),
    over: true,
  };
}
// Ort und Blickrichtung laufen von Abschnitt zu Abschnitt mit
export const on = (B, w) => ({ p: add(B.p, qrot(yawQ(B.a), w.p)), a: B.a + w.a });
// Clips aneinanderreihen: Uebergaenge bauen, dann Ort und Blickrichtung jedes Abschnitts. Der letzte Clip steht noch aus (Z ab Zeit p); base ist sein Anfang
export function lay(M, clip, SS, L, fail, cache = new Map()) {
  const fig = M.by.hips?.fig,
    s = M.beast ? Math.sqrt(M.scale / 0.8) : 1,
    segs = [],
    mod = (a, b) => ((a % b) + b) % b,
    D = (A, B) => {
      const a = cyclic(A),
        b = cyclic(B),
        soft = a || b ? (A.loop && B.loop ? 1.4 : 1) : 1;
      /* Vergleich 7: gewaehlt ueberall die langsameren Uebergaenge */ const slow =
        M.figure?.bear || M.figure?.beast === 'bear' ? 1.3 : 1;
      /* Vergleich 14: der Baer nimmt sich mehr Zeit */ const calm =
        slow * (M.beast && [A, B].some(x => /^(eat|shake)$/.test(x.clip.gait?.kind)) ? 1.5 : 1);
      /* Vergleich 10: vor und nach Fressen und Schuetteln langsamer */ return Math.max(
        [A, B].some(x => x.gait?.squat) ? 1.2 : calm > 1 && !a && !b ? 0.8 : 0,
        /* Vergleich 11 und 12: die Katze kauert sich in Ruhe zum Fressen */ calm *
          soft *
          (M.beast
            ? a && b
              ? 0.35 * (A.dur + B.dur)
              : b
                ? 0.5 * s + 0.5 * B.dur
                : a
                  ? (B.clip.gait?.kind === 'sit' && !M.figure?.wolf ? 1.5 : 1) *
                    (0.5 * s + 0.5 * A.dur + 0.06 * (A.move || 0))
                  : /* Vergleich 7: Wolf setzt sich zuegig aus dem Gehen, Vergleich 8: Hund langsamer */ 0.5 *
                    s
            : a && b
              ? (B.move || 0) >= (A.move || 0)
                ? 0.6
                : 0.8
              : b
                ? A.loop
                  ? 1.2
                  : 1
                : a
                  ? B.loop
                    ? 1.5
                    : 0.8
                  : 0.5),
      );
    };
  const join = (A, B, tA, dur, tB = null) => {
    let K = cache.get(A);
    if (!K) cache.set(A, (K = new Map()));
    let k = K.get(B);
    if (!k) K.set(B, (k = {}));
    return (k[tA + '|' + dur + '|' + tB] ??= bridge(
      M,
      { name: `${A.name}>${B.name}`, dur, fps: clip.fps, bridge: { a: A.name, b: B.name, tA, tB } },
      A,
      B,
      fail,
    ));
  };
  let p = 0,
    sum = 0;
  const put = (S, a, b) => {
    if (b - a > 1e-6) {
      segs.push({ S, a, t0: sum, d: b - a, near: besides(SS, S) });
      sum += b - a;
    }
  };
  // Drehung geht in den naechsten Clip ueber statt vorher stehenzubleiben: so frueh heraus oder so spaet hinein, dass der Winkel genau bleibt
  const melt = (A, B, d) => {
    const out = A.gait?.heading && !(B.loop && !cyclic(B)) && !B.gait?.heading,
      into = B.gait?.heading && !(A.loop && !cyclic(A)) && !A.gait?.heading,
      S = out ? A : B;
    if (out === into || (!out && !into) || d < 0.5 || (into && M.beast)) return null; // Vierbeiner setzen vor dem Drehen erst alle Fuesse, sonst kreuzen sich die Vorderbeine
    const all = headAt(S, S.dur),
      left = t => Math.abs(out ? all - headAt(S, t) : headAt(S, t)),
      share = out ? 0.38 : 0.62;
    if (Math.abs(all) < 40) return null;
    const most = 0.45,
      time = k => (out ? S.dur * (1 - k) : S.dur * k),
      need = k => left(time(k)) / (Math.abs(rateAt(S, time(k))) * share);
    d = Math.floor(Math.min(d, need(most)) * clip.fps) / clip.fps;
    if (!(d > 0.3)) return null;
    let lo = 0.02,
      hi = most;
    for (let i = 0; i < 24; i++) {
      const k = (lo + hi) / 2;
      if (need(k) < d) lo = k;
      else hi = k;
    }
    return { [out ? 'a' : 'b']: time(hi), dur: d };
  };
  let ridden = false;
  SS.slice(0, -1).forEach((A, i) => {
    const B = SS[i + 1];
    if (ridden) {
      ridden = false;
      return;
    }
    if (stepIn(M, A, B, SS[i + 2])) {
      const hold = p + (L[i].s ?? A.dur),
        hit = B.gait.impact ?? 0.4 * B.dur,
        a0 = hold + mod(lands(M, A, B.clip.gait.opt.hand === 'l' ? 'r' : 'l') - hit - hold, A.dur);
      put(A, p, a0);
      put(overlay(M, B.name, A, B, a0), 0, B.dur);
      p = mod(a0 + B.dur, A.dur);
      ridden = true;
      return;
    }
    const fits = (r, S) => {
        if (
          !(
            cyclic(S) &&
            S.clip.gait?.kind === 'run' &&
            Math.abs(S.dur - r.T) < 1e-3 &&
            Math.abs(S.move - r.v) < 0.02
          )
        )
          fail(
            `a running jump goes from the run clip and back into it: same seconds and speed (jump ... run ${r.T}, ${r2(r.v)}m/s), \`${S.name}\` does not fit`,
          );
      },
      span =
        Math.round(D(A, B) * (L[i].out ?? 1) * (L[i + 1].in ?? 1) * clip.chain.blend * clip.fps) / clip.fps,
      cut = (L[i].s ?? null) === null || A.loop ? melt(A, B, span) : null,
      early =
        !M.beast && cyclic(B) && A.clip.gait?.kind === 'sit' && A.clip.gait.opt.word === 'back' ? 0.7 : 1,
      /* Vergleich 14: keine Stehpause, die Figur geht aus dem Aufrichten heraus los */ hold =
        L[i].s ?? (A.loop ? A.dur : early * (cut?.a ?? A.dur) - p),
      end = A.loop ? p + hold : Math.min(A.dur, p + hold),
      x = at(A, end),
      y = B.frames[0];
    if ((A.gait?.liftoff && B.gait?.flight) || (A.gait?.flight && B.gait?.touchdown)) {
      // in der Luft laufen beide Fluegelschlaege im Takt weiter und werden ueberblendet
      const down = !!B.gait.touchdown,
        d = Math.min(span, 0.4 * (down ? B.gait.touchdown : A.dur - A.gait.liftoff)),
        stop = down ? Math.ceil(end / A.dur - 1e-6) * A.dur : A.dur - d;
      if (stop > p) {
        const S = join(A, B, down ? 0 : stop, Math.round(d * clip.fps) / clip.fps, down ? d : 0);
        put(A, p, stop);
        put(S, 0, S.dur);
        segs.at(-1).join = true;
        p = down ? d : 0;
        return;
      }
    }
    if (B.gait?.ride) {
      fits(B.gait.ride, A);
      const stop = end - 0.3 * A.dur,
        at0 = stop + mod(B.gait.ride.in * A.dur - stop, A.dur);
      put(A, p, at0);
      p = 0;
      return;
    }
    if (A.gait?.ride) {
      fits(A.gait.ride, B);
      put(A, p, A.dur);
      segs.at(-1).gone = { p: [0, 0, A.gait.ride.dist], a: 0 };
      p = A.gait.ride.out * B.dur;
      return;
    }
    if (
      !cyclic(A) &&
      !cyclic(B) &&
      !A.gait?.heading &&
      !B.gait?.heading &&
      M.nodes.every((n, j) => !n.fig || qang(slerp(x.a.W[j], x.b.W[j], x.k), y.W[j]) < 3)
    ) {
      put(A, p, end);
      segs.at(-1).gone = offset(M, A, end, B, 0);
      p = 0;
      return;
    }
    const seekA = cyclic(A) && !cyclic(B),
      tA = seekA ? (L[i].leave ?? null) : A.loop ? mod(end, A.dur) : end,
      S = join(
        A,
        B,
        tA,
        cut?.dur ?? span,
        cyclic(B) ? (cyclic(A) ? null : (L[i + 1].enter ?? null)) : (cut?.b ?? null),
      ),
      wait = seekA ? mod(S.leave - end, A.dur) : 0,
      stop = A.dur - wait < 3e-4 ? end : end + wait;
    put(A, p, stop);
    if (segs.length) segs.at(-1).gone = S.gone;
    put(S, 0, S.dur);
    segs.at(-1).join = true;
    p = mod(S.enter, B.dur);
    if (B.dur - p < 1e-6) p = 0;
  }); // Rundung: ein Hauch vor 0 ist der Anfang, nicht das Ende
  return { segs, sum, p, base: bases(segs) };
}
const besides = (SS, S) => {
  const i = SS.indexOf(S);
  return S.gait?.glide ? [SS[i + 1], SS[i - 1]].find(x => x?.gait?.flight) : null;
};
function bases(segs) {
  let base = { p: [0, 0, 0], a: 0 };
  for (const g of segs) {
    const v = g.S.belt,
      h0 = headAt(g.S, g.a);
    const z = g.S.gait?.pivot ?? 0;
    g.base = { p: sub(base.p, qrot(yawQ(base.a - h0), swing(z, h0))), a: base.a - h0 };
    if (v && !g.S.motion) {
      let q = { p: [0, 0, 0], a: 0 };
      g.way = [q];
      for (let i = 1; i < v.length; i++) {
        const m = k => (g.S[k][i] + g.S[k][i - 1]) / 2;
        q = on(q, arc(m('beltX'), m('belt'), g.S.beltR ? m('beltR') : 0, g.S.times[i] - g.S.times[i - 1]));
        g.way.push(q);
      }
      g.at = t => {
        const u = clamp(t / g.d, 0, 1) * (g.way.length - 1),
          i = Math.min(g.way.length - 2, Math.floor(u)),
          a = g.way[i],
          b = g.way[i + 1];
        return { p: mix(a.p, b.p, u - i), a: lerp(a.a, b.a, u - i) };
      };
    } else if (g.S.gait?.glide && g.near) {
      const n = 60,
        z = [0];
      for (let i = 1; i <= n; i++)
        z.push(z[i - 1] + (paceOf(g.S, g.near, g.a + ((i - 0.5) / n) * g.d) * g.d) / n);
      g.at = t => {
        const u = clamp(t / g.d, 0, 1) * n,
          i = Math.min(n - 1, Math.floor(u));
        return { p: [0, 0, lerp(z[i], z[i + 1], u - i)], a: 0 };
      };
    } else
      g.at = t =>
        cyclic(g.S) || g.S.gait?.flight
          ? arc(g.S.gait?.side ?? 0, g.S.move || 0, g.S.spin || 0, t)
          : { p: [0, 0, 0], a: 0 };
    base = on(base, g.at(g.d));
    const h1 = headAt(g.S, g.a + g.d);
    base = h0 || h1 ? on(g.base, { p: swing(z, h1), a: h1 }) : base;
    if (g.gone) base = on(base, g.gone);
  }
  return base;
}
// Niemand geht bis zuletzt gleich schnell und steht dann: vor jedem Halt laufen die letzten zwei Schritte langsamer aus, und im Schritt ist
// der Körper tief schneller als hoch. Beides dehnt nur die Zeit, Weg und Auftritte bleiben genau, wo sie sind.
function tempo(M, segs, sum, brake) {
  const n = Math.max(1, Math.ceil(sum * 120)),
    dt = sum / n,
    walks = segs.filter(g => cyclic(g.S) && g.S.clip.gait?.kind === 'walk'),
    slow = segs.flatMap((g, i) => {
      const A = segs[i - 1]?.S,
        v = g.S.belt;
      if (!g.S.halt || !v) return [];
      const kind = g.S.halt.kind,
        calm = M.beast ? 0.8 : 0.66,
        low = 1 - (1 - (/^(walk|sneak)$/.test(kind) ? calm : 0.88)) * brake,
        below = k => g.t0 + (v.findIndex(x => x < k * v[0]) / (v.length - 1)) * g.d,
        half = below(0.5),
        still = below(0.04),
        // seit wann die Figur schon geht: auf kurzen Wegen beginnt das Bremsen später
        from = segs.findLast((q, j) => j < i && !cyclic(q.S)),
        room = half - (from ? from.t0 + 0.7 * from.d : 0),
        L = Math.min(g.S.halt.stride, 0.6 * room);
      return A && L > 0.1
        ? [{ low, a: half - L, b: half - 0.25 * L, c: still, d: Math.min(still + 0.35, g.t0 + g.d) }]
        : [];
    }),
    hips = Array.from({ length: n + 1 }, (_, i) => {
      const t = i * dt,
        g = segs.findLast(g => t >= g.t0 - 1e-9),
        x = at(g.S, g.a + t - g.t0),
        j = M.by.hips?.i ?? 0;
      return lerp(x.a.p[j][1], x.b.p[j][1], x.k);
    }),
    step = !M.beast && walks.length ? Math.round(walks[0].S.dur / 4 / dt) : 0,
    real = [0];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * dt;
    let r = 1;
    for (const q of slow)
      r = Math.min(r, 1 - (1 - q.low) * s3((t - q.a) / (q.b - q.a)) * (1 - s3((t - q.c) / (q.d - q.c))));
    if (step && brake && walks.some(g => t > g.t0 && t < g.t0 + g.d)) {
      const w = hips.slice(Math.max(0, i - step), i + step + 1),
        g = walks.find(g => t < g.t0 + g.d),
        edge = Math.min(t - g.t0, g.t0 + g.d - t) / 0.25;
      const high = (hips[i] - w.reduce((a, b) => a + b, 0) / w.length) / (0.016 * M.by.hips.rest[1]);
      r *= 1 - 0.07 * brake * clamp(high, -1, 1) * s3(edge);
    }
    real.push(real[i] + dt / r);
  }
  const extra = real[n] - sum;
  return {
    extra,
    clock: t =>
      t >= sum ? t + extra : lerp(real[Math.floor(t / dt)], real[Math.floor(t / dt) + 1], (t / dt) % 1),
    scene: t => {
      if (t >= real[n]) return t - extra;
      let a = 0,
        b = n;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (real[m] <= t) a = m;
        else b = m;
      }
      return (a + (t - real[a]) / (real[b] - real[a])) * dt;
    },
  };
}
// Mehrere Clips hintereinander mit fertigen Uebergaengen; die Figur legt den Weg wirklich zurueck
export function chain(M, clip, SS, fail, vary) {
  const cache = new Map(),
    { fit } = clip.chain;
  for (const S of SS)
    if (S.clip.gait?.opt.travel || S.clip.march?.opt.travel || S.clip.motion?.travel)
      fail(`chain needs \`${S.name}\` in place, without travel: it moves the figure itself`);
  const given = clip.chain.L,
    steered = given.some(x => x.to || x.face !== undefined),
    first = SS;
  // Einmal zusammensetzen; hurry > 1: kürzer stehen, schneller überblenden, zügiger gehen
  const compose = hurry => {
    const c = {
      ...clip,
      chain: { ...clip.chain, haste: hurry, blend: clip.chain.blend * Math.max(0.62, 1 / hurry) },
    };
    let SS = first,
      L = given.map((x, i) =>
        hurry > 1 && x.s && SS[i].loop ? { ...x, s: x.s * hurry ** (cyclic(SS[i]) ? -0.7 : -1.5) } : x,
      ),
      goals = null,
      gaze = [];
    if (steered)
      ({ SS, L, goals, gaze } = route(M, c, SS, L, fail, vary, (S, l) => lay(M, c, S, l, fail, cache)));
    const { segs, sum, p } = lay(M, c, SS, L, fail, cache),
      Z = SS.at(-1),
      need = Z.loop ? 0.1 : Z.dur - p,
      flow = tempo(M, segs, sum, clip.chain.brake * Math.max(0, 1 - 1.5 * (hurry - 1)));
    return {
      SS,
      L,
      goals,
      gaze,
      segs,
      sum,
      p,
      Z,
      need,
      flow,
      all: sum + flow.extra + (Z.loop ? (L.at(-1).s ?? 0.1) : need),
    };
  };
  let plan = compose(1),
    pace = 1;
  const wanted = clip.dur;
  if (fit && plan.all > clip.dur) {
    for (const hurry of [1.1, 1.2, 1.32, 1.45]) {
      const next = compose(hurry);
      if (next.all < plan.all) plan = next;
      if (plan.all <= clip.dur * 1.02) break;
    }
    pace = Math.max(1, plan.all / clip.dur); // den Rest macht die ganze Szene etwas schneller
    if (pace > 1.25)
      fail(
        `this chain needs at least ${(Math.ceil((plan.all / 1.25) * 10) / 10).toFixed(1)}s, even in a hurry`,
      );
  }
  const { goals, gaze, segs, sum, p, Z, need } = plan;
  let { flow } = plan;
  SS = plan.SS;
  const put = (S, a, b) => {
    if (b - a > 1e-6) segs.push({ S, a, t0: sum, d: b - a, near: besides(SS, S) });
  };
  if ((goals || clip.chain.free) && clip.dur * pace < plan.all)
    clip.dur = Math.ceil(plan.all * clip.fps - 1e-6) / clip.fps; // der Weg bestimmt, wie lange es dauert
  // Reicht die angegebene Zeit nur ohne sanftes Anhalten, dann so sanft, wie es passt
  for (let k = clip.chain.brake - 0.1; !fit && flow.extra && k > -0.1; k -= 0.1)
    if (clip.dur * pace - sum - flow.extra < need - 0.02) flow = tempo(M, segs, sum, Math.max(0, k));
  const rest = clip.dur * pace - sum - flow.extra,
    clock = t => flow.clock(t) / pace;
  if (rest < need - 0.02)
    fail(
      `this chain needs at least ${(Math.ceil((sum + need) * 10) / 10).toFixed(1)}s, or add \`fit\` to squeeze it into ${r2(clip.dur)}s`,
    );
  put(Z, p, p + (Z.loop ? rest : Math.max(rest, need)));
  const N = Math.round(clip.dur * clip.fps),
    T = clip.dur,
    times = Array.from({ length: N + 1 }, (_, i) => (i / N) * T),
    scene = times.map(t => flow.scene(t * pace)),
    held = new Set(SS.flatMap(S => S.clip.holds.map(h => h.n.i)));
  const base = bases(segs),
    strikes = [],
    off = [];
  // Ein Schlag auf ein Ziel wird dort gezielt, wo die Figur in der Szene steht
  for (const g of segs) {
    // Auf einem fertigen Clip zielt der Schlag vom Startpunkt aus, das stimmt nur, solange die Figur dort steht
    if (g.S.clip.blow && g.S.strike) {
      const t = g.S.strike.t + g.t0 - g.a,
        { p, a } = on(g.base, g.at(0));
      if (g.S.strike.t < g.a || g.S.strike.t > g.a + g.d) continue;
      if (Math.hypot(p[0], p[2]) < 0.02 * M.scale && Math.abs(a) < 2)
        strikes.push({ ...g.S.strike, t: clock(t) });
      else
        off.push(
          `${g.S.name} strikes at ${r2(clock(t))}s from x ${r2(p[0])} z ${r2(p[2])}, not from the start: move its target by that much`,
        );
      continue;
    }
    if (!g.S.clip.gait?.opt.at || g.S.clip.bridge) continue;
    const { p, a } = on(g.base, g.at(0));
    g.S = vary(g.S)(c => (c.gait.opt.scene = { p, a }));
    strikes.push({
      ...g.S.strike,
      t: clock(g.S.strike.t + g.t0 - g.a),
    });
  }
  const seats = segs
    .filter((g, i) => g.S.gait?.front && !segs[i - 1]?.S.gait?.front)
    .map(g => {
      const w = on(g.base, { p: [0, 0, g.S.gait.front], a: 0 });
      return `; ${g.S.name}: front edge of the seat at x ${r2(w.p[0])} z ${r2(w.p[2])}, facing ${Math.round(((w.a % 360) + 360) % 360)} degrees (rot y)`;
    })
    .join(''); // wohin der Stuhl gehoert
  const frames = scene.map(t => {
    const g = segs.findLast(g => t >= g.t0 - 1e-9),
      x = at(g.S, g.a + t - g.t0),
      o = on(g.base, g.at(t - g.t0)),
      q = yawQ(o.a),
      mv = M.nodes.map((n, j) => rooted(M.nodes, n) || held.has(j));
    return {
      S: x.a.S,
      W: M.nodes.map((_, j) => {
        const w = slerp(x.a.W[j], x.b.W[j], x.k);
        return mv[j] ? qmul(q, w) : w;
      }),
      p: M.nodes.map((n, j) => {
        const p = mix(x.a.p[j], x.b.p[j], x.k);
        return mv[j] ? add(o.p, qrot(q, p)) : p;
      }),
    };
  });
  if (goals && M.by.head?.fig) alive(M, frames, scene, segs, gaze, SS);
  return {
    name: clip.name,
    dur: T,
    loop: false,
    clip,
    times,
    frames,
    notes: segs.flatMap(g => (g.S.clip.bridge ? g.S.notes : [])),
    gait: {
      speed: 0,
      act: true,
      bridge: true,
      quick: true,
      seat: SS.some(S => S.gait?.seat),
      info:
        (goals?.(pace, clock) ??
          `${segs.map(g => `${g.S.name} ${r2(clock(g.t0))}`).join(', ')}s; chain offset ${r2(Math.hypot(base.p[0], base.p[2]))}m (excludes local clip motion)${Math.abs(base.a) > 0.5 ? ` at x ${r2(base.p[0])} z ${r2(base.p[2])}, facing ${r2(Math.abs(base.a))} degrees to the ${base.a > 0 ? 'left' : 'right'}` : ''}${seats}`) +
        off.map(l => `; ${l}`).join('') +
        (!clip.chain.free && clip.dur > wanted + 0.02
          ? `; needs ${r2(clip.dur)}s instead of ${r2(wanted)}s, \`fit\` in the chain line squeezes it in`
          : ''),
    },
    march: null,
    drops: [],
    move: 0,
    ...(strikes.length && { strikes }),
    belt: times.map(() => 0),
    beltX: times.map(() => 0),
    own: M.nodes.map((n, i) =>
      Math.max(
        0,
        ...[...new Set([...SS, ...segs.filter(g => g.S.over).map(g => g.S)])].map(S => {
          const l = f => (n.parent < 0 ? f.W[i] : qmul(qinv(f.W[n.parent]), f.W[i]));
          return (
            Math.max(...S.frames.slice(1).map((f, k) => qang(l(S.frames[k]), l(f)))) /
            (S.times[1] - S.times[0]) /
            clip.fps
          );
        }),
      ),
    ),
    pace: Math.max(...SS.map(S => S.move || 0)),
    restPose: SS[0].restPose,
  };
}
// Unterwegs zu einem Ziel: der Blick geht dorthin, und kein Schritt gleicht dem anderen. Beine und Fuesse bleiben unberuehrt
function alive(M, frames, times, segs, gaze, SS) {
  const { by, nodes } = M,
    beast = !!M.beast,
    ease = (a, b, x) => s5((x - a) / (b - a || 1e-9)),
    under = r => {
      const set = new Set([r.i]);
      for (let j = r.i + 1; j < nodes.length; j++) if (set.has(nodes[j].parent)) set.add(j);
      return [...set];
    },
    necks = nodes.filter(n => n.fig && /^(neck\d?|head)$/.test(n.name)).map(n => ({ n, kids: under(n) })),
    chest = by.spine1 ?? by.spine,
    trunk = !beast && chest && { n: chest, kids: under(chest) },
    holds = [...new Map(SS.flatMap(S => S.clip.holds).map(h => [h.n.i, h])).values()].filter(h => h.h),
    most = beast ? 48 : 52,
    k = beast ? 0.6 : 1.8, // Vergleich 16: gewaehlt die unregelmaessigste Fassung
    wave = (t, j) =>
      0.82 *
      [0.31, 0.73, 1.13].reduce(
        (s, f, m) => s + Math.sin(2 * Math.PI * f * t * 0.55 + (j * 5 + m * 3 + 1) * 3.883),
        0,
      ),
    turn = (f, { n, kids }, q) => {
      const o = f.p[n.i];
      for (const j of kids) {
        f.p[j] = add(o, qrot(q, sub(f.p[j], o)));
        f.W[j] = qmul(q, f.W[j]);
      }
    },
    moving = t => {
      const g = segs.findLast(g => t >= g.t0 - 1e-9),
        u = clamp((t - g.t0) / g.d, 0, 1);
      if (!g.S.clip.bridge) return cyclic(g.S) ? 1 : 0;
      const v = g.S.belt ?? [0];
      return clamp(v[Math.round(u * (v.length - 1))] / Math.max(1e-6, ...v), 0, 1);
    };
  let last = 0;
  frames.forEach((f, i) => {
    const t = times[i],
      go = moving(t),
      yaw = dir => (Math.atan2(dir[0], dir[2]) * 180) / Math.PI,
      kept = holds.map(h => ({
        h,
        q: qmul(qinv(f.W[h.h.i]), f.W[h.n.i]),
        p: qrot(qinv(f.W[h.h.i]), sub(f.p[h.n.i], f.p[h.h.i])),
        near: dist(f.p[h.n.i], f.p[h.h.i]) < 0.4 * by.hips.rest[1],
      })),
      base = yaw(qrot(f.W[by.hips.i], [0, 0, 1])),
      side = yawQ(base),
      X = qrot(side, [1, 0, 0]),
      Z = qrot(side, [0, 0, 1]);
    last = i ? last + (go - last) * Math.min(1, 6 * (times[i] - times[i - 1])) : go;
    if (trunk && last > 1e-3)
      turn(
        f,
        trunk,
        qmul(
          qaxis([0, 1, 0], last * k * 1.9 * wave(t, 2)),
          qmul(qaxis(X, last * k * 0.9 * wave(t, 0)), qaxis(Z, last * k * 0.7 * wave(t, 1))),
        ),
      );
    let w = 0,
      goal = null;
    for (const g of gaze) {
      const x = ease(g.t0, g.t0 + 0.7, t) * (1 - ease(g.t1 - 0.7, g.t1, t));
      if (x > w) {
        w = x;
        goal = g;
      }
    }
    const h = f.p[by.head.i],
      wander = last * k * (1 - 0.5 * w);
    let a = wander * 2.2 * wave(t, 4),
      b = wander * 1.1 * wave(t, 3);
    if (goal && w > 1e-3) {
      const d = [goal.p[0] - h[0], (goal.y ?? h[1]) - h[1], goal.p[1] - h[2]],
        now = yaw(qrot(f.W[by.head.i], [0, 0, 1])),
        want = ((((yaw(d) - now + 180) % 360) + 360) % 360) - 180,
        from = ((((yaw(d) - base + 180) % 360) + 360) % 360) - 180, // so weit liegt das Ziel neben dem Rumpf
        seen = w * (1 - ease(80, 130, Math.abs(from))),
        far = Math.hypot(d[0], d[2]);
      a += seen * most * Math.tanh(want / most) * 0.85;
      b += seen * clamp((-Math.atan2(d[1], Math.max(far, 0.4)) * 180) / Math.PI, -12, 24) * 0.6;
    }
    if (Math.abs(a) + Math.abs(b) > 1e-3)
      for (const n of necks) {
        const y = yawQ(yaw(qrot(f.W[by.head.i], [0, 0, 1])));
        turn(f, n, qmul(qaxis([0, 1, 0], a / necks.length), qaxis(qrot(y, [1, 0, 0]), b / necks.length)));
      }
    for (const { h: g, q, p, near } of kept)
      if (near) {
        f.W[g.n.i] = qmul(f.W[g.h.i], q);
        f.p[g.n.i] = add(f.p[g.h.i], qrot(f.W[g.h.i], p));
      }
  });
}
const mul3 = (a, s) => [a[0] * s, a[1] * s],
  lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
  r2 = v => String(+v.toFixed(2));
// Zwei-Knochen-IK auf einem fertigen Bild: Knie bleibt auf seiner Seite, der Fuss behaelt seine Lage im Raum
export function reach(f, [a, b, c], T, kids) {
  const O = f.p[a.i],
    K = f.p[b.i],
    E = f.p[c.i],
    l1 = dist(K, O),
    l2 = dist(E, K),
    d = sub(T, O),
    full = len(d);
  if (dist(T, E) < 1e-6) return 0;
  const L = clamp(full, Math.abs(l1 - l2) + 0.02 * l1, (l1 + l2) * 0.9995),
    t = norm(d),
    k = sub(K, O),
    t0 = norm(sub(E, O));
  let u = sub(k, mul(t0, dot(k, t0)));
  if (len(u) < 1e-4) u = qrot(f.W[a.i], [0, 0, 1]);
  u = qrot(qfromto(t0, t), norm(u));
  u = norm(sub(u, mul(t, dot(u, t))));
  const ca = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1),
    K2 = add(O, add(mul(t, l1 * ca), mul(u, l1 * Math.sqrt(1 - ca * ca)))),
    spin = (i, q, C, skip) => {
      for (const j of kids(i)) {
        f.p[j] = add(C, qrot(q, sub(f.p[j], C)));
        if (!skip) f.W[j] = qmul(q, f.W[j]);
        else f.W[j] = qmul(q, f.W[j]);
      }
    };
  const q1 = qfromto(norm(k), norm(sub(K2, O)));
  spin(a.i, q1, O);
  const E1 = f.p[c.i],
    G = add(O, mul(t, L)),
    q2 = qfromto(norm(sub(E1, K2)), norm(sub(G, K2)));
  spin(b.i, q2, K2);
  spin(c.i, qinv(qmul(q2, q1)), f.p[c.i]);
  return full - L > 0 ? full - L : 0;
}
