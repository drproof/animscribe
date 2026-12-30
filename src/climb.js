// Über ein Hindernis: `over TEIL` in einem Clip mit einer fertigen Bewegung (klettern, drüberspringen, drübersteigen).
// readClimb sucht, wo und wie hoch sich die Hände in der Aufnahme aufstützen. planClimb passt den Anlauf und die Höhe an das echte
// Hindernis an und setzt die Hände darauf. makeClear hebt danach Beine und Körper so weit, wie sie noch darin stecken.
import {
  add,
  sub,
  mul,
  dot,
  len,
  dist,
  cross,
  clamp,
  lerp,
  qinv,
  qang,
  qrot,
  qmul,
  qnorm,
  slerp,
  D,
} from './math.js';
import { figAngles, nearLimits } from './joints.js';
import { calm } from './lift.js';

const sm = (a, b, x) => {
  const u = clamp((x - a) / (b - a || 1e-9), 0, 1);
  return u * u * (3 - 2 * u);
};

// Längstes Stück je Hand, in dem sie oben still bleibt, während sich der Körper an ihr vorbei bewegt
export function readClimb(M, S) {
  const s = M.scale,
    n = S.frames.length,
    hip = S.frames.map(f => f.p[M.by.hips.i]),
    a = hip[0],
    e = hip[n - 1],
    way = [e[0] - a[0], 0, e[2] - a[2]],
    far = len(way);
  if (far < 0.35 * s) return null;
  const dir = mul(way, 1 / far),
    holds = {};
  for (const c of 'lr') {
    const P = S.frames.map(f => f.p[M.by['hand.' + c].i]);
    let best = null;
    for (let i = 0; i < n; i++) {
      if (P[i][1] < 0.35 * s) continue;
      let j = i,
        lo = [...P[i]],
        hi = [...P[i]];
      const wide = () => len(sub(hi, lo));
      while (j + 1 < n) {
        const p = P[j + 1],
          l = lo.map((v, k) => Math.min(v, p[k])),
          h = hi.map((v, k) => Math.max(v, p[k]));
        if (len(sub(h, l)) > 0.2 * s || p[1] < 0.35 * s) break;
        lo = l;
        hi = h;
        j++;
      }
      const T = S.times[j] - S.times[i],
        d = sub(hip[j], hip[i]),
        // Der Körper muss dabei hoch oder weiter kommen, sonst steht die Figur nur da
        moved = Math.max(0, d[1]) + 0.5 * Math.max(0, dot(d, dir)),
        score = moved * Math.min(1, T / 0.3) - 0.3 * wide();
      if (T > 0.12 && moved > 0.06 * s && (!best || score > best.score))
        best = { t0: S.times[i], t1: S.times[j], score, p: mul(add(lo, hi), 0.5) };
    }
    if (best) holds[c] = best;
  }
  // Die höchste Stelle der Hüfte ist oben auf dem Hindernis
  let peak = 0;
  for (let k = 0; k < n; k++) if (hip[k][1] > hip[peak][1]) peak = k;
  const L = Object.values(holds).filter(h => h.t0 < S.times[peak] + 0.2);
  if (!L.length) return null;
  for (const c of Object.keys(holds)) if (!L.includes(holds[c])) delete holds[c];
  // Greift nur eine Hand wirklich, zählt die andere nicht mit
  const top = Math.max(...L.map(h => h.score));
  for (const c of Object.keys(holds)) if (holds[c].score < 0.3 * top) delete holds[c];
  return { dir, hip, holds, peak: S.times[peak] };
}

// Wie sehr steckt der Körper der Aufnahme in einem Hindernis dieser Höhe, wenn dessen vordere Kante bei z liegt?
function trouble(M, S, dir, thick) {
  const parts = M.nodes.filter(
      n => n.fig && n.samples?.length && /^(hips|spine|leg|knee|foot|toe)/.test(n.name),
    ),
    every = Math.max(1, Math.round(S.frames.length / 60)),
    F = S.frames
      .filter((_, k) => k % every === 0)
      .map(f =>
        parts.map(n => {
          const W = qmul(f.W[n.i], n.R);
          return n.samples
            .filter((_, i) => i % 2 === 0)
            .map(q => {
              const p = add(f.p[n.i], qrot(W, q.p));
              return [dot(p, dir), p[1] - q.r, q.r];
            });
        }),
      );
  return (z, top) => {
    let sum = 0;
    for (const L of F)
      for (const pts of L) {
        let deep = 0;
        for (const [a, y, r] of pts)
          if (y < top) deep = Math.max(deep, Math.min(a + r - z, z + thick - a + r, top - y));
        sum += deep;
      }
    return sum / F.length / M.scale;
  };
}

export function planClimb(M, clip, raw, rest) {
  const c = clip.climb,
    s = M.scale,
    n = M.by[c.part];
  if (!n || n.fig) throw new Error(`over: part "${c.part}" does not exist`);
  const tree = M.nodes.filter(m => {
      for (let k = m; k; k = M.nodes[k.parent]) if (k === n) return true;
      return false;
    }),
    pts = tree.flatMap(m => (m.samples ?? []).map(q => ({ p: add(rest.p[m.i], qrot(m.R, q.p)), r: q.r })));
  if (!pts.length) throw new Error(`over: ${c.part} has no shape`);
  const box = [0, 1, 2].map(k => [
      Math.min(...pts.map(q => q.p[k] - q.r)),
      Math.max(...pts.map(q => q.p[k] + q.r)),
    ]),
    see = readClimb(M, raw);
  if (!see)
    throw new Error(
      `over: in motion ${clip.motion.name} no hand rests on anything while the body gets over it; take a climb or vault`,
    );
  // Die Seite, auf die der Weg der Aufnahme zeigt
  const k = Math.abs(see.dir[2]) >= Math.abs(see.dir[0]) ? 2 : 0,
    sign = Math.sign(see.dir[k]),
    face = [0, 0, 0];
  face[k] = sign;
  const [near, far] = sign > 0 ? box[k] : [-box[k][1], -box[k][0]],
    side = box[2 - k],
    top = box[1][1],
    L = Object.values(see.holds),
    along = p => dot(p, face),
    // Das Handgelenk liegt über der Kante, die Finger reichen darüber
    wrist = 0.05 * s,
    reach = L.reduce((a, h) => a + along(h.p), 0) / L.length;
  const peak = Math.max(...see.hip.map(p => p[1]));
  // Höhe der Hände, während sie an der Kante sind und der Körper oben ist
  const tall = [];
  raw.frames.forEach((f, i) => {
    if (see.hip[i][1] < lerp(see.hip[0][1], peak, 0.4)) return;
    for (const h of 'lr') {
      const q = f.p[M.by['hand.' + h].i];
      if (Math.abs(along(q) - reach) < 0.2 * s && q[1] > 0.35 * s) tall.push(q[1]);
    }
  });
  tall.sort((x, y) => x - y);
  const high =
      (tall.length > 5 ? tall[Math.floor(0.4 * tall.length)] : Math.min(...L.map(h => h.p[1]))) - wrist,
    a = along(see.hip[0]);
  // Wo stand das Hindernis der Aufnahme? Dort, wo der Körper am wenigsten darin steckt, in Reichweite der Hände
  const bad = trouble(M, raw, face, far - near);
  let edge = null;
  for (let o = -0.14; o <= 0.2401; o += 0.02) {
    const z = reach + o * s,
      y = bad(z, high) + 0.7 * Math.abs(o - 0.04);
    if (!edge || y < edge.y) edge = { z, y, o };
  }
  const t0 = Math.min(...L.map(h => h.t0)),
    move = near - edge.z,
    ratio = (near - a) / (edge.z - a),
    rise = top - high,
    stand = see.hip[0][1];
  Object.assign(c, {
    tree,
    see,
    face,
    near,
    far,
    side,
    top,
    k,
    move,
    rise,
    ratio,
    at: near - a,
    wants: { far: edge.z - a, high },
    misfit:
      ratio < 0.6 || ratio > 1.6
        ? 'far'
        : rise > 0.4 * s || rise < -1.25 * s || top < 0.35 * s
          ? 'high'
          : null,
  });
  // Steht das Hindernis zu nah für den Anlauf der Aufnahme, beginnt die Bewegung später: kurz davor statt weit weg
  if (ratio < 0.8 && !clip.pace && !clip.motion.cut && clip.motion.cycles === 1) {
    const want = near - a,
      f0 = raw.frames[0].p,
      n = raw.times.length;
    // Am besten beginnt sie, wo ein Fuß gerade aufgesetzt hat: Der bleibt stehen, der andere schwingt vor
    let best = null;
    for (const h of 'lr') {
      const foot = M.by['foot.' + h],
        P = raw.frames.map(f => f.p[foot.i]),
        still = P.map((p, i) => {
          const q = P[Math.min(n - 1, i + 1)],
            dt = raw.times[Math.min(n - 1, i + 1)] - raw.times[i] || 1;
          return p[1] < foot.rest[1] + 0.05 * s && Math.hypot(q[0] - p[0], q[2] - p[2]) / dt < 0.4 * s;
        });
      for (let i = 1; i < n && raw.times[i] < t0 - 0.3; i++) {
        let j = i;
        while (j < n - 1 && still[j]) j++;
        const hold = raw.times[j] - raw.times[i],
          r = want / Math.max(0.05, edge.z - a - along(sub(P[i], f0[foot.i]))),
          lead = along(sub(P[i], see.hip[i])) / s,
          cost = Math.abs(Math.log(r)) * 2 + Math.max(0, 0.18 - hold) * 6 + Math.max(0, -0.02 - lead) * 4;
        if (r > 0.62 && r < 1.5 && (!best || cost < best.cost))
          best = { cost, i, off: sub(f0[foot.i], P[i]) };
      }
    }
    if (best && raw.times[best.i] > 0.1) {
      const m = clip.motion,
        cut = raw.times[best.i],
        tempo = m.dur / raw.dur;
      m.cut = cut * tempo;
      m.shift = [best.off[0], 0, best.off[2]];
      m.dur -= m.cut;
      if (!clip.given) clip.dur -= cut;
      return true;
    }
  }
  if (c.misfit) return;
  // Verschiebung der Hüfte über die Zeit des Clips
  const f = raw.times,
    m = f.length,
    fast = raw.dur / clip.dur,
    done = see.hip.map(p => clamp((along(p) - a) / (edge.z - a || 1), 0, 1)),
    up = see.hip.map(p => clamp((p[1] - stand) / (peak - stand || 1), 0, 1)),
    p = see.hip.findIndex(q => q[1] === peak);
  for (let i = 1; i < m; i++)
    done[i] = Math.max(done[i], done[i - 1], f[i] >= t0 ? sm(t0 - 0.1, t0 + 0.25, f[i]) : 0);
  for (let i = 1; i <= p; i++) up[i] = Math.max(up[i], up[i - 1]);
  for (let i = m - 2; i >= p; i--) up[i] = Math.max(up[i], up[i + 1]);
  const pick = A => t => {
    const u = clamp((t * fast * (m - 1)) / raw.dur, 0, m - 1),
      i = Math.min(m - 2, Math.floor(u));
    return lerp(A[i], A[i + 1], u - i);
  };
  c.done = pick(done);
  c.up = pick(up);
  c.shift = t => add(mul(face, move * c.done(t)), [0, rise * c.up(t), 0]);
  // Läuft bei jedem Bild, bevor die Glieder gesetzt werden
  c.apply = (t, setCh) => {
    const d = c.shift(t);
    for (const [q, ch] of [...'xyz'].entries()) if (d[q]) setCh(M.by.hips, ch, [d[q]], true, c.ln);
    c.extra?.(t, setCh);
  };
  // Je Hand bis zu dreimal aufstützen. Wann und wo genau, misst makeClear am bewegten Körper.
  c.wrist = wrist;
  c.sign = sign;
  c.hands = { l: [], r: [] };
  for (const h of 'lr')
    for (let i = 0; i < 3; i++)
      clip.tracks.push({
        type: 'ik',
        end: { ref: 'hand.' + h, anchor: null, off: [0, 0, 0] },
        k: [
          [0, { off: [0, top, 0] }],
          [clip.dur, { off: [0, top, 0] }],
        ],
        ease: 'smooth',
        fade: 0.2,
        ln: c.ln,
        top: h,
      });
  for (const m of tree)
    for (const q of M.nodes) if (/^hand|\d\.[lr]$/.test(q.name) && q.fig) M.ok.push([q.name, m.name]);
  if (!clip.motion.steady || clip.motion.steady === 'walks') clip.motion.steady = 'ground';
}

// Was von Beinen und Becken noch im Hindernis steckt: Winkel über die Zeit, die es darüber heben
// Wie gut das Klettern gelungen ist: wie lange Beine im Hindernis stecken und wie stark ein Arm von Bild zu Bild springt
export function climbFlaws({ M, clip, by, nodes, frame }) {
  const c = clip.climb,
    s = M.scale,
    N = Math.max(2, Math.round(clip.dur * 30)),
    legs = nodes.filter(n => n.fig && n.samples?.length && /^(leg|knee|foot|toe)/.test(n.name)),
    arms = ['arm.l', 'arm.r', 'elbow.l', 'elbow.r'].map(k => by[k]);
  let sum = 0,
    last = null;
  for (let k = 0; k <= N; k++) {
    const f = frame((k / N) * clip.dur, false);
    let deep = 0;
    for (const n of legs)
      for (const q of n.samples) {
        const p = add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), q.p)),
          z = dot(p, c.face);
        if (p[2 - c.k] <= c.side[0] || p[2 - c.k] >= c.side[1]) continue;
        deep = Math.max(deep, Math.min(c.top - p[1], z - c.near, c.far - z) + q.r);
      }
    if (deep > 0.03 * s) sum += clip.dur / N;
    const turn = arms.map(n => qmul(qinv(f.W[n.parent]), f.W[n.i]));
    if (last) for (const [i, q] of turn.entries()) sum += Math.max(0, qang(last[i], q) - 30) / 60;
    last = turn;
  }
  return sum;
}

export function makeClear({ M, clip, by, nodes, frame, tracks }) {
  const c = clip.climb,
    s = M.scale,
    N = Math.max(2, Math.round(clip.dur * 30)),
    time = k => (k / N) * clip.dur,
    J = [];
  for (const h of 'lr')
    J.push(
      { n: by['leg.' + h], ch: 'flex', w: 1 },
      { n: by['leg.' + h], ch: 'abd', w: 0.35 },
      { n: by['knee.' + h], ch: 'flex', w: 1 },
      { n: by['foot.' + h], ch: 'flex', w: 0.5 },
    );
  for (const h of 'lr')
    J.push(
      { n: by['arm.' + h], ch: 'flex', w: 1 },
      { n: by['arm.' + h], ch: 'abd', w: 0.8 },
      { n: by['elbow.' + h], ch: 'flex', w: 0.8 },
    );
  J.push({ n: by.hips, ch: 'y', w: 0.007 * s });
  // Die geglätteten Arme gehören zum vorigen Durchgang
  c.ways = null;
  const off = J.map(() => Array(N + 1).fill(0));
  c.extra = (t, setCh) => {
    const u = clamp((t / clip.dur) * N, 0, N),
      i = Math.min(N - 1, Math.floor(u));
    J.forEach((j, q) => {
      const v = lerp(off[q][i], off[q][i + 1], u - i);
      if (Math.abs(v) > 1e-4) setCh(j.n, j.ch, [v], true, c.ln);
    });
  };
  const rests = tracks.filter(T => T.top),
    along = p => dot(p, c.face);
  // Nur so lange aufstützen, wie der Arm hinkommt und die Hand auch ohne Hilfe in der Nähe wäre
  const holdOn = F => {
    for (const h of 'lr') {
      const [A, B, C] = ['arm.', 'elbow.', 'hand.'].map(n => by[n + h]),
        long = dist(A.rest, B.rest) + dist(B.rest, C.rest),
        put = q => {
          const o = [...q];
          o[c.k] = c.sign * clamp(along(q), c.near - 0.01 * s, Math.max(c.near + 0.02 * s, c.far - 0.04 * s));
          o[2 - c.k] = clamp(q[2 - c.k], c.side[0] + 0.05 * s, c.side[1] - 0.05 * s);
          o[1] = c.top + c.wrist;
          return o;
        },
        own = F.map(({ f }) => put(f.p[C.i])),
        can = (k, q) =>
          dist(F[k].f.p[A.i], q) < 0.95 * long &&
          dist(F[k].f.p[C.i], q) < 0.3 * s &&
          // Hinter dem Rücken stützt sich niemand auf
          along(F[k].f.p[A.i]) - along(q) < 0.5 * long,
        L = [];
      for (let i = 0; i <= N; i++) {
        if (!can(i, own[i])) continue;
        // So lange wie möglich an derselben Stelle bleiben
        let best = null;
        for (let m = i; m <= N && time(m - i) < 0.5; m++) {
          if (!can(m, own[m])) break;
          let j = i;
          while (j < N && can(j + 1, own[m])) j++;
          if (can(i, own[m]) && (!best || j > best.j)) best = { j, p: own[m] };
        }
        if (best && time(best.j - i) > 0.12) {
          L.push({ t0: time(i), t1: time(best.j), p: best.p });
          i = best.j + Math.round(0.3 / time(1));
        }
      }
      c.hands[h] = L.sort((a, b) => b.t1 - b.t0 - a.t1 + a.t0).slice(0, 3);
      rests
        .filter(T => T.top === h)
        .forEach((T, i) => {
          const w = c.hands[h][i];
          T.rest = !!w;
          if (w) Object.assign(T, { t0: w.t0, t1: w.t1, f: () => w.p });
        });
    }
  };
  for (const T of rests) T.off = true;
  const parts = nodes.filter(
      n => n.fig && n.samples?.length && /^(hips|leg|knee|foot|toe|spine|elbow|hand)/.test(n.name),
    ),
    inside = p => p[2 - c.k] > c.side[0] && p[2 - c.k] < c.side[1],
    under = (n, j) => {
      for (let k = n; k; k = nodes[k.parent]) if (k === j) return true;
      return false;
    },
    gap = 0.012 * s,
    look = () => {
      const F = [];
      for (let k = 0; k <= N; k++) {
        const f = frame(time(k), false);
        F.push(
          parts.map(n => {
            const W = qmul(f.W[n.i], n.R),
              pts = n.samples.map(q => ({ p: add(f.p[n.i], qrot(W, q.p)), r: q.r }));
            return {
              n,
              pts,
              a: Math.min(...pts.map(q => along(q.p) - q.r)),
              b: Math.max(...pts.map(q => along(q.p) + q.r)),
            };
          }),
        );
        F[k].f = { p: [...f.p], X: nodes.map(n => (n.fig ? qmul(f.W[n.i], qinv(n.M)) : null)) };
      }
      return F;
    };
  // Den Körper so weit senken, wie unter ihm Platz ist, weich über die Zeit
  function lower(F, spare, weight) {
    const free = F.map((L, k) => {
        const g = Math.min(
          ...L.flatMap(({ pts }) =>
            pts.map(({ p, r }) => {
              const z = along(p),
                on = z + r > c.near && z - r < c.far && inside(p);
              return p[1] - r - (on ? c.top : 0);
            }),
          ),
        );
        return Math.max(0, g - spare) * weight(time(k));
      }),
      // Glatt und nie tiefer, als Platz ist: erst das Kleinste der Umgebung, dann das Mittel darüber
      wide = Math.max(2, Math.round(0.13 / time(1))),
      near = k => Array.from({ length: 2 * wide + 1 }, (_, i) => clamp(k + i - wide, 0, N)),
      least = free.map((_, k) => Math.min(...near(k).map(i => free[i])));
    for (let k = 0; k <= N; k++) off.at(-1)[k] -= near(k).reduce((a, i) => a + least[i], 0) / (2 * wide + 1);
  }
  let cross_ = null;
  for (let round = 0; round < 7; round++) {
    const F = look();
    // Je Körperteil: bis wann es noch davor ist und ab wann dahinter. Dazwischen geht es nur oben herum.
    cross_ ??= parts.map((_, i) => {
      // Zehen und Knie drücken beim Hochziehen oft vorn dagegen. Drüben ist ein Teil erst, wenn seine Mitte darüber hinaus ist.
      const mid = F.map(L => (L[i].a + L[i].b) / 2),
        last = mid.findIndex(v => v > c.far),
        end = last < 0 ? N + 1 : last;
      let from = 0;
      for (let k = 0; k < end && k <= N; k++) if (mid[k] < c.near) from = k;
      return [from, end];
    });

    // Hebt die Aufnahme zu früh ab, weil ihre Mauer höher war, bleiben die Füße bis kurz vor dem Hindernis am Boden.
    // Fliegt sie unnötig hoch darüber hinweg, kommt der Körper dort herunter, solange keine Hand aufliegt.
    if (round < 2) {
      const i = parts.findIndex(n => n.name === 'hips'),
        over = F.findIndex(L => L[i].b > c.near),
        leap = time(over < 0 ? N : over),
        hands = Object.values(c.hands).flat();
      if (!round) {
        if (leap > 0.3) lower(F, 0.01 * s, t => 1 - sm(leap - 0.45, leap - 0.1, t));
      } else
        lower(F, 0.05 * s, t =>
          Math.min(
            sm(leap - 0.1, leap + 0.15, t),
            ...hands.map(w => clamp(Math.max(w.t0 - t, t - w.t1, 0) / 0.2, 0, 1)),
          ),
        );
    }
    if (round < 3) {
      holdOn(F);
      for (const T of rests) T.off = true;
    }
    let worst = 0;
    // So weit darf jedes Gelenk in diesem Bild noch
    const rooms = F.map(({ f: { X } }) =>
      J.map(j => {
        if (j.ch === 'y') return [-0.1 * s, 0.25 * s];
        const q = qmul(qinv(X[j.n.parent]), X[j.n.i]),
          v = nearLimits(j.n, figAngles(j.n, q))[j.ch === 'flex' ? 0 : 1],
          [lo, hi] = j.n.lim?.[j.ch === 'flex' ? 0 : 1] ?? [-180, 180];
        return [Math.min(0, lo + 3 - v), Math.max(0, hi - 3 - v)];
      }),
    );
    const add_ = J.map(() => Array(N + 1).fill(0));
    for (let k = 0; k <= N; k++) {
      const { p, X } = F[k].f,
        rows = [];
      F[k].forEach(({ n, pts, a, b }, i) => {
        if (b < c.near || a > c.far) return;
        // Die aufgestützte Hand führt ik
        const own = /^(hand|elbow)\.([lr])$/.exec(n.name),
          held = own && c.hands[own[2]].some(w => time(k) > w.t0 - 0.25 && time(k) < w.t1 + 0.25);
        if (held) return;
        const [from, end] = cross_[i];
        let deep = 0,
          at = null;
        for (const q of pts) {
          const z = along(q.p),
            up = c.top + gap - (q.p[1] - q.r);
          if (!inside(q.p) || up <= 0) continue;
          const front = z + q.r - c.near,
            back = c.far - (z - q.r);
          if (front <= 0 || back <= 0) continue;
          const [d, v] =
            k > from && k < end ? [up, [0, 1, 0]] : k <= from ? [front, mul(c.face, -1)] : [back, c.face];
          if (d > deep) [deep, at] = [d, { p: q.p, v }];
        }
        if (at) rows.push({ n, d: deep, ...at });
      });
      if (!rows.length) continue;
      worst = Math.max(worst, ...rows.map(r => r.d));
      // Gauß-Seidel über die Berührungen, mit gedämpften kleinsten Quadraten je Berührung
      const x = J.map(() => 0),
        room = rooms[k];
      for (let it = 0; it < 12; it++)
        for (const r of rows) {
          const g = J.map(j => {
              if (!under(r.n, j.n)) return 0;
              if (j.ch === 'y') return r.v[1] * j.w;
              const Xp = X[j.n.parent],
                axis =
                  j.ch === 'flex'
                    ? qrot(Xp, j.n.hinge ?? [j.n.sign[0], 0, 0])
                    : qrot(Xp, [0, 0, j.n.sign[1]]);
              return dot(cross(axis, sub(r.p, p[j.n.i])), r.v) * D * j.w;
            }),
            have = g.reduce((a, v, i) => a + (v * x[i]) / J[i].w, 0),
            GG = g.reduce((a, v) => a + v * v, 0);
          if (have >= r.d || GG < 1e-12) continue;
          const y = (r.d - have) / (GG + 1e-7 * s * s);
          g.forEach((v, i) => (x[i] = clamp(x[i] + clamp(v * y, -45, 45) * J[i].w, ...room[i])));
        }
      x.forEach((v, i) => (add_[i][k] = v));
    }
    c.left = worst;
    if (worst < 0.4 * gap) break;
    add_.forEach((L, i) => {
      if (!L.some(Boolean)) return;
      const plus = calm(
          L.map(v => Math.max(0, v)),
          clip.dur / N,
          0.11,
        ),
        less = calm(
          L.map(v => Math.max(0, -v)),
          clip.dur / N,
          0.11,
        );
      for (let k = 0; k <= N; k++) off[i][k] += clamp(0.85 * (plus[k] - less[k]), ...rooms[k][i]);
    });
  }
  for (const T of rests) T.off = !T.rest;
  // Der Weg der Arme zum Halt und wieder weg: einmal abtasten und glätten. Während die Hand aufliegt, bleibt er, wie er ist.
  const seen = [];
  for (let k = 0; k <= N; k++) {
    const { W } = frame(time(k), false);
    seen.push(nodes.map(n => (n.parent < 0 ? W[n.i] : qmul(qinv(W[n.parent]), W[n.i]))));
  }
  c.ways = {};
  for (const h of 'lr') {
    if (!c.hands[h].length) continue;
    const ids = [by['arm.' + h], by['elbow.' + h], by['hand.' + h]].map(n => n.i),
      apart = t => Math.max(0, Math.min(...c.hands[h].map(w => Math.max(w.t0 - t, t - w.t1)))),
      soft = (k, i) => {
        let sum = [0, 0, 0, 0];
        for (let d = -4; d <= 4; d++) {
          const q = seen[clamp(k + d, 0, N)][i],
            a = q.reduce((x, v, m) => x + v * seen[k][i][m], 0) < 0 ? -1 : 1;
          sum = sum.map((v, m) => v + a * (5 - Math.abs(d)) * q[m]);
        }
        return qnorm(sum);
      };
    c.ways[h] = {
      ids,
      far: t => apart(t) > 0.55,
      Q: seen.map((L, k) => {
        const d = apart(time(k)),
          w = clamp(d / 0.07, 0, 1) * clamp((0.55 - d) / 0.2, 0, 1);
        return ids.map(i => slerp(L[i], soft(k, i), w));
      }),
      at: t => clamp((t / clip.dur) * N, 0, N),
    };
  }
}
