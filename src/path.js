// Ziele im Raum: aus "Gehen to 3,2" oder "Gehen to Stuhl" werden Drehung, Kurven, Schrittzahl und Schrittlaenge, so dass die Figur genau dort ankommt.
// Es wird nichts verschoben: gesucht werden Winkel, Haltezeiten und ein leicht anderes Tempo, mit denen fertige Clips und Uebergaenge von selbst dort enden.
import { on } from './bridge.js';
import { yawQ } from './turn.js';
import { asGait, steer } from './steer.js';
import { add, sub, qrot, clamp } from './math.js';
const D = Math.PI / 180,
  n180 = a => ((((a + 180) % 360) + 360) % 360) - 180,
  angOf = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) / D,
  xz = p => [p[0], p[2]],
  far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  ahead = a => [Math.sin(a * D), Math.cos(a * D)],
  left = a => [Math.cos(a * D), -Math.sin(a * D)],
  r2 = v => String(+v.toFixed(2)).replace(/^-0$/, '0');
const rel = (B, w) => ({ p: qrot(yawQ(-B.a), sub(w.p, B.p)), a: w.a - B.a }); // w aus der Sicht von B
const ONCE = /^(walk|run|sneak|trot|canter|gallop)$/;

// Teile, die am Boden stehen, als gedrehte Rechtecke von oben
function blocks(M) {
  const F = M.nodes,
    G = new Map(),
    root = n => {
      while (n.parent >= 0) n = F[n.parent];
      return n;
    };
  for (const n of F) {
    const r = root(n);
    if (r.fig || n.fig || (!n.geo && !n.samples)) continue;
    const q = r.R,
      inv = yawQ(-yaw(q));
    if (!G.has(r)) G.set(r, { r, a: yaw(q), names: [], pts: [], own: new Map() });
    const g = G.get(r),
      W = n.R0 ?? n.R,
      P = (n.hull ?? n.samples ?? []).map(s => ({ q: add(n.rest, qrot(W, s.p)), r: s.r ?? 0 }));
    g.names.push(n.name);
    const L = P.map(x => {
      const c = qrot(inv, sub(x.q, r.rest));
      return { c, y: x.q[1], r: x.r };
    });
    g.pts.push(...L);
    g.own.set(n.name, L);
  }
  return [...G.values()].filter(g => g.pts.length).map(g => ({ ...g, o: xz(g.r.rest), ...box(g.pts) }));
}
const yaw = q => {
  const f = qrot(q, [0, 0, 1]),
    r = qrot(q, [1, 0, 0]);
  return Math.hypot(f[0], f[2]) > 0.3 ? Math.atan2(f[0], f[2]) / D : Math.atan2(-r[2], r[0]) / D;
};
const box = L => {
  const lo = [1e9, 1e9],
    hi = [-1e9, -1e9];
  let y0 = 1e9,
    y1 = -1e9;
  for (const { c, y, r } of L) {
    [c[0], c[2]].forEach((v, i) => {
      lo[i] = Math.min(lo[i], v - r);
      hi[i] = Math.max(hi[i], v + r);
    });
    y0 = Math.min(y0, y - r);
    y1 = Math.max(y1, y + r);
  }
  return { lo, hi, y0, y1 };
};
const into = (g, p) => {
    const d = qrot(yawQ(-g.a), [p[0] - g.o[0], 0, p[1] - g.o[1]]);
    return [d[0], d[2]];
  },
  outof = (g, c) => {
    const d = qrot(yawQ(g.a), [c[0], 0, c[1]]);
    return [d[0] + g.o[0], d[2] + g.o[1]];
  };
const gapTo = (g, p) => {
  const c = into(g, p),
    d = [0, 1].map(i => Math.max(g.lo[i] - c[i], 0, c[i] - g.hi[i])),
    m = Math.hypot(...d);
  return m || -Math.min(...[0, 1].flatMap(i => [c[i] - g.lo[i], g.hi[i] - c[i]]));
};
function hits(g, a, b, r) {
  const p = into(g, a),
    q = into(g, b);
  let t0 = 0,
    t1 = 1;
  for (const i of [0, 1]) {
    const d = q[i] - p[i],
      lo = g.lo[i] - r + 1e-6,
      hi = g.hi[i] + r - 1e-6;
    if (Math.abs(d) < 1e-9) {
      if (p[i] <= lo || p[i] >= hi) return false;
      continue;
    }
    const u = (lo - p[i]) / d,
      v = (hi - p[i]) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}
const free = (G, a, b, r) => {
  const d = detour(G, a, b, r, r);
  return !!d && !d.length;
};
// Kuerzester Weg um die Rechtecke herum
function detour(G, a, b, r, rn) {
  if (!G.length) return [];
  const N = [a, b];
  for (const g of G)
    for (const x of [g.lo[0] - rn, g.hi[0] + rn])
      for (const z of [g.lo[1] - rn, g.hi[1] + rn]) {
        const p = outof(g, [x, z]);
        if (G.every(h => gapTo(h, p) >= r - 1e-6)) N.push(p);
      }
  const near = new Map(G.map(g => [g, [a, b].map(p => Math.max(0.02, Math.min(r, gapTo(g, p) - 0.01)))])),
    free = (i, j) =>
      G.every(g => {
        const [u, v] = near.get(g),
          k = Math.min(i === 0 || j === 0 ? u : r, i === 1 || j === 1 ? v : r);
        return !hits(g, N[i], N[j], k);
      });
  const best = N.map(() => 1e9),
    from = [],
    done = new Set();
  best[0] = 0;
  for (;;) {
    let i = -1;
    best.forEach((v, j) => {
      if (!done.has(j) && v < 1e9 && (i < 0 || v < best[i])) i = j;
    });
    if (i < 0) return null;
    if (i === 1) break;
    done.add(i);
    N.forEach((_, j) => {
      if (!done.has(j)) {
        const c = best[i] + far(N[i], N[j]) + (j > 1 ? 0.15 : 0);
        if (c < best[j] && free(i, j)) {
          best[j] = c;
          from[j] = i;
        }
      }
    });
  }
  const W = [];
  for (let i = from[1]; i; i = from[i]) W.unshift(N[i]);
  return W;
}

export function route(M, clip, SS, L, fail, vary, lay) {
  const beast = !!M.beast,
    s = beast ? M.scale : M.by['leg.l'].rest[1] / 0.915,
    H = beast ? M.by.hips.rest[1] : s,
    slowTurn = M.beast?.hoof || M.by.neck2,
    outS = [],
    out = [],
    info = [],
    B = blocks(M),
    wide = (beast ? 0.42 : 0.4) * s;
  const REACH = beast ? Math.max(...M.nodes.filter(n => n.fig).map(n => n.rest[2])) + 0.12 * s : 0.45 * s;
  // vom Teil g in Richtung q so weit weg, dass der Abstand reicht
  const standoff = (g, p, q, reach) => {
    const u = ahead(angOf(p, q));
    let k = 0;
    while (gapTo(g, [p[0] + u[0] * k, p[1] + u[1] * k]) < reach && k < 50) k += 0.005;
    return [p[0] + u[0] * k, p[1] + u[1] * k];
  };
  const gaze = [];
  SS = SS.map(S => asGait(M, S));
  let top = null,
    O = [],
    bows = true,
    used = false;
  const cyc = S => S.loop && S.gait && ONCE.test(S.clip.gait?.kind) && (S.move || 0) > 0.05,
    state = (S, l = {}) => laid([...outS, S], [...out, l]),
    push = (S, l) => {
      outS.push(S);
      out.push(l);
    };
  let entry = {},
    begin = 0,
    pull = 1;
  const ramp = {},
    memo = new Map(),
    once = (k, f) => {
      if (!memo.has(k)) memo.set(k, f());
      return memo.get(k);
    };
  const pace = (S, f, w = 0) => {
    f = +f.toFixed(4);
    w = +w.toFixed(2);
    return f === 1 && !w
      ? once(S.name, () => ({ ...S }))
      : once([S.name, f, w].join(), () =>
          S.recorded
            ? steer(M, S, f, w)
            : vary(S)(k => {
                if (f !== 1) {
                  k.gait.opt.speed = S.gait.speed * f;
                  if (!k.tracks.length && !k.holds.length && !k.pins.length) k.dur *= f ** -0.35;
                }
                if (w) k.gait.opt.turn = w;
              }),
        );
  };
  const turnTo = (S, a, sit) => {
    a = +a.toFixed(2);
    const d = Math.abs(a),
      dur = beast
        ? Math.max(0.25 + 0.75 * (d / 90), 0.55) * (slowTurn ? 3.05 : 1.9) * Math.sqrt(H)
        : 0.5 + 0.0078 * d;
    return once(`turn ${a} ${!!sit}`, () =>
      vary(S)(
        k =>
          Object.assign(k, {
            dur: Math.round(Math.max(dur, beast ? 0 : 0.6) * k.fps) / k.fps,
            loop: false,
            motion: null,
            tracks: [],
            holds: [],
            drops: [],
            pins: [],
            loose: [],
            gait: {
              kind: 'turn',
              opt: beast
                ? { [a > 0 ? 'left' : 'right']: true, deg: d }
                : {
                    word: a > 0 ? 'left' : 'right',
                    deg: d,
                    ...(sit && d > 60 && { about: +(0.15 * s).toFixed(3) }),
                  },
            },
          }),
        'turn',
      ),
    );
  };
  // Einstieg in den Gang einmal suchen und behalten, damit sich der Weg beim Probieren stetig aendert
  const laid = (A, l) => {
    const k = A.findIndex((q, i) => i >= begin && i && cyc(q) && !cyc(A[i - 1]));
    if (k > 0 && l[k].enter === undefined) {
      l[k].in = pull * (l[k].brisk ?? 1);
      const key = [A[k - 1].clip.gait?.kind, A[k].name, Math.sign(A[k].spin || 0)].join();
      if (entry[key] === undefined) entry[key] = lay(A.slice(0, k + 1), l.slice(0, k + 1)).p / A[k].dur;
      l[k].enter = entry[key] * A[k].dur;
    }
    return lay(A, l);
  };
  const most = kind =>
    beast
      ? M.beast.hoof || M.by.neck2
        ? kind === 'trot'
          ? 28
          : 19
        : kind === 'trot'
          ? 42
          : kind === 'walk'
            ? 33
            : 28
      : kind === 'run'
        ? 100
        : 75;
  // aus dem Stand los: Anteil des Tempos und Grad pro Sekunde, erst weit, dann eng
  const TIGHT = kind =>
      !beast
        ? kind === 'run'
          ? [[0.6, 120]]
          : [
              [0.8, 80],
              [0.62, 98],
              [0.48, 98],
            ]
        : M.beast.hoof || M.by.neck2
          ? [[0.75, 30]]
          : M.beast.flat
            ? [[0.7, 48]]
            : kind === 'canter' || kind === 'gallop'
              ? []
              : [
                  [0.75, 62],
                  [0.6, 80],
                ],
    clear = (l, from) =>
      l.segs.slice(from).every(g =>
        [0, 0.25, 0.5, 0.75, 1].every(k => {
          const p = xz(on(g.base, g.at(g.d * k)).p);
          return O.every(b => gapTo(b, p) > 0.55 * wide);
        }),
      );
  const radius = S => (S.gait.speed * 0.8) / (most(S.clip.gait.kind) * D);
  const group = n => B.find(g => g.names.includes(n)),
    known = () => B.flatMap(g => g.names).join(' ') || 'none';
  const spot = (t, ln) => {
    if (Array.isArray(t)) return { p: t };
    const g = group(t);
    if (!g) fail(`"${t}" is not a part that stands in the room: ${known()}; or give X,Z`);
    return {
      g,
      name: t,
      ...((b, c) => ({ p: outof(g, [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2]), b }))(
        box(g.own.get(t)),
      ),
    };
  };

  const here = S => {
    const l = lay([...outS, S], [...out, {}]);
    return l.segs.findLast(g => g.join)?.base ?? l.base;
  }; // wo die Figur steht, bevor sie zu S uebergeht
  // Losgehen oder Abbiegen bis die Blickrichtung zu want(Ort) passt: grosse Winkel im Stand, kleine beim Gehen
  function start(S, f, want, room) {
    const G = pace(S, f),
      moving = !out.length || cyc(outS.at(-1)),
      b0 = here(G),
      e0 = n180(want(xz(b0.p)) - b0.a),
      kind = S.clip.gait.kind,
      cap = most(kind),
      n0 = outS.length;
    if (Math.abs(e0) < 0.05) return [];
    // Losgehen im Bogen: aus dem Stand auch grosse Winkel, dann mit kleineren Schritten und enger (Vergleich 16: gewaehlt: Drehung im Gehen)
    const small = moving ? 100 : beast ? 22 : 32;
    for (const [g, lim, up] of [
      [f, cap, small],
      ...(moving || !bows ? [] : TIGHT(kind).map(([k, c]) => [f * k, c, 170])),
    ]) {
      if (Math.abs(e0) > up) continue;
      const q = bow(g, lim, up === 170 ? { brisk: 0.75, out: 0.75 } : {});
      if (q) {
        used ||= up === 170;
        return q;
      }
    }
    function bow(g, cap, quick) {
      let w = Math.sign(e0) * clamp(Math.abs(e0) / 1.1, 3, cap * 0.8),
        t = Math.max(0.05, Math.abs(e0 / w) - 0.75),
        q = null,
        old = null;
      for (let it = 0; it < 12; it++) {
        const C = pace(S, g, w),
          x = laid([...outS, C, G], [...out, { s: t, ...quick }, {}]);
        q = [[C, { s: t, ...quick }]];
        const raw = x.base.a - b0.a,
          gone = far(xz(x.base.p), xz(b0.p)),
          got = (Math.abs(e0) > 100 ? raw : n180(raw)) || 1e-3,
          e = n180((gone < room ? want(xz(x.base.p)) : b0.a + e0) - x.base.a);
        if (Math.abs(e) < 0.03) return gone < room && clear(x, n0) ? q : null;
        const slope = old && Math.abs(w - old[0]) > 1e-3 && t === old[2] ? (e - old[1]) / (w - old[0]) : 0,
          w1 = slope ? w - clamp(e / slope, -25, 25) : (w * (got + e)) / got,
          k = clamp(w1 / w, 0.3, 3);
        old = [w, e, t];
        if (Math.abs(w * k) > cap) {
          t += ((Math.abs(w * k) - cap) / cap) * (t + 0.7);
          w = Math.sign(w) * cap;
        } else w *= k;
        if (it === 11 && Math.abs(e) > 1) return null;
      }
      return q;
    }
    if (!out.length)
      fail(
        `${S.name} to ...: the target is ${Math.round(Math.abs(e0))} degrees to the side; put a standing clip before it, e.g. \`chain Idle .3 ${S.name} to ...\``,
      );
    let a = e0,
      q;
    for (let it = 0; it < 5; it++) {
      if (Math.abs(a) < 1) return [];
      const X = turnTo(S, clamp(a, -180, 180)),
        x = laid([...outS, X, G], [...out, {}, {}]),
        e = n180(want(xz(x.base.p)) - x.base.a);
      q = [[X, {}]];
      if (Math.abs(e) < 0.05) break;
      a = Math.abs(a + e) > 180 ? n180(a + e) : a + e;
    }
    return q;
  }
  // Eine Strecke ueber die Punkte W zum Punkt P; tail(h) sind die Clips danach, wenn dort gehalten wird; face: Blickrichtung am Ende
  function leg(...a) {
    // erst mit dem Bogen aus dem Stand; passt der Weg so nicht, dann doch auf der Stelle drehen
    bows = !out.length || !cyc(outS.at(-1));
    const q = way(...a);
    if (!bows || !used) return q;
    const fits = q.split === undefined && (q.err ?? 0) < 0.03 * s;
    if (fits && !q.slow) return q;
    bows = false;
    const p = way(...a);
    return fits && (p.split !== undefined || p.err >= 0.03 * s || p.f < 1.2 * q.f) ? q : p;
  }
  function way(S, W, P, tail, face, f0) {
    used = false;
    // passt es mit dieser Schrittzahl nicht, dann mit einem Schritt mehr oder weniger
    let split = null,
      slow = null,
      rest = null;
    for (const [k, near] of W.length && tail
      ? [
          [1, 1],
          ...(bows
            ? [
                [1, 0.8],
                [1, 0.62],
              ]
            : []),
          [0.72, 1],
          [0.52, 1],
        ]
      : [
          [1, 1],
          [0.72, 1],
          [0.52, 1],
        ]) {
      // engere Boegen brauchen ruhigeres Tempo; geht es auch dann nicht auf, wird an der Ecke gedreht
      let r = null;
      for (const more of [0, -1, 1, -2]) {
        const q = walk(S, W, P, tail, face, f0 * k, more, near);
        if (q.split !== undefined) {
          split ??= q;
          r = null;
          break;
        }
        if (!q.S) return q;
        if (!r || q.err < r.err) r = q;
        if (r.err < 0.012 * s) break;
      }
      if (r && r.err < 0.03 * s && (!W.length || r.f > 0.45 * Math.min(1, f0 / 0.7))) return r;
      if (!W.length && !(rest?.err < r?.err)) rest = r;
      if (r?.err < 0.03 * s && r.f * (r.near ?? 1) > 0.3 && !(slow?.f > r.f)) slow = r;
    }
    if (slow) return { ...slow, slow: true }; // lieber langsam im Bogen als mit einem Halt an der Ecke
    if (rest) return rest;
    return split ?? { split: W.length - 1 };
  }
  function walk(S, W, P, tail, face, f0, more, near) {
    const kind = S.clip.gait.kind,
      cap = most(kind),
      from = xz(here(S).p),
      line = [from, ...W, P],
      total = line.slice(1).reduce((x, p, i) => x + far(p, line[i]), 0);
    let short = clamp(total / (2 * s), 0.6, 1),
      f = f0,
      P1 = P,
      dF = 0,
      n0 = null,
      best = null,
      last = null,
      now = null,
      hb = 0;
    // kurze Stuecke vor einer Ecke geht man langsamer als das letzte freie Stueck
    const share = i =>
      i < W.length && bows && !/canter|gallop/.test(kind)
        ? +clamp(near * Math.sqrt(far(line[i], line[i + 1]) / ((beast ? 5 : 6) * s)), 0.42, 1).toFixed(2)
        : 1;
    entry = {};
    begin = outS.length;
    pull = short;
    const fits = {},
      cost = r => 8 * (r.close ?? 0) + r.worst + 4 * r.miss + 0.3 * r.steps * M.scale;
    let top = Infinity;
    tries: for (let it = 0; it < 9; it++) {
      const G = pace(S, f),
        v = G.gait.speed,
        T = G.dur,
        corner = W.at(-1);
      let K = { p: [0, 0, 0], a: 0 },
        X = [],
        hEnd = angOf(corner ?? from, P1);
      const side = p => {
        const d = far(p, P1);
        return angOf(p, P1) - Math.asin(clamp(K.p[0] / Math.max(d, 0.05), -0.9, 0.9)) / D;
      };
      const setTail = h => {
        if (!tail) return;
        X = tail(h, dF);
        const key = [S.name, X[0][0].clip.gait?.kind, X[0][0].name].join(),
          go = u => {
            const l = lay(
                [G, ...X.map(x => x[0])],
                [{ s: 0, leave: u && u * T, out: short }, ...X.map(x => x[1])],
              ),
              j = l.segs.find(g => g.join);
            return { u: (j.S.leave / T) % 1, k: rel(j.base, l.base), c: cost(j.S.quality) };
          };
        if (!fits[key]) {
          const a = go(),
            b = /^(canter|gallop)$/.test(kind)
              ? null
              : [0, 0.04, -0.04, 0.08, -0.08].reduce((r, d) => {
                  if (r) return r;
                  const x = go((a.u + 0.5 + d) % 1);
                  return x.c < a.c + 0.06 * s ? x : null;
                }, null);
          fits[key] = [a, ...(b ? [b] : [])].map(x => x.u);
        }
        /* mit welchem Fuss angehalten wird: beide gehen, wenn es gleich ruhig aussieht */ now = fits[key];
        K = go(now[0]).k;
      };
      setTail(hEnd);
      hEnd = side(corner ?? from);
      setTail(hEnd);
      const n = outS.length,
        back = () => {
          outS.length = n;
          out.length = n;
        },
        want = W.length ? p => angOf(p, W[0]) : side;
      const t0 = state(G).sum,
        first = start(
          S,
          f,
          want,
          W.length ? far(from, W[0]) * (bows ? 0.92 : 0.8) : total - (tail ? K.p[2] * 0.5 : 0),
        );
      for (const q of first) push(...q);
      const t1 = t0 + (first[0]?.[0].dur ?? 0) * (first[0]?.[0].clip.gait.kind === 'turn');
      let x = state(pace(S, f * share(0)));
      if (!W.length && tail && face !== undefined) {
        setTail(x.base.a);
      }
      // Ecken: der Bogen beruehrt beide Geraden
      for (let i = 0; i < W.length; i++) {
        const next = W[i + 1] ? angOf(W[i], W[i + 1]) : side(W[i]),
          turn = n180(next - x.base.a);
        if (Math.abs(turn) < 0.2) continue;
        if (Math.abs(turn) > 115) {
          back();
          return { split: i };
        }
        const G0 = pace(S, f * share(i)),
          G1 = pace(S, f * share(i + 1));
        // passt der Bogen nicht zwischen die Ecken, dann dort langsamer und enger, danach wieder zuegig
        let best = null;
        for (const [slow, lim] of kind === 'canter' || kind === 'gallop'
          ? [[1, cap]]
          : [
              [1, cap],
              [0.76, cap * 1.12],
              [0.58, cap * 1.25],
            ]) {
          const id = kind + slow,
            r = (ramp[id] ??= 0.8);
          let t = Math.max(0.05, Math.abs(turn) / (lim * 0.85) - r),
            w = turn / (t + r),
            m,
            ok = false;
          for (let k = 0; k < 7; k++) {
            const C = pace(S, f * share(i) * slow, w),
              l = laid([...outS, G0, C, G1], [...out, { s: 0 }, { s: t }, {}]);
            m = rel(x.base, l.base);
            const got = n180(m.a),
              e = turn - got;
            if (Math.abs(e) < 0.05) {
              ok = true;
              break;
            }
            if (!k && !it) {
              ramp[id] = got / w - t;
              t = Math.max(0.05, Math.abs(turn) / (lim * 0.85) - ramp[id]);
              w = turn / (t + ramp[id]);
            } else w *= turn / got;
            if (Math.abs(w) > lim) {
              t += 0.1;
              w = Math.sign(w) * lim;
            }
          }
          const s0 = m.p[2] - m.p[0] / Math.tan(turn * D),
            d = far(xz(x.base.p), W[i]) - s0;
          if (d < -0.02 * s || !ok) continue;
          best = { d, t, C: pace(S, f * share(i) * slow, w) };
          break;
        }
        if (!best) {
          back();
          if (!last) return { split: i };
          // nur zu schnell für diese Ecke: zwischen dem letzten passenden Tempo und diesem weitersuchen
          top = f;
          f = (f + last[0]) / 2;
          continue tries;
        }
        push(G0, { s: Math.max(0, best.d / G0.gait.speed) });
        push(best.C, { s: best.t });
        x = state(G1);
      }
      const u = ahead(x.base.a),
        d = (P1[0] - x.base.p[0]) * u[0] + (P1[1] - x.base.p[2]) * u[1] - K.p[2];
      let h = d / v;
      if (!tail) {
        if (h < 0 && W.length) {
          back();
          return { split: W.length - 1 };
        }
        push(G, { s: Math.max(0, h) });
        return { total, f, G };
      }
      const all = now.flatMap((u, foot) => {
        const b = (((u * T - x.p) % T) + T) % T;
        return Array.from({ length: Math.max(1, Math.ceil(h / T) + 2) }, (_, k) => ({ foot, h: b + k * T }));
      });
      /* einmal gewaehlt, bleiben Fuss und Schrittzahl */ const run = q => (x.sum - t1 + q.h) / T;
      if (n0)
        h = all
          .filter(q => q.foot === n0.foot)
          .sort((a, b) => Math.abs(run(a) - hb) - Math.abs(run(b) - hb))[0].h;
      else {
        all.sort((a, b) => a.h - b.h);
        let k = all.reduce((k, q, i) => (Math.abs(q.h - h) < Math.abs(all[k].h - h) ? i : k), 0) + more;
        n0 = all[clamp(k, 0, all.length - 1)];
        h = n0.h;
        hb = run(n0);
      }
      const l = laid(
          [...outS, G, ...X.map(q => q[0])],
          [...out, { s: h, leave: (x.p + h) % T, out: short }, ...X.map(q => q[1])],
        ),
        e = [P[0] - l.base.p[0], P[1] - l.base.p[2]],
        ae = face === undefined ? 0 : n180(face - l.base.a),
        lon = e[0] * u[0] + e[1] * u[1],
        q = left(x.base.a),
        lat = e[0] * q[0] + e[1] * q[1],
        err = Math.hypot(...e) + Math.abs(ae) * 0.004;
      if (!best || err < best.err)
        best = {
          err,
          S: [...outS.slice(n), G],
          L: [...out.slice(n), { s: h, leave: (x.p + h) % T, out: short }],
          X,
          f,
          total,
          G,
          near: Math.min(1, ...W.map((_, i) => share(i))),
        };
      back();
      if (err < 0.004) break;
      P1 = [P1[0] + lat * q[0], P1[1] + lat * q[1]];
      dF += ae;
      const f1 =
        last && Math.abs(last[1] - lon) > 1e-4
          ? f - (lon * (f - last[0])) / (lon - last[1])
          : f * (1 + lon / Math.max(total, 0.3 * s));
      last = [f, lon];
      f = clamp(clamp(f1, f * 0.6, f * 1.6), 0.25, Math.min(1.6, top * 0.98));
    }
    return best;
  }

  for (let i = 0; i < L.length; i++) {
    let S = SS[i],
      E = L[i];
    const N = SS[i + 1],
      sitting = S.clip.gait?.kind === 'sit' && !beast;
    if (top !== null && sitting) S = seated(S, top);
    else if (cyc(S)) top = null;
    if (!E.to && E.face === undefined) {
      push(S, E);
      continue;
    }
    const look = (from, t) => (typeof t === 'number' ? t : angOf(from, spot(t).p));
    if (!E.to) {
      const b = state(S).base,
        a = n180(look(xz(b.p), E.face) - b.a);
      if (Math.abs(a) >= 1) {
        const X = turnTo(S, a);
        push(X, {});
        info.push(() => `turns ${Math.round(Math.abs(a))} ${a > 0 ? 'left' : 'right'}`);
      }
      push(S, { ...E, face: undefined });
      continue;
    }
    // Folgt ein Schlag auf dasselbe Teil, bleibt die Figur in Schlagweite stehen
    const blow = SS.slice(i + 1).find(
        (q, k) =>
          !L.slice(i + 1, i + 1 + k).some(e => e.to) && q.strike?.part?.name === spot(E.to.at(-1)).name,
      )?.strike,
      GAP = E.gap ?? (blow ? blow.stand : REACH);
    if (!cyc(S)) fail(`"to" needs a clip that walks or runs forward, in a loop: \`${S.name}\` does not`);
    if (!N) fail(`put the clip to arrive in after the target, e.g. ... ${S.name} to ... Idle`);
    const T = E.to.map(t => spot(t)),
      goal = T.at(-1),
      stop = !cyc(N),
      start0 = xz(here(S).p),
      begun = out.length ? state(S).sum - 0.8 : 0;
    let P = goal.p,
      face = E.face === undefined ? undefined : look(P, E.face),
      sit = null,
      label = goal.name ?? P.map(r2).join(',');
    const before = T.length > 1 ? T.at(-2).p : start0;
    if (goal.g && N.clip.gait?.kind === 'sit' && !beast) {
      // Sitz: Hoehe, Vorderkante und Richtung aus dem Teil ablesen
      const g = goal.g,
        b = goal.b,
        high = g.pts.filter(q => q.y - q.r > b.y1 + 0.12 * s),
        c = [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2],
        m = high.length
          ? [0, 1].map(k => high.reduce((z, q) => z + q.c[k * 2], 0) / high.length - c[k])
          : null,
        half = [(b.hi[0] - b.lo[0]) / 2, (b.hi[1] - b.lo[1]) / 2];
      let dir;
      if (m && Math.max(Math.abs(m[0]) / half[0], Math.abs(m[1]) / half[1]) > 0.3)
        dir =
          Math.abs(m[0]) / half[0] > Math.abs(m[1]) / half[1] ? [-Math.sign(m[0]), 0] : [0, -Math.sign(m[1])];
      else {
        const p = into(g, before),
          k = Math.abs(p[0] - c[0]) / half[0] > Math.abs(p[1] - c[1]) / half[1] ? 0 : 1;
        dir = [0, 0];
        dir[k] = Math.sign(p[k] - c[k]) || 1;
      } // Lehne hinten; ein Hocker wird von der Seite benutzt, von der man kommt
      top = +b.y1.toFixed(3);
      let seat;
      try {
        seat = seated(N, top);
      } catch (e) {
        fail(`${goal.name} is ${r2(top)}m high: ${e.message.replace(/^line \d+: /, '')}`);
      }
      const edge = dir[0] ? half[0] : half[1],
        z = edge - seat.gait.front,
        o = outof(g, [c[0] + dir[0] * z, c[1] + dir[1] * z]);
      face = g.a + angOf([0, 0], dir);
      P = o;
      sit = seat;
      for (const n of g.names)
        for (const j of ['hips', 'leg.l', 'leg.r', 'knee.l', 'knee.r'])
          if (!M.ok.some(([x, y]) => (x === j && y === n) || (x === n && y === j))) M.ok.push([j, n]);
    } else if (goal.g) {
      const a = E.face !== undefined && typeof E.face === 'number' ? E.face + 180 : angOf(P, before);
      P = standoff(goal.g, P, [P[0] + ahead(a)[0], P[1] + ahead(a)[1]], GAP);
      if (E.face === goal.name) face = undefined;
    } // davor stehen bleiben, Blick darauf
    // Hindernisse umgehen
    O = B.filter(
      g =>
        g.y1 > 0.12 * s &&
        g.y0 < (beast ? 1.2 : 1.7) * s &&
        !g.names.some(n =>
          [clip, ...SS.map(q => q.clip)].some(c =>
            [...(c.holds ?? []), ...(c.pairs ?? [])].some(h => h.part === n),
          ),
        ),
    );
    const rn = Math.max(wide, (1.1 * wide + 0.414 * radius(S)) / Math.SQRT2),
      W = [];
    let at = start0;
    const pts = [...T.slice(0, -1).map(t => t.p), P];
    pts.forEach((p, k) => {
      const h = O.find(g => gapTo(g, p) < 0.02);
      if (h) fail(`${p.map(r2)} lies inside ${h.r.name}`);
      const d = detour(O, at, p, wide, rn);
      if (!d)
        fail(`no way to ${p.map(r2)}: ${O.map(g => g.r.name).join(' ')} leave less than ${r2(2 * wide)}m`);
      W.push(...d);
      if (k < pts.length - 1) W.push(p);
      at = p;
    });
    // vor einem Teil anhalten: das letzte Stueck gerade darauf zu, dann braucht es am Ende keine Drehung
    if (goal.g && !sit && stop && E.face === undefined && W.length > T.length - 1) {
      const c = W.at(-1),
        q = standoff(goal.g, goal.p, c, GAP);
      if (free(O, c, q, wide)) P = q;
    }
    if ((goal.g && !sit && stop && E.face === undefined) || (E.face !== undefined && E.face === goal.name)) {
      const h = angOf(W.at(-1) ?? start0, P),
        a = angOf(P, goal.p);
      if (blow || Math.abs(n180(a - h)) > 8) face = a;
    } // am Ende zum Teil schauen
    let nextA = null;
    if (!stop && L[i + 1].to) {
      const q = spot(L[i + 1].to[0]).p,
        h = angOf(W.at(-1) ?? start0, P);
      if (Math.abs(n180(angOf(P, q) - h)) > 100) nextA = angOf(P, q);
    }
    const tailOf = target => (h, dF) => {
        const a = target === undefined ? 0 : n180(target + dF - h),
          L2 = Math.abs(a) >= 1 ? [[turnTo(S, a, sit), {}]] : [];
        return [...L2, [sit ?? (stop ? N : S), {}]];
      },
      haste = clip.chain.haste ?? 1,
      quick = d => haste * Math.min(1, Math.sqrt(d * 0.9 * 9.81 * 0.1 * 1.15) / S.gait.speed);
    // Blickrichtung am Ende: im Bogen darauf zu gehen; auf einen Stuhl von der Seite, dann bleibt nur eine Vierteldrehung
    let round = null;
    if (stop && face !== undefined) {
      const c = W.at(-1) ?? start0,
        h = angOf(c, P),
        a = n180(face - h),
        w = !sit && Math.abs(a) > 8 ? face : null,
        k = w === null ? 0 : Math.abs(n180(w - h));
      if (w !== null && k < 115)
        for (const more of [1, 0.75, 1.4]) {
          const d = (beast ? 1.2 : 0.75) * s * more * Math.max(0.45, Math.tan((k / 2) * D)) + 0.3 * s,
            u = ahead(w),
            q = [P[0] - u[0] * d, P[1] - u[1] * d],
            v = O.some(g => gapTo(g, q) < 0.05) ? null : detour(O, c, q, wide, rn);
          if (v && free(O, q, P, wide)) {
            round = [...W, ...v, q];
            break;
          }
        }
    }
    let todo = W,
      R,
      guard = 0,
      sofar = 0;
    for (;;) {
      const at0 = xz(here(S).p),
        all = [...todo, P].reduce((x, p, k, A) => x + far(p, k ? A[k - 1] : at0), 0),
        f = +Math.max(0.3, quick(all)).toFixed(3);
      if (round) {
        const r = leg(S, round, P, tailOf(face), face, f);
        round = null;
        if (r.split === undefined && r.err < 0.03 * s) {
          R = r;
          todo = [P];
          break;
        }
      }
      R =
        stop || nextA !== null
          ? leg(S, todo, P, tailOf(stop ? face : nextA), stop ? face : undefined, f)
          : leg(S, todo, P, null, undefined, haste);
      if (R.split === undefined) break;
      if (++guard > 12) fail(`${S.name} to ${label}: too many tight corners`);
      // zu eng fuer einen Bogen: dort anhalten und im Stand drehen
      let k = R.split,
        Q;
      for (;;) {
        const C = todo[k];
        Q = leg(
          S,
          todo.slice(0, k),
          C,
          tailOf(angOf(C, todo[k + 1] ?? P)),
          undefined,
          +Math.max(0.3, quick(far(at0, C))).toFixed(3),
        );
        if (Q.split === undefined) break;
        k = Q.split;
      }
      Q.S.forEach((c, j) => push(c, Q.L[j]));
      sofar += Q.total;
      todo = todo.slice(k + 1);
    }
    if (R.S) {
      const kind = S.clip.gait.kind,
        least = { walk: 0.28, sneak: 0.28, trot: 0.5 }[kind] ?? 0.55,
        // Aufgenommenes Rennen ist oft schnell. Mit 2 m/s läuft man immer noch
        low = S.recorded && kind === 'run' ? Math.min(least, (2 * Math.sqrt(s)) / S.move) : least;
      if (R.err > 0.03 * s || R.f < low)
        fail(
          `${S.name} to ${label}: ${r2(R.total)}m${todo.length ? ' with a bend' : ''} is too short to start and stop in \`${S.name}\` (${kind}); ${low > 0.3 ? 'use a walk clip, or a target further away' : 'choose a target further away'}`,
        );
      R.S.forEach((c, j) => push(c, R.L[j]));
      if (stop) {
        for (const [c, l] of R.X.slice(0, -1)) push(c, l);
        if (sit) SS = SS.map((q, j) => (j === i + 1 ? sit : q));
      }
    }
    const e = laid([...outS, stop ? (sit ?? N) : { ...S }], [...out, {}]),
      g = stop ? e.base : e.segs.findLast(q => q.join).base;
    if (goal.name || !stop)
      gaze.push({
        p: goal.p,
        y: goal.b ? Math.min(goal.b.y1, (beast ? 1 : 1.5) * s) : null,
        t0: begun,
        t1: stop ? e.sum - (sit ? 1.6 : 0.5) : e.sum,
      });
    info.push(
      (pace, clock) =>
        `${S.name} to ${label}: ${r2(R.total + sofar)}m${R.f !== 1 || pace > 1 ? ` at ${r2(R.G.gait.speed * pace)}m/s` : ''}${W.length > T.length - 1 ? `, around ${[...new Set(O.filter(g => pts.some((p, k) => hits(g, k ? pts[k - 1] : start0, p, wide - 0.02))).map(g => g.r.name))].join(' ')}` : ''}, ${stop ? `arrives at ${r2(clock(e.sum))}s` : 'passes'} at x ${r2(g.p[0])} z ${r2(g.p[2])}, facing ${Math.round(((e.base.a % 360) + 360) % 360) % 360}`,
    );
  }
  return { SS: outS, L: out, goals: (pace, clock) => info.map(f => f(pace, clock)).join('; '), gaze };
  function seated(S, seat) {
    return once(`${S.name} seat ${seat}`, () =>
      vary(S)(k => {
        k.gait.opt.seat ??= seat;
      }),
    );
  }
}
