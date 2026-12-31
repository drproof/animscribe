import { add, sub, mul, qrot, qinv, qmul, norm, dot } from '../src/math.js';
import { figAngles, nearLimits } from '../src/joints.js';

// Aus den fertigen Bildern messen, unabhängig von der Warnschwelle des Prüfers.
export function wristAngles(M, S, side) {
  const hand = M.by['hand.' + side],
    parent = M.nodes[hand.parent];
  return S.frames.map(f => {
    const world = n => qmul(f.W[n.i], qinv(n.M));
    return nearLimits(hand, figAngles(hand, qmul(qinv(world(parent)), world(hand))));
  });
}

export function distances(M, S, side) {
  const mesh = M.skins.find(s => s.name === 'Hand' + side.toUpperCase()).mesh;
  const D = M.by.D,
    nodes = M.nodes;
  const kind = mesh.J.map((j, i) => {
    const n = nodes[j[mesh.W[i].indexOf(Math.max(...mesh.W[i]))]];
    return n.finger ? (n.name.startsWith('thumb') ? 'thumb' : 'finger') : 'palm';
  });
  return S.frames.map((f, k) => {
    const table = M.by.Tisch,
      local = qinv(qmul(f.W[table.i], table.R));
    let clearance = Infinity,
      obstacle = Infinity;
    const block = M.by.Block;
    const inv = qinv(qmul(f.W[D.i], D.R));
    const best = { thumb: 1, finger: 1, palm: 1 },
      points = {};
    for (let i = 0; i < mesh.pos.length; i++) {
      let p = [0, 0, 0];
      for (let a = 0; a < 4; a++) {
        const w = mesh.W[i][a];
        if (!w) continue;
        const j = mesh.J[i][a];
        p = add(p, mul(add(f.p[j], qrot(f.W[j], sub(mesh.pos[i], nodes[j].rest))), w));
      }
      clearance = Math.min(clearance, table.sdf(qrot(local, sub(p, f.p[table.i]))));
      if (block) obstacle = Math.min(obstacle, block.sdf(sub(p, f.p[block.i])));
      const x = qrot(inv, sub(p, f.p[D.i])),
        gap = D.sdf(x),
        digit = kind[i];
      if (gap < best[digit]) {
        best[digit] = gap;
        points[digit] = x;
      }
    }
    const normal = p =>
      norm(
        [0, 1, 2].map(j => {
          const e = [0, 0, 0];
          e[j] = 0.00001;
          return D.sdf(add(p, e)) - D.sdf(sub(p, e));
        }),
      );
    return {
      t: S.times[k],
      ...best,
      clearance,
      obstacle,
      opposition: dot(normal(points.thumb), normal(points.finger)),
    };
  });
}
