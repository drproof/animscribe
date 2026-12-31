import { cases } from './hand-cases.mjs';
import { distances, wristAngles } from './hand-distance.mjs';
import { dist } from '../src/math.js';
import { load, solveAll, check } from '../src/index.js';
for (const { id, src, side } of cases()) {
  const M = load(src),
    S = solveAll(M)[0],
    r = distances(M, S, side);
  const worst = r.map(x => [Math.min(x.thumb, x.finger, x.palm), x.t]).sort((a, b) => a[0] - b[0])[0];
  const { thumb, finger, palm, opposition } = r.find(x => x.t === 2),
    angles = wristAngles(M, S, side),
    end = S.frames.at(-1),
    hold = S.clip.holds[0],
    error = dist(end.p[M.by.D.i], hold.place?.p ?? hold.to);
  console.log(
    id,
    ...[thumb, finger, palm, worst[0]].map(x => (x * 1000).toFixed(2)),
    worst[1],
    opposition.toFixed(2),
    Math.min(...angles.map(a => a[0])).toFixed(2),
    Math.max(...angles.map(a => Math.abs(a[2]))).toFixed(2),
    (1000 * error).toFixed(3),
    hold.place?.support, hold.place?.turn.toFixed(2), (end.p[M.by.D.i][1] * 1000).toFixed(2),
    (1000 * Math.min(...r.map(x => x.clearance))).toFixed(2),
    check(M, S)
      .problems.map(x => x.split(' ')[0])
      .join(),
  );
}
