// Weiche Ketten: Tentakel, Ruessel, Schlaeuche, Seile, Schweife. Vorgabe aus Biegen, Welle, Greifen und Umschlingen, danach traeges Nachschwingen.
import {
  add,
  sub,
  mul,
  dot,
  cross,
  norm,
  len,
  dist,
  clamp,
  lerp,
  mix,
  QI,
  qmul,
  qinv,
  qrot,
  qaxis,
  qbasis,
  qfromto,
  slerp,
  D,
} from './math.js';
import { roundCone } from './shapes.js';

const bez = (a, b, c, d, t) => {
  const u = 1 - t;
  return [0, 1, 2].map(
    i => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i],
  );
};
function evenly(f, n) {
  // Kurve in n gleich lange Stuecke teilen
  const K = Array.from({ length: 65 }, (_, i) => f(i / 64)),
    S = [0];
  for (let i = 1; i < 65; i++) S.push(S[i - 1] + dist(K[i], K[i - 1]));
  const L = S[64],
    P = [];
  let j = 1;
  for (let i = 0; i <= n; i++) {
    const s = (L * i) / n;
    while (j < 64 && S[j] < s) j++;
    P.push(mix(K[j - 1], K[j], clamp((s - S[j - 1]) / (S[j] - S[j - 1] || 1), 0, 1)));
  }
  return { P, L };
}
export function buildSoft(p, a, b, via, push, m, parent) {
  const n = p.seg ?? 12,
    f = via
      ? t => {
          const c = mul(sub(mul(via, 4), add(a, b)), 0.5);
          return mix(mix(a, c, t), mix(c, b, t), t);
        }
      : t => mix(a, b, t),
    { P, L } = evenly(f, n),
    l = L / n,
    [r0, r1] = p.r,
    rad = s => lerp(r0, r1, s),
    ids = [];
  const d0 = norm(sub(P[1], P[0])),
    h = Math.abs(d0[0]) < 0.8 ? [1, 0, 0] : [0, 0, -Math.sign(d0[0])],
    x = norm(sub(h, mul(d0, dot(h, d0))));
  let R = qbasis(x, d0, cross(x, d0)),
    prev = d0;
  for (let k = 0; k < n; k++) {
    const d = norm(sub(P[k + 1], P[k]));
    R = qmul(qfromto(prev, d), R);
    prev = d;
    const q = qinv(R),
      seg = { a: [0, 0, 0], b: qrot(q, sub(P[k + 1], P[k])), ra: rad(k / n), rb: rad((k + 1) / n) },
      c = Math.max(1, Math.ceil(l / (seg.rb || 0.01) / 0.8));
    push({
      name: `${p.name}.${k + 1}`,
      out: `${p.name}.${k + 1}`,
      parentName: k ? `${p.name}.${k}` : parent,
      rest: P[k],
      R,
      M: QI,
      joint: 'soft',
      soft: p.name,
      mat: p.mat,
      ln: p.ln,
      segs: [seg],
      sdf: v => roundCone(v, seg.a, seg.b, seg.ra, seg.rb),
      samples: Array.from({ length: c + 1 }, (_, i) => ({
        p: mix(seg.a, seg.b, i / c),
        r: lerp(seg.ra, seg.rb, i / c),
      })),
    });
    ids.push(`${p.name}.${k + 1}`);
  }
  push({
    name: p.name + '.tip',
    out: p.name + '.tip',
    parentName: ids.at(-1),
    rest: P[n],
    R,
    M: QI,
    joint: 'fixed',
    soft: p.name,
    shape: 'point',
  });
  const dirs = P.slice(1).map((q, k) => norm(sub(q, P[k]))),
    C = {
      name: p.name,
      ids,
      n,
      l,
      L,
      r: rad,
      dirs,
      soft: p.soft ?? 0.5,
      lim: Array.from({ length: n }, (_, k) =>
        Math.min(65, (2 * Math.asin(Math.min(1, l / (2.3 * rad(k / n))))) / D),
      ),
    };
  m.softs.push(C);
  return { C, P };
}
// Netz: Ringe entlang der Ruhekurve, gleitend zwischen zwei Knochen gewichtet; dazu Saugnaepfe auf der Innenseite
export function softMesh(C, P, by, suckers) {
  const M = { pos: [], nrm: [], idx: [], J: [], W: [] },
    S = { pos: [], nrm: [], idx: [], J: [], W: [] },
    n = C.n,
    sub2 = 3,
    seg = 16,
    at = s => {
      const x = clamp(s, 0, 1) * n,
        k = Math.min(n - 1, Math.floor(x)),
        t = x - k;
      return { k, t, p: mix(P[k], P[k + 1], t) };
    };
  const wt = s => {
    const x = clamp(s * n - 0.5, 0, n - 1),
      k = Math.min(n - 1, Math.floor(x)),
      t = x - k,
      e = t * t * (3 - 2 * t);
    return [
      [by[C.ids[k]].i, by[C.ids[Math.min(n - 1, k + 1)]].i, 0, 0],
      [1 - e, e, 0, 0],
    ];
  };
  const frame = s => {
    const { k, t } = at(s),
      R = by[C.ids[k]].R,
      R2 = by[C.ids[Math.min(n - 1, k + 1)]].R,
      u = t > 0.5 ? t - 0.5 : 0,
      X = norm(mix(qrot(R, [1, 0, 0]), qrot(R2, [1, 0, 0]), u)),
      Z = norm(mix(qrot(R, [0, 0, 1]), qrot(R2, [0, 0, 1]), u));
    return [X, Z];
  };
  const smooth = s => {
      const h = 0.5 / n,
        a = at(s - h).p,
        b = at(s).p,
        c = at(s + h).p;
      return mul(add(add(a, mul(b, 2)), c), 0.25);
    },
    rows = n * sub2,
    cap = 5,
    ring = (s, r, slope, off = 0) => {
      const [X, Z] = frame(s),
        Y = norm(cross(Z, X)),
        c = add(off ? P[n] : s <= 0 ? P[0] : s >= 1 ? P[n] : smooth(s), mul(Y, off)),
        w = wt(s);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * 2 * Math.PI,
          d = add(mul(X, Math.cos(a)), mul(Z, Math.sin(a)));
        M.pos.push(add(c, mul(d, r)));
        M.nrm.push(norm(add(d, mul(Y, slope))));
        M.J.push(w[0]);
        M.W.push(w[1]);
      }
    };
  for (let i = 0; i <= rows; i++) ring(i / rows, C.r(i / rows), (C.r(0) - C.r(1)) / C.L);
  for (let i = 1; i <= cap; i++) {
    const a = ((i / cap) * Math.PI) / 2;
    ring(1, C.r(1) * Math.max(0.001, Math.cos(a)), Math.tan(Math.min(a, 1.5)), C.r(1) * Math.sin(a));
  }
  for (let i = 0; i < rows + cap; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j,
        b = a + seg + 1;
      M.idx.push([a, b, a + 1], [a + 1, b, b + 1]);
    }
  if (suckers)
    for (let s = 0.12; s < 0.97; ) {
      const r = C.r(s),
        q = r * 0.34,
        [X, Z] = frame(s),
        c = smooth(s),
        w = wt(s);
      for (const e of [-1, 1]) {
        const o = norm(add(mul(Z, 1), mul(X, 0.42 * e))),
          Y = norm(cross(o, X)),
          X2 = norm(cross(Y, o)),
          b = S.pos.length,
          base = add(c, mul(o, r * 0.93)),
          prof = [
            [1, 0, 1, 0.2],
            [0.92, 0.5, 0.8, 0.7],
            [0.6, 0.62, -0.2, 1],
            [0.35, 0.22, -0.7, 0.7],
            [0, 0.16, 0, 1],
          ];
        prof.forEach(([R, H, nr, nh]) => {
          for (let i = 0; i <= 10; i++) {
            const a = (i / 10) * 2 * Math.PI,
              d = add(mul(X2, Math.cos(a)), mul(Y, Math.sin(a)));
            S.pos.push(add(base, add(mul(d, R * q), mul(o, H * q))));
            S.nrm.push(norm(add(mul(d, nr), mul(o, nh))));
            S.J.push(w[0]);
            S.W.push(w[1]);
          }
        });
        for (let k = 0; k < 4; k++)
          for (let i = 0; i < 10; i++) {
            const a = b + k * 11 + i,
              f = a + 11;
            S.idx.push([a, a + 1, f], [a + 1, f + 1, f]);
          }
      }
      s += Math.max(0.022, (r * 0.92) / C.L);
    }
  for (const X of [M, S]) {
    const f = X.idx[0];
    if (f) {
      const [a, b, c] = f.map(i => X.pos[i]),
        g = cross(sub(b, a), sub(c, a));
      if (dot(g, X.nrm[f[0]]) < 0) X.idx = X.idx.map(([a, b, c]) => [a, c, b]);
    }
  }
  return [M, suckers && S.pos.length ? S : null];
}

// ---- Vorgabe je Bild. c: Zustand { curl, side, tip, waves, ik, wrap }
export function poseSoft(C, O, Wp, c, note) {
  for (const k of ['curl', 'side', 'tip', 'coil']) c[k] = (c[k] ?? 0) * (c.ease ?? 1);
  const { n, l, L, dirs } = C,
    X0 = C.x0,
    bend = s => {
      let a =
          c.curl * s + 360 * (c.coil ?? 0) * s ** 1.8 + (c.tip * Math.max(0, s - 0.45) ** 1.5) / 0.55 ** 1.5,
        b = c.side * s;
      for (const w of c.waves) {
        const v = w.amp * Math.min(1, s * 1.7) * Math.sin(2 * Math.PI * (w.phase - w.waves * s));
        if (w.side) b += v;
        else a += v;
        if (w.both)
          b +=
            w.amp *
            0.7 *
            Math.min(1, s * 1.7) *
            Math.sin(2 * Math.PI * (w.phase * w.k2 - w.waves * 0.8 * s + 0.3));
      }
      return [a, b];
    };
  const bent = scale => {
    let q = Wp,
      pa = 0,
      pb = 0;
    return dirs.map((d, k) => {
      const [a, b] = bend((k + 0.5) / n),
        R = X0[k],
        x = [a - pa, b - pb].map(v => v * scale);
      pa = a;
      pb = b;
      const m = Math.hypot(...x),
        lim = C.lim[k];
      if (m > lim) {
        if (note && scale === 1)
          note('LIMIT', C.name + '.' + (k + 1), m - lim, { v: m, lim: [-lim, lim], u: '°' });
        x[0] *= lim / m;
        x[1] *= lim / m;
      }
      q = qmul(q, qmul(qaxis(qrot(R, [1, 0, 0]), x[0]), qaxis(qrot(R, [0, 0, 1]), -x[1])));
      return qrot(q, d);
    });
  };
  let D1 = bent(1),
    hold = 0;
  const aimed = (P, w) => {
    const T = P.slice(1).map((p, k) => norm(sub(p, P[k])));
    D1 = D1.map((d, k) => {
      const v = mix(d, T[k], w);
      return len(v) < 1e-3 ? T[k] : norm(v);
    });
    hold = Math.max(hold, w);
  };
  const base = qrot(Wp, dirs[0]),
    unroll = (T, w) => {
      const turn = D => {
          let q = QI,
            d0 = base;
          return D.map(d => {
            const r = qmul(qfromto(d0, d), q),
              l = qmul(qinv(q), r);
            q = r;
            d0 = d;
            return l;
          });
        },
        A = turn(D1),
        B = turn(T);
      let q = QI;
      D1 = A.map((a, k) => {
        q = qmul(q, slerp(a, B[k], w));
        return qrot(q, base);
      });
      hold = Math.max(hold, w);
    }; // Gelenk fuer Gelenk ueberblenden: ein eingerollter Arm rollt sich auf, statt durch sich hindurch umzuklappen
  if (c.ik && c.ik.w > 0) {
    // glatter Bogen fester Laenge zum Ziel; der kleine Rest der Welle bleibt sichtbar
    const T = c.ik.target,
      P = (C.mem.ik = arcTo(O, base, T, c.ik.aim, L, n, C.r, C.mem.ik)),
      wob = bent(0.0).length ? c.waves.length : 0;
    let Q = P;
    if (wob) {
      const A = bent(c.ik.wob ? 1 : 0.35),
        B = bent(0),
        o = [O];
      for (let k = 0; k < n; k++)
        o.push(
          add(
            o[k],
            mul(
              norm(add(sub(P[k + 1], P[k]), mul(sub(A[k], B[k]), l * Math.sin((Math.PI * (k + 0.5)) / n)))),
              l,
            ),
          ),
        );
      Q = fabrik(o, O, P[n], l);
    }
    if (note && c.ik.w === 1) {
      const miss = dist(Q[n], T);
      if (miss > 0.003 + 0.002 * L) note('REACH', C.name, miss, { d: sub(T, Q[n]) });
    }
    if (c.ik.wob)
      unroll(
        Q.slice(1).map((p, k) => norm(sub(p, Q[k]))),
        c.ik.w,
      );
    else aimed(Q, c.ik.w);
  }
  if (c.wrap?.hook && c.wrap.w > 0 && c.wrap.w < 1) {
    const P = wrapTo(C, O, base, c.wrap, note);
    unroll(
      P.slice(1).map((p, k) => norm(sub(p, P[k]))),
      c.wrap.w,
    );
  } else if (c.wrap && c.wrap.w > 0) {
    const h = hold;
    aimed(wrapTo(C, O, base, c.wrap, note), c.wrap.w);
    if (c.wrap.hook) hold = Math.max(h, 0.97 * c.wrap.w);
  }
  const P = [O];
  D1.forEach((d, k) => P.push(add(P[k], mul(d, l))));
  if (C.floor) lay(P, C);
  return { P, hold };
}
// Lebendiger Greifarm: schlaengelt durchgehend, tastet das Teil mit der Spitze zweimal ab, bevor er zupackt; beim Heben laeuft ein Buckel von der Spitze zum Fuss und zieht die Last hoch. q = Anteil des Griffs
export function lively(C, st, g, q, t, O, center, axis, r, h) {
  const s = (a, b) => {
      const x = clamp((q - a) / (b - a), 0, 1);
      return x * x * (3 - 2 * x);
    },
    on = s(0, 0.1) * (g.keep ? 1 : 1 - s(0.93, 1)),
    beat = 1 / Math.max(1.6, g.D * 0.3),
    strain = s(0.46, 0.52) * (g.keep ? 1 - 0.5 * s(0.7, 0.85) : 1 - s(0.7, 0.8));
  st.waves.push(
    { amp: 34 * g.amp * on, waves: 1.15, phase: t * beat },
    { amp: 40 * g.amp * on, waves: 0.9, phase: t * beat * 0.77 + 0.3, side: true },
  );
  st.ease = 1 - s(0.01, 0.15) + (g.keep ? 0 : s(0.9, 1)); // eingerollter Arm streckt sich erst zum Teil hin aus
  const ik = s(0.1, 0.2) * (1 - s(0.45, 0.47));
  if (ik > 0) {
    const a = axis[1] < 0 ? mul(axis, -1) : axis,
      v = sub(O, center),
      e = norm(sub(v, mul(a, dot(v, a)))),
      f = cross(a, e),
      tap = s(0.175, 0.21) * (1 - 0.8 * s(0.215, 0.24)) + 0.8 * s(0.25, 0.285),
      slide = s(0.17, 0.29); // von oben: die Spitze tupft auf das Teil, streicht darueber und rutscht dann hinten hinunter
    st.ik = {
      w: 0.999 * ik,
      target: add(
        center,
        add(
          mul(a, h + C.r(1) + (1 - tap) * 0.9 * r),
          add(mul(e, r * lerp(0.5, -0.6, slide)), mul(f, 0.55 * r * Math.sin(2 * Math.PI * 1.1 * slide))),
        ),
      ),
      aim: norm(add(mul(e, -0.45), mul(a, -1))),
      wob: 1,
    };
  }
  const near = lerp(g.amp, Math.min(g.amp, 1), s(0.12, 0.26) * (1 - s(0.86, 0.94)));
  /* am Teil nicht mehr als Schlaengeln 1, sonst drueckt der Bogen ins Teil */ return {
    amp: 0.075 * near * on * (1 - 0.45 * strain),
    phase: t * beat,
    heave: 0.13 * g.amp * s(0.45, 0.5) * (1 - s(0.6, 0.74)),
    at: lerp(0.85, 0.25, s(0.46, 0.6)),
  };
}
// Der freie Bogen vor dem Griff schlaengelt weiter; Enden und Laenge bleiben fest
function writhe(P, m, O, l, v) {
  if (m < 4 || !v) return P;
  const c = l * m,
    h = sub(P[m], O),
    side = Math.hypot(h[0], h[2]) > 0.05 * c ? norm([h[2], 0, -h[0]]) : [1, 0, 0],
    Q = P.slice(0, m + 1).map((p, i) => {
      if (!i || i === m) return p;
      const x = i / m,
        e = Math.sin(Math.PI * x) * clamp((x - 0.1) / 0.4, 0, 1),
        t = norm(sub(P[i + 1], P[i - 1])),
        n = norm(cross(t, side)),
        up = n[1] < 0 ? -1 : 1;
      return add(
        p,
        add(
          mul(
            n,
            c *
              (v.amp * e * (0.75 * Math.sin(2 * Math.PI * (v.phase - 1.3 * x)) + 0.45 * up) +
                up * v.heave * e * Math.exp(-(((x - v.at) / 0.28) ** 2))),
          ),
          mul(side, c * 1.1 * v.amp * e * Math.sin(2 * Math.PI * (v.phase * 0.77 - 1.1 * x + 0.25))),
        ),
      );
    });
  return [...fabrik(Q, O, P[m], l), ...P.slice(m + 1)];
}
function arcTo(O, d0, T, aim, L, n, rad, old) {
  // old: Lage im vorigen Bild, damit der Bogen nicht umschlaegt
  const c = sub(T, O),
    full = len(c),
    u = norm(c);
  if (full > L * 0.999) return Array.from({ length: n + 1 }, (_, i) => add(O, mul(u, (L * i) / n)));
  const d1 = aim ? norm(aim) : norm(sub(mul(u, 2 * dot(u, d0)), d0)),
    curve = h => t => bez(O, add(O, mul(d0, h)), sub(T, mul(d1, h)), T, t),
    length = h => {
      let s = 0,
        p = O;
      for (let i = 1; i <= 20; i++) {
        const q = curve(h)(i / 20);
        s += dist(p, q);
        p = q;
      }
      return s;
    };
  if (old?.length === n + 1) {
    const v = sub(O, old[0]);
    return relax(
      fabrik(
        old.map(p => add(p, v)),
        O,
        T,
        L / n,
      ),
      O,
      T,
      L / n,
      d0,
      aim && d1,
      rad,
      40,
    );
  }
  let lo = 0.02 * L,
    hi = 1.6 * L;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (length(m) < L) lo = m;
    else hi = m;
  }
  return relax(evenly(curve(lo), n).P, O, T, L / n, d0, aim && d1, rad);
}
// Biegung gleichmaessig verteilen wie bei einem elastischen Stab: Laenge und Enden fest, am Fuss in Wuchsrichtung
function relax(P, O, T, l, d0, dEnd, rad, rounds = 90) {
  const n = P.length - 1;
  for (let it = 0; it < rounds; it++) {
    const at = i =>
        i < 0
          ? add(O, mul(d0, l * i))
          : i > n
            ? dEnd
              ? add(T, mul(dEnd, l * (i - n)))
              : add(P[n], mul(sub(P[n], P[n - 1]), i - n))
            : P[i],
      Q = P.map((p, i) =>
        i === 0 || i === n
          ? p
          : [0, 1, 2].map(
              k =>
                p[k] -
                (0.85 / 16) * (at(i - 2)[k] - 4 * at(i - 1)[k] + 6 * p[k] - 4 * at(i + 1)[k] + at(i + 2)[k]),
            ),
      );
    // sich selbst ausweichen: Glieder schieben sich aneinander vorbei statt hindurch
    if (rad && (it > 8 || rounds < 90))
      for (let i = 1; i < n; i++)
        for (let j = i + 4; j <= n; j++) {
          const v = sub(Q[j], Q[i]),
            d = len(v),
            m = (rad(i / n) + rad(j / n)) * 1.08;
          if (d < m) {
            const side = cross(sub(Q[i + 1], Q[i - 1]), sub(Q[Math.min(n, j + 1)], Q[j - 1])),
              s = len(side),
              u = norm(
                add(
                  mul(v, 1 / (d || 1)),
                  s > 1e-9 ? mul(side, ((dot(side, v) < 0 ? -1 : 1) * 0.8) / s) : [0.3, 0, 0],
                ),
              ),
              k = (m - d) * 0.3;
            Q[i] = sub(Q[i], mul(u, k));
            if (j < n) Q[j] = add(Q[j], mul(u, k));
          }
        }
    if (rad)
      for (let i = 1; i < n; i++) if (O[1] > 0 && Q[i][1] < rad(i / n) + 0.01) Q[i][1] = rad(i / n) + 0.01; // nicht unter den Boden
    Q[0] = O;
    Q[n] = T;
    for (let c = 0; c < 4; c++)
      for (let i = 0; i < n; i++) {
        const d = sub(Q[i + 1], Q[i]),
          e = (len(d) - l) / (len(d) || 1),
          a = i === 0 ? 0 : i === n - 1 ? 1 : 0.5;
        Q[i] = add(Q[i], mul(d, e * a));
        Q[i + 1] = add(Q[i + 1], mul(d, -e * (1 - a)));
      }
    P = Q;
  }
  return fabrik(P, O, T, l);
}
function fabrik(P, O, T, l) {
  P = P.map(p => [...p]);
  const n = P.length - 1;
  for (let it = 0; it < 12; it++) {
    P[n] = T;
    for (let i = n - 1; i >= 0; i--) P[i] = add(P[i + 1], mul(norm(sub(P[i], P[i + 1])), l));
    P[0] = O;
    for (let i = 1; i <= n; i++) P[i] = add(P[i - 1], mul(norm(sub(P[i], P[i - 1])), l));
    if (dist(P[n], T) < 1e-5) break;
  }
  return P;
}
// Schlaegt der freie Bogen von einem Bild zum naechsten um, gleitet er stattdessen hinueber
function calm(old, P, O, T, l, step, d0, d1, rad) {
  if (!old || old.length !== P.length) return P;
  const v = sub(O, old[0]),
    d = P.map((p, i) => sub(p, add(old[i], v))),
    m = Math.max(...d.map(len));
  return m < step * 2
    ? P
    : fabrik(
        P.map((p, i) => add(sub(p, d[i]), mul(d[i], Math.max(0.08, (step * 2) / m)))),
        O,
        T,
        l,
      );
}
function wrapTo(C, O, d0, w, note) {
  // Schraubenlinie um einen Gegenstand, davor ein freier Bogen
  const { n, l, L } = C,
    a = norm(w.axis),
    o = sub(O, w.center),
    rad = sub(o, mul(a, dot(o, a))),
    far = len(rad),
    e = norm(far > 1e-4 ? rad : [1, 0, 0]),
    f = cross(a, e),
    dirn = !w.hook
      ? w.turns < 0
        ? -1
        : 1
      : (w.dirn ??
        (C.mem['side' + w.hook] ??=
          dot(f, d0) < 0 ? -1 : 1)) /* aussen herum: auf der Seite, zu der der Arm waechst */,
    open = Math.abs(w.turns),
    fit = Math.max(
      0,
      (L -
        Math.max(Math.sqrt(Math.max(0, len(o) ** 2 - (w.r + C.r(0.8)) ** 2)) * (w.hook ? 1.15 : 1.25), l)) /
        Math.hypot(2 * Math.PI * (w.r + C.r(0.8)), 2.3 * C.r(0.8)),
    );
  const full = w.hook ? (C.mem['hook' + w.hook] ??= w.max ?? clamp(fit, 0.5, 1.3)) : 0,
    share = full ? clamp(open, 0, 1) : 1,
    turns = full || open;
  if (full) w = { ...w, turns: full * dirn };
  if (full ? (w.max && full > fit * 1.2) || fit < 0.4 : turns > fit) {
    if (note && w.w === 1) note('WRAP', C.name, turns - fit, { fit });
    if (!full) w = { ...w, turns: fit * dirn };
  }
  const real = full || Math.min(turns, fit);
  let Lw = 0,
    R = w.r;
  for (let i = 0; i < 6; i++) {
    R = w.r + C.r(1 - Lw / L / 2);
    Lw = real * Math.hypot(2 * Math.PI * R, 2.3 * C.r(1 - Lw / L / 2));
  }
  const cut = clamp(L - Lw, l, L),
    sg = w.hook ? (C.mem['sg' + w.hook] ??= dot(o, a) > 0 ? -1 : 1) : 1 /* vom ankommenden Arm weg */,
    pitch = sg * 2.3 * C.r(1 - Lw / L / 2),
    beta = Math.acos(clamp(R / Math.max(far, R), 0, 1)),
    h0 = clamp(dot(o, a), -w.h, w.h) * 0.3 - (pitch * real) / 2;
  let hel = s => {
    const th = beta + (s / Math.hypot(2 * Math.PI * R, pitch)) * 2 * Math.PI,
      rr = w.r + C.r(clamp((cut + s) / L, 0, 1));
    return add(
      add(w.center, mul(a, h0 + (pitch * (th - beta)) / (2 * Math.PI))),
      add(mul(e, rr * Math.cos(th)), mul(f, dirn * rr * Math.sin(th))),
    );
  };
  if (full) {
    // Greifen: der freie Bogen bleibt gleich lang, das aeussere Stueck steht erst als offener Haken neben dem Teil und schliesst sich dann von innen nach aussen
    let off = add(
        mul(add(mul(e, Math.cos(beta)), mul(f, dirn * Math.sin(beta))), 2.4 * R * (1 - w.w)),
        mul(a[1] < 0 ? mul(a, -1) : a, 1.2 * R * (1 - w.w)),
      ),
      ho = hel;
    for (let i = 0; i < 12 && dist(O, add(ho(0), off)) > 0.88 * cut; i++) off = mul(off, 0.8);
    /* sonst wird der freie Bogen straff und knickt */ let q = ho(Lw * share),
      d = sub(ho(Lw * share + l * 0.05), q),
      v = norm(d);
    const up = dot(v, a),
      tail = [],
      ds = l * 0.25,
      rho = R * (1 + 2.4 * (1 - share) ** 0.7);
    for (let s = Lw * share; s <= Lw + 3 * l; s += ds) {
      q = add(q, mul(v, ds));
      const flat = sub(v, mul(a, dot(v, a)));
      v = norm(
        add(mul(qrot(qaxis(a, (dirn * (ds / rho)) / D), norm(flat)), Math.sqrt(1 - up * up)), mul(a, up)),
      );
      tail.push(q);
    }
    hel = s =>
      add(off, s <= Lw * share ? ho(s) : tail[clamp(Math.floor((s - Lw * share) / ds), 0, tail.length - 1)]);
  }
  const start = hel(0),
    tan = norm(sub(hel(l * 0.1), start));
  if (note && w.w === 1 && dist(O, start) > cut)
    note('REACH', C.name, dist(O, start) - cut, { d: sub(start, O) });
  const nf = Math.max(1, Math.round(cut / l)),
    A =
      dist(O, start) >= cut * 0.999
        ? Array.from({ length: nf + 1 }, (_, i) => add(O, mul(norm(sub(start, O)), (cut * i) / nf)))
        : (C.mem.wrap = calm(
            w.hook && C.mem.wrap,
            arcTo(O, d0, start, tan, cut, n, s => C.r((s * cut) / L)),
            O,
            start,
            cut / n,
            0.012 * L,
            d0,
            tan,
            s => C.r((s * cut) / L),
          )),
    pts = [...A];
  for (let s = l * 0.25; s <= Lw + 3 * l; s += l * 0.25) pts.push(hel(s));
  // gleichmaessig auf Gliedlaenge abtasten: naechster Punkt der Linie im Abstand l
  const P = [O];
  let j = 0;
  for (let k = 0; k < n; k++) {
    let q = null;
    for (; j < pts.length - 1; j++) {
      const x = pts[j + 1];
      if (dist(P[k], x) >= l) {
        let lo = 0,
          hi = 1;
        for (let i = 0; i < 14; i++) {
          const m = (lo + hi) / 2;
          if (dist(P[k], mix(pts[j], x, m)) < l) lo = m;
          else hi = m;
        }
        q = mix(pts[j], x, hi);
        break;
      }
    }
    q ??= add(P[k], mul(tan, l));
    P.push(add(P[k], mul(norm(sub(q, P[k])), l)));
  }
  return writhe(P, Math.min(nf, n - 1), O, l, w.live);
}
// Glieder legen sich auf den Boden, statt einzusinken
function lay(P, C, k0 = 1) {
  for (let k = k0; k < P.length; k++) {
    const r = C.r(k / C.n) * 1.02,
      v = sub(P[k], P[k - 1]),
      l = C.l,
      y = P[k][1];
    if (y < r && P[k - 1][1] >= r - 1e-6) {
      const dy = clamp(r - P[k - 1][1], -l, l),
        h = Math.hypot(v[0], v[2]),
        w = Math.sqrt(Math.max(0, l * l - dy * dy)),
        q = h > 1e-6 ? [v[0] / h, 0, v[2] / h] : [0, 0, 1],
        D0 = sub([P[k - 1][0] + q[0] * w, P[k - 1][1] + dy, P[k - 1][2] + q[2] * w], P[k]);
      for (let j = k; j < P.length; j++) P[j] = add(P[j], D0);
    }
  }
}
// Punkte -> Lage der Knochen, ohne Verdrehung
export function orient(P, Wp, dirs) {
  let q = Wp;
  return dirs.map((d, k) => (q = qmul(qfromto(qrot(q, d), norm(sub(P[k + 1], P[k]))), q)));
}

// Nachschwingen: jedes Glied haengt an einer gedaempften Feder, aussen weicher. Laengen bleiben fest, Knicke begrenzt.
export function sway(G, hold, dt, loop, soft, lim, C, w0, z0) {
  // w0, z0: feste Kreisfrequenz und Daempfung statt des Verlaufs entlang der Kette
  const T = G.length,
    n = G[0].length - 1,
    l = Array.from({ length: n }, (_, k) => dist(G[0][k], G[0][k + 1])),
    sum = l.reduce((a, b) => a + b, 0),
    S = [0];
  l.forEach((v, i) => S.push(S[i] + v));
  const sub4 = Math.max(2, Math.ceil(dt / 0.007)),
    h = dt / sub4,
    om = S.map(s => w0 ?? (2 * Math.PI * lerp(7, 1.7, (s / sum) ** 0.6)) / (0.45 + 1.1 * soft)),
    z = z0 ?? 0.5;
  let x = G[0].map(p => [...p]),
    v = x.map(() => [0, 0, 0]);
  const out = [x.map(p => [...p])],
    cyc = loop ? (z0 ? 14 : 4) : 1,
    m = loop ? T - 1 : T;
  for (let c = 0; c < cyc; c++)
    for (let f = 1; f < (loop ? T : m); f++) {
      for (let s = 1; s <= sub4; s++) {
        const a = G[f - 1],
          b = G[f],
          y = x.map((p, i) => {
            const g = mix(a[i], b[i], s / sub4);
            if (!i) return g;
            const vg = mul(sub(b[i], a[i]), 0.5 / dt),
              acc = sub(mul(sub(g, p), om[i] * om[i]), mul(sub(v[i], vg), 2 * z * om[i]));
            v[i] = add(v[i], mul(acc, h));
            return add(p, mul(v[i], h));
          });
        for (let i = 1; i <= n; i++) {
          let d = norm(sub(y[i], y[i - 1]));
          if (i > 1) {
            const e = norm(sub(y[i - 1], y[i - 2])),
              w = Math.acos(clamp(dot(d, e), -1, 1)) / D;
            if (w > lim) d = qrot(qaxis(norm(cross(e, d)), lim), e);
          }
          const p = add(y[i - 1], mul(d, l[i - 1]));
          v[i] = mul(sub(p, x[i]), 1 / h);
          y[i] = p;
        }
        if (C?.floor) {
          const o = y.map(p => p);
          lay(y, C);
          y.forEach((p, i) => {
            if (p !== o[i]) v[i] = [v[i][0] * 0.8, Math.max(0, v[i][1]), v[i][2] * 0.8];
          });
        }
        x = y;
        v[0] = [0, 0, 0];
      }
      const w = hold?.[f] ?? 0;
      if (w > 0) {
        const y = x.map((p, i) => mix(p, G[f][i], w * Math.min(1, 0.25 + S[i] / sum)));
        if (w > 0.999)
          y.forEach((p, i) => {
            y[i] = mix(p, G[f][i], 1);
          });
        for (let i = 1; i <= n; i++)
          if (w <= 0.999) y[i] = add(y[i - 1], mul(norm(sub(y[i], y[i - 1])), l[i - 1]));
        x = y;
      }
      if (c === cyc - 1) out[f] = x.map(p => [...p]);
      if (loop && c === cyc - 2 && f === T - 1) out[0] = x.map(p => [...p]);
    }
  return out;
}
