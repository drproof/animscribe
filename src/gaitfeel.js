// Gehen und Rennen in Worten: misst den fertigen Gang und vergleicht ihn mit dem, was echte Menschen bei diesem Tempo tun (gait_data.js). Je Befund eine Zeile mit Messwert, Sollwert und Korrektur.
import { measured, moodOf } from './figure.js';
import { moodFeel, eachCycle } from './mood.js';
import { D, sub, clamp } from './math.js';
const r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2)),
  rng = a => Math.max(...a) - Math.min(...a),
  mean = a => a.reduce((s, x) => s + x, 0) / a.length;
// Spanne, in der 90 % der gemessenen Schritte liegen, als Vielfaches des Mittelwerts beim selben Tempo
const BAND = {
  walk: { bob: [0.67, 1.4], sway: [0.55, 1.7], hips: [0.4, 2.5], chest: [0.35, 3], arms: [0.3, 1.8] },
  run: { bob: [0.55, 1.45], sway: [0.4, 1.9], hips: [0.4, 2.4], chest: [0.55, 1.7], arms: [0.65, 1.6] },
};
export function gaitFeel(M, S) {
  const { kind, opt } = S.clip.gait,
    by = M.by,
    G = S.gait;
  if (opt.back || M.stance?.hunch > 5 || !G?.speed || !by['hand.l'] || !by['hand.r']) return [];
  const lr = by['leg.l'].rest[1] / 0.915,
    k = Math.sqrt(lr),
    v = Math.abs(G.speed),
    Q = measured(kind, v / k, opt.style, moodOf(opt)),
    F = S.frames.slice(0, -1),
    n = F.length,
    P = (f, a) => f.p[by[a].i],
    T = S.dur / (opt.cycles ?? 1),
    tips = [],
    u = Array.from({ length: 48 }, (_, i) => i / 48),
    want = f => rng(u.map(f)),
    each = eachCycle(n, opt.cycles ?? 1);
  const line = (a, b) =>
      F.map(f => {
        const d = sub(P(f, a), P(f, b));
        return Math.atan2(-d[2], d[0]) / D;
      }),
    hip = line('leg.l', 'leg.r'),
    sho = line('arm.l', 'arm.r'),
    arm = c =>
      F.map((f, i) => {
        const d = sub(P(f, 'elbow.' + c), P(f, 'arm.' + c)),
          a = sho[i] * D;
        return Math.atan2(d[0] * Math.sin(a) + d[2] * Math.cos(a), -d[1]) / D;
      });
  const go = F.map((f, i) => (S.clip.gait.opt.travel ? ((G.speed * i) / n) * S.dur : 0)),
    H = F.map(f => P(f, 'hips')),
    has = (o, f) => r2(Math.max(0, (opt[o] ?? 1) * f)),
    B = BAND[kind],
    out = [];
  const say = (key, name, got, soll, unit, fix) => {
    const [lo, hi] = B[key],
      q = got / soll;
    if (q < lo || q > hi)
      out.push([
        Math.abs(Math.log(Math.max(q, 0.05))),
        `${q < lo ? 'STIFF' : 'EXAGGERATED'} ${name} ${r1(got)}${unit}, people at ${r1(v)}m/s ${r1(soll * Math.max(lo, 0.6))}-${r1(soll * Math.min(hi, 1.5))}${unit}: ${fix(1 / Math.max(q, 0.05), q < lo)}`,
      ]);
  };
  const cm = 100 * lr,
    keys = (o, f, more) => ((opt[o] ?? 1) > 0.05 ? `${o} ${has(o, f)}` : `${o} 1`);
  say('bob', 'hips rise and fall', each(H.map(p => p[1])) * 100, want(Q.body.hipY) * cm, 'cm', f =>
    keys('bounce', f),
  );
  if (!Q.style?.wob)
    say('sway', 'hips shift sideways', each(H.map(p => p[0])) * 100, want(Q.body.hipX) * cm, 'cm', f =>
      keys('sway', f),
    );
  say('hips', 'hips turn', each(hip), want(Q.body.pel_yaw), '°', (_, low) =>
    low ? 'remove the hips key or use +hips.turn' : 'smaller +hips.turn',
  );
  say('chest', 'shoulders turn', each(sho), Math.max(6, want(Q.body.sho_yaw)), '°', (_, low) =>
    low ? 'remove the spine key or use +spine1.turn' : 'smaller +spine.turn',
  );
  const a = (each(arm('l')) + each(arm('r'))) / 2,
    held =
      ['arm.l', 'arm.r', 'elbow.l', 'elbow.r'].some(j => S.clip.tracks.some(t => t.node === j && !t.add)) ||
      S.clip.tracks.some(t => t.type === 'ik' && /^(palm|hand)/.test(t.node ?? t.n?.name ?? '')) ||
      S.clip.holds.length;
  if (!held && !Q.style?.wob) say('arms', 'arms swing', a, want(Q.body.arm_flex), '°', f => keys('arms', f)); // wer etwas traegt oder die Arme selbst fuehrt, schwingt nicht
  // Schrittfolge passt nicht zum Tempo: das sieht am schnellsten nach Zeitlupe oder Trippeln aus
  const vt = clamp(v / k, Q.lo, kind === 'run' ? 2 : 1.95),
    T0 = (Q.style ? Q.T : Q.Ta + Q.Tb * vt) * k,
    q = T / T0,
    lim = [0.78, 1.24];
  if (q < lim[0] || q > lim[1])
    out.push([
      2,
      `TEMPO ${r2(T)}s per two steps is ${q > 1 ? 'slow motion' : 'pattering'} at ${r1(v)}m/s, people take ${r2(T0)}s: set the clip to ${r2(T0 * (opt.cycles ?? 1))}s`,
    ]);
  if (kind === 'walk' && !opt.turn) {
    const m = moodFeel(M, S, held);
    S.gait.says = m.says;
    if (m.tip) out.push([3, m.tip]);
  } // welche Stimmung kommt an
  out.sort((x, y) => y[0] - x[0]);
  return out.slice(0, 4).map(x => x[1]);
}
