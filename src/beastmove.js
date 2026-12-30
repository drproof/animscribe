// Tiere: Treffer, Sterben, Sprung, Hinsetzen, Hinlegen. Alles aus Regeln: Fuesse bleiben, wo sie stehen, der Rumpf folgt Schwung und Schwerkraft.
import { lerp, add, sub, mul, qaxis, qmul, qrot, clamp, QI, len } from './math.js';
import { BGROUPS } from './beast.js';
import { around, trail, swing, yawQ } from './turn.js';

const D = Math.PI / 180,
  sm = (a, b, x) => {
    x = clamp((x - a) / (b - a), 0, 1);
    return x * x * (3 - 2 * x);
  },
  // naehert sich m, ohne hart anzuschlagen
  soft = (x, m) => m * Math.tanh(Math.max(0, x) / m),
  G = 9.81;
export const MOVES = {
  turn: { left: true, right: true, deg: 90, look: 1, curl: 1 },
  hit: { power: 1, front: true, back: true, left: true, right: true },
  death: { left: true, right: true, power: 1, side: true, rear: true },
  jump: { height: null, forward: null },
  sit: { back: true, stay: true },
  lie: { hind: true, back: true, stay: true, sleep: true },
  howl: { power: 1, sway: 1 },
  shake: { power: 1 },
  eat: { sway: 1 },
  swipe: {
    sit: true,
    left: true,
    right: true,
    power: 1,
    high: true,
    low: true,
    both: true,
    bite: true,
    taps: null,
  },
  rear: { power: 1, jaw: 0, roar: true, stay: true },
};
const MIN = {
  turn: 0.8,
  hit: 0.35,
  death: 0.9,
  jump: 0.9,
  sit: 0.5,
  lie: 0.7,
  howl: 2,
  shake: 0.9,
  eat: 2,
  swipe: 0.85,
  rear: 1.5,
};

// Nachfedern: Wirbelsaeule, Hals, Kopf und Schwanz folgen dem Becken wie an Federn, jedes Glied etwas spaeter und mit kleinem Ueberschwung; am Ende genau die Zielhaltung
const SPRING = n =>
  /^spine/.test(n)
    ? [26, 0.75]
    : /^neck/.test(n)
      ? [15 - 1.5 * +(n[4] ?? 0), 0.55]
      : n === 'head'
        ? [13, 0.5]
        : /^tail/.test(n)
          ? [13 - 0.9 * +n[4], 0.45]
          : null;
function limber(G, T, s, hoof) {
  let Y;
  const f = 240,
    N = Math.ceil(T * f),
    pose = G.pose,
    sim = () => {
      Y = {};
      const V = {};
      for (let i = 0; i <= N; i++) {
        const A = pose(i / N).angles;
        for (const n in A) {
          const k = SPRING(n);
          if (!k || (hoof && /^spine/.test(n)) || (hoof === 'jump' && /^tail/.test(n))) continue;
          const o = k[0] / s,
            a = A[n];
          if (!i) {
            Y[n] = [[...a]];
            V[n] = [0, 0, 0];
            continue;
          }
          const y = Y[n][i - 1],
            v = V[n];
          Y[n].push(
            y.map((x, j) => {
              v[j] += ((o * o * (a[j] - x) - 2 * k[1] * o * v[j]) * T) / N;
              return x + (v[j] * T) / N;
            }),
          );
        }
      }
    };
  return {
    ...G,
    pose: u => {
      if (!Y) sim();
      const p = pose(u),
        x = clamp(u, 0, 1) * N,
        i = Math.min(N - 1, Math.floor(x)),
        e = sm(0.8, 1, u),
        A = { ...p.angles };
      for (const n in Y)
        if (A[n]) A[n] = A[n].map((v, j) => lerp(lerp(Y[n][i][j], Y[n][i + 1][j], x - i), v, e));
      return { ...p, angles: A };
    },
  };
}
const lerp3 = (a, b, q) => a.map((v, i) => lerp(v, b[i], q));
const RISE = [
    [0, 0],
    [0.1, 0.24],
    [0.28, 0.54],
    [0.46, 0.68],
    [0.62, 0.9],
    [0.76, 1],
  ],
  glideTo = (K, x) => {
    if (x >= K.at(-1)[0]) return K.at(-1)[1];
    let i = 0;
    while (i < K.length - 2 && x > K[i + 1][0]) i++;
    const sl = j =>
        j <= 0 || j >= K.length - 1 ? 0 : (K[j + 1][1] - K[j - 1][1]) / (K[j + 1][0] - K[j - 1][0]),
      [x0, a] = K[i],
      [x1, b] = K[i + 1],
      d = x1 - x0,
      q = clamp((x - x0) / d, 0, 1),
      q2 = q * q,
      q3 = q2 * q;
    return (
      a * (2 * q3 - 3 * q2 + 1) +
      sl(i) * d * (q3 - 2 * q2 + q) +
      b * (3 * q2 - 2 * q3) +
      sl(i + 1) * d * (q3 - q2)
    );
  }; // weiche Kurve durch Stuetzpunkte, haelt dazwischen nicht an
const curve = (P, n, h, q) => {
  const m = j => (j <= 0 || j >= P.length - 1 ? 0 : (P[j + 1][h] - P[j - 1][h]) / 2),
    q2 = q * q,
    q3 = q2 * q;
  return (
    P[n][h] * (2 * q3 - 3 * q2 + 1) +
    m(n) * (q3 - 2 * q2 + q) +
    P[n + 1][h] * (3 * q2 - 2 * q3) +
    m(n + 1) * (q3 - q2)
  );
};
const UNFOLD = [
  [
    [-27, 77, -140, -20],
    [24, 96, -142, -60],
    [24, 93, -95, -60],
    [0, 65, -45, -40],
  ],
  [
    [-25, 63, -115, -24],
    [-5, 90, -112, -50],
    [10, 88, -70, -50],
    [-28, 58, -20, -30],
  ],
]; // Pferd steht auf: Weg der Vorderbeine (arm, elbow, hand, paw) vom gefalteten Liegen bis zum Aufsetzen, erst links, dann rechts
export function beastMove(kind, opt, T, rest, H, info, idle) {
  const G = moveOf(kind, opt, T, rest, H, info, idle);
  return opt?.stay ||
    (kind !== 'sit' &&
      kind !== 'lie' &&
      !(kind === 'jump' && info.cat) &&
      !(kind === 'swipe' && !rest.neck2 && !info.flat))
    ? G
    : limber(G, T, Math.sqrt(H / 0.5), kind === 'jump' ? 'jump' : info.hoof);
}
function moveOf(kind, opt, T, rest, H, info, idle) {
  const long0 = !!rest.neck2,
    o = { ...Object.fromEntries(Object.entries(MOVES[kind]).filter(e => e[1] !== true)), ...opt };
  let s = Math.sqrt(H);
  const min =
    ((info.hoof && { sit: 1.4, lie: 1.9 }[kind]) ||
      (kind === 'sit' && !info.flat && !long0 && 1.2) ||
      MIN[kind]) * s;
  if (T < min) throw new Error(`${kind} needs at least ${min.toFixed(1)}s for this size`);
  if (kind === 'swipe' && info.cat && !(o.high && !o.low && !o.sit)) {
    const m = Math.max(1, Math.round(o.taps ?? 1)) * (o.both ? 2 : 1);
    s *= clamp(T / ((1.15 + (m - 1) * (o.both ? 0.62 : 0.38)) * s), 1, 1.75);
  } // Katze: hat der Clip mehr Zeit, wird der Hieb selbst ruhiger, statt dass am Ende Leerlauf steht
  const base = idle({ look: 0, sway: 0, breath: 0, tail: 0 }, 3, rest, H).pose(0),
    N = BGROUPS.necks.filter(n => rest[n]),
    tails = BGROUPS.tail.filter(n => rest[n]),
    p = o.power ?? 1,
    long = N.length > 2;
  const start = () => {
    const A = Object.fromEntries(Object.entries(base.angles).map(([k, a]) => [k, [...a]]));
    return {
      A,
      plus: (k, a) => {
        if (rest[k]) A[k] = (A[k] ?? [0, 0, 0]).map((v, i) => v + a[i]);
      },
      neck: (a, h = a) => {
        N.forEach(k => {
          A[k] = (A[k] ?? [0, 0, 0]).map((v, i) => v + a[i] / N.length);
        });
        A.head = (A.head ?? [0, 0, 0]).map((v, i) => v + h[i]);
      },
    };
  };
  const out = { speed: 0, beast: true, act: true, drop: base.drop ?? 0.006 * H },
    still = n => ({ p: rest[n], pitch: 0, toe: 0, yaw: QI, down: true });
  // Fuss mit Zehenballen an der Stelle b, um pitch nach hinten gelegt (0 = Ruhelage, etwa 70 = Mittelfuss liegt auf)
  const foot = (f, c, dz, pitch, up = 0, dx = 0) => {
    const t = (f === 'foot' ? 'toe.' : 'paw.') + c,
      b = rest[t],
      r0 = sub(rest[f + '.' + c], b);
    return {
      p: add(add(b, [dx, up, dz]), qrot(qaxis([1, 0, 0], -pitch), r0)),
      pitch,
      toe: -pitch,
      yaw: QI,
      down: up < 0.01,
    };
  };
  const stand = () => ({
    feet: { l: still('foot.l'), r: still('foot.r') },
    hands: { l: still('hand.l'), r: still('hand.r') },
  });

  if (kind === 'turn') {
    // Umdrehen auf der Stelle: Kopf und Hals zuerst, der Rumpf biegt sich hinein, die Beine treten nacheinander um (Schrittfolge wie im Schritt), der Schwanz schwingt nach
    const k = o.right ? -1 : 1,
      deg = o.deg,
      w = o.right ? 'right' : 'left',
      most = (deg / (info.hoof ? 40 : long0 ? 50 : 95)) * s,
      zc = (info.hoof ? 0.35 : 0.6) * rest.hips[2];
    if (!(deg >= 1 && deg <= 360)) throw new Error('turn left|right DEG with 1..360');
    if (T < most) throw new Error(`turn ${w} ${deg} needs at least ${most.toFixed(1)}s for this size`);
    const a = k > 0 ? 'l' : 'r',
      b = k > 0 ? 'r' : 'l',
      rounds = Math.max(1, Math.ceil(deg / (info.hoof ? 22 : 30) - 0.25)),
      order = Array.from({ length: rounds }, () => ['hand' + a, 'foot' + b, 'hand' + b, 'foot' + a]).flat(),
      R = around(k * deg, T, order, {
        t0: 0.04,
        t1: 0.97,
        over: 0.6,
        most: 90,
        spin: [0.05, 0.95],
        apart: { ['foot' + a]: ['foot' + b, 9], ['hand' + b]: ['hand' + a, info.hoof ? 12 : 17] },
      }),
      lead = (u, d, m) => clamp(R.theta(u + (d * s) / T) - R.theta(u), -m, m),
      stiff = info.hoof ? 0.5 : 1;
    if (!info.hoof && !long0) {
      // Hund, Wolf, Katze, Baer: der ganze Koerper biegt sich zum Bogen, die Brust laeuft dem Becken voraus, deshalb reichen wenige grosse Schritte
      const n = Math.max(1, Math.round(deg / (info.flat ? 36 : 45))),
        ord = Array.from({ length: n }, () => ['hand' + a, 'foot' + b, 'hand' + b, 'foot' + a]).flat(),
        B =
          k *
          (o.curl ?? 1) *
          (info.flat
            ? Math.min(20, deg * 0.3)
            : Math.min(
                info.cat ? 50 : 38,
                deg * 0.36,
              )) /* Vergleich 16: Wolf und Katze biegen sich staerker in die Drehung */,
        theta = around(k * deg, T, [], { spin: [0.08, 0.97] }).theta,
        env = u => {
          const x = sm(0, 0.26, u) * (1 - sm(0.66, 0.98, u)),
            y = Math.max(0, deg - Math.abs(theta(u))) / Math.abs(B);
          return info.flat ? x : x && y && (x ** -4 + y ** -4) ** -0.25;
        }, // zum Schluss biegt sich die Brust nicht ueber das Ziel hinaus
        zh = rest.hips[2],
        zs = rest['arm.l'][2],
        len0 = zs - zh;
      const b_ = b,
        chest = u => {
          const q = B * env(u) * D,
            c = Math.abs(q) < 1e-5 ? [0, len0] : [((1 - Math.cos(q)) / q) * len0, (Math.sin(q) / q) * len0];
          return { p: [c[0], 0, zh + c[1]], a: B * env(u) };
        },
        world = (f, u) => {
          const s0 = f.slice(0, 4),
            p0 = rest[(s0 === 'foot' ? 'toe.' : 'paw.') + f[4]],
            wide = info.flat ? 0.035 : f === 'foot' + a || f === 'hand' + b ? 0.018 : 0.024,
            p = [
              p0[0] + Math.sign(p0[0]) * wide * H,
              p0[1],
              p0[2] +
                (f === 'hand' + b ? 0.07 : f === 'hand' + a ? -0.03 : f === 'foot' + a ? -0.05 : 0.02) *
                  H /* der nachziehende Fuss kreuzt aussen vorbei */,
            ],
            c = chest(u),
            q = s0 === 'foot' ? { p, a: 0 } : { p: add(c.p, qrot(yawQ(c.a), sub(p, [0, 0, zs]))), a: c.a },
            th = theta(u);
          return { p: add(swing(zc, th), qrot(yawQ(th), q.p)), a: th + q.a };
        };
      const still0 = f => {
          const p0 = rest[(f.slice(0, 4) === 'foot' ? 'toe.' : 'paw.') + f[4]];
          return { p: add(swing(zc, k * deg), qrot(yawQ(k * deg), p0)), a: k * deg };
        },
        begin = f => ({ p: rest[(f.slice(0, 4) === 'foot' ? 'toe.' : 'paw.') + f[4]], a: 0 }),
        F = trail(
          ord,
          { over: 0.55, early: { ['hand' + b]: 0.37, ['foot' + a]: 0.4 } },
          (f, u) => (u === 0 ? begin(f) : world(f, u)),
          still0,
        );
      return {
        ...out,
        turned: k * deg,
        heading: theta,
        pivot: zc,
        info: `turns ${deg} degrees to the ${w} with ${n * 4} steps about a point near the hind legs, ends like idle; the next clip in a chain goes on in the new direction`,
        pose: u => {
          const { A, plus } = start(),
            th = theta(u),
            e = env(u),
            go = sm(0, 0.1, u) * (1 - sm(0.88, 1, u)),
            // der Kopf schaut dorthin, wo es hingeht, und bleibt da, bis der Rumpf nachgekommen ist
            hd = info.flat
              ? k * 34 * (o.look ?? 1) * sm(0, 0.16, u) * (1 - sm(0.6, 0.95, u))
              : k * (o.look ?? 1) * soft(deg - Math.abs(th) - Math.abs(B * e), 74) * sm(0, 0.2, u),
            tl = clamp(theta(u - (0.3 * s) / T) - th, -38, 38),
            st = stand();
          let x = 0,
            z = 0;
          for (const [part, list] of [
            ['foot', st.feet],
            ['hand', st.hands],
          ])
            for (const c of 'lr') {
              const f = F(part + c, u),
                y = f.h,
                side = c === 'l' ? 1 : -1,
                b = qrot(yawQ(-th), sub(f.p, swing(zc, th))),
                pitch = -(part === 'foot' ? 36 : 46) * y ** 1.4 * (1 - 0.5 * f.q),
                r = f.a - th - (part === 'hand' ? B * e : 0),
                t2 = yawQ(
                  (part === 'hand' ? B * e : 0) +
                    Math.sign(r) * Math.min(Math.abs(r), 20 + 0.25 * Math.max(0, Math.abs(r) - 20)),
                ),
                q = qmul(t2, qaxis([1, 0, 0], -pitch));
              b[1] += 0.075 * H * y ** 1.1;
              {
                const o = (part + c === 'hand' + b_ ? 0.05 : part + c === 'foot' + a ? -0.05 : 0) * H * y,
                  w = qrot(yawQ(f.a - th), [0, 0, o]);
                b[0] += w[0];
                b[2] += w[2];
              }
              list[c] = {
                p: add(b, qrot(q, sub(rest[part + '.' + c], rest[(part === 'foot' ? 'toe.' : 'paw.') + c]))),
                pitch,
                toe: -pitch - 18 * y,
                yaw: t2,
                down: y < 0.01,
              };
              x -= side * y;
              z -= (part === 'foot' ? -1 : 1) * y;
            }
          N.forEach(m => plus(m, [(4 * e) / N.length, 0, (hd * 0.62) / N.length]));
          plus('head', [2 * e, 0, hd * 0.38]);
          for (const m of ['spine', 'spine1', 'spine2'])
            if (rest[m]) plus(m, [0, 0.5 * x - k * 1.2 * e, (B * e) / 3]);
          plus('hips', [0, -1.2 * x - k * 1.5 * e, 0]);
          tails.forEach((m, i) => plus(m, [0, 0, ((-tl * 0.9) / tails.length) * (i ? 1 : 0.7)]));
          return {
            ...base,
            angles: A,
            hipX: 0.012 * H * x,
            hipY: -0.06 * H * go,
            hipZ: 0.006 * H * z,
            ...st,
          };
        },
      };
    }
    return {
      ...out,
      turned: k * deg,
      heading: R.theta,
      pivot: zc,
      info: `turns ${deg} degrees to the ${w} with ${rounds * 4} steps about a point near the hind legs, ends like idle; the next clip in a chain goes on in the new direction`,
      pose: u => {
        const { A, plus } = start(),
          hd = lead(u, 0.5, 42) * (o.look ?? 1),
          ch = lead(u, 0.2, 16) * stiff,
          tl = lead(u, -0.35, 34),
          go = sm(0, 0.1, u) * (1 - sm(0.88, 1, u)),
          F = {},
          stand0 = stand();
        let x = 0,
          z = 0,
          dn = 0;
        for (const [part, list] of [
          ['foot', stand0.feet],
          ['hand', stand0.hands],
        ])
          for (const c of 'lr') {
            const f = R.foot(part + c, u),
              e = info.hoof ? 12 : 22,
              t = yawQ(f.a),
              t2 = yawQ(
                Math.sign(f.a) * Math.min(Math.abs(f.a), e + 0.25 * Math.max(0, Math.abs(f.a) - e)),
              ) /* der Fuss dreht auf dem Ballen etwas nach */,
              side = c === 'l' ? 1 : -1,
              y = f.h,
              p = foot(
                part,
                c,
                0,
                -(part === 'foot' ? 34 : 44) * y ** 1.5 * (info.hoof ? 0.8 : 1) * (1 - 0.5 * f.q),
                (info.hoof ? 0.075 : 0.06) * H * y ** 1.15,
                side * (0.02 * H * y + (part === 'hand' ? 0.028 : 0.015) * H * f.w),
              );
            if (y > 0) p.toe = -p.pitch - (info.hoof ? 25 : 18) * y;
            const b = add(
              p.p,
              qrot(
                qaxis([1, 0, 0], -p.pitch),
                sub(rest[(part === 'foot' ? 'toe.' : 'paw.') + c], rest[part + '.' + c]),
              ),
            );
            list[c] = {
              ...p,
              p: add(add([0, 0, zc], qrot(t, sub(b, [0, 0, zc]))), qrot(t2, sub(p.p, b))),
              yaw: t2,
            };
            x -= side * y;
            z -= (part === 'foot' ? -1 : 1) * y;
            dn = Math.max(dn, y);
          }
        N.forEach(n => plus(n, [(3 * go) / N.length, 0, ((hd - ch) * 0.62) / N.length]));
        plus('head', [2 * go, 0, (hd - ch) * 0.38]);
        for (const n of BGROUPS.torso.filter(n => rest[n])) plus(n, [0, 0.5 * x, ch / 3]);
        plus('hips', [0, -1.2 * x, -ch * 0.4]);
        tails.forEach((n, i) =>
          plus(n, [0, 0, ((-tl * (long0 ? 1.1 : 0.8)) / tails.length) * (i ? 1 : 0.7)]),
        );
        return {
          ...base,
          angles: A,
          hipX: 0.012 * H * x,
          hipY: -(info.hoof ? 0.02 : 0.05) * H * go,
          hipZ: 0.006 * H * z,
          ...stand0,
        };
      },
    };
  }
  if (kind === 'hit') {
    // Stoss: Kopf und Hals peitschen zuerst weg, Rumpf gibt nach, federt zurueck
    const dir = o.left
        ? [info.hoof ? 0.45 : 1, 0]
        : o.right
          ? [info.hoof ? -0.45 : -1, 0]
          : o.back
            ? [0, -1]
            : [0, 1],
      t1 = 0.16 * s,
      k = (t, d = 0) => {
        const x = t - d * s;
        return x <= 0
          ? 0
          : x < t1
            ? Math.sin(((Math.PI / 2) * x) / t1)
            : Math.exp((-(x - t1) * 5.5) / s) * Math.cos(((x - t1) * 7) / s);
      };
    return {
      ...out,
      balance: true,
      info: `deepest at ${t1.toFixed(2)}s`,
      pose: u => {
        const t = u * T,
          end = 1 - sm(0.6 * T, T, t),
          a = k(t) * end * p,
          b = k(t, 0.04) * end * p,
          c = k(t, 0.09) * end * p,
          { A, plus, neck } = start(),
          [x, z] = dir;
        plus('hips', [z * -3 * b, -x * 5 * b, -x * 4 * b]);
        plus('spine', [z * 2 * b, x * 1 * b, -x * 4 * b]);
        plus('spine1', [z * 2 * b, x * 1 * b, -x * 4 * b]);
        plus('spine2', [z * 2 * a, x * 1 * a, -x * 4 * a]);
        neck(
          [z * -26 * a + 8 * Math.abs(x) * a, x * 10 * a, -x * 34 * a],
          [z * 20 * c - 6 * Math.abs(x) * c, x * 12 * c, -x * 16 * c],
        );
        plus('jaw', [16 * Math.max(0, a) * (info.hoof ? 0.4 : 1), 0, 0]);
        tails.forEach((n, i) =>
          plus(n, [
            -(8 - i) * (long ? 0.3 : 0.8) * k(t, 0.05 + 0.03 * i) * end * p * z,
            0,
            x * (long ? 4 : 9) * k(t, 0.05 + 0.03 * i) * end * p,
          ]),
        );
        return {
          ...base,
          ...stand(),
          angles: A,
          fold: base.fold - 0.25 * Math.max(0, b),
          hipX: -x * (info.hoof ? 0.025 : 0.05) * b * H,
          hipZ: -z * 0.055 * b * H,
          hipY: base.hipY - 0.045 * Math.max(0, a) * H,
        };
      },
    };
  }

  // Oberkoerper anheben: Becken und Rumpf teilen sich den Winkel P, das Gewicht wandert dabei ueber die Hinterfuesse; k = 0 steht, 1 = oben
  const raise = (k, P, A, plus, deep, w = 0) => {
    const c = 0.39 * H,
      a = P * k,
      front = rest['toe.l'][2] - rest.hips[2] + 0.03 * H,
      lim = info.hoof ? 5 : 11,
      t = Math.min(lim * 3, 0.22 * P);
    A.hips = [-(P - t) * k, 0, 0];
    for (const n of BGROUPS.torso) plus(n, [(-t * k) / 3, 0, 0]);
    return {
      hipZ: lerp(c, lerp(c, front, w || Math.min(1, P / 55)), k) - c * Math.cos(a * D),
      hipY: base.hipY - deep * H * k,
    };
  };

  const lift = i => (long ? ([0.36, 0.3, 0.2, 0.06][i] ?? 0) : info.hoof ? (i ? 0 : 0.2) : i ? 0.05 : 0.35); // Schwanz faengt die Neigung des Beckens ab

  // Sitzhaltung: die Schulter bleibt ueber den Pfoten, die Huefte sinkt; w = Tiefe, b = Hinterfuesse untergeschlagen
  // Katze und Hund: der Rumpf richtet sich steil auf, die Hinterpfoten treten nacheinander vor, bis das Gesaess am Boden ist und die Knie neben dem Bauch nach oben zeigen
  const torso = ['hips', ...BGROUPS.torso].filter(n => rest[n]),
    CURVE = info.cat ? [0, 7, 9, 7] : [0, 5, 7, 6],
    small = !info.flat && !info.hoof && !long,
    up = (v, a) => [
      0,
      v[1] * Math.cos(a * D) + v[2] * Math.sin(a * D),
      v[2] * Math.cos(a * D) - v[1] * Math.sin(a * D),
    ];
  const chain = (g, w) => {
    let p = [0, 0, 0],
      a = g * w;
    torso.forEach((n, i) => {
      if (i) {
        p = add(p, up(sub(rest[n], rest[torso[i - 1]]), a));
        a -= CURVE[i] * w;
      }
    });
    return {
      arm: add(p, up(sub(rest['arm.l'], rest[torso.at(-1)]), a - (info.cat ? 8 : 10) * w)),
      leg: up(sub(rest['leg.l'], rest.hips), g * w),
      chest: a,
    };
  };
  const squatAt =
    small &&
    (() => {
      let g = info.cat ? 74 : 66;
      const y = q => {
        const c = chain(q, 1);
        return rest['arm.l'][1] - (info.cat ? 0.035 : 0.055) * H - c.arm[1] + c.leg[1];
      };
      while (g > 20 && y(g) < (info.cat ? 0.2 : 0.21) * H) g -= 0.5;
      return g;
    })();
  const haunch = (A, plus, neck, w, e, dip, q) => {
    const low = (info.cat ? 0.035 : 0.055) * H,
      g = squatAt,
      c = chain(g, w),
      z = chain(g, 1),
      dist2 = (a, b) => len(sub(rest[a + '.l'], rest[b + '.l'])),
      f = dist2('leg', 'knee'),
      b = dist2('knee', 'foot'),
      m = dist2('foot', 'toe'),
      hip = v => [rest['arm.l'][1] - v.arm[1] - low * w, rest['arm.l'][2] - v.arm[2] - 0.04 * w * H],
      h1 = hip(z),
      ky = h1[0] + z.leg[1] + f * Math.sin(34 * D),
      kz = h1[1] + z.leg[2] + f * Math.cos(34 * D),
      hock = 0.075 * H,
      toeZ = kz - Math.sqrt(Math.max(0, b * b - (ky - hock) ** 2)) + m * 0.95,
      [y, zz] = hip(c);
    A.hips = [-g * w, 0, 0];
    torso.forEach((n, i) => {
      if (i) plus(n, [CURVE[i] * w, 0, 0]);
    });
    neck([c.chest * 0.5, 0, 0], [c.chest * 0.46 + 2 * dip, 0, 0]);
    for (const k of 'lr') A['clav.' + k] = [(info.cat ? 8 : 10) * w, 0, 0];
    tails.forEach((n, i) =>
      plus(n, [
        (info.cat ? (i ? -2 : -g + 14) : ([-Math.min(66, g + 4), -34, -20][i] ?? -2)) *
          (info.cat ? w : Math.min(1, 1.25 * w)),
        0,
        (info.cat ? (i ? 32 : 18) : 7) * e,
      ]),
    );
    const z1 = sm(0.03, 0.16, q) * (1 - sm(0.26, 0.4, q)),
      z2 = sm(0.28, 0.4, q) * (1 - sm(0.52, 0.66, q)),
      sway_ = z1 - z2,
      look = sm(0.04, 0.24, q) * (1 - sm(0.5, 0.72, q)),
      peek = sm(0.7, 0.8, q) * (1 - sm(0.86, 1, q));
    A.hips = add(A.hips, [0, -3.5 * sway_, 3 * sway_]);
    for (const m of BGROUPS.torso) plus(m, [0, 1.2 * sway_, -2 * sway_]);
    neck(
      [13 * look - 5 * peek, 0, -7 * look + 12 * peek],
      [9 * look + 2 * peek, 3 * peek, -8 * look + 14 * peek],
    ); // Gewicht auf den stehenden Hinterfuss, Blick kurz nach unten zur Seite, danach umsehen
    const F = k => {
      const x = k === 'l' ? 1 : -1,
        v = x > 0 ? sm(0.24, 0.56, q) : sm(0.05, 0.38, q);
      return {
        ...foot(
          'foot',
          k,
          (toeZ - rest['toe.l'][2]) * v,
          (info.cat ? 66 : 62) * v,
          (info.cat ? 0.085 : 0.12) * H * Math.sin(Math.PI * v) ** 0.8,
          x * (info.cat ? 0.05 : 0.03) * H * v,
        ),
        yaw: qaxis([0, 1, 0], x * (info.cat ? 0 : 16) * v),
        pole: [x * (info.cat ? 0.3 : 0.2) * w, 0.75 * w, 1],
      };
    };
    return {
      hipX: 0.03 * H * sway_,
      hipZ: zz - rest.hips[2],
      hipY: base.hipY + y - rest.hips[1] - 0.012 * H * dip,
      feet: { l: F('l'), r: F('r') },
    };
  };
  const perch = (A, plus, neck, w, b, e, dip, tuck, q = 1) => {
    if (small) return haunch(A, plus, neck, w, e, dip, q);
    const flat = info.flat,
      wide = (0.02 + (flat ? 0.09 : 0.02)) * H,
      L = rest['arm.l'][2] - rest.hips[2],
      U = rest.hips[1] - rest['arm.l'][1],
      hy = g => rest['arm.l'][1] - (L * Math.sin(g * D) - U * Math.cos(g * D));
    let g = long ? 34 : info.cat ? 41 : 37.5;
    while (g > 10 && hy(g) < 0.36 * H) g -= 0.5;
    g *= w;
    A.hips = [-g, 0, 0];
    plus('spine', [3 * w, 0, 0]);
    plus('spine1', [2 * w, 0, 0]);
    plus('spine2', [-3 * w, 0, 0]);
    neck([g * 0.5, 0, 0], [g * 0.46 + 2 * dip, 0, 0]);
    for (const c of 'lr') A['clav.' + c] = [(long ? 8 : 12) * w, 0, 0];
    tails.forEach((n, i) =>
      plus(n, [
        (info.hoof ? (i ? 7 : -8) : i ? (long ? -3 : 0) : long ? -16 : -52) * w,
        0,
        6 * e * (long ? 0.7 : 1),
      ]),
    );
    const F = c =>
      info.hoof
        ? tuck(c)
        : foot(
            'foot',
            c,
            (flat ? 0.26 : 0.18) * b * H * w,
            (flat ? 2 : 58) * b,
            (flat ? 0.085 : 0.03) * H * Math.sin(Math.PI * b) ** 0.7,
            (c === 'l' ? 1 : -1) * wide * b,
          );
    return {
      hipZ: rest['arm.l'][2] - (L * Math.cos(g * D) + U * Math.sin(g * D)) - rest.hips[2] - 0.02 * w * H,
      hipY: base.hipY + hy(g) - rest.hips[1] + (info.hoof ? 0.038 : 0.03) * w * H - 0.012 * H * dip,
      feet: { l: F('l'), r: F('r') },
    };
  };

  if (kind === 'swipe') {
    // Prankenhieb: die Pranke laeuft auf einer Bahn um ihre Schulter: aussen ausholen, gestreckt nach vorn, quer durchziehen; low = die andere Vorderpfote bleibt stehen, high = aufgerichtet und mit dem ganzen Gewicht herunter
    if (info.hoof) throw new Error('hoofed animals cannot swipe');
    const e = o.left ? 'l' : 'r',
      f = e === 'l' ? 'r' : 'l',
      high = o.high && !o.low && !o.sit,
      sit = o.sit,
      n = Math.max(1, Math.round(o.taps ?? 1)),
      big = clamp(0.6 + 0.4 * p, 0.7, 1.3),
      hits = [];
    const dog = !info.cat && !info.flat && !long,
      cut = (info.cat ? 0.19 : 0.15) * s,
      gap = o.both ? (high ? 0.42 : 0.62) * s : (info.cat ? 0.38 : 0.42) * s,
      m = n * (o.both ? 2 : 1),
      need = ((high ? 0.62 : 0.42) + (high ? 0.62 : 0.5)) * s + (m - 1) * gap;
    if (T < need - 0.005)
      throw new Error(`this swipe needs at least ${(Math.ceil(need * 20) / 20).toFixed(2)}s`);
    const spare = T - need,
      t0 = (0.1 + (high ? 0.06 : 0)) * s + 0.15 * spare,
      tw = (high ? 0.62 : 0.42) * s + 0.4 * spare;
    for (let q = 0; q < m; q++) hits.push({ c: o.both && q % 2 ? f : e, t: tw + q * gap }); // t = Treffer
    const last = hits.at(-1).t,
      P = high ? clamp((long ? 36 : info.flat ? 54 : 44) * big, 18, 60) : (long ? 3 : 5) * big,
      down = last + (high ? 0.34 : 0.36) * s,
      dir = c => (c === 'l' ? 1 : -1);
    // Bahn: [Zeit, Seitwinkel (+ aussen), Hoehe, Streckung, Pranke nach vorn, Anteil Luft]
    const ways = Object.fromEntries(
      [...'lr'].map(c => {
        const own = hits.filter(h => h.c === c),
          K = [],
          hang = [high ? 24 : 8, high ? -56 : -62, high ? 0.78 : 0.74, high ? 30 : 62],
          W =
            info.cat && !high
              ? [26, sit ? 24 : 12, 0.7, 46]
              : high
                ? [dog ? 30 : 46, dog ? -10 : 8 * big, 0.74, 30]
                : [dog ? 32 : 46, -8, 0.66, 24],
          M =
            info.cat && !high
              ? [8, sit ? -10 : -12, 0.95, 66]
              : high
                ? [8, dog ? -10 : 2, 0.97, 78]
                : [6, dog ? -20 : -13, 0.97, 74],
          E = info.cat && !high ? [-12, -46, 0.9, 44] : high ? [-38, -38, 0.88, 60] : [-36, -34, 0.86, 60];
        if (!own.length)
          return [
            c,
            high
              ? [
                  [t0, ...hang],
                  [T, ...hang],
                ]
              : null,
          ];
        own.forEach((h, q) => {
          const pre = q ? 0.11 * s : Math.min(h.t - t0 - 0.04 * s, 0.36 * s + 0.3 * spare);
          if (!q) K.push([h.t - pre - 0.12 * s, ...hang]);
          K.push(
            [h.t - cut * (info.cat && q ? 0.75 : 0.85), ...(info.cat && q ? [W[0], W[1] - 8, 0.78, 52] : W)],
            [h.t, ...M],
          );
          if (!info.cat || q === own.length - 1) K.push([h.t + 0.075 * s, ...E]);
        });
        K.push([own.at(-1).t + 0.2 * s, ...hang]);
        return [c, K];
      }),
    );
    const at = (K, t) => {
      if (t <= K[0][0]) return K[0].slice(1);
      const z = K.length - 1;
      if (t >= K[z][0]) return K[z].slice(1);
      let i = 0;
      while (t > K[i + 1][0]) i++;
      const [A0, B0, C0, D0] = [K[Math.max(0, i - 1)], K[i], K[i + 1], K[Math.min(z, i + 2)]],
        h = C0[0] - B0[0],
        x = (t - B0[0]) / h,
        sl = (a, b, c, k) => {
          const l = (b[k] - a[k]) / (b[0] - a[0] || 1),
            r = (c[k] - b[k]) / (c[0] - b[0] || 1);
          return l * r > 0 ? (2 * l * r) / (l + r) : 0;
        },
        x2 = x * x,
        x3 = x2 * x;
      return [1, 2, 3, 4].map(
        k =>
          B0[k] * (2 * x3 - 3 * x2 + 1) +
          sl(A0, B0, C0, k) * h * (x3 - 2 * x2 + x) +
          C0[k] * (3 * x2 - 2 * x3) +
          sl(B0, C0, D0, k) * h * (x3 - x2),
      );
    };
    return {
      ...out,
      quick: true,
      info: `strikes at ${hits.map(h => h.t.toFixed(2)).join(', ')}s with paw.${[...new Set(hits.map(h => h.c))].join('/')}`,
      pose: u => {
        const t = u * T,
          load = sm(0, t0, t) * (1 - sm(t0, t0 + 0.2 * s, t)),
          k = high
            ? sm(t0, tw - cut, t) * (1 - clamp((t - last + 0.02 * s) / (down - last + 0.02 * s), 0, 1) ** 1.7)
            : sm(t0, tw - cut, t) * (1 - sm(last + 0.06 * s, down, t)),
          soak = sm(down - 0.03 * s, down + 0.09 * s, t) * (1 - sm(down + 0.09 * s, T, t));
        let wind = 0,
          thr = 0;
        hits.forEach((h, q) => {
          const x = dir(h.c),
            a = q ? hits[q - 1].t + 0.04 * s : t0,
            z = q < m - 1 ? hits[q + 1].t - cut : down;
          wind += x * sm(a, h.t - cut * 0.8, t) * (1 - sm(h.t - cut * 0.9, h.t + 0.02 * s, t));
          thr += x * sm(h.t - cut, h.t + 0.05 * s, t) * (1 - sm(h.t + 0.08 * s, z, t));
        });
        const { A, plus, neck } = start(),
          R = sit ? perch(A, plus, neck, 1, 1, 1, 0) : raise(k, P, A, plus, high ? 0.08 : 0.05),
          a = sit ? 0 : P * k,
          x0 = dir(e),
          side = high || o.both ? 0 : x0 * k;
        A.hips = [
          A.hips[0] + 4 * load + (sit ? 0 : high ? 0 : 3 * Math.abs(thr)),
          sit ? 0 : 5 * thr * big - 3 * wind,
          sit ? 0 : 3 * thr,
        ];
        for (const g of BGROUPS.torso)
          plus(g, [
            high ? 5 * Math.abs(thr) - 3 * Math.abs(wind) : 1.5 * Math.abs(thr),
            4 * wind - 4 * thr * big,
            (6 * wind - 7 * thr) * big * (info.cat ? 1.05 : 1),
          ]);
        if (info.cat) for (const g of BGROUPS.torso) plus(g, [0, -0.8 * x0 * k, 0]);
        neck(
          [
            a * 0.5 + 4 * load - 6 * Math.abs(wind) + 9 * Math.abs(thr),
            -4 * wind + 4 * thr,
            (-14 * wind + 14 * thr) * big,
          ],
          [a * 0.4 - 4 * Math.abs(wind) + 2 * Math.abs(thr), 0, -7 * wind + 8 * thr],
        );
        if (info.cat) neck([-16 * k, 0, 0], [15 * k, 0, 0]);
        let open = 0,
          snap = 0,
          shut = 1;
        if (long) {
          // Drache: Hals im S zurueck, Fluegel auf fuer Gleichgewicht und Drohung, im Schlag stoesst beides nach vorn; bite = der Kopf setzt nach und schnappt zu
          const cock = Math.abs(wind) * p,
            hit = Math.abs(thr) * p,
            tb = last + 0.36 * s,
            lunge = o.bite
              ? sm(last + 0.1 * s, tb - 0.02 * s, t) * (1 - sm(tb + 0.08 * s, Math.min(T, tb + 0.5 * s), t))
              : 0;
          open = sm(t0, tw - cut, t) * (1 - sm(down - 0.1 * s, Math.min(T, down + 0.45 * s), t));
          snap = o.bite ? sm(last + 0.08 * s, last + 0.22 * s, t) * (1 - sm(tb - 0.06 * s, tb, t)) : 0;
          neck([-30 * cock + 26 * hit + 46 * lunge, 0, 0], [28 * cock - 10 * hit - 26 * lunge, 0, 0]);
          plus('jaw', [27 * snap, 0, 0]);
          shut = o.bite ? 1 - sm(tb - 0.08 * s, tb, t) : 1;
          for (const c of 'lr') A['wing.' + c] = [0, 42 * open - 62 * hit, 0];
        }
        plus('jaw', [
          (info.cat ? (sit || n > 1 ? 0 : 12) : 26) *
            shut *
            sm(tw - 0.3 * s, tw, t) *
            (1 - sm(last + 0.12 * s, T - 0.06 * s, t)),
          0,
          0,
        ]);
        tails.forEach((g, i) => plus(g, [-a * lift(i), 0, (-8 * wind + 9 * thr) * (long ? 0.4 : 1)]));
        for (const c of 'lr')
          A['clav.' + c] = [14 * Math.max(0, dir(c) * thr) - 8 * Math.max(0, dir(c) * wind), 0, 0];
        const arm = len(sub(rest['arm.l'], rest['elbow.l'])) + len(sub(rest['elbow.l'], rest['hand.l'])),
          S0 = stand(),
          hand = c => {
            const K = ways[c];
            if (!K) return still('hand.' + c);
            const y = dir(c),
              off = high ? t0 + (c === e ? 0.02 : 0.06) * s : K[0][0] - 0.06 * s,
              on = high ? down + (c === e ? 0.09 : 0.04) * s : K.at(-1)[0] + 0.18 * s,
              w = sm(off, off + 0.2 * s, t) * (1 - sm(on - 0.26 * s, on - 0.01, t));
            if (w <= 0) return still('hand.' + c);
            const [az, el, rho, pit] = at(K, t),
              q = foot('hand', c, 0, pit * w, 0.06 * H * Math.sin(Math.PI * w)),
              d = [
                y * Math.sin(az * D) * Math.cos(el * D),
                Math.sin(el * D),
                Math.cos(az * D) * Math.cos(el * D),
              ].map(v => v * rho * arm);
            return {
              ...q,
              from: 'arm.' + c,
              off: d,
              w,
              yaw: qaxis([0, 1, 0], y * az * 0.6 * w),
              toe: -18 * w,
              pole: [y * 0.35 * w, -0.8 * w, -1],
              down: false,
            };
          };
        const move = sit
          ? { hipX: 0, hipZ: R.hipZ, hipY: R.hipY }
          : {
              hipX: (-side * 0.045 + 0.02 * thr) * H,
              hipZ:
                R.hipZ + (-0.04 * load + (high ? 0.04 : 0.06) * Math.abs(thr) - 0.035 * Math.abs(wind)) * H,
              hipY: R.hipY - (0.04 * load + 0.055 * soak * (high ? 1 : 0.4) + 0.02 * Math.abs(thr)) * H,
            };
        return {
          ...base,
          ...S0,
          ...(long && { fold: base.fold - Math.min(0.92, (high ? 0.85 : 0.62) * (0.6 + 0.4 * p)) * open }),
          ...(sit && { feet: R.feet }),
          hands: { l: hand('l'), r: hand('r') },
          angles: A,
          ...move,
        };
      },
    };
  }

  if (kind === 'rear') {
    // aufrichten auf die Hinterbeine, stehen oder mit den Vorderbeinen schlagen, wieder herunterkommen
    const hoof = info.hoof,
      P = clamp((hoof ? 50 : long ? 42 : info.flat ? 70 : 56) * (0.55 + 0.45 * p), 20, 76),
      bear = info.flat,
      rage = o.roar ? 1 : 0,
      jaw = o.jaw || 34 * rage,
      stay = o.stay,
      t0 = 0.2 * s,
      t1 = t0 + (bear ? 0.95 : 0.5) * s,
      t3 = T - 0.34 * s,
      t2 = Math.max(t1, t3 - 0.42 * s),
      deep = hoof ? 0.05 : lerp(0.13, 0.05, clamp((P - 40) / 26, 0, 1));
    return {
      ...out,
      quick: true,
      seat: stay,
      info: stay ? 'stays up, use loop' : `up at ${t1.toFixed(2)}s, front feet land at ${t3.toFixed(2)}s`,
      pose: u => {
        const t = u * T,
          up = stay ? 1 : sm(t0, t1, t),
          dn = stay ? 0 : clamp((t - t2) / (t3 - t2), 0, 1) ** 2,
          k = up * (1 - dn),
          load = stay ? 0 : sm(0, t0 * 0.8, t) * (1 - sm(t0 * 0.9, t0 + 0.25 * s, t)),
          soak = stay ? 0 : sm(t3 - 0.02 * s, t3 + 0.11 * s, t) * (1 - sm(t3 + 0.11 * s, T, t)),
          n = Math.max(1, Math.round((stay ? T : t2 - t1) / ((hoof ? 0.55 : rage ? 0.9 : 1.6) * s))),
          ph = stay ? 2 * Math.PI * n * u : (2 * Math.PI * n * (t - t1)) / Math.max(0.2, t2 - t1),
          on = stay ? 1 : sm(t1 - 0.1 * s, t1 + 0.2 * s, t) * (1 - sm(t2 - 0.2 * s, t2, t)),
          wob = on * Math.sin(ph),
          wob2 = on * Math.cos(ph),
          { A, plus, neck } = start(),
          R = raise(k, P, A, plus, deep),
          a = P * k;
        const beb = on * rage * (0.7 * Math.sin((t * 37) / s) + 0.5 * Math.sin((t * 61) / s));
        A.hips = [
          A.hips[0] + 5 * load + 0.8 * wob2 + 5 * rage * on,
          1.5 * wob * (hoof ? 0.4 : bear ? -2 : 1),
          0,
        ];
        for (const m of BGROUPS.torso) plus(m, [2 * load + 2 * soak, 0, hoof ? 0 : (bear ? 3 : 1.6) * wob]);
        neck(
          [
            a * (hoof ? 0.35 : 0.62) +
              7 * load -
              6 * soak -
              (bear ? 9 * on * (1 - rage) * (0.5 - 0.5 * Math.cos(2 * ph)) + 10 * rage * on : 0),
            0,
            (bear ? 13 - 7 * rage : 2.5) * wob,
          ],
          [a * (hoof ? 0.2 : 0.34) - 5 * load - 3 * soak, 0, (bear ? 15 - 7 * rage : 4) * wob],
        );
        plus('jaw', [
          jaw * (stay ? 1 : sm(t1 - 0.1 * s, t1 + 0.22 * s, t) * (1 - sm(t2 - 0.1 * s, t2 + 0.2 * s, t))) +
            1.5 * beb,
          0,
          0,
        ]);
        plus('head', [beb, 0, 0]);
        tails.forEach((m, i) => plus(m, [-a * lift(i), 0, 3 * wob]));
        const S0 = stand(),
          hands = {};
        for (const c of 'lr') {
          const y = c === 'l' ? 1 : -1,
            h = on * Math.sin(ph + (y > 0 ? 0 : Math.PI)),
            g = sm(t0 + 0.02 * s, t1, stay ? T : t),
            land = t3 + (y > 0 ? 0 : 0.05) * s,
            down = stay ? 1 : 1 - sm(land - Math.max(0.13, 0.17 * s), land - 0.01, t),
            off = t0 + (y > 0 ? 0.13 : 0.09) * s,
            r = stay ? 1 : g * (1 - sm(t2, land, t));
          A['arm.' + c] = [
            (hoof ? 36 : bear ? lerp(-54, -16, rage) : 6 + 10 * rage) * r +
              (hoof ? 26 : 5 + 11 * rage) * h +
              (stay ? 0 : 40 * r * dn),
            (hoof ? 0 : bear ? lerp(9, 48, rage) : 12 + 14 * rage) * r,
            0,
          ];
          A['elbow.' + c] = [
            (hoof ? 62 : bear ? lerp(30, 40, rage) : 62) * r - (hoof ? 30 : 5 + 16 * rage) * h,
            0,
            0,
          ];
          A['hand.' + c] = [-(hoof ? 74 : bear ? lerp(34, 20, rage) : 84) * r + (hoof ? 26 : 6) * h, 0, 0];
          A['paw.' + c] = [-(hoof ? 30 : 24) * r, 0, 0];
          const fly = stay || (t > off && t < land);
          hands[c] = {
            ...foot(
              'hand',
              c,
              0,
              0,
              fly
                ? t > t2 && !stay
                  ? Math.min(0.24, 0.72 * Math.sin(P * k * D)) * H
                  : 0.14 * H * (stay ? 1 : Math.min(1, (t - off) / (0.1 * s)))
                : 0,
            ),
            air: fly ? (stay ? 1 : Math.min(sm(off, off + Math.max(0.13, 0.16 * s), t), down)) : 0,
          };
        }
        return {
          ...base,
          ...S0,
          hands,
          fold: base.fold - 0.8 * k,
          angles: A,
          hipX: (bear ? -0.035 : 0.006) * H * wob,
          hipZ: R.hipZ - 0.04 * load * H,
          hipY: R.hipY - (0.05 * load + 0.07 * soak) * H,
        };
      },
    };
  }

  if (kind === 'howl') {
    // kurz sammeln, Kopf in den Nacken, langer Ton mit leichtem Beben, langsam zurueck
    const t1 = 0.12 * T,
      t2 = t1 + 0.75 * s,
      t3 = T - 0.9 * s;
    return {
      ...out,
      balance: true,
      info: `mouth opens at ${t2.toFixed(2)}s, tone until ${t3.toFixed(2)}s`,
      pose: u => {
        const t = u * T,
          d = sm(0, t1, t) * (1 - sm(t1, t2, t)),
          k = d_ =>
            sm(t1 + d_ * s, t2 + d_ * s, t) *
            (1 - sm(t3 + d_ * s, T - 0.12 * s + d_ * s, t)) *
            Math.min(1.2, p),
          a = k(0),
          h = k(0.1),
          q = sm(t2, t2 + 0.3 * s, t) * (1 - sm(t3 - 0.1 * s, t3 + 0.3 * s, t)),
          wob = q * o.sway * Math.sin((2 * Math.PI * (t - t2)) / (1.7 * s)),
          beb = q * (0.5 * Math.sin((t * 33) / s) + 0.3 * Math.sin((t * 52) / s)),
          { A, plus, neck } = start(),
          n = N.length;
        N.forEach((k_, i) => plus(k_, [(12 * d - (long ? 60 : 46) * a) / n, 1.5 * wob, 2 * wob]));
        plus('head', [8 * d - 26 * h + beb, 2 * wob, 5 * wob]);
        plus('jaw', [
          (info.hoof ? 13 : 24) * q * (0.88 + 0.12 * Math.cos((2 * Math.PI * (t - t2)) / (0.9 * s))) + beb,
          0,
          0,
        ]);
        plus('hips', [-3 * Math.min(1, a) + 2 * d, 0, 0]);
        plus('spine1', [-1.5 * a, 0, 0]);
        plus('spine2', [-2 * a, 0, 0]);
        tails.forEach((x, i) => plus(x, [(i ? 1 : 6) * a, 0, 0]));
        return { ...base, ...stand(), angles: A, hipZ: -0.02 * H * a, hipY: base.hipY - 0.012 * H * (a + d) };
      },
    };
  }

  if (kind === 'shake') {
    // Fell schuetteln: Beine stemmen, Kopf senken, die Drehung laeuft vom Kopf ueber den Rumpf in den Schwanz und klingt aus
    const f = ((info.hoof ? 3.4 : info.flat ? 3 : info.cat ? 4 : 4.4) / Math.sqrt(s)) * 0.95,
      t0 = 0.16 * T,
      t1 = 0.74 * T,
      run = [...BGROUPS.torso].reverse().filter(n => rest[n]);
    return {
      ...out,
      balance: true,
      info: `shakes ${t0.toFixed(2)}-${t1.toFixed(2)}s, runs from head to tail`,
      pose: u => {
        const t = u * T,
          d = sm(0, t0 * 1.2, t) * (1 - sm(t1, T - 0.04 * s, t)),
          W = (lag, m) =>
            m *
            Math.min(1.3, p) *
            sm(t0 + lag, t0 + lag + 0.28 * s, t) *
            (1 - sm(t1 - 0.3 * s + lag, t1 + 0.2 * s + lag, t)) *
            Math.sin(2 * Math.PI * f * (t - t0 - lag)),
          L = 0.1 * (T > 2 ? 1.4 : 1) * s,
          { A, plus, neck } = start(),
          n = N.length;
        N.forEach((k, i) =>
          plus(k, [(16 * d) / n, W(0.03 * s * (n - i), 17 / n), W(0.03 * s * (n - i) + 0.04 * s, 9 / n)]),
        );
        plus('head', [2 * d, W(0, (info.hoof ? 24 : info.cat ? 25 : 32) / Math.max(1, p)), W(0.02 * s, 8)]);
        run.forEach((k, i) =>
          plus(k, [
            2 * d,
            W(L * (0.6 + i * 0.5), (i ? (info.hoof ? 4.6 : 5.5) : 3.5) + (run.length - 1 - i ? 0 : 2)),
            W(L * (0.6 + i * 0.5), 1.5),
          ]),
        );
        plus('hips', [1.5 * d, W(L * 2.1, info.hoof ? 6 : 9), W(L * 2.1, info.hoof ? 3 : 6)]);
        plus('spine', [0, -W(L * 2.1, info.hoof ? 0 : 6), -W(L * 2.1, info.hoof ? 3 : 6)]); // Der Hintern schwingt, die Brust bleibt ueber den Vorderbeinen

        tails.forEach((k, i) =>
          plus(k, [
            (i ? 0 : -10) * d,
            0,
            W(L * (2.4 + i * 0.35), 17 / Math.max(1, p) / Math.sqrt(tails.length / 5)),
          ]),
        );
        plus('jaw', [2 * d, 0, 0]);
        return {
          ...base,
          ...stand(),
          angles: A,
          hipX: W(L * 2.1, (info.hoof ? 0.012 : 0.026) * H),
          hipZ: -0.02 * H * d,
          hipY: base.hipY - 0.075 * H * d,
        };
      },
    };
  }

  if (kind === 'eat' && info.cat) {
    // Katze frisst geduckt: Hinterhand sitzt tief, Kopf ruhig ueber dem Futter, kleine Bissen; dazwischen hebt sie den Kopf ein Stueck und kaut
    const rounds = Math.max(1, Math.round(T / 4)),
      nib = 4,
      chew = rounds * Math.round(T / rounds / 0.42);
    return {
      ...out,
      balance: true,
      squat: true,
      info: `crouched, muzzle at the ground, looks up while chewing ${rounds}x, use loop`,
      pose: u => {
        const w = 2 * Math.PI * u,
          q = (u * rounds) % 1,
          up = sm(0.6, 0.74, q) * (1 - sm(0.86, 0.99, q)),
          at = clamp(q / 0.6, 0, 1),
          dip = (0.5 - 0.5 * Math.cos(2 * Math.PI * nib * at)) * (q < 0.6 ? 1 : 0),
          side = o.sway * Math.sin(w),
          br = Math.sin(2 * Math.PI * u * Math.max(1, Math.round(T / 2))),
          { A, plus, neck } = start();
        neck(
          [4 - 8 * up, 0, 3 * side],
          [10 + 5 * dip - 8 * up, 2.5 * side, 4 * o.sway * Math.sin(w - 0.6) * (1 + up)],
        );
        plus('jaw', [5 * (0.5 - 0.5 * Math.cos(2 * Math.PI * chew * u)) + 3 * dip, 0, 0]);
        plus('hips', [-3 - 0.4 * br, 0, 0.8 * side]);
        plus('spine1', [4 + 0.7 * br, 0, 0]);
        plus('spine2', [6 + 0.4 * br, 0, 0]);
        tails.forEach((k, i) => plus(k, [i ? 1 : -4, 0, 6 + 4 * Math.sin(w - 0.7 * i)]));
        const F = c => foot('foot', c, 0.02 * H, 44),
          J = c => foot('hand', c, c === 'l' ? 0.02 * H : 0, 0);
        return {
          ...base,
          angles: A,
          nod: 1 - 0.1 * dip - 0.42 * up,
          shift: Object.fromEntries(
            [...'lr'].flatMap(c => [
              ['leg.' + c, [0, 0.1 * H, 0]],
              ['clav.' + c, [0, 0.13 * H, 0]],
            ]),
          ),
          hipX: 0.006 * H * side,
          hipZ: 0.03 * H,
          hipY: base.hipY - (0.34 - 0.006 * br) * H,
          feet: { l: F('l'), r: F('r') },
          hands: { l: J('l'), r: J('r') },
        };
      },
    };
  }

  if (kind === 'eat') {
    // Fressen am Boden: Maul bleibt unten, Kiefer kaut, ein kurzer Ruck reisst jeden Bissen ab, der Kopf wandert zur Seite
    const bites = Math.max(1, Math.round(T / (1.35 * s))),
      chew = bites * 3,
      [deep, dip, drop, fwd] = long
        ? [30, 1, 0.01, 0.02]
        : info.hoof
          ? [46, 1, 0.01, 0.02]
          : info.flat
            ? [12, 15, 0.14, 0.14]
            : [16, 13, 0.1, 0.12]; // Hals, Rumpf vorn tief, Huefte tief, Gewicht nach vorn
    return {
      ...out,
      balance: true,
      info: `muzzle at the ground, ${bites} bites, use loop`,
      pose: u => {
        const w = 2 * Math.PI * u,
          q = (u * bites) % 1,
          tug = Math.sin(Math.PI * clamp(q / 0.24, 0, 1)) ** 2,
          side = o.sway * Math.sin(w),
          { A, plus, neck } = start();
        neck([deep, 0, 9 * side], [-(info.hoof ? 14 : 6) - 6 * tug, 4 * tug, 5 * o.sway * Math.sin(w - 0.5)]);
        plus('jaw', [
          (info.hoof ? 7 : 11) * (0.5 - 0.5 * Math.cos(2 * Math.PI * chew * u)) * (1 - tug),
          0,
          0,
        ]);
        if (info.hoof) plus('jaw', [0, 0, 2.5 * Math.sin(2 * Math.PI * chew * u)]);
        plus('hips', [dip, 0, 1.5 * side]);
        plus('spine2', [dip * 0.5, 0, 0]);
        tails.forEach((k, i) => plus(k, [0, 0, (long ? 2 : 6) * Math.sin(w - 0.35 * i)]));
        return {
          ...base,
          ...stand(),
          angles: A,
          nod: 1 - 0.1 * tug,
          hipX: 0.012 * H * side,
          hipZ: fwd * H,
          hipY: base.hipY - drop * H,
        };
      },
    };
  }

  if (kind === 'death' && long && !o.side) {
    // grosse Tiere mit langem Hals: Kopf reisst hoch, ein Vorderbein gibt nach, die Brust schlaegt auf, dann die Hinterhand, der Hals peitscht nach und schlaegt auf, Fluegel fallen offen zu Boden; rear = letztes Aufbaeumen, dann nach vorn herunter
    const x = o.right ? -1 : 1,
      up1 = o.rear,
      ta = (up1 ? 0.4 : 0.24) * T,
      tb = Math.min(ta + 0.52 * s, 0.6 * T),
      tc = tb + 0.16 * s,
      td = Math.min(tc + 0.38 * s, 0.84 * T),
      fall = (a, b, t) => clamp((t - a) / (b - a), 0, 1) ** 2,
      kick = (t, at, m, f = 13) =>
        t > at ? Math.exp((-(t - at) * 6) / s) * Math.sin(((t - at) * f) / s) * m : 0,
      P = 40 * clamp(0.5 + 0.5 * p, 0.6, 1.3);
    return {
      ...out,
      seat: true,
      collapse: true,
      info: `chest hits the ground at ${tb.toFixed(2)}s, head at ${td.toFixed(2)}s, stays down`,
      pose: u => {
        const t = u * T,
          jerk = sm(0, 0.14 * s, t) * (1 - sm(0.16 * s, 0.6 * s, t)),
          up = sm(0, ta * 0.75, t) * (1 - sm(ta, tb, t)),
          k = up1 ? sm(0.12 * T, ta * 0.85, t) * (1 - fall(ta * 0.97, tb, t)) : 0,
          sway = up1 ? 0 : sm(0.1 * T, ta, t) * (1 - sm(ta, tb, t)),
          wf = fall(up1 ? ta : ta * 0.95, tb, t),
          wh = fall(ta + 0.22 * s, tc, t),
          w = (wf + wh) / 2,
          whip = sm(tb - 0.1 * s, tb + 0.12 * s, t) * (1 - sm(tb + 0.14 * s, td, t)),
          e = fall(tb + 0.16 * s, td, t),
          roll = sm(tb, td, t),
          limp = fall(tb - 0.1 * s, td + 0.1 * s, t),
          soft = sm(td, T, t),
          twitch = Math.sin(Math.PI * clamp((t - lerp(td, T, 0.3)) / (0.6 * (T - td)), 0, 1)) ** 2,
          { A, plus, neck } = start(),
          n = N.length;
        const R = k > 0 ? raise(k, P, A, plus, 0.05) : { hipZ: 0, hipY: base.hipY },
          a = P * k;
        plus('hips', [
          -3 * up * (1 - k) + 16 * (wf - wh) * (1 - k) + kick(t, tc, 2),
          -x * (5 * sway + 11 * roll) + x * kick(t, tb, 3),
          x * 3 * sway,
        ]);
        for (const m of BGROUPS.torso) plus(m, [-2 * jerk, -x * sway, x * (3 * roll + 1.5 * sway)]);
        N.forEach((m, i) =>
          plus(m, [
            -(i < 2 ? 15 : 7) * Math.max(jerk, 0.8 * up) * p * (up1 ? 0.5 : 1) +
              (a * 0.55) / n +
              8 * wf * (1 - e) * (1 - whip) -
              13 * whip +
              kick(t, td, -2.5),
            0,
            x * (-5 * sway * Math.cos(i) + 5 * whip + [9, 14, 15, 11][i] * e),
          ]),
        );
        plus('head', [
          -15 * jerk + a * 0.2 + 14 * wf * (1 - e) - 10 * whip + kick(t, td, -6),
          x * 14 * e,
          x * (-8 * sway + 10 * e),
        ]);
        plus('jaw', [30 * Math.max(sm(0, 0.12 * s, t) * (1 - sm(ta, tb, t)), whip * 0.8) + 12 * soft, 0, 0]);
        tails.forEach((m, i) => {
          const q = sm(tb + 0.03 * i * s, td + 0.05 * i * s, t);
          plus(m, [
            -(i < 3 ? 7 : 2) * up * p * (1 - k) - a * lift(i),
            0,
            x *
              (6 * Math.sin(i * 0.9 - (t * 6) / s) * Math.max(up, 0.4 * whip) -
                (i < 4 ? 6 : 10) * q +
                (i > 3 ? 9 : 0) * twitch),
          ]);
        });
        const F = c => {
            const y = c === 'l' ? 1 : -1,
              under = y === x;
            return foot(
              'foot',
              c,
              (under ? 0.34 : 0.29) * H * wh,
              62 * wh,
              0.03 * H * Math.sin(Math.PI * wh),
              y * (under ? 0.04 : 0.09) * H * wh,
            );
          },
          off = t0 => t0 + 0.1 * s,
          J = c => {
            const y = c === 'l' ? 1 : -1,
              under = y === x,
              d = under || up1 ? 0 : 0.13 * s,
              g = fall(ta * 0.95 + d, tb + 0.4 * d, t),
              f = {
                ...foot(
                  'hand',
                  c,
                  (under ? 0.22 : 0.44) * H * g,
                  66 * g,
                  0.05 * H * Math.sin(Math.PI * g),
                  y * (under ? 0.04 : 0.1) * H * g,
                ),
                pole: [y * 0.55 * g, -0.8 * g, -1],
              };
            if (up1 && k > 0) {
              f.air = t < ta ? sm(0, 0.25, k) : 1 - sm(tb - 0.3 * s, tb - 0.08 * s, t);
              f.p = add(f.p, [0, Math.min(0.24, 0.72 * Math.sin(a * D)) * H, 0]);
            }
            return f;
          };
        if (up1)
          for (const c of 'lr') {
            const h = Math.sin((t * 9) / s + (c === 'l' ? 0 : 1.6));
            A['arm.' + c] = [(-10 + 14 * h) * k, 14 * k, 0];
            A['elbow.' + c] = [(46 - 8 * h) * k, 0, 0];
            A['hand.' + c] = [-60 * k, 0, 0];
            A['paw.' + c] = [-20 * k, 0, 0];
          }
        const open = lerp(0.8 * sm(0, 0.16 * s, t), 1, sm(ta * 0.5, ta, t));
        return {
          ...base,
          angles: A,
          fold: clamp(base.fold - (0.72 * open + 0.08 * k) * Math.min(1.2, p) + 0.16 * limp, 0.12, 1),
          limp,
          lie: 0,
          belly: Math.min(1, w * 1.02),
          nod: e * (1 - 0.12 * kick(t, td, 1)),
          shift: Object.fromEntries(
            [...'lr'].flatMap(c => [
              ['clav.' + c, [0, (info.cat ? 0.12 : 0.15) * w * H, 0]],
              ['leg.' + c, [0, 0.11 * w * H, 0]],
            ]),
          ),
          hipX: x * (0.05 * sway + 0.04 * roll) * H,
          hipZ: R.hipZ * (1 - wf) + (-0.04 * jerk + 0.12 * w) * H,
          hipY:
            lerp(R.hipY, base.hipY, wf) - (0.05 * sway + 0.56 * w - Math.max(0, kick(t, tb, 0.05, 16))) * H,
          feet: { l: F('l'), r: F('r') },
          hands: { l: J('l'), r: J('r') },
        };
      },
    };
  }

  if (kind === 'death') {
    // Beine knicken ein, der Koerper kippt auf die Seite, Kopf schlaegt zuletzt auf
    const x = o.right ? -1 : 1,
      t1 = 0.34 * T,
      t2 = 0.62 * T,
      bounce = t => {
        const q = t - t2;
        return q > 0 ? Math.exp((-q * 9) / s) * Math.sin((q * 16) / s) : 0;
      };
    return {
      ...out,
      falls: 'side',
      info: `body hits the ground at ${t2.toFixed(2)}s, stays down`,
      pose: u => {
        const t = u * T,
          a = sm(0, t1, t),
          r = sm(t1 * 0.55, t2, t) ** 1.35,
          l = sm(t1 * 0.7, t2 + 0.06 * T, t) ** 1.5,
          soft = sm(t2 * 0.8, T * 0.92, t),
          { A, plus, neck } = start(),
          side = 88 * r - 5 * bounce(t);
        A.hips = [6 * a * (1 - r), -x * side, 0];
        for (const n of BGROUPS.torso) plus(n, [2 * soft, 0, x * 2 * soft]);
        neck(
          [18 * a * (1 - r) - 8 * soft, x * (16 * Math.sin(Math.PI * r) - 7 * l), 0],
          [14 * a * (1 - soft), x * (8 * Math.sin(Math.PI * l) - 3 * soft), 0],
        );
        plus('jaw', [(info.hoof ? 5 : 13) * soft, 0, 0]);
        tails.forEach((n, i) =>
          plus(n, [(i ? 1 : -4) * soft, x * (i < 1 ? 6 : 1.5) * l * (long ? 0.5 : 1), 0]),
        );
        const tuck = Math.sin(Math.PI * sm(t1 * -0.4, t2 + 0.1 * T, t));
        const lag = (d, m = 1) => sm(t1 * 0.75 + d * T, t2 + (0.1 + d) * T, t) * m;
        for (const c of 'lr') {
          const under = (c === 'l') === x < 0,
            q = under ? 0 : 0.04,
            w = under ? 3 : -9; // liegende Beine: locker nach vorn, das obere sinkt herab
          A['arm.' + c] = [22 * lag(q) - 8 * soft, w * (soft + tuck), 0];
          A['elbow.' + c] = [26 * lag(q) - 6 * soft + 48 * tuck, 0, 0];
          A['hand.' + c] = [-52 * lag(q) - 30 * tuck, 0, 0];
          A['paw.' + c] = [-20 * lag(q), 0, 0];
          A['leg.' + c] = [8 * lag(q) + 30 * tuck + (under ? 6 : 0) * soft, w * (soft + tuck), 0];
          A['knee.' + c] = [10 * lag(q) + 42 * tuck, 0, 0];
          A['foot.' + c] = [-14 * lag(q) + 40 * tuck, 0, 0];
          A['toe.' + c] = [-22 * lag(q), 0, 0];
        }
        const F = c => foot('foot', c, -0.02 * H * a, 0),
          J = c => foot('hand', c, 0, 0);
        return {
          ...base,
          angles: A,
          fold: long
            ? Object.fromEntries(
                [...'lr'].map(c => [
                  c,
                  (c === 'l') === x > 0
                    ? base.fold
                    : base.fold - 0.5 * Math.sin(Math.PI * sm(t1 * 0.4, t2 + 0.5 * s, t)) - 0.1 * soft,
                ]),
              )
            : base.fold - 0.16 * Math.sin(Math.PI * r) + 0.04 * soft,
          air: sm(t1 * 0.5, t1 * 1.25, t),
          lie: l,
          hipX: x * 0.3 * H * r,
          hipZ: 0.03 * a * H,
          hipY: base.hipY - 0.1 * a * H - 0.42 * H * r,
          feet: { l: F('l'), r: F('r') },
          hands: { l: J('l'), r: J('r') },
        };
      },
    };
  }

  if (kind === 'jump') {
    // hinten einsinken, vorn abheben, Hinterbeine strecken, vorn landen, Hinterbeine setzen nach, vorn einen Schritt nachfassen
    const hoof = info.hoof,
      stiff = hoof || info.lift < 1,
      h = o.height ?? (o.rise ?? (info.cat ? 0.4 : 0.55)) * H,
      half = (rest['arm.l'][2] - rest['leg.l'][2]) / 2,
      big = clamp(h / (0.5 * H), 0.55, 1.1),
      cat = info.cat,
      far = o.forward ?? (cat ? (o.reach ?? 2.7) : 0) * H,
      up1 = cat
        ? clamp(((0.42 + 0.1 * sm(0.5, 1, h / H)) * Math.atan2(4 * h, far)) / D, 9, 31)
        : (stiff ? 17 : 25) * big,
      dn1 = cat ? clamp(up1 * 0.8, 12, 24) : (stiff ? 11 : 16) * big,
      low =
        (hoof ? 0.07 : stiff ? 0.1 : cat ? 0.37 : 0.17) * H * clamp(Math.sqrt(big), 0.8, cat ? 0.96 : 1.1),
      soft = low * (hoof ? 0.4 : cat ? 0.5 : 0.5);
    const c1 = half * Math.sin(up1 * D) + 0.02 * H,
      c2 = half * Math.sin(dn1 * D) - 0.045 * H,
      rise = Math.max(h - c1, 0.1 * H),
      vy = Math.sqrt(2 * G * rise),
      v2 = Math.sqrt(2 * G * (c1 + rise - c2)),
      Tf = (vy + v2) / G,
      d1 = Math.max(0.15, clamp(((cat ? 2.5 : 2) * (c1 + low)) / vy, 0.18 * s, (cat ? 0.42 : 0.3) * s)); // Schwerpunkt: c1 beim Abheben, c2 beim Aufsetzen, dazwischen freier Fall
    const dist =
        o.forward ??
        (o.reach && o.height == null
          ? o.reach * H
          : (hoof ? 1.4 : cat ? 2.7 : 1.9) * H * Math.sqrt(h / (0.55 * H))),
      e1 = Math.min(dist * 0.15, (hoof ? 0.13 : 0.2) * H),
      e2 = Math.min(dist * 0.15, (hoof ? 0.2 : 0.34) * H),
      vx = (dist - e1 - e2) / Tf,
      tb = Math.max(0.3 * s, (2 * e2) / vx),
      min = Tf + d1 + 0.5 * s;
    if (vx > 3 * Math.sqrt(H * G))
      throw new Error(
        `jump ${h.toFixed(1)}m high lands at most ${((3 * Math.sqrt(H * G) * Tf) / 0.7).toFixed(1)}m forward, raise height`,
      );
    if (T < min - 0.005)
      throw new Error(`jump ${h.toFixed(1)}m high needs at least ${(Math.ceil(min * 20) / 20).toFixed(2)}s`);
    const spare = T - Tf - d1,
      tc = clamp(spare * (cat ? 0.55 : 0.4), 0.2 * s, (cat ? 1.6 : 0.5) * s),
      t1 = tc + d1,
      t2 = t1 + Tf,
      th = t2 + 0.12 * s,
      tl = Math.max(0.14, (cat ? 0.26 : 0.18) * s),
      x1 = e1,
      x2 = x1 + vx * Tf,
      print = cat
        ? Math.min(dist, x2 + 0.45 * e2)
        : Math.min(dist, x2 + clamp(((hoof ? 0.045 : 0.12) * vx) / Math.sqrt(H * G), 0.04, 0.2) * H),
      herm = (a, b, va, vb, x) => {
        x = clamp(x, 0, 1);
        const q = x * x,
          w = q * x;
        return a * (2 * w - 3 * q + 1) + va * (w - 2 * q + x) + b * (3 * q - 2 * w) + vb * (w - q);
      };
    const y = t =>
      t < tc
        ? -low * sm(0, tc * 0.9, t)
        : t < t1
          ? herm(-low, c1, 0, Math.min(vy * d1, 2.8 * (c1 + low)), (t - tc) / d1)
          : t < t2
            ? c1 + vy * (t - t1) - (G / 2) * (t - t1) ** 2
            : t < t2 + tl
              ? herm(c2, -soft, -Math.min(v2 * tl, 2.6 * (c2 + soft)), 0, (t - t2) / tl)
              : -soft * (1 - sm(t2 + tl, T - 0.06 * s, t));
    const bk = (cat ? 0.11 : 0.05) * H,
      x = t =>
        t < tc
          ? -bk * sm(0, tc, t)
          : t < t1
            ? herm(-bk, x1, 0, Math.min(vx * d1, 2.8 * (x1 + bk)), (t - tc) / d1)
            : t < t2
              ? x1 + vx * (t - t1)
              : herm(x2, dist, Math.min(vx * tb, 2.8 * e2), 0, (t - t2) / tb),
      tilt = t =>
        (cat ? -7 : -5) * sm(0, tc, t) * (1 - sm(tc, t1, t)) -
        up1 * sm(tc + 0.05 * d1, t1, t) +
        (up1 + dn1) * sm(t1 + 0.08 * Tf, t2 - 0.05 * Tf, t) -
        dn1 * sm(t2, th + 0.12 * s, t);
    return {
      ...out,
      jump: true,
      info: `airborne ${Tf.toFixed(2)}s at t=${t1.toFixed(2)}-${t2.toFixed(2)}, ${dist.toFixed(2)}m forward`,
      forward: dist,
      pose: u => {
        const t = u * T,
          A1 = T - t2,
          crouch = sm(0, tc * 0.9, t) * (1 - sm(tc, t1, t)),
          reach = sm(tc, t1, t) * (1 - sm(t1 + 0.3 * Tf, t1 + 0.75 * Tf, t)),
          gather = sm(t2 - 0.02 * s, th + 0.06 * s, t) * (1 - sm(th + 0.1 * s, th + 0.5 * s, t)),
          soak = sm(t2, t2 + tl, t) * (1 - sm(t2 + tl, T - 0.05 * s, t)),
          { A, plus, neck } = start(),
          pitch = tilt(t),
          arc = cat ? 7 * sm(t1 + 0.3 * Tf, t1 + 0.62 * Tf, t) * (1 - sm(t1 + 0.72 * Tf, t2, t)) : 0,
          wig = cat
            ? sm(0.38 * tc, 0.5 * tc, t) *
              (1 - sm(0.9 * tc, tc, t)) *
              Math.sin((2 * Math.PI * (t - 0.38 * tc)) / (0.5 * s))
            : 0,
          k = hoof ? 0.5 : info.flat ? 0.1 : stiff ? 0.4 : 1;
        A.hips = [pitch - 13 * gather * k, 6 * wig, 9 * wig];
        for (const n of BGROUPS.torso)
          plus(n, [
            ((cat ? 7 : 4) * crouch - (cat ? 0.3 * up1 : 5) * reach + (cat ? 15 : 9) * gather + arc) * k,
            -2 * wig,
            -3 * wig,
          ]);
        neck(
          [-pitch * 0.6 + 7 * crouch + (cat ? 0.75 * up1 : 6) * reach - 8 * gather * k + 5 * soak, 0, 0],
          [-pitch * 0.35 - 5 * crouch - (cat ? 2 : 6) * reach - 6 * gather * k - 2 * soak, 0, 0],
        );
        const wag = sm(tc, t1, t) * (1 - sm(t1 + 0.2 * Tf, t2, t)),
          brake = sm(t2 - 0.3 * Tf, t2, t) * (1 - sm(th, T - 0.1 * s, t));
        tails.forEach((n, i) =>
          plus(n, [
            (i ? 2 : 1) *
              (long ? 0.5 : 1) *
              ((long ? 2 : 5) * crouch - (long ? 4 : 8) * wag + (long ? -5 : 4) * brake),
            0,
            -4 * wig,
          ]),
        );
        const feet = {},
          hands = {};
        for (const e of 'lr') {
          const q = e === 'l' ? 0.05 : 0,
            off = tc + ((cat ? 0.42 : 0.3) + q) * d1,
            on = t2 + q * 0.6 * s,
            onH = th + (e === 'l' ? 0 : 0.045) * s,
            r = sm(off, t1 + 0.25 * Tf, t),
            l = sm(t1 + (0.42 + q) * Tf, on, t),
            a = sm(t1 + 0.3 * Tf, onH - 0.02 * s, t),
            fold = sm(t1 + 0.25 * Tf, t1 + 0.7 * Tf, t) * (1 - sm(t1 + 0.75 * Tf, onH, t));
          if (cat) {
            const v = sm(t1 - 0.35 * d1, t1 + 0.3 * Tf, t),
              g = 1 - v;
            A['arm.' + e] = [30 * r * g + (e === 'l' ? 74 : 66) * v, 0, 0];
            A['elbow.' + e] = [48 * r * g - 4 * v, 0, 0];
            A['hand.' + e] = [-52 * r * g - 34 * v, 0, 0];
            A['paw.' + e] = [-22 * r * g - 12 * v, 0, 0];
          } // Katze: Vorderpfoten gleich lang nach vorn strecken
          else {
            A['arm.' + e] = [(hoof ? 30 : 34) * r * (1 - l) * big + (hoof ? 26 : 34) * l, 0, 0];
            A['elbow.' + e] = [56 * r * (1 - l) * big - 6 * l, 0, 0];
            A['hand.' + e] = [-78 * r * (1 - l) * big - 6 * l, 0, 0];
            A['paw.' + e] = [-30 * r * (1 - l) + 10 * l, 0, 0];
          }
          A['leg.' + e] = [lerp(hoof ? -34 : -40, hoof ? 26 : info.flat ? 14 : 34, a), 0, 0];
          A['knee.' + e] = [lerp(-26, 6, a) + (info.flat ? 58 : 46) * fold, 0, 0];
          A['foot.' + e] = [lerp(-30, 0, a) - 44 * fold, 0, 0];
          A['toe.' + e] = [-30 * (1 - a), 0, 0];
          const s0 = t2 + (e === 'l' ? (cat ? 0.24 : 0.38) : cat ? 0.4 : 0.56) * A1,
            s1 = s0 + 0.42 * A1,
            step = sm(s0, s1, t),
            air = sm(off, off + Math.max(0.1, 0.5 * d1), t) * (1 - sm(on - 0.3 * Tf, on - 0.02, t)),
            airH = sm(t1 - 0.01, t1 + 0.3 * Tf, t) * (1 - sm(onH - 0.13 * s, onH - 0.01, t)),
            late = t > (t1 + t2) / 2,
            body = x(t);
          const up = late
              ? (t < on
                  ? clamp(y(Math.min(t, t2)) - c2, 0, 0.22 * H) + 0.05 * H * (1 - sm(on - 0.2 * s, on, t))
                  : 0) +
                (hoof ? 0.05 : 0.06) * H * Math.sin(Math.PI * step) ** 1.5
              : 0.3 * H * sm(off, t1, t),
            upH = late ? 0.22 * H * (1 - sm(onH - 0.16 * s, onH, t)) : Math.max(0, y(t) - c1);
          hands[e] = {
            ...foot(
              'hand',
              e,
              late
                ? print + Math.min(0, body - x2) * (t < on ? 1 : 0) + (dist - print) * step
                : t < off
                  ? 0
                  : body - x(off),
              late
                ? -46 * clamp((body - lerp(print, dist, step)) / H, -0.3, 0.4) +
                    (hoof ? -4 : 8) * Math.sin(Math.PI * step)
                : 0,
              up,
            ),
            air: t < off ? 0 : air,
          };
          feet[e] = {
            ...foot(
              'foot',
              e,
              late ? dist + Math.min(0, body - x(onH)) * (t < onH ? 1 : 0) : t > t1 ? body - x1 : 0,
              late
                ? 0
                : (cat
                    ? ((46 * low) / (0.37 * H)) * sm(0.1 * tc, tc * 0.9, t) * (1 - sm(tc, tc + 0.5 * d1, t))
                    : 0) -
                    (hoof ? 30 : cat ? 56 : 42) * sm(tc + 0.35 * d1, t1, t),
              upH,
            ),
            air: airH,
          };
        }
        return {
          ...base,
          angles: A,
          fold: base.fold - 0.3 * reach,
          air: Math.max(...[...'lr'].map(e => Math.min(feet[e].air, hands[e].air))),
          shift: cat
            ? Object.fromEntries(
                [...'lr'].flatMap(c => [
                  ['leg.' + c, [0, 0.11 * H * sm(0, tc * 0.9, t) * (1 - sm(tc, tc + 0.7 * d1, t)), 0]],
                  [
                    'clav.' + c,
                    [
                      0,
                      0.19 * H * Math.max(sm(0, tc * 0.9, t) * (1 - sm(tc, tc + 0.6 * d1, t)), 0.6 * soak),
                      0,
                    ],
                  ],
                ]),
              )
            : undefined,
          hipX: 0.012 * wig * H,
          hipZ: x(t) + half * (1 - Math.cos(pitch * D)),
          hipY: base.hipY + y(t) + half * Math.sin(pitch * D),
          feet,
          hands,
        };
      },
    };
  }

  // Sitzen und Liegen: Ziel ist eine Haltung, der Weg dorthin gleitet; back = wieder aufstehen
  const flat = info.flat,
    lie = kind === 'lie',
    R = v => (o.stay ? 1 : o.back ? 1 - v : v),
    tb = sub(rest['toe.l'], rest['foot.l']),
    wide = (0.02 + (flat ? (lie ? 0.16 : 0.09) : lie ? (long ? 0.04 : 0.075) : 0.02)) * H;
  // Wo liegen Fesseln, wenn die Beine gefaltet sind? Aus den Knochenlaengen, damit es auch fuer lange oder kurze Beine passt
  const bone = (a, b) => len(sub(rest[a + '.l'], rest[b + '.l'])),
    hind = info.hoof
      ? (rest['leg.l'][2] +
          0.85 * bone('leg', 'knee') -
          0.88 * bone('knee', 'foot') +
          bone('foot', 'toe') -
          rest['toe.l'][2]) /
        H
      : 0,
    fore = info.hoof
      ? (rest['arm.l'][2] -
          0.85 * bone('arm', 'elbow') +
          0.85 * bone('elbow', 'hand') -
          bone('hand', 'paw') -
          rest['paw.l'][2]) /
        H
      : 0,
    sink = n => rest[n][1] / H,
    glide = info.hoof
      ? Math.max(0.1, (rest.hips[1] - rest['arm.l'][1] + bone('elbow', 'hand')) / H - 0.3488)
      : 0;
  const tuck = (c, w) => {
    const x = c === 'l' ? 1 : -1;
    w = clamp(w * 1.08 - (x > 0 ? 0.08 * (1 - w) : 0), 0, 1);
    return {
      ...foot(
        'foot',
        c,
        (hind + (x > 0 ? 0.045 : 0.03) + (lie ? 0 : 0.05)) * H * (o.back ? w : sm(0, 0.8, w)),
        (lie ? 86 : 74) * w,
        (-(sink('toe.l') - 0.03) * w ** 1.5 + 0.05 * (o.back && lie ? 2 : 1) * Math.sin(Math.PI * w)) * H,
        x * 0.035 * H * w,
      ),
      toe: (lie ? -86 : -74) * w + 56 * w ** 3,
      pole: [x * 0.36 * w ** 2, 0.2 * w, 1],
    };
  }; // Hinterbein eines Huftiers unter den Rumpf gefaltet
  return {
    ...out,
    falls: undefined,
    seat: true,
    info: `${o.stay ? 'stays down and breathes, use loop' : o.back ? 'gets up, ends like idle' : `ends ${lie ? 'lying' : 'sitting'}, go on with \`${kind}${o.sleep ? ' sleep' : ''} stay\` or \`back\``}`,
    pose: u => {
      const t = R(u) * T,
        w =
          lie || !small
            ? sm(lie ? 0.08 * T : 0, 0.82 * T, t)
            : 0.3 * sm(0, 0.5 * T, t) + 0.7 * sm(0.26 * T, 0.78 * T, t),
        a = sm(0, 0.55 * T, t),
        b = sm(0.22 * T, 0.82 * T, t),
        e = info.cat && small ? sm(0.42 * T, 0.85 * T, t) : sm(0.6 * T, T, t),
        dip = Math.sin(Math.PI * clamp((t - 0.72 * T) / (0.28 * T), 0, 1)),
        { A, plus, neck } = start(),
        air = o.stay ? Math.sin(2 * Math.PI * u * Math.max(1, Math.round(T / (3.2 * s)))) : 0;
      plus('spine1', [-0.8 * air, 0, 0]);
      plus('spine2', [0.4 * air, 0, 0]);
      neck([0.6 * air, 0, 0], [-0.5 * air, 0, 0]);
      if (lie && info.hoof) {
        // Pferd: stellt erst alle vier Beine unter den Bauch und kauert, geht dann vorn auf die Karpalgelenke, die Hinterhand folgt gleich darauf (hind: Hinterhand zuerst); beim Aufstehen stemmt es zuerst die Vorderbeine auf
        const q = R(u),
          down = !o.back && !o.stay,
          drop = (a, b) => {
            const x = clamp((q - a) / (b - a), 0, 1);
            return 0.45 * x * x * (3 - 2 * x) + 0.55 * x * x * (1.8 - 0.8 * x);
          },
          up1 = 1 - q,
          wf = o.back ? 1 - glideTo(RISE, up1) : o.hind ? sm(0.44, 0.8, q) : drop(0.36, 0.64),
          wh = o.back ? 1 - sm(0.48, 0.86, up1) : o.hind ? sm(0.24, 0.74, q) : drop(0.44, 0.79),
          crouch = down ? sm(0.08, 0.34, q) * (1 - sm(0.38, 0.6, q)) : 0,
          under = (c, d) => {
            const x = down ? sm(d, d + 0.1, q) : 0;
            return {
              dz: x * (1 - (c ? sm(0, 0.4, wf) : sm(0, 0.5, wh))),
              up: down ? (c ? 0.035 : 0.06) * H * Math.sin(Math.PI * clamp((q - d) / 0.1, 0, 1)) : 0,
            };
          },
          w = (wf + wh) / 2,
          tilt = o.hind ? Math.min(wf, wh) ** 1.5 : o.back ? wh ** 5 * wf : wh ** 1.5,
          step = down
            ? Math.sin(Math.PI * clamp((q - 0.06) / 0.11, 0, 1)) -
              Math.sin(Math.PI * clamp((q - 0.19) / 0.11, 0, 1))
            : 0,
          end = Math.min(wf, wh),
          nod = o.stay ? 0 : Math.sin(Math.PI * clamp(q / 0.5, 0, 1));
        A.hips = [
          (wf > wh ? (o.hind ? 12 : 16) : down ? 20 : 30) * (wf - wh),
          20 * tilt - 3 * step,
          2 * step,
        ];
        for (const m of BGROUPS.torso) plus(m, [0, -5 * tilt + step, -1.5 * step]); // kippt zum Schluss auf eine Huefte, die Hinterhufe liegen auf der anderen Seite
        const thud =
            o.stay || o.back
              ? 0
              : (x => (x > 0 ? Math.exp((-6 * x) / s) * Math.sin((11 * x) / s) : 0))(t - 0.76 * T),
          sniff = o.stay
            ? 0
            : o.back
              ? 0.8 * sm(0.46, 0.62, up1) * (1 - sm(0.7, 0.92, up1))
              : sm(0.0, 0.2, q) * (1 - sm(0.38, 0.6, q)),
          gaze = o.stay || o.back ? 0 : sm(0.8, 0.88, q) * (1 - sm(0.92, 1, q)); // erst am Boden riechen, beim Einknicken den Kopf zum Ausgleich hoch, nach dem Aufsetzen nachwippen und umsehen
        A.hips = add(A.hips, [2.5 * thud, 3 * thud, 0]);
        neck(
          [
            54 * sniff - 12 * Math.max(0, wf - wh) - 3 * end + 9 * thud - 5 * gaze,
            0,
            3 * end + 6 * sniff + 15 * gaze,
          ],
          [
            -16 * sniff + 6 * Math.max(0, wf - wh) + 3 * end + 5 * thud,
            3 * gaze,
            4 * end - 5 * sniff + 13 * gaze,
          ],
        );
        for (const m of BGROUPS.torso) plus(m, [1.5 * thud, -1.5 * thud, 0]);
        tails.forEach((n, i) => plus(n, [(i ? 0 : 8) * wh, 0, 6 * e]));
        plus('spine', [8 * crouch, 0, 0]);
        plus('spine1', [7 * crouch, 0, 0]);
        neck([10 * crouch, 0, 0], [-4 * crouch, 0, 0]);
        const F = c => {
          if (o.back) return push(c);
          const f = tuck(c, wh),
            g = under(0, c === 'l' ? 0.07 : 0.2);
          return {
            ...f,
            p: add(f.p, [
              (c === 'l' ? 0.02 : 0.16) * H * (o.hind ? tilt : wh ** (o.back ? 5 : 2) * (o.back ? wf : 1)),
              g.up,
              (o.hind ? 0.14 : 0.17) * H * g.dz,
            ]),
            yaw: qaxis([0, 1, 0], 0),
          };
        };
        // Hinterbeine beim Aufstehen: jeder Huf stellt sich noch im Liegen flach unter den Bauch, dann stemmen beide den Rumpf hoch und bleiben dabei stehen; am Ende je ein kleiner Schritt zurueck
        const push = c => {
          const l = c === 'l',
            x = l ? 1 : -1,
            a = l ? 0.42 : 0.34,
            g = sm(a, a + 0.15, up1),
            v = l ? sm(0.8, 0.91, up1) : sm(0.88, 0.98, up1),
            f = tuck(c, 1),
            d = foot(
              'foot',
              c,
              0.16 * H * (1 - v),
              58 * wh,
              0.035 * Math.sin(Math.PI * v) * H,
              x * 0.02 * H * (1 - v),
            ),
            lie = add(f.p, [(l ? 0.02 : 0.16) * H * wh ** 5 * wf, 0, 0]);
          const pitch = lerp(f.pitch, d.pitch, g),
            t = 'toe.' + c,
            at = q => add(q.p, mul(qrot(qaxis([1, 0, 0], -q.pitch), sub(rest['foot.' + c], rest[t])), -1)),
            k = add(lerp3(at({ p: lie, pitch: f.pitch }), at(d), g), [
              0,
              0.035 * H * Math.sin(Math.PI * g),
              0,
            ]); // der Fesselkopf fuehrt, das Bein folgt
          return {
            ...d,
            p: add(k, qrot(qaxis([1, 0, 0], -pitch), sub(rest['foot.' + c], rest[t]))),
            pitch,
            toe: lerp(f.toe, -d.pitch, g),
            pole: lerp3(f.pole, [0, 0, 1], g),
            down: g >= 1 && !(v > 0 && v < 1),
          };
        };
        // Aufstehen: das linke Vorderbein klappt nach vorn auf und hebt die Brust halb, das rechte zieht nach, dann stemmt die Hinterhand; am Ende treten beide zurueck
        const rise = c => {
          const l = c === 'l',
            x = l ? 1 : -1,
            [a, b] = l ? [0.08, 0.3] : [0.31, 0.52],
            k = clamp((up1 - a) / (b - a), 0, 1),
            g = 1 - sm(0, 1, k),
            v = l ? sm(0.84, 0.95, up1) : sm(0.76, 0.87, up1),
            z = (l ? 0.34 : 0.25) * (1 - v),
            pit = -90 * g + (24 + 30 * wf) * (1 - g) * (1 - v),
            P = l ? UNFOLD[0] : UNFOLD[1],
            y = k * (P.length - 1),
            n = Math.min(P.length - 2, Math.floor(y));
          ['arm.', 'elbow.', 'hand.', 'paw.'].forEach((q, h) => {
            A[q + c] = [curve(P, n, h, y - n), 0, 0];
          });
          return {
            ...foot(
              'hand',
              c,
              (z * (1 - g) + fore * g) * H,
              pit,
              (-(sink('paw.l') - 0.01) * g ** 1.6 + 0.05 * Math.sin(Math.PI * v)) * H,
              x * 0.03 * H * g,
            ),
            toe: -pit - 110 * g,
            pole: [x * 0.05 * g, 0.1 * g, -1],
            ...(k > 0 && k < 1 && { air: sm(0, 0.22, k) * (1 - sm(0.74, 1, k)) }),
          };
        };
        const J = c => {
          if (o.back) return rise(c);
          const v = under(1, c === 'l' ? 0.26 : 0.14),
            x = c === 'l' ? 1 : -1,
            g = o.stay
              ? 1
              : sm(
                  x > 0 ? 0 : 0.05,
                  down ? (o.hind ? 0.62 : 0.7) - (x > 0 ? 0.08 : 0) : x > 0 ? 0.7 : 0.8,
                  wf,
                );
          return {
            ...foot(
              'hand',
              c,
              (0.42 * wf * (1 - g) + fore * g + (o.hind ? 0.05 : -0.02) * v.dz) * H,
              -90 * g,
              v.up +
                (-(sink('paw.l') - 0.01) * g ** 1.6 +
                  (o.back ? 0.07 : 0.115) *
                    Math.min(1, bone('hand', 'paw') / H / 0.19) ** 4 *
                    Math.sin(Math.PI * g)) *
                  H,
              x * 0.03 * H * g,
            ),
            toe: 90 * g - 110 * g,
            pole: [x * 0.05 * g, 0.1 * g, -1],
          };
        };
        return {
          ...base,
          angles: A,
          lie: 0,
          belly: w,
          nod: o.sleep ? sm(0.6, 1, q) : 0,
          shift: Object.fromEntries(
            [...'lr'].flatMap(c => [
              ['clav.' + c, [0, glide * wf * H, 0]],
              ['leg.' + c, [0, 0.09 * wh * H, 0]],
            ]),
          ),
          hipX: 0.025 * step * H,
          hipZ:
            ((o.back ? sm(0.5, 0.72, up1) * (1 - sm(0.74, 0.95, up1)) * 0.065 : 0) +
              0.02 * w -
              (down ? 0.05 * (wh - wf) + 0.02 * crouch : 0)) *
            H,
          hipY: base.hipY - 0.5 * H * w - (0.012 * dip + (o.hind ? 0.015 : 0.035) * crouch) * H,
          feet: { l: F('l'), r: F('r') },
          hands: { l: J('l'), r: J('r') },
        };
      }
      if (lie) {
        const pole = [0, -0.8 * b, -1]; // Ellbogen legt sich nach hinten unten ab
        plus('hips', [5 * Math.sin(Math.PI * w) - 3 * w, 0, 0]);
        neck([(long ? 14 : 6) * a + 3 * dip, 0, 0], [-(long ? 10 : 4) * a, 0, 0]);
        tails.forEach((n, i) =>
          plus(n, [(i ? 6 : -30) * w * (long ? 0.35 : 1), 0, (o.sleep ? 13 : 7) * e * (long ? 0.8 : 1)]),
        );
        const F = c =>
            foot(
              'foot',
              c,
              (flat ? 0.16 : long ? 0.28 : 0.2) * H * w * b,
              (flat ? 10 : long ? 66 : 70) * b,
              (flat ? 0.07 : 0.035) * H * Math.sin(Math.PI * b) ** (flat ? 0.6 : 1),
              (c === 'l' ? 1 : -1) * wide * w,
            ),
          J = c =>
            foot(
              'hand',
              c,
              0.42 * H * sm(0.05 * T, 0.6 * T, t - (c === 'l' ? 0.04 * T : 0)),
              66 * b,
              (info.lift < 1 || flat ? 0.08 : 0.05) *
                H *
                Math.max(0, Math.sin(Math.PI * sm(0.05 * T, 0.6 * T, t - (c === 'l' ? 0.06 * T : 0)))) **
                  (flat ? 0.7 : 1),
            );
        return {
          ...base,
          angles: A,
          lie: 0,
          belly: w,
          nod: o.sleep ? sm(0.45 * T, T, t) : 0,
          shift: Object.fromEntries(
            [...'lr'].flatMap(c => [
              ['clav.' + c, [0, 0.15 * w * H, 0]],
              ['leg.' + c, [0, 0.11 * w * H, 0]],
            ]),
          ), // Schulterblatt gleitet hoch, sonst passt das Bein nicht unter die Brust
          hipX: 0,
          hipZ: 0.04 * w * H,
          hipY: base.hipY - 0.56 * H * w - 0.015 * H * dip,
          feet: { l: F('l'), r: F('r') },
          hands: { l: { ...J('l'), pole }, r: { ...J('r'), pole } },
        };
      }
      return {
        ...base,
        ...stand(),
        angles: A,
        fold: base.fold,
        hipX: 0,
        ...perch(A, plus, neck, w, b, e, dip, c => tuck(c, w), R(u)),
      };
    },
  };
}
