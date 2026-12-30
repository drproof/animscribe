// Stimmung in Worten: misst den fertigen Gang, zieht den normalen Gang beim selben Tempo ab und vergleicht den Rest mit den gemessenen Stilen (Tabelle MOOD in style_data.js).
import { MOOD } from './style_data.js';
import { measured, moodOf } from './figure.js';
import { D, sub, clamp, qrot } from './math.js';
const rng = a => Math.max(...a) - Math.min(...a),
  mean = a => a.reduce((s, x) => s + x, 0) / a.length,
  r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2));
// Merkmal: Teiler (so viel Abstand faellt deutlich auf), Name, Einheit, Zeile fuer die Korrektur um d (o Optionen der gait-Zeile, x Messwerte)
const key = n => d => `add \`${n} 0:${Math.round(d)}\``,
  times = n => (d, o, x, f) => `${n} ${r2(Math.max(0, ((o[n] ?? 1) * (x[f] + d)) / Math.max(x[f], 0.1)))}`;
export const FEAT = {
  speed: [0.35, 'speed', 'm/s', (d, o, x) => `speed ${r2(Math.max(0.1, (x.speed + d) * x.k))}`],
  beat: [
    0.15,
    'time for two steps',
    's',
    (d, o, x) => `set the clip to ${r2((x.beat + d) * x.k * (o.cycles ?? 1))}s`,
  ],
  lean: [5, 'torso leans forward', '°', (d, o) => `lean ${Math.round((o.lean ?? 0) + d)}`],
  head: [8, 'head tips down', '°', key('+head.flex')],
  arm: [8, 'arms hang forward', '°', key('+arm.lr.flex')],
  swing: [16, 'arms swing', '°', times('arms')],
  elbow: [14, 'elbows bend', '°', key('+elbow.lr.flex')],
  out: [6, 'arms stand off', '°', key('+arm.lr.side')],
  bob: [2, 'hips rise and fall', 'cm', times('bounce')],
  sway: [3, 'hips shift sideways', 'cm', times('sway')],
  width: [6, 'feet apart', 'cm', times('width')],
  low: [2.5, 'hips sink', 'cm'],
  lift: [5, 'feet lift', 'cm'],
  heel: [1.5, 'heels stay off the ground', 'cm'],
  uneven: [9, 'one knee bends more', '°'],
};
// Ausschlag je Doppelschritt, gemittelt: bei mehreren Durchgaengen wandert die Mitte, das zaehlt nicht als Ausschlag
export const eachCycle = (n, c) => a =>
  mean(
    Array.from({ length: c }, (_, i) => {
      const q = a.slice(Math.round((i * n) / c), Math.round(((i + 1) * n) / c) + 1),
        d = c > 1 ? (q.at(-1) - q[0]) / (q.length - 1) : 0;
      return rng(q.map((x, j) => x - d * j));
    }),
  );
const ARMS = ['arm', 'swing', 'elbow', 'out'];
export function features(M, S) {
  const by = M.by,
    lr = by['leg.l'].rest[1] / 0.915,
    k = Math.sqrt(lr),
    cm = 100 / lr,
    F = S.frames.slice(0, -1),
    P = (f, a) => f.p[by[a].i],
    opt = S.clip.gait.opt,
    v = Math.abs(S.gait.speed),
    each = eachCycle(F.length, opt.cycles ?? 1),
    go = F.map((_, i) => (opt.travel ? ((v * i) / F.length) * S.dur : 0));
  const pitch = d => Math.atan2(d[2], d[1]) / D,
    sho = F.map(f => {
      const d = sub(P(f, 'arm.l'), P(f, 'arm.r'));
      return Math.atan2(-d[2], d[0]);
    }),
    both = f => (f('l') + f('r')) / 2;
  const limb = (a, b) =>
      F.map((f, i) => {
        const d = sub(P(f, b), P(f, a)),
          c = Math.cos(sho[i]),
          s = Math.sin(sho[i]);
        return [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c];
      }),
    arm = { l: limb('arm.l', 'elbow.l'), r: limb('arm.r', 'elbow.r') },
    flex = c => arm[c].map(d => Math.atan2(d[2], -d[1]) / D),
    abd = c => arm[c].map(d => Math.atan2(d[0] * (c === 'l' ? 1 : -1), Math.hypot(d[1], d[2])) / D);
  const bend = (a, b, c) =>
      F.map(f => {
        const p = sub(P(f, b), P(f, a)),
          q = sub(P(f, c), P(f, b));
        return (
          Math.acos(
            clamp((p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / Math.hypot(...p) / Math.hypot(...q), -1, 1),
          ) / D
        );
      }),
    knee = c => each(bend('leg.' + c, 'knee.' + c, 'foot.' + c)),
    H = F.map(f => P(f, 'hips'));
  return {
    k,
    speed: v / k,
    beat: S.dur / (opt.cycles ?? 1) / k,
    lean: mean(F.map(f => pitch(sub(P(f, 'neck'), P(f, 'hips'))))),
    head: mean(
      F.map(f => {
        const d = qrot(f.W[by.head.i], [0, 0, 1]);
        return -Math.asin(clamp(d[1], -1, 1)) / D;
      }),
    ),
    arm: both(c => mean(flex(c))),
    swing: both(c => each(flex(c))),
    elbow: both(c => mean(bend('arm.' + c, 'elbow.' + c, 'hand.' + c))),
    out: both(c => mean(abd(c))),
    bob: each(H.map(p => p[1])) * cm,
    sway: each(H.map(p => p[0])) * cm,
    width: mean(F.map(f => P(f, 'foot.l')[0] - P(f, 'foot.r')[0])) * cm,
    low: (by.hips.rest[1] - mean(H.map(p => p[1]))) * cm,
    lift: both(c => each(F.map(f => P(f, 'foot.' + c)[1]))) * cm,
    heel: mean(F.map(f => Math.min(P(f, 'foot.l')[1], P(f, 'foot.r')[1]) - by['foot.l'].rest[1])) * cm,
    uneven: Math.abs(knee('l') - knee('r')),
  };
}
// Abstand zum normalen Gang, jedes Merkmal in Einheiten seines Teilers
const calm = (x, f) => {
  const n = MOOD.normal[f],
    v = clamp(x.speed, 0.5, 2);
  return n[0] + n[1] * v + n[2] * v * v;
};
export const offset = x =>
  Object.keys(FEAT).map(f =>
    clamp(
      (f === 'speed' ? x.speed - 1.3 : f === 'beat' ? x.beat / calm(x, f) - 1 : x[f] - calm(x, f)) /
        FEAT[f][0],
      -4,
      4,
    ),
  );
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export function readMood(M, S, held) {
  // held: Arme sind anders beschaeftigt und zaehlen nicht mit
  const x = features(M, S),
    skip = Object.keys(FEAT).map(f => (held && ARMS.includes(f) ? 0 : 1)),
    o = offset(x).map((v, i) => v * skip[i]),
    size = Math.hypot(...o.slice(2)),
    n = Math.hypot(...o) || 1;
  const all = Object.entries(MOOD)
    .filter(([k]) => k !== 'normal')
    .map(([name, a]) => {
      const d = a.map((v, i) => v * skip[i]);
      return { name, d, like: dot(o, d) / n / Math.hypot(...d), much: dot(o, d) / dot(d, d) };
    })
    .sort((a, b) => b.like - a.like);
  return { x, o, size, all, best: size > 0.8 && all[0].like > 0.7 && all[0].much > 0.25 ? all[0] : null };
}
// says: Wirkung fuer die Messzeile; tip: wenn der verlangte Stil nicht mehr zu erkennen ist, die zwei groessten Abweichungen mit Korrektur
export function moodFeel(M, S, held) {
  const opt = S.clip.gait.opt,
    r = readMood(M, S, held),
    b = r.best,
    want = opt.style && String(opt.style).split('.')[0],
    m = moodOf(opt),
    w = r.all.find(a => a.name === want),
    says = b && `reads as ${b.name}${b.much < 0.5 ? ', a hint' : b.much < 0.85 ? '' : ', clearly'}`;
  if (!w || m < 0.4 || (b ? b === w && b.much > 0.5 * m : w.like > 0.7)) return { says };
  const goal = w.d.map(v => v * m),
    T = measured('walk', 1.3 + goal[0] * FEAT.speed[0], opt.style, m).T,
    off = Object.entries(FEAT)
      .map(([f, F], i) => ({ f, F, gap: goal[i] - r.o[i] }))
      .filter(q => q.F[3] && !(q.f === 'speed' && opt.speed == null) && !(held && ARMS.includes(q.f)))
      .sort((p, q) => Math.abs(q.gap) - Math.abs(p.gap))
      .slice(0, 2);
  const list = off
    .filter((q, i) => !i || Math.abs(q.gap) > 0.6)
    .map(({ f, F, gap }) => {
      const d = f === 'beat' ? T - r.x.beat : gap * F[0],
        u = f === 'beat' || f === 'speed' ? r.x.k : 1,
        sh = F[2] === '°' || F[2] === 'cm' ? r1 : r2;
      return `${F[1]} ${sh(r.x[f] * u)}${F[2]}, ${want} has ${sh((r.x[f] + d) * u)}${F[2]}: ${F[3](d, opt, r.x, f)}`;
    });
  return {
    says,
    tip: `MOOD ${b && b !== w ? `reads as ${b.name}, not ${want}` : `hardly reads as ${want}`}: ${list.join('; ')}`,
  };
}
