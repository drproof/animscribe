import * as C from '../../test/creatures.js';
import { openBody, checkBody, exportBody } from '../../src/any/tools.js';
import { moveBody } from '../../src/any/move.js';
import { skinned } from '../../src/any/check.js';
import { add, sub, qrot } from '../../src/math.js';
import { pathToFileURL } from 'node:url';

export const cases = [
  ['griffin', 'wing.l', '0,68'],
  ['griffin', 'tail', '65,12'],
  ['hopper', 'tail', '65,12'],
  ['hopper', 'fin.l', '65,35'],
  ['spider', 'leg1.l', '.tip=-30,38,0'],
  ['spider', 'arm.l', '0,52', 'kind leg1.lr arm'],
  ['octopus', 'tentacle1', '.tip=0,50,0'],
  ['walker', 'head', '62,0'],
  ['prober', 'spine', '48,0'],
  ['centipede', 'leg1.l', '.tip=-9,15,16'],
];
const blocks = [
  [0.885, 1.199, -0.002, 0.16],
  [0.256, 0.52, -1.06, 0.14],
  [0.323, 0.203, -0.987, 0.16],
  [0.194, 0.701, 0.494, 0.108],
  [0.353, 0.23, 0.622, 0.13],
  [0.511, 0.326, 0.725, 0.15],
  [0.402, 0.281, 0.972, 0.16],
  [0.335, 2.101, 0.58, 0.23],
  [0.205, 1.235, 0.597, 0.15],
  [0.24, 0.115, 0.98, 0.1],
];
export function obstacle(index) {
  const [x, y, z, d] = blocks[index];
  return ['Block', [x, y, z], [d, d, d]];
}
export function sample([model, name, pose, kind = ''], things = []) {
  const src = `creature from model.glb
${kind}
clip Sweep auto
poses
0 rest
1.5 ${name}${pose.startsWith('.') ? '' : '='}${pose}
2 hold
3.5 rest
`;
  const {
    B,
    spec,
    clips: [S],
  } = openBody(src, () => C[model]({ things }));
  const c = B.chains[name],
    j = c.joints.at(-1);
  const tip = f => add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)));
  return { B, S, spec, tip, report: checkBody(B, S) };
}

// All weighted vertices, every frame. Independent of the checker's sampling and tolerance.
export function penetration(B, S, block) {
  const [, centre, size] = block;
  let depth = 0;
  const points = B.meshes.flatMap(m => m.pos.map((p, i) => ({ p, J: m.J[i], w: m.W[i] })));
  for (const f of S.frames)
    for (const v of points) {
      const p = skinned(B, f, v);
      const d = Math.min(...p.map((x, k) => size[k] / 2 - Math.abs(x - centre[k])));
      depth = Math.max(depth, d);
    }
  return depth;
}

export function evaluate(i, offset = 0) {
  const block = obstacle(i);
  block[1][0] += offset * block[2][0];
  const { B, S, spec, report } = sample(cases[i], [block]);
  const before = moveBody(B, spec, spec.clips[0], false);
  const exported = openBody(exportBody(B, [S], true));
  const [clip] = exported.clips;
  const mm = d => +(d * 1000).toFixed(3);
  return {
    model: cases[i][0],
    chain: cases[i][1],
    offset,
    before: checkBody(B, before).problems.length,
    after: report.problems.length,
    reopened: checkBody(exported.B, clip).problems.length,
    beforeMM: mm(penetration(B, before, block)),
    afterMM: mm(penetration(B, S, block)),
    exportMM: mm(penetration(exported.B, clip, block)),
    detours: S.detours.length,
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const offset of [0, -0.3, 0.3])
    for (const i of cases.keys()) console.log(JSON.stringify(evaluate(i, offset)));
}
