// Sprung aus dem Lauf: der Laufschritt laeuft weiter, nur eine Flugphase wird lang. Absprung mit dem linken Fuss, Landung auf dem rechten, danach geht der Lauf weiter.
import { clamp, lerp, add } from './math.js';
const G0 = 9.81,
  sm = (a, b, x) => {
    x = clamp((x - a) / (b - a), 0, 1);
    return x * x * (3 - 2 * x);
  };
const herm = (a, b, va, vb, d, t) => {
  t = clamp(t / d, 0, 1);
  const t2 = t * t,
    t3 = t2 * t;
  return a * (2 * t3 - 3 * t2 + 1) + va * d * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + vb * d * (t3 - t2);
};

// run(T, speed): der Laufgang, aus dem gesprungen wird
export function makeLeap(o, dur, lr, run) {
  const T = o.run,
    G = run(T, o.speed),
    v = G.speed,
    duty = G.duty,
    k = lr,
    h = o.height,
    a = Math.min(0.03 * k, h * 0.2),
    hip = u => G.pose(((u % 1) + 1) % 1).hipY,
    vb = u => (hip(u + 1e-3) - hip(u - 1e-3)) / 2e-3 / T;
  if (!(h >= 0.08 && h <= 1.1)) throw new Error('running jump: height .08..1.1');
  if (!(T >= 0.35 && T <= 1.2))
    throw new Error('jump ... run SECONDS: the length of your run clip, .35..1.2');
  const yA = hip(duty) + a,
    yB = hip(0.5),
    v0 = Math.sqrt(2 * G0 * Math.max(0.01, h - a)),
    v1 = Math.sqrt(Math.max(0.01, v0 * v0 + 2 * G0 * (yA - yB))),
    Tf = (v0 + v1) / G0,
    need = Tf + 2 * Math.max(0.5, 0.8 * T);
  if (dur < need - 0.005)
    throw new Error(`running jump needs at least ${(Math.ceil(need * 10) / 10).toFixed(1)}s for height ${h}`);
  const t1 = (dur - Tf) / 2,
    t2 = t1 + Tf,
    st = duty * T,
    d1 = 0.62 * st,
    c1 = clamp((v0 * d1) / 2 - a, 0.02 * k, 0.075 * k),
    d2 = 0.62 * st,
    c2 = clamp((v1 * d2) / 2, 0.03 * k, 0.085 * k),
    back = Math.max(0.3, 0.6 * T),
    big = clamp(h / 0.35, 0.5, 1.5),
    w = 0.09;
  const extra = t =>
    t < t1 - d1
      ? -c1 * sm(t1 - d1 - Math.min(0.24, t1 - d1), t1 - d1, t)
      : t < t1
        ? herm(-c1, a, 0, v0 - vb(duty), d1, t - t1 + d1)
        : t < t2 + d2
          ? herm(0, -c2, -v1 - vb(0.5), 0, d2, t - t2)
          : -c2 * (1 - sm(t2 + d2, Math.min(dur, t2 + d2 + back), t));
  const phase = t =>
      t < t1 ? duty - (t1 - t) / T : t < t2 ? lerp(duty, 0.5, (t - t1) / Tf) : 0.5 + (t - t2) / T,
    mod = x => ((x % 1) + 1) % 1;
  return {
    speed: 0,
    forward: v * dur,
    act: true,
    quick: true,
    reach: G.reach,
    fit: G.pose,
    ride: { T, v, in: mod(phase(0)), out: mod(phase(dur)), dist: v * dur },
    info: `airborne ${Tf.toFixed(2)}s at t=${t1.toFixed(2)}-${t2.toFixed(2)}, ${(v * Tf).toFixed(1)}m far; leave the run clip at ${(mod(phase(0)) * T).toFixed(2)}s, go on with it at ${(mod(phase(dur)) * T).toFixed(2)}s, both run ${v.toFixed(2)}m/s`,
    pose: u => {
      const t = u * dur,
        g = G.pose(mod(phase(t))),
        z = v * t,
        air = t > t1 && t < t2,
        f = clamp((t - t1) / Tf, 0, 1),
        A = Object.fromEntries(Object.entries(g.angles).map(([n, x]) => [n, [...x]])),
        plus = (n, x) => {
          if (A[n]) A[n] = A[n].map((q, i) => q + x[i]);
        },
        bow = Math.sin(Math.PI * f),
        y = air ? yA + v0 * (t - t1) - (G0 * (t - t1) ** 2) / 2 : g.hipY + extra(t);
      const load = sm(t1 - d1 - 0.2, t1 - d1, t) * (1 - sm(t1 - d1, t1, t)),
        soak = sm(t2, t2 + d2, t) * (1 - sm(t2 + d2, t2 + d2 + back, t)),
        lean = 5 * load - 4 * bow * big + 11 * soak;
      for (const n of ['spine', 'spine1', 'spine2']) plus(n, [lean / 3, 0, 0]);
      plus('neck', [-lean * 0.45, 0, 0]);
      plus('head', [-lean * 0.45, 0, 0]);
      const s = Math.sin(Math.PI * clamp((t - t1 + 0.12) / (Tf + 0.24), 0, 1)) ** 1.5 * big;
      plus('arm.l', [26 * s, 12 * s, 0]);
      plus('arm.r', [-12 * s, 16 * s, 0]);
      plus('elbow.l', [-12 * s, 0, 0]);
      plus('elbow.r', [-22 * s, 0, 0]);
      const F = c => {
        const q = g.feet[c];
        let dy = 0,
          dz = z;
        if (air) {
          const up = y - g.hipY - lerp(a, 0, f),
            x = c === 'l' ? t - t1 : t2 - t,
            pull = v * x * Math.exp(-x / w) * (c === 'l' ? -1 : 1);
          dy =
            up +
            (c === 'l' ? 0.07 : 0.15) * k * big * Math.sin(Math.PI * f ** (c === 'l' ? 1.3 : 0.8)) ** 1.4;
          dz += pull;
        }
        return { ...q, p: add(q.p, [0, dy, dz]), down: air ? false : q.down };
      };
      return {
        ...g,
        angles: A,
        hipY: y,
        hipZ: (g.hipZ ?? 0) + z,
        stretch: bow,
        feet: { l: F('l'), r: F('r') },
      };
    },
  };
}
