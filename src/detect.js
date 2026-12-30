// Fremde Skelette ohne bekannte Namen erkennen: gespiegelte Kinderpaare sind Gliedmassen, tief reichende sind Beine.
// Ein Paar tiefer Beine heisst Zweibeiner, zwei Paare Vierbeiner. Benutzt nur Lage und Aufbau, keine Namen.
import { sub, dist, len, dot, norm } from './math.js';

export function detect(P, par, joints, isEnd = () => false) {
  // isEnd: reine Endpunkte wie HeadTop_End
  // P: Weltlage je Knoten, par: Elternknoten, joints: Knoten des Skeletts
  const set = new Set(joints),
    kids = new Map(joints.map(i => [i, []]));
  const up = i => {
    let p = par[i];
    while (p >= 0 && !set.has(p)) p = par[p];
    return p;
  };
  for (const i of joints) kids.get(up(i))?.push(i);
  const ys = joints.map(i => P[i][1]),
    lo = Math.min(...ys),
    H = Math.max(...ys) - lo,
    reach = new Map(),
    far = i => {
      if (reach.has(i)) return reach.get(i);
      let b = { d: 0, path: [i] };
      for (const k of kids.get(i)) {
        const f = far(k),
          d = f.d + dist(P[i], P[k]);
        if (d > b.d + 1e-9) b = { d, path: [i, ...f.path] };
      }
      reach.set(i, b);
      return b;
    };
  let ext = 0;
  for (const a of joints) for (const b of joints) ext = Math.max(ext, dist(P[a], P[b]));
  const tol = 0.05 * ext,
    pairs = [];
  for (const j of joints) {
    const K = kids.get(j);
    for (let a = 0; a < K.length; a++)
      for (let b = a + 1; b < K.length; b++) {
        const [u, v] = [K[a], K[b]],
          A = far(u).path,
          B = far(v).path,
          e = P[A.at(-1)],
          f = P[B.at(-1)];
        if (
          Math.abs(P[u][0] + P[v][0] - 2 * P[j][0]) < tol &&
          Math.abs(P[u][1] - P[v][1]) < tol &&
          Math.abs(P[u][2] - P[v][2]) < tol &&
          Math.abs(e[0] - f[0]) > 0.02 * ext &&
          Math.abs(e[1] - f[1]) < 2 * tol &&
          far(u).d > 0.12 * ext &&
          Math.abs(P[j][0]) < tol
        )
          pairs.push({
            j,
            sides: P[u][0] + e[0] > P[v][0] + f[0] ? [A, B] : [B, A],
            low: Math.min(e[1], f[1]),
          });
      }
  }
  const legs = pairs.filter(p => p.low < lo + 0.25 * H),
    anc = (a, b) => {
      for (let i = b; i >= 0; i = up(i)) if (i === a) return true;
      return false;
    },
    map = {},
    line = (a, b) => {
      const r = [];
      for (let i = b; i >= 0; i = up(i)) {
        r.unshift(i);
        if (i === a) return r;
      }
      return null;
    };
  if (!legs.length) return null;
  let hind = legs[0],
    front = null;
  for (const p of legs) if (p !== hind && anc(p.j, hind.j) && p.j !== hind.j) hind = p;
  const quad = legs.length > 1;
  if (quad) front = legs.find(p => p !== hind);
  else front = pairs.filter(p => p !== hind).sort((a, b) => far(b.sides[0][0]).d - far(a.sides[0][0]).d)[0];
  if (!front) return null;
  // Ast ohne Zwischenknoten, die fast auf der geraden Linie liegen (Verdrehknochen)
  const clean = (c, max = 4) => {
    const cut = c.findIndex((i, k) => k > 1 && kids.get(i).length > 2);
    if (cut > 0) c = c.slice(0, cut + 1);
    const r = [c[0]];
    for (let i = 1; i < c.length; i++) {
      const a = P[r.at(-1)],
        b = P[c[i]];
      if (dist(a, b) < 0.012 * ext) continue;
      r.push(c[i]);
    }
    while (
      r.length > max &&
      !kids.get(r.at(-1)).length &&
      P[r.at(-1)][1] < lo + 0.06 * H &&
      P[r.at(-2)][1] < lo + 0.1 * H
    )
      r.pop();
    while (r.length > max) {
      let w = -1,
        m = 0.985;
      for (let i = 1; i < r.length - 1; i++) {
        const c0 = dot(norm(sub(P[r[i]], P[r[i - 1]])), norm(sub(P[r[i + 1]], P[r[i]])));
        if (c0 > m) {
          m = c0;
          w = i;
        }
      }
      if (w < 0) break;
      r.splice(w, 1);
    }
    return r;
  };
  map.hips = hind.j;
  const chest = front.j,
    back = line(hind.j, chest);
  if (!back) return null;
  let S = back.slice(1);
  if (S.length > 3) S = [S[0], S[S.length >> 1], S.at(-1)];
  if (S.length === 1) map.spine = S[0];
  else if (S.length) {
    map.spine = S[0];
    if (S.length === 3) map.spine1 = S[1];
    map.spine2 = S.at(-1);
  }
  hind.sides.forEach((c, s) => {
    const r = clean(c),
      e = 'lr'[s];
    ['leg', 'knee', 'foot', 'toe'].forEach((n, i) => {
      if (r[i] !== undefined) map[n + '.' + e] = r[i];
    });
  });
  front.sides.forEach((c, s) => {
    let r = clean(c, quad ? 5 : 4);
    const e = 'lr'[s],
      x = i => Math.abs(P[r[i]][0] - P[chest][0]);
    if (
      r.length > 3 &&
      (quad ? r.length > 4 || x(0) < 0.7 * x(1) : x(0) < 0.55 * x(1)) &&
      (quad || dist(P[r[0]], P[r[1]]) < 0.75 * dist(P[r[1]], P[r[2]]))
    ) {
      map['clav.' + e] = r[0];
      r = r.slice(1);
    }
    ['arm', 'elbow', 'hand', ...(quad ? ['paw'] : [])].forEach((n, i) => {
      if (r[i] !== undefined) map[n + '.' + e] = r[i];
    });
  });
  const used = new Set([...hind.sides, ...front.sides].map(c => c[0])),
    neck = kids
      .get(chest)
      .filter(k => !used.has(k))
      .sort((a, b) => far(b).d - far(a).d)[0];
  if (neck !== undefined) {
    const N = far(neck).path.filter(i => Math.abs(P[i][0] - P[chest][0]) < tol);
    const face = N.findIndex(i => {
      const K = kids
        .get(i)
        .filter(k => far(k).d < 0.08 * ext)
        .map(k => P[k][0] - P[i][0]);
      return K.some(a => a > 0.004 * ext && K.some(b => Math.abs(a + b) < 0.1 * a));
    });
    /* Augen oder Ohren: gespiegelte kurze Aeste sitzen am Kopf */ if (face >= 0) N.length = face + 1;
    const [y2, y1, y0] = [-3, -2, -1].map(k => P[N.at(k)]?.[1]);
    if (
      face < 0 &&
      N.length > 2 &&
      (isEnd(N.at(-1)) ||
        (y1 > y2 && y0 < y1 && dist(P[N.at(-1)], P[N.at(-2)]) < 0.75 * dist(P[N.at(-2)], P[N.at(-3)])))
    )
      N.pop();
    /* Kiefer: kurz und wieder abwaerts */ map.head = N.at(-1);
    ['neck', 'neck1', 'neck2', 'neck3'].forEach((n, i) => {
      if (i < N.length - 1) map[n] = N[i];
    });
  }
  if (quad) {
    const t = kids
      .get(hind.j)
      .filter(k => !used.has(k) && !back.includes(k))
      .sort((a, b) => far(b).d - far(a).d)[0];
    if (t !== undefined)
      far(t)
        .path.slice(0, 8)
        .forEach((i, k) => {
          map['tail' + (k + 1)] = i;
        });
  }
  return { map, quad, chest };
}
