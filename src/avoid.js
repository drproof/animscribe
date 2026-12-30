// Arme fertiger Bewegungen am eigenen Körper vorbeiführen. Die Aufnahme stammt von einem schlankeren Körper, auf einer dicken Figur
// stecken Hand und Unterarm sonst in Bauch, Schenkel oder Kopf. Hände auf dem Boden kommen so weit hoch, dass die Finger frei sind.
import { add, sub, mul, dot, norm, dist, cross, clamp, lerp, qinv, qrot, qmul, qaxis, D } from './math.js';
import { roundCone } from './shapes.js';
import { pureRows } from './words.js';
import { figAngles, nearLimits } from './joints.js';
import { calm } from './lift.js';

const BODY = /^(hips|spine\d?|neck1?|head|leg\.|knee\.|elbow\.|hand\.)/,
  field = n => n.shell ?? n.sdf ?? (p => Math.min(...n.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb))));

export function guardArms({ M, clip, by, nodes, frame, keyed }) {
  const s = M.scale,
    N = Math.max(2, Math.round(clip.dur * 30)),
    time = k => (k / N) * clip.dur,
    // So viel Berührung ist erlaubt, eine aufgelegte Hand soll liegen bleiben
    touch = (M.external ? 0.016 : 0.008) * Math.min(1, s),
    body = nodes
      .filter(n => n.fig && n.samples?.length && BODY.test(n.name))
      .map(n => ({
        n,
        f: field(n),
        far: Math.max(n.reach ?? 0, ...n.samples.map(q => Math.hypot(...q.p) + q.r)),
      })),
    sides = ['l', 'r'].flatMap(c => {
      const [arm, elbow, hand] = ['arm.', 'elbow.', 'hand.'].map(n => by[n + c]);
      if (!arm || !elbow || !hand) return [];
      const long = dist(arm.rest, elbow.rest),
        // Wie in check: Gelenke und Spitzen der Finger
        tips = nodes
          .filter(n => n.finger?.c === c)
          .map(n => {
            const kid = nodes.find(m => m.finger && m.parent === n.i),
              tip = kid ? sub(kid.rest, n.rest) : mul(sub(n.rest, nodes[n.parent].rest), 0.85);
            return { n, samples: [{ p: tip, r: n.thick ?? 0.006 * s }], free: true };
          }),
        // Am Oberarm zählt nur die Hälfte zum Ellbogen hin
        upper = { n: arm, samples: (arm.samples ?? []).filter(q => Math.hypot(...q.p) > 0.55 * long) };
      return [
        {
          c,
          arm,
          hand,
          parts: [
            upper,
            { n: elbow, samples: elbow.hide ?? elbow.samples },
            { n: hand, samples: hand.hide ?? hand.samples },
          ].filter(q => q.samples?.length),
          tips,
          J: [
            { n: arm, ch: 'abd', k: 1, w: 1 },
            { n: arm, ch: 'flex', k: 0, w: 0.8 },
            { n: arm, ch: 'twist', k: 2, w: 0.6 },
            { n: elbow, ch: 'flex', k: 0, w: 0.9 },
            { n: hand, ch: 'flex', k: 0, w: 1, floor: true },
            { n: hand, ch: 'abd', k: 1, w: 0.4, floor: true },
          ].map(j => ({ ...j, off: Array(N + 1).fill(0) })),
        },
      ];
    });
  if (!sides.length) return;
  clip.arms = (t, setCh, S) => {
    const u = clamp((t / clip.dur) * N, 0, N),
      i = Math.min(N - 1, Math.floor(u));
    for (const side of sides) {
      const v = side.J.map(j => lerp(j.off[i], j.off[i + 1], u - i));
      if (!v.some(x => Math.abs(x) > 0.01)) continue;
      const { arm, hand } = side;
      if (S?.[arm.i].q) {
        // Als Drehung um die Achsen der Schulter, nicht als drei Winkel: Bei seitlich erhobenem Arm springen Winkel um halbe Umdrehungen
        const turn = (n, flex, abd) => {
          const w = [n.sign[0] * flex, 0, n.sign[1] * abd],
            l = Math.hypot(...w);
          if (l > 1e-4) S[n.i].q = qmul(qaxis(mul(w, 1 / l), l), S[n.i].q);
          S[n.i].edited = true;
        };
        turn(arm, v[1], v[0]);
        S[arm.i].q = qmul(S[arm.i].q, qaxis([0, 1, 0], arm.sign[2] * v[2]));
        setCh(side.J[3].n, 'flex', [v[3]], true, clip.ln);
        turn(hand, v[4], v[5]);
      } else
        side.J.forEach((j, q) => {
          if (Math.abs(v[q]) > 0.01) setCh(j.n, j.ch, [v[q]], true, clip.ln);
        });
    }
  };
  // Was schon in der Grundhaltung steckt, etwa die Schulter in der Rüstung, kommt durch Ausweichen nicht heraus
  const known = new Map(),
    inner = (n, samples, b) => {
      const key = n.i * 1000 + b.n.i;
      if (!known.has(key))
        known.set(
          key,
          M.external
            ? Math.max(
                0,
                ...samples.map(
                  q =>
                    q.r -
                    b.f(qrot(qinv(b.n.R), sub(add((q.n ?? n).rest, qrot((q.n ?? n).R, q.p)), b.n.rest))),
                ),
              )
            : 0,
        );
      return known.get(key);
    };
  // Wohin der tiefste Punkt am schnellsten herauskommt
  const slope = (b, q) => {
    const e = 0.004 * s,
      d = [0, 1, 2].map(k => {
        const a = [...q],
          c = [...q];
        a[k] += e;
        c[k] -= e;
        return b.f(a) - b.f(c);
      });
    return Math.hypot(...d) > 1e-9 ? norm(d) : [0, 1, 0];
  };
  // So viel mehr Berührung ist erlaubt, wenn sonst der gemeinsame Griff verloren ginge
  const slack = Math.min(0.06 * s, 0.02);
  const wide = 0.14,
    around = Math.ceil((2 * wide) / time(1));
  // Wie die Aufnahme es zeigt: wo die Hände sind und wie tief jeder Arm im Körper steckt. Daraus folgt, wie weit ein Arm höchstens
  // ausweichen darf. Wer nur etwas streift, soll nicht die Hand vom Kopf oder vom Griff nehmen. Lieber bleibt eine Berührung.
  const trunk = body.filter(b => /^(hips|spine|neck|head|leg)/.test(b.n.name)),
    // Eigene Bewegungen wie walk haben keine Aufnahme, deren Sinn verloren gehen könnte. Die eingebaute Figur ist schlank,
    // dort reichen kleine Wege, und eine Grenze ließe nur Berührungen stehen.
    own = !clip.motion,
    MOST = own || !M.external ? 70 : 34,
    pair = sides.length === 2,
    source = [];
  const points = (S, f, every = 1) =>
      S.parts.flatMap(({ n, samples }) =>
        samples
          .filter((_, i) => i % every === 0 || samples.length < 12)
          .map(q => ({
            p: add(f.p[(q.n ?? n).i], qrot(qmul(f.W[(q.n ?? n).i], (q.n ?? n).R), q.p)),
            r: q.r,
            n,
          })),
      ),
    // Wo die Hand am eigenen Körper liegen soll, wird sie nicht weggeschoben
    meant = (S, b, t) =>
      (clip.over?.touch ?? []).some(
        q =>
          q.limb === `hand.${S.c}` &&
          (q.keep ? /^(head|neck)$/.test(b.n.name) : q.body?.ids?.has(b.n.i)) &&
          q.w(t) > 0.6,
      ),
    places = f => trunk.map(b => ({ b, q: qinv(qmul(f.W[b.n.i], b.n.R)), p: f.p[b.n.i] })),
    sunk = (S, f, B, fore) =>
      points(S, f, fore ? 1 : 2).reduce((m, { p, r, n }) => {
        for (const { b, q, p: c } of B) {
          if (dist(p, c) > b.far + r || (n === S.arm && (fore || b.n.name.startsWith('leg')))) continue;
          m = Math.max(m, r - b.f(qrot(q, sub(p, c))) - inner(n, S.parts.find(x => x.n === n).samples, b));
        }
        return m;
      }, 0);
  for (let k = 0; k <= N; k++) {
    const f = frame(time(k), false),
      B = places(f);
    source.push({
      f: { p: [...f.p], W: [...f.W] },
      B,
      hands: sides.map(S => f.p[S.hand.i]),
      deep: sides.map(S => sunk(S, f, B)),
      // Finger im Boden: dafür darf der Arm sich heben, so weit er muss
      low: sides.map(
        S =>
          M.ground &&
          [{ n: S.hand, samples: S.hand.samples ?? [] }, ...S.tips].some(({ n, samples, free }) =>
            samples.some(
              q =>
                f.p[n.i][1] + qrot(free ? qmul(f.W[n.i], qinv(n.M)) : qmul(f.W[n.i], n.R), q.p)[1] - q.r <
                -0.004 * s,
            ),
          ),
      ),
    });
  }
  // Wer dasteht, geht oder rennt, hält die Arme die ganze Zeit etwas weiter vom Körper weg, statt bei jedem Schritt auszuweichen.
  // Genommen wird die kleinste feste Änderung, mit der Unterarm und Hand frei sind. Was am Oberarm bleibt, ist die Achsel. Dafür den Arm
  // wegzustrecken, sähe schlechter aus als eine Berührung, die niemand sieht. Bewegt der Agent die Arme selbst, gilt das nicht.
  if (own && !keyed && /^(idle|walk|run)$/.test(clip.gait?.kind)) {
    const some = [...new Set(Array.from({ length: 13 }, (_, i) => Math.round((i * N) / 12)))],
      ways = [0, 5, 10, 15, 20, 25, 30, 35]
        .flatMap(u => [0, 10, -10, 20, -20].map(v => [u, v]))
        .sort((a, b) => Math.hypot(a[0], 1.3 * a[1]) - Math.hypot(b[0], 1.3 * b[1])),
      best = sides.map(() => [Infinity, 0, 0]),
      put = (S, u, v) => {
        S.J[0].off.fill(u);
        S.J[1].off.fill(v);
      };
    for (const [u, v] of ways) {
      const open = sides.filter((_, i) => best[i][0] > touch);
      if (!open.length) break;
      sides.forEach((S, i) => (open.includes(S) ? put(S, u, v) : put(S, best[i][1], best[i][2])));
      const deep = sides.map(() => 0);
      for (const k of some) {
        if (open.every(S => deep[sides.indexOf(S)] >= best[sides.indexOf(S)][0])) break;
        const f = frame(time(k), false),
          B = places(f);
        for (const S of open) deep[sides.indexOf(S)] = Math.max(deep[sides.indexOf(S)], sunk(S, f, B, true));
      }
      for (const S of open) {
        const i = sides.indexOf(S);
        if (deep[i] < best[i][0] - 0.002 * s) best[i] = [deep[i], u, v];
      }
    }
    // Beide Arme ähnlich, ein einzelner abgespreizter Arm fällt auf
    sides.forEach((S, i) => put(S, Math.max(best[i][1], (best[1 - i]?.[1] ?? 0) - 10), best[i][2]));
    clip.moved = [];
    clip.wide = true;
    return;
  }
  const around_ = Math.max(1, Math.round(0.2 / time(1))),
    near = k =>
      Array.from({ length: 2 * around_ + 1 }, (_, i) => {
        const j = k + i - around_;
        return clip.loop ? ((j % N) + N) % N : clamp(j, 0, N);
      }),
    // Der nötige Winkel am Unterarm, mit etwas Spielraum, in Ruhe an- und abschwellend
    caps = sides.map((S, i) => {
      const own = source.map(q =>
          q.low[i] || !M.external
            ? MOST
            : clamp(10 + (1.5 * Math.atan(q.deep[i] / (0.27 * s))) / D, 10, MOST),
        ),
        top = own.map((_, k) => Math.max(...near(k).map(j => own[j])));
      return top.map((_, k) => near(k).reduce((a, j) => a + top[j], 0) / (2 * around_ + 1));
    }),
    // Hände, die in der Aufnahme zusammen sind, etwa an einem Griff, bleiben zusammen
    close = source.map(q =>
      pair && M.external ? 1 - clamp((dist(...q.hands) - 0.42 * s) / (0.2 * s), 0, 1) : 0,
    ),
    // Am gemeinsamen Griff darf die freie Hand so weit mitgehen wie die andere
    allow = caps.map((L, i) => L.map((v, k) => lerp(v, Math.max(v, caps[1 - i]?.[k] ?? 0), close[k]))),
    limit = S => {
      const i = sides.indexOf(S);
      for (let k = 0; k <= N; k++) {
        const v = S.J.map(j => j.off[k]),
          turned = Math.hypot(v[0], v[1], 0.6 * v[2]),
          a = Math.min(1, allow[i][k] / Math.max(turned, 1e-6));
        for (const q of [0, 1, 2]) S.J[q].off[k] *= a;
        S.J[3].off[k] = clamp(v[3], -0.7 * allow[i][k], 0.7 * allow[i][k]);
      }
    };
  // Steckt der Arm tief in Rumpf oder Kopf, etwa bei Comicfiguren mit kurzen Armen, führt kein kleiner Schritt heraus. Dann wird erst
  // probiert, um wie viel der ganze Arm zur Seite, nach vorn oder nach unten muss, möglichst nah an der Stellung im Bild davor.
  const LARGE = 0.07 * s;
  // Beim Klettern hängen die Hände an der Wand, dort würde ein weit gedrehter Arm nur die Schulter überdrehen.
  for (const S of clip.climb || !trunk.some(b => b.n.reach) ? [] : sides) {
    const cap = allow[sides.indexOf(S)];
    const pick = Array.from({ length: N + 1 }, () => [0, 0]);
    let last = null,
      any = false;
    for (let k = 0; k <= N; k++) {
      const { f, B } = source[k],
        o = f.p[S.arm.i],
        Xp = qmul(f.W[S.arm.parent], qinv(nodes[S.arm.parent].M)),
        side = qrot(Xp, [0, 0, S.arm.sign[1]]),
        fore = qrot(Xp, [S.arm.sign[0], 0, 0]),
        H = sub(f.p[S.hand.i], o),
        P = points(S, f, 3).map(q => ({ p: sub(q.p, o), r: q.r, n: q.n })),
        lies = B.filter(({ b }) => meant(S, b, time(k))).map(q => q.b),
        depth = (u, v) => {
          const R = qmul(qaxis(side, u), qaxis(fore, v));
          let m = 0;
          for (const { p, r, n } of P) {
            const w = add(o, qrot(R, p));
            for (const { b, q, p: c } of B) {
              if (dist(w, c) > b.far + r || (n === S.hand && lies.includes(b))) continue;
              m = Math.max(m, r - b.f(qrot(q, sub(w, c))));
            }
          }
          return m;
        },
        now = depth(0, 0);
      if (now < LARGE && !last) continue;
      let best = [Infinity, 0, 0];
      for (let u = -40; u <= 40; u += 10)
        for (let v = -40; v <= 40; v += 10) {
          if (Math.hypot(u, v) > cap[k] + 1) continue;
          const far = Math.hypot(u, v) / 40,
            jump = last ? Math.hypot(u - last[0], v - last[1]) / 30 : 0,
            // Eine Hand am gemeinsamen Griff bleibt möglichst dort
            grip =
              close[k] && (close[k] * dist(H, qrot(qmul(qaxis(side, u), qaxis(fore, v)), H))) / (0.12 * s),
            c =
              far * far +
              jump * jump +
              grip * grip +
              (Math.max(0, depth(u, v) - 2 * touch - slack * close[k]) / (0.03 * s)) ** 1.5;
          if (c < best[0]) best = [c, u, v];
        }
      pick[k] = [best[1], best[2]];
      last = now < LARGE && !best[1] && !best[2] ? null : pick[k];
      any ||= !!(best[1] || best[2]);
    }
    if (!any) continue;
    const w = Math.max(1, Math.round(0.12 / time(1)));
    for (const j of [0, 1]) {
      let L = pick.map(q => q[j]);
      for (let r = 0; r < 2; r++)
        L = L.map((_, k) => {
          let a = 0;
          for (let d = -w; d <= w; d++) a += L[clip.loop ? (((k + d) % N) + N) % N : clamp(k + d, 0, N)];
          return a / (2 * w + 1);
        });
      S.J[j].off = L;
    }
    limit(S);
  }
  let todo = Array(N + 1).fill(true);
  // Manchmal schiebt ein Schritt den Arm von einer Stelle in die nächste. Am Ende gilt der beste Stand jeder Seite.
  const state = sides.map(() => ({ at: Array(N + 1).fill(0), best: Infinity, off: null, done: false })),
    keep = () =>
      sides.forEach((S, i) => {
        const q = state[i],
          sum = q.at.reduce((a, v) => a + v * v, 0);
        if (sum < q.best) [q.best, q.off] = [sum, S.J.map(j => [...j.off])];
      });
  for (let round = 0; round < 7; round++) {
    let any = false;
    const plus = sides.map(S => S.J.map(() => Array(N + 1).fill(0))),
      rooms = sides.map(() => []),
      next = Array(N + 1).fill(false);
    for (let k = 0; k <= N; k++) {
      if (!todo[k]) continue;
      const f = frame(time(k), false);
      sides.forEach((S, i) => {
        const rows = [];
        for (const { n, samples } of S.parts)
          for (const b of body) {
            // Der andere Arm weicht selbst zur Hälfte aus
            const other = /^(elbow|hand)/.test(b.n.name);
            if (other && (b.n.name.endsWith(S.c) || n === S.arm)) continue;
            if (n === S.arm && !/^(spine|head|hips)/.test(b.n.name)) continue;
            if (n === S.hand && meant(S, b, time(k))) continue;
            const P = f.p[b.n.i],
              Q = qmul(f.W[b.n.i], b.n.R);
            const free = touch + inner(n, samples, b) + slack * close[k];
            let deep = free,
              at = null;
            for (const q of samples) {
              const j = q.n ?? n,
                p = add(f.p[j.i], qrot(qmul(f.W[j.i], j.R), q.p));
              if (dist(p, P) > b.far + q.r) continue;
              const l = qrot(qinv(Q), sub(p, P)),
                d = q.r - b.f(l);
              if (d > deep) [deep, at] = [d, { p, l }];
            }
            if (at) {
              // Tief im Rumpf zeigt der kürzeste Weg nach draußen oft durch den Bauch. Der Ellbogen gehört zur Seite.
              const out = qrot(Q, slope(b, at.l)),
                side = qrot(f.W[b.n.i], [S.c === 'l' ? 1 : -1, 0, 0]),
                u =
                  n === S.hand || !/^(hips|spine|neck|head)/.test(b.n.name)
                    ? 0
                    : clamp(deep / (0.12 * s), 0, 0.85);
              rows.push({
                n,
                p: at.p,
                d: (deep - free + 0.4 * touch) * (other ? 0.55 : 1),
                v: u ? norm(add(mul(out, 1 - u), mul(side, u))) : out,
              });
            }
          }
        if (M.ground)
          for (const { n, samples, free } of [{ n: S.hand, samples: S.hand.samples }, ...S.tips]) {
            let deep = 0.004 * s,
              at = null;
            for (const q of samples ?? []) {
              const p = add(f.p[n.i], qrot(free ? qmul(f.W[n.i], qinv(n.M)) : qmul(f.W[n.i], n.R), q.p));
              if (q.r - p[1] > deep) [deep, at] = [q.r - p[1], p];
            }
            if (at) rows.push({ n, p: at, d: deep, v: [0, 1, 0], floor: true });
          }
        let apart = 0;
        if (close[k] > 0) {
          const [mine, other] = [i, 1 - i].map(q => sides[q].hand.i),
            q = source[k].hands,
            e = sub(sub(q[i], q[1 - i]), sub(f.p[mine], f.p[other]));
          apart = 0.5 * close[k] * Math.hypot(...e);
          if (apart > 0.004 * s) rows.push({ n: S.hand, p: f.p[mine], d: apart, v: norm(e), pair: true });
        }
        const X = n => qmul(f.W[n.i], qinv(n.M));
        rooms[i][k] = S.J.map(j => {
          const a = nearLimits(j.n, figAngles(j.n, qmul(qinv(X(nodes[j.n.parent])), X(j.n))))[j.k],
            [lo, hi] = j.n.lim[j.k];
          return [Math.min(0, lo + 2 - a), Math.max(0, hi - 2 - a)];
        });
        state[i].at[k] = Math.max(0, ...rows.map(r => (r.pair ? 0 : r.d))) + 0.5 * apart;
        if (!rows.length) return;
        any = true;
        for (let m = Math.max(0, k - around); m <= Math.min(N, k + around); m++) next[m] = true;
        const x = S.J.map(() => 0),
          Xp = X(nodes[S.arm.parent]),
          Xe = X(S.arm),
          fore = S.J[3].n,
          Xf = X(fore),
          axes = [
            [qrot(Xp, [0, 0, S.arm.sign[1]]), S.arm],
            [qrot(Xp, [S.arm.sign[0], 0, 0]), S.arm],
            [qrot(Xe, [0, S.arm.sign[2], 0]), S.arm],
            [qrot(Xe, fore.hinge ?? [fore.sign[0], 0, 0]), fore],
            [qrot(Xf, [S.hand.sign[0], 0, 0]), S.hand],
            [qrot(Xf, [0, 0, S.hand.sign[1]]), S.hand],
          ];
        for (let it = 0; it < 10; it++)
          for (const r of rows) {
            const g = axes.map(([a, n], q) =>
                S.J[q].floor && (!r.floor || r.n === S.hand)
                  ? 0
                  : dot(cross(a, sub(r.p, f.p[n.i])), r.v) * D * S.J[q].w,
              ),
              have = g.reduce((a, v, q) => a + (v * x[q]) / S.J[q].w, 0),
              GG = g.reduce((a, v) => a + v * v, 0);
            if (have >= r.d || GG < 1e-12) continue;
            const y = (r.d - have) / (GG + 4e-7 * s * s);
            g.forEach((v, q) => (x[q] = clamp(x[q] + clamp(v * y, -30, 30) * S.J[q].w, ...rooms[i][k][q])));
          }
        x.forEach((v, q) => (plus[i][q][k] = v));
      });
    }
    keep();
    if (!any) break;
    if (round === 6) break; // nur noch nachgemessen
    // Früh genug ausweichen und langsam zurück. In einer Schleife geht das über die Naht.
    const smooth = L => {
      const r = clip.loop ? N : 0,
        A = r ? [...L.slice(0, N), ...L.slice(0, N), ...L.slice(0, N + 1)] : L,
        B = calm(A, time(1), wide);
      return r ? B.slice(N, 2 * N + 1) : B;
    };
    sides.forEach((S, i) =>
      S.J.forEach((j, q) => {
        const L = plus[i][q];
        if (!L.some(v => Math.abs(v) > 0.05)) return;
        const up = smooth(L.map(v => Math.max(0, v))),
          down = smooth(L.map(v => Math.max(0, -v)));
        // Auch der Platz bis zum Anschlag ändert sich nur weich, sonst springt der Arm dort
        const hi = smooth(L.map((_, k) => 60 - Math.min(60, rooms[i][k]?.[q][1] ?? 60))),
          lo = smooth(L.map((_, k) => 60 + Math.max(-60, rooms[i][k]?.[q][0] ?? -60)));
        for (let k = 0; k <= N; k++) j.off[k] += clamp(0.9 * (up[k] - down[k]), lo[k] - 60, 60 - hi[k]);
      }),
    );
    sides.forEach(limit);
    todo = next;
  }
  sides.forEach((S, i) => state[i].off && S.J.forEach((j, q) => (j.off = state[i].off[q])));
  // Wechselt die Richtung des Ausweichens schnell, etwa erst zur Seite und gleich darauf nach innen, risse das den Arm mit. Dort weicher.
  if (M.external && !clip.climb)
    for (const S of sides) {
      const r = Math.max(2, Math.round(0.12 / time(1))),
        idx = k => (clip.loop ? ((k % N) + N) % N : clamp(k, 0, N)),
        around = Array.from({ length: 2 * r + 1 }, (_, i) => i - r),
        even = L => L.map((_, k) => around.reduce((a, d) => a + L[idx(k + d)], 0) / around.length),
        three = S.J.slice(0, 3),
        // Grad je Sekunde
        speed = Array.from(
          { length: N + 1 },
          (_, k) => Math.hypot(...three.map(j => j.off[idx(k + 1)] - j.off[idx(k)])) / time(1),
        ),
        hard = even(
          speed.map((_, k) => clamp((Math.max(...around.map(d => speed[idx(k + d)])) - 200) / 150, 0, 1)),
        );
      if (!hard.some(v => v > 0)) continue;
      for (const j of three) {
        const L = even(even(j.off));
        j.off = j.off.map((v, k) => lerp(v, L[k], hard[k]));
      }
    }
  // Führt kein Weg beide Hände gemeinsam vorbei, geht der Griff vor: Beide Arme weichen dort nur so weit aus, wie er es erlaubt
  if (close.some(v => v > 0) && sides.some(S => S.J.some(j => j.off.some(Boolean)))) {
    const grip = source.map((q, k) => {
        if (!close[k]) return 1;
        const f = frame(time(k), false),
          [a, b] = sides.map(S => f.p[S.hand.i]),
          apart = dist(sub(a, b), sub(...q.hands));
        return Math.min(1, (0.08 * s) / Math.max(1e-6, apart * close[k]));
      }),
      least = grip.map((_, k) => Math.min(...near(k).map(j => grip[j]))),
      share = least.map((_, k) => near(k).reduce((a, j) => a + least[j], 0) / (2 * around_ + 1));
    for (const S of sides) for (const j of S.J) if (!j.floor) j.off = j.off.map((v, k) => v * share[k]);
  }
  // Eine genannte Haltung wie `idle` bleibt genau, wie sie in der Datei steht, auch am Ende. Nur dazwischen weichen die Arme aus
  if (clip.poses && own)
    for (const S of sides) {
      const mine = RegExp(`^(at|face|hips|chest|head|(hand|elbow|arm|clav)\\.${S.c}.*)$`),
        rows = clip.poses.rows,
        plain = pureRows(rows, mine);
      const mask = t =>
        Math.min(
          1,
          ...rows.flatMap((r, i) => {
            if (!plain[i]) return [];
            const to = r.t < t && plain[i + 1] && rows[i + 1].t > t ? t : r.t,
              u = clamp((Math.abs(t - to) - 0.05) / 0.35, 0, 1);
            return [u * u * (3 - 2 * u)];
          }),
        );
      for (const j of S.J) j.off = j.off.map((v, k) => v && v * mask(time(k)));
    }
  // Weicht ein Arm deutlich von der Aufnahme ab, sagt check es
  clip.moved = sides
    .map(S => {
      let most = [0, 0];
      for (let k = 0; k <= N; k++) {
        const v = Math.hypot(S.J[0].off[k], S.J[1].off[k]) + 0.6 * Math.abs(S.J[3].off[k]);
        if (v > most[0]) most = [v, time(k)];
      }
      return { n: S.arm.name, deg: most[0], t: most[1] };
    })
    .filter(m => m.deg > 30);
}
