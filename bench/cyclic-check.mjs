// Independent paired checks for the two groups with redundant hinges.
import { anatomy } from './anatomies.mjs';
import { load, solveAll, check } from '../src/index.js';
import { dist, qang } from '../src/math.js';

function sample(src) {
  const M = load(src),
    [S] = solveAll(M),
    a = S.frames[0],
    b = S.frames.at(-1),
    report = check(M, S);
  return {
    S,
    phases: report.phases,
    issues: report.problems,
    angle: Math.max(...a.W.map((w, i) => qang(w, b.W[i]))),
    mm: 1000 * Math.max(...a.p.map((p, i) => dist(p, b.p[i]))),
  };
}
const rows = [];
for (let id = 400; id < 1000; id++) {
  if (id >= 500 && id < 900) continue;
  const { src } = anatomy(id);
  const old = sample(src.trim() + ' cyclic 0\n'),
    now = sample(src);
  let footMm = 0;
  now.S.frames.forEach((frame, k) => {
    for (const { f } of now.S.march.feet)
      footMm = Math.max(footMm, 1000 * dist(frame.p[f.i], old.S.frames[k].p[f.i]));
  });
  rows.push({
    id,
    oldAngle: old.angle,
    angle: now.angle,
    oldMm: old.mm,
    mm: now.mm,
    footMm,
    contacts: JSON.stringify(old.phases) === JSON.stringify(now.phases),
    before: old.issues,
    after: now.issues,
  });
}
const max = key => Math.max(...rows.map(r => r[key]));
console.log(
  JSON.stringify(
    {
      summary: {
        count: rows.length,
        oldAngle: max('oldAngle'),
        angle: max('angle'),
        oldMm: max('oldMm'),
        mm: max('mm'),
        footMm: max('footMm'),
        changedContacts: rows.filter(r => !r.contacts).map(r => r.id),
        loops: rows.filter(r => r.after.some(s => s.startsWith('LOOP'))).length,
      },
      rows,
    },
    null,
    2,
  ),
);
