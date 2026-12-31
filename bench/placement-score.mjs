import { load, solveAll, check } from '../src/index.js';
import { qrot, dot, sub, norm, cross, dist, D } from '../src/math.js';
import { distances, wristAngles } from './hand-distance.mjs';

const basis = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const radius = (axes, ext, v) => axes.reduce((sum, a, i) => sum + ext[i] * Math.abs(dot(a, v)), 0);

// Block and table are stationary axis-aligned boxes in this generator.
export function overlaps(p, axes, geo, block) {
  const d = sub(p, block.rest);
  if (geo.kind === 'ball') return block.sdf(d) < geo.ext[0] - 1e-6;
  const candidates = [...basis, ...axes, ...basis.flatMap(a => axes.map(b => cross(a, b)))];
  return candidates.every(v => {
    if (dot(v, v) < 1e-12) return true;
    const u = norm(v);
    return Math.abs(dot(d, u)) < radius(axes, geo.ext, u) + radius(basis, block.geo.ext, u) - 1e-6;
  });
}

export function score(input) {
  const { src, side, top, goal } = input,
    M = load(src),
    S = solveAll(M)[0],
    report = check(M, S),
    hold = S.clip.holds[0],
    hand = M.by['hand.' + side],
    obj = M.by.D,
    block = M.by.Block,
    angles = wristAngles(M, S, side),
    samples = distances(M, S, side),
    failures = {},
    fail = (code, t) => {
      failures[code] ??= t;
    };
  let minSkin = Infinity,
    minTable = Infinity,
    maxGap = 0,
    maxError = 0,
    maxYaw = 0;
  for (const [k, f] of S.frames.entries()) {
    const { t, thumb, finger, palm, clearance, obstacle, opposition } = samples[k],
      p = f.p[obj.i],
      axes = basis.map(a => qrot(f.W[obj.i], a)),
      skin = Math.min(thumb, finger, palm),
      bottom = p[1] - (obj.geo.kind === 'ball' ? obj.geo.ext[0] : radius(axes, obj.geo.ext, basis[1]));
    minSkin = Math.min(minSkin, skin);
    minTable = Math.min(minTable, clearance);
    if (skin < -1e-6) fail('skin', t);
    if (clearance < -1e-6) fail('handTable', t);
    if (obstacle < -1e-6) fail('handBlock', t);
    if (block && overlaps(p, axes, obj.geo, block)) fail('objectBlock', t);
    if (bottom < top / 1000 - 1e-6 && overlaps(p, axes, obj.geo, M.by.Tisch)) fail('objectTable', t);
    if (angles[k].some((v, i) => v < hand.lim[i][0] - 1e-6 || v > hand.lim[i][1] + 1e-6)) fail('wrist', t);
    if (t >= 1 && t <= 3) {
      maxGap = Math.max(maxGap, thumb, finger);
      if (Math.max(thumb, finger) >= 0.0005 || opposition >= -0.3) fail('pads', t);
    }
    const turn = Math.atan2(-axes[0][2], axes[0][0]) / D;
    maxYaw = Math.max(maxYaw, Math.abs(turn));
    if (axes[1][1] < 1 - 1e-6 || Math.abs(turn) > 20.00001) fail('orientation', t);
    if (t >= 3) {
      maxError = Math.max(maxError, dist(p, goal));
      if (dist(p, goal) > 1e-6 || Math.abs(bottom - top / 1000) > 1e-6) fail('target', t);
      if (!hold.place || hold.place.support !== 'Tisch' || Math.abs(turn - hold.place.turn) > 1e-5)
        fail('plan', t);
    }
  }
  const metrics = { minSkin, minTable, maxGap, maxError, maxYaw };
  if (!Object.values(metrics).every(Number.isFinite)) throw Error('non-finite measurement');
  return {
    ...input,
    opposed: !!hold.grip.opposed,
    planned: !!hold.place,
    metrics,
    failures,
    problems: report.problems,
    pass: !report.problems.length && !Object.keys(failures).length,
  };
}
