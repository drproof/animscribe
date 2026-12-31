import { add, sub, mul, dist, dot, norm, qaxis, qmul, qinv, qrot, qfromto, clamp, D, mix } from './math.js';

// Place the long axis across the knuckles. The thumb and fingertips span
// the shorter horizontal dimension; leave space for the thumb pad.
export function opposition(M, h, frame) {
  const geo = h.n.geo,
    s = M.scale;
  if (
    !h.reach ||
    h.fixed ||
    M.external ||
    frame.parts.length !== 1 ||
    !M.by['thumb3.' + h.h.name.at(-1)] ||
    !geo
  )
    return;
  const [x, y, z] = geo.ext,
    ball = geo.kind === 'ball';
  if (!ball && geo.kind !== 'box') return;
  const half = Math.min(x, z);
  if (half < 0.038 * s || half > 0.075 * s || y > 0.08 * s || (!ball && y > half * 1.25)) return;
  const side = h.h.name.endsWith('l') ? 1 : -1;
  const out = norm(sub(h.h.rest, M.by['elbow.' + h.h.name.at(-1)].rest));
  const down = [0, -1, 0];
  const at = 0.069 * s,
    clear = (ball ? 0.031 : 0.034) * s;
  return { out, down, side, half, ball, at, clear, height: y, shift: 0.012 * s };
}

export function approach(g, h, f, c) {
  const o = g.opposed;
  const R = qmul(f.W[h.n.i], h.n.R);
  const lateral = h.route?.lateral ?? h.n.geo.ext[0] < h.n.geo.ext[2];
  const axis = qrot(R, [0, 0, 1]);
  const along = h.route?.angle ? qrot(qaxis([0, 1, 0], -o.side * h.route.angle), axis) : axis;
  const W = qfromto(o.out, along);
  // Across the palm, the thumb has more reach than the little finger.
  const offset = lateral ? qrot(R, [o.side * o.shift, 0, 0]) : [0, 0, 0];
  o.lateral = lateral ? qrot(qinv(W), qrot(R, [-o.side, 0, 0])) : null;
  o.half = h.n.geo.ext[lateral ? 0 : 2];
  return {
    X: qmul(W, qinv(h.h.M)),
    p: sub(add(c, offset), add(mul(along, o.at), mul(o.down, o.height + o.clear))),
    arc: [0, 0.09, 0],
  };
}

// Fit each phalanx capsule in wrist coordinates. Only the basal thumb
// joint has full opposition; the two distal joints curl towards the palm.
export function fitDigits(M, h, localGap, HAND, THICK) {
  const o = h.grip.opposed,
    s = M.scale,
    side = h.h.name.at(-1),
    result = {};
  const vec = ([x, y, z]) => add(mul(o.out, x * s), [0, -y * s, z * s]);
  for (const name of Object.keys(HAND)) {
    const P = HAND[name].map(vec),
      J = [1, 2, 3].map(i => M.by[name + i + '.' + side]);
    const thumb = name === 'thumb',
      r = THICK[name].map(v => v * s);
    const ranges = thumb
      ? [
          [-65, 32],
          [-15, 100],
          [0, 85],
          [0, 80],
          [-40, 55],
        ]
      : [
          [0, 78],
          [5, 95],
          [3, 55],
        ];
    const depth = o.clear + o.height;
    const little = o.lateral && name === 'pinky';
    if (little) ranges.push([0, 44]);
    const cost = (a, save = false) => {
      let p = P[0],
        Q = [0, 0, 0, 1],
        loss = 0;
      for (let i = 0; i < 3; i++) {
        const link = sub(P[i + 1], P[i]);
        let next;
        if (thumb) {
          const tilt = (a[1] + (i > 0 ? a[2] : 0) + (i > 1 ? a[3] : 0)) * D;
          const spread = (a[0] + (i * a[4]) / 2) * D;
          const direction = vec([
            Math.sin(spread),
            Math.cos(spread) * Math.sin(tilt),
            Math.cos(spread) * Math.cos(tilt),
          ]);
          next = qmul(qfromto(qrot(Q, link), direction), Q);
        } else {
          const axis = qrot(qinv(J[i].M), J[i].finger.axis);
          next = qmul(Q, qaxis(axis, a[i]));
          if (little && i === 0) next = qmul(qaxis([0, o.side, 0], a[3]), next);
        }
        if (save) result[J[i].name] = qmul(qmul(J[i].M, qmul(qinv(Q), next)), qinv(J[i].M));
        const end = add(p, qrot(next, link));
        for (let j = 0; j <= 6; j++) {
          const u = j / 6,
            b = mix(p, end, u);
          const radius = Math.max(r[i] * (1 - u) + r[i + 1] * u, J[i].thick ?? 0);
          const gap = (localGap(b) - radius) / s;
          const floor = (o.clear + 2 * o.height - dot(b, o.down) - radius) / s;
          loss += 200 * (Math.min(0, gap - 0.0006) ** 2 + Math.min(0, floor - 0.0006) ** 2);
        }
        Q = next;
        p = end;
      }
      const radius = Math.max(J[2].thick ?? 0, r[3]);
      const dx = (dot(p, o.out) - o.at) * (thumb ? -1 : 1),
        d = dot(p, o.down);
      const target = o.half + radius;
      if (o.lateral) {
        const x = dot(sub(p, mul(o.out, o.at)), o.lateral) - o.shift;
        if (thumb || little) {
          if (thumb) loss += 2 * ((dot(p, o.out) - o.at + 0.015 * s) / s) ** 2;
          loss += 12 * ((x - (thumb ? target : -target)) / s) ** 2;
          loss += 5 * ((d - (o.clear + 0.015 * s)) / s) ** 2;
        } else loss += ((localGap(p) - radius - 0.005 * s) / s) ** 2;
        return loss;
      }
      loss += ((localGap(p) - radius) / s) ** 2 * 4;
      loss +=
        ((d - (o.ball ? depth - Math.min(0.022 * s, 0.32 * o.half) : Math.min(depth, o.clear + 0.038 * s))) /
          s) **
        2;
      loss += Math.max(0, ((o.ball ? 0.84 : 1) * target - dx) / s) ** 2 * 6;
      if (thumb) loss += 0.25 * ((p[2] - 0.018 * s) / s) ** 2;
      return loss;
    };
    const starts = thumb
      ? [
          [-42, 20, 60, 65, 35],
          [-20, 50, 45, 40, 20],
          [-35, 10, 75, 75, 35],
          [0, 45, 50, 35, 0],
        ]
      : [
          [15, 60, 30],
          [35, 35, 20],
          [0, 30, 40],
        ];
    let best,
      score = Infinity;
    if (thumb && o.lateral) starts.push([24, 5, 45, 46, 0], [22, 10, 35, 65, -10]);
    for (let a of starts) {
      if (little) a.push(20);
      let e = cost(a);
      for (const step of [20, 10, 5, 2, 1, 0.4, 0.15])
        for (let n = 0; n < 6; n++) {
          let improved = false;
          for (let j = 0; j < a.length; j++)
            for (const sign of [-1, 1]) {
              const b = [...a];
              b[j] = clamp(a[j] + step * sign, ...ranges[j]);
              const v = cost(b);
              if (v < e) {
                a = b;
                e = v;
                improved = true;
              }
            }
          if (!improved) break;
        }
      if (e < score) {
        score = e;
        best = a;
      }
    }
    cost(best, true);
  }
  refinePads(M, h, result, localGap);
  return result;
}

// The skinned pads are narrower than their conservative capsule proxies.
// Close the last millimetres around each MCP using the actual skin weights.
function refinePads(M, h, pose, gap) {
  const o = h.grip.opposed,
    hand = h.h,
    side = hand.name.at(-1);
  const mesh = M.skins.find(m => m.name === 'Hand' + side.toUpperCase())?.mesh;
  if (!mesh) return;
  const world = new Map([[hand.i, { p: [0, 0, 0], W: [0, 0, 0, 1] }]]);
  const clouds = new Map();
  for (const n of M.nodes) {
    if (!pose[n.name]) continue;
    const parent = M.nodes[n.parent],
      base = world.get(n.parent);
    const p = add(base.p, qrot(base.W, sub(n.rest, parent.rest)));
    const W = qmul(qmul(base.W, qinv(parent.M)), qmul(pose[n.name], n.M));
    const root = parent === hand ? n : base.root;
    world.set(n.i, { p, W, root });
    if (parent === hand) clouds.set(n, []);
  }
  mesh.pos.forEach((v, i) => {
    let root,
      weight = 0,
      p = [0, 0, 0];
    mesh.J[i].forEach((j, k) => {
      const w = mesh.W[i][k],
        b = world.get(j);
      if (!w || !b?.root) return;
      root = b.root;
      weight += w;
      p = add(p, mul(add(b.p, qrot(b.W, sub(v, M.nodes[j].rest))), w));
    });
    if (root && weight > 0.999) clouds.get(root).push(sub(p, world.get(root.i).p));
  });
  for (const [root, points] of clouds) {
    const thumb = root.name.startsWith('thumb');
    if (o.lateral && !thumb && !root.name.startsWith('pinky')) continue;
    const axis = o.lateral ? [thumb ? 1 : -1, 0, 0] : [0, 0, (thumb ? 1 : -1) * o.side];
    const origin = world.get(root.i).p;
    const clearance = a => {
      const q = qaxis(axis, a);
      let min = Infinity;
      for (const p of points) {
        const v = add(origin, qrot(q, p));
        // Keep the knuckles clear of the top face while the pads close on the sides.
        const extra =
          !o.ball && !o.lateral && dot(v, o.down) < o.clear + 0.001 * M.scale ? 0.00018 * M.scale : 0;
        min = Math.min(min, gap(v) - extra);
      }
      return min;
    };
    let lo = 0,
      hi = o.lateral ? 16 : 7;
    const margin = 0.00022 * M.scale;
    if (clearance(0) <= margin || clearance(hi) > margin) continue;
    for (let j = 0; j < 12; j++) {
      const a = (lo + hi) / 2;
      if (clearance(a) > margin) lo = a;
      else hi = a;
    }
    pose[root.name] = qmul(qaxis(qrot(hand.M, axis), lo), pose[root.name]);
  }
}
