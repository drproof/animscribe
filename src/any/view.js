// Bilder eines beliebigen Körpers: dieselbe Zeichnung wie bei Figuren, nur aus Knochen und Haut der Datei
import { sub, qmul, qrot, qinv, qfromto } from '../math.js';
import { sheet } from '../render.js';

export function picture(B, S, views, cols, at, focus) {
  // Die Ansichten gelten für einen Körper, der nach +Z schaut
  const R = B.faces === '-z' ? [0, 1, 0, 0] : qfromto(B.fwd, [0, 0, 1]),
    r = p => qrot(R, p),
    nodes = B.J.map(j => ({
      i: j.i,
      name: B.short(j.i),
      parent: j.parent,
      rest: r(j.rest),
      R: [0, 0, 0, 1],
      samples: spots(B, j).map(p => ({ p: r(p), r: 0.01 * B.size })),
    })),
    M = {
      nodes,
      by: Object.fromEntries(nodes.map(n => [n.name, n])),
      mats: {},
      skins: [],
      ground: true,
      scale: B.size,
      external: {
        meshes: B.meshes.map(m => ({
          ...m,
          pos: m.pos.map(r),
          J: m.J.map(L => L.map(k => nodes[k].name)),
        })),
      },
    },
    // Jedes Ding der Szene hat einen eigenen Knoten und bewegt sich mit, wenn die Datei es bewegt
    loose = Object.values(B.things),
    frames = S.frames.map(f => ({
      p: [...f.p.map(r), ...loose.map(t => r(f.things?.[t.name]?.p ?? t.at))],
      W: [
        ...f.W.map(q => qmul(qmul(R, q), qinv(R))),
        ...loose.map(t => {
          const q = f.things?.[t.name]?.W;
          return q ? qmul(qmul(R, q), qinv(R)) : [0, 0, 0, 1];
        }),
      ],
    })),
    keys = (S.rows ?? []).map(q => q.t).filter(t => t <= S.dur + 1e-6),
    times = at ?? (keys.length >= 4 && keys.length <= 8 && !cols ? keys : undefined);
  for (const t of loose) {
    const name = `thing:${t.name}`,
      // Ein Boden oder eine Wand soll den Ausschnitt nicht aufblähen
      small = Math.max(...t.hi.map((v, k) => v - t.lo[k])) < 2 * B.size;
    nodes.push({
      i: nodes.length,
      name,
      parent: -1,
      rest: r(t.at),
      R: [0, 0, 0, 1],
      samples: small ? [t.lo, t.hi].map(p => ({ p: r(sub(p, t.at)), r: 0 })) : [],
    });
    M.by[name] = nodes.at(-1);
    for (const m of t.meshes)
      M.external.meshes.push({
        idx: m.idx,
        col: m.col,
        pos: m.pos.map(r),
        J: m.pos.map(() => [name]),
        W: m.pos.map(() => [1]),
      });
  }
  if (focus)
    focus = focus.flatMap(n =>
      B.chains[n] ? B.chains[n].joints.map(i => nodes[i].name) : B.things[n] ? [`thing:${n}`] : [n],
    );
  return sheet(M, { ...S, frames, clip: { tracks: [], holds: [] } }, views, cols ?? 6, times, focus);
}
// Ein paar Punkte der Haut je Knochen genügen für den Ausschnitt
function spots(B, j) {
  const L = j.skin.map(([m, i]) => sub(B.meshes[m].pos[i], j.rest)),
    k = Math.ceil(L.length / 40);
  return L.length ? L.filter((_, i) => i % k === 0) : [[0, 0, 0]];
}
