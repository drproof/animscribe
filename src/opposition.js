import { palmFrame } from './weapon.js';
import {
  add,
  sub,
  mul,
  cross,
  dist,
  dot,
  norm,
  qaxis,
  qmul,
  qinv,
  qrot,
  qfromto,
  clamp,
  D,
  mix,
} from './math.js';

// Half the thickness of a finger bone from a to b, measured at the skin
export function thickness(external, n, a, b) {
  const u = sub(b, a),
    d = [];
  for (const m of external?.meshes ?? [])
    m.pos.forEach((p, k) => {
      if (!m.J[k].some((j, q) => j === n.name && m.W[k][q] > 0.6)) return;
      d.push(dist(p, add(a, mul(u, clamp(dot(sub(p, a), u) / dot(u, u), 0, 1)))));
    });
  d.sort((x, y) => x - y);
  return d.length > 5 ? d[d.length >> 1] : 0.3 * dist(a, b);
}

// Hand of a figure from a file: its own finger chains, palm and size. Vectors are relative to the wrist in the rest pose.
// size compares the hand with the one of the built-in figure.
function ownHand(M, side) {
  const known = (M.ownHands ??= {});
  if (side in known) return known[side];
  known[side] = null;
  const wrist = M.by['hand.' + side],
    digits = {};
  for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const J = [1, 2, 3].map(i => M.by[f + i + '.' + side]);
    if (J.some(n => !n)) return null;
    // The tip is where the skin of the last phalanx ends
    const last = J[2],
      skin = [];
    for (const m of M.external.meshes)
      m.pos.forEach((p, i) => {
        if (m.J[i].some((j, k) => j === last.name && m.W[i][k] > 0.6)) skin.push([dist(p, last.rest), p]);
      });
    skin.sort((a, b) => b[0] - a[0]);
    const far = skin.slice(0, Math.max(1, Math.ceil(skin.length * 0.08))),
      end =
        far.length > 1
          ? mul(
              far.reduce((s, q) => add(s, q[1]), [0, 0, 0]),
              1 / far.length,
            )
          : null,
      link = sub(last.rest, J[1].rest),
      way = end && sub(end, last.rest),
      long = way ? Math.hypot(...way) : 0;
    const tip = long > 0.2 * Math.hypot(...link) ? mul(way, 0.8) : mul(link, 0.85);
    digits[f] = [...J.map(n => sub(n.rest, wrist.rest)), sub(add(last.rest, tip), wrist.rest)];
    J.forEach(
      (n, i) =>
        (n.thick ??= thickness(
          M.external,
          n,
          add(digits[f][i], wrist.rest),
          add(digits[f][i + 1], wrist.rest),
        )),
    );
  }
  const palm = M.external.meshes.flatMap(m =>
    m.pos
      .filter((_, i) => m.J[i].some((j, k) => j === wrist.name && m.W[i][k] > 0.5))
      .map(p => sub(p, wrist.rest)),
  );
  const f = palmFrame(M.by, side, M.scale, 0, M.external),
    size = Math.hypot(...digits.middle[0]) / (0.089 * M.scale);
  return (known[side] = {
    out: f.out,
    down: f.palm,
    up: f.up,
    palm: palm.filter((_, i) => i % Math.ceil(palm.length / 250) === 0),
    size,
    digits,
    plans: {},
  });
}

// Place the long axis across the knuckles. The thumb and fingertips span
// the shorter horizontal dimension; leave space for the thumb pad.
export function opposition(M, h, frame) {
  const geo = h.n.geo,
    s = M.scale;
  if (!h.reach || h.fixed || frame.parts.length !== 1 || !M.by['thumb3.' + h.h.name.at(-1)] || !geo) return;
  const [x, y, z] = geo.ext,
    ball = geo.kind === 'ball';
  if (!ball && geo.kind !== 'box') return;
  // A modelled hand spans the side that points away from the figure
  const half = M.external ? z : Math.min(x, z),
    own = M.external ? ownHand(M, h.h.name.at(-1)) : null,
    unit = s * (own?.size ?? 1);
  if (M.external && !own) return;
  if (half < 0.038 * unit || half > 0.075 * unit || y > 0.08 * s || (!ball && y > half * 1.25)) return;
  const side = h.h.name.endsWith('l') ? 1 : -1;
  const out = own?.out ?? norm(sub(h.h.rest, M.by['elbow.' + h.h.name.at(-1)].rest));
  const down = own?.down ?? [0, -1, 0],
    up = own?.up ?? [0, 0, 1];
  const at = 0.069 * unit,
    clear = (ball ? 0.031 : 0.034) * s;
  const o = { out, down, up, side, half, ball, at, clear, height: y, shift: 0.012 * unit, unit, own };
  o.along = out;
  o.under = down;
  return own ? { ...planOwn(M, h, o, x) } : o;
}

// How a modelled hand comes to the thing: how far it is tilted down, how far it stands across the grip, how far in front of the
// wrist, how far below the knuckles and how far to the side the thing lies. Compared by how well all five digits reach their sides
// without the palm sinking in.
const RANGE = [
  [0, 60],
  [0, 70],
  [0.02, 0.16],
  [0, 0.06],
  [-0.04, 0.05],
];
function planOwn(M, h, o, wide) {
  const { own, unit, half, height } = o,
    key = [half, height, wide, o.ball].join();
  if (!(key in own.plans)) {
    let best = Infinity;
    const rate = a => {
      const [tilt, turn] = a.map(v => v * D),
        ahead = sub(mul(o.out, Math.cos(tilt)), mul(o.down, Math.sin(tilt))),
        // The level grip axis from the thumb to the fingers, straight down and across, as the hand sees them
        along = sub(mul(ahead, Math.cos(turn)), mul(o.up, Math.sin(turn))),
        across = add(mul(ahead, Math.sin(turn)), mul(o.up, Math.cos(turn))),
        under = add(mul(o.out, Math.sin(tilt)), mul(o.down, Math.cos(tilt))),
        q = {
          ...o,
          along,
          across,
          under,
          at: a[2] * unit,
          clear: dot(own.digits.middle[0], under) + a[3] * unit,
          shift: a[4] * unit,
          plan: a,
        };
      const gap = p => {
        const v = [dot(p, along) - q.at, dot(p, under) - q.clear - height, dot(p, across) - q.shift];
        if (o.ball) return Math.hypot(...v) - half;
        const e = [Math.abs(v[0]) - half, Math.abs(v[1]) - height, Math.abs(v[2]) - wide];
        return Math.hypot(...e.map(k => Math.max(k, 0))) + Math.min(0, Math.max(...e));
      };
      const deep = Math.max(0, 0.002 * unit - Math.min(...own.palm.map(gap))) / M.scale;
      const cost =
        fitDigits(M, { ...h, grip: { opposed: q } }, gap, null, null, true) +
        60 * deep ** 2 +
        2e-7 * ((a[0] - 30) ** 2 + (a[1] - 25) ** 2);
      if (cost >= best) return false;
      best = q.cost = cost;
      own.plans[key] = q;
      return true;
    };
    let a = [
      [10, 10, 0.05, 0.04, 0.01],
      [25, 20, 0.05, 0.04, 0.01],
      [40, 20, 0.05, 0.04, 0.01],
      [25, 45, 0.045, 0.035, 0.02],
      [40, 45, 0.045, 0.04, 0.02],
    ].reduce((b, v) => (rate(v) ? v : b), null);
    for (const step of [
      [15, 15, 0.012, 0.01, 0.01],
      [8, 8, 0.006, 0.005, 0.005],
      [4, 4, 0.003, 0.002, 0.003],
    ])
      for (let n = 0, better = true; better && n < 4; n++) {
        better = false;
        for (let j = 0; j < a.length; j++)
          for (const sign of [-1, 1]) {
            const b = [...a];
            b[j] = clamp(a[j] + sign * step[j], ...RANGE[j]);
            if (b[j] === a[j] || !rate(b)) continue;
            a = b;
            better = true;
          }
      }
  }
  return own.plans[key];
}

export function approach(g, h, f, c) {
  const o = g.opposed;
  const R = qmul(f.W[h.n.i], h.n.R);
  const lateral = o.own ? false : (h.route?.lateral ?? h.n.geo.ext[0] < h.n.geo.ext[2]);
  const axis = qrot(R, [0, 0, 1]);
  const along = h.route?.angle ? qrot(qaxis([0, 1, 0], -o.side * h.route.angle), axis) : axis;
  const flat = qfromto(o.along, along);
  // The hand of a figure from a file may hang at a slant in its rest pose, and it comes tilted: straighten that too
  const W = o.own ? qmul(qfromto(qrot(flat, o.under), [0, -1, 0]), flat) : flat;
  // Across the palm, the thumb has more reach than the little finger.
  const offset = lateral
    ? qrot(R, [o.side * o.shift, 0, 0])
    : o.own
      ? mul(qrot(W, o.across), -o.shift)
      : [0, 0, 0];
  o.lateral = lateral ? qrot(qinv(W), qrot(R, [-o.side, 0, 0])) : null;
  o.half = h.n.geo.ext[lateral ? 0 : 2];
  return {
    X: qmul(W, qinv(h.h.M)),
    p: sub(add(c, offset), add(mul(along, o.at), [0, -o.height - o.clear, 0])),
    arc: [0, 0.09, 0],
  };
}

// Fit each phalanx capsule in wrist coordinates. Only the basal thumb
// joint has full opposition; the two distal joints curl towards the palm.
export function fitDigits(M, h, localGap, HAND, THICK, quick = false) {
  let total = 0;
  const o = h.grip.opposed,
    s = M.scale,
    side = h.h.name.at(-1),
    result = {};
  const u = o.unit;
  const vec = ([x, y, z]) => add(mul(o.out, x * s), add(mul(o.down, y * s), mul(o.up, z * s)));
  for (const name of Object.keys(o.own?.digits ?? HAND)) {
    const P = o.own?.digits[name] ?? HAND[name].map(vec),
      J = [1, 2, 3].map(i => M.by[name + i + '.' + side]);
    const thumb = name === 'thumb',
      thick = J.map(n => n.thick ?? 0),
      r = o.own ? [thick[0], ...thick] : THICK[name].map(v => v * s);
    const ranges = thumb
      ? [
          [-65, 32],
          [-15, 100],
          [0, 85],
          [0, 80],
          [-40, 55],
        ]
      : o.own
        ? J.map((n, i) => [n.finger.lo - (i ? 0 : 12), n.finger.hi])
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
          // A modelled thumb stays near the way it was modelled instead of folding back over the wrist
          if (o.own) {
            const bend = Math.acos(clamp(dot(norm(qrot(Q, link)), norm(direction)), -1, 1)) / D;
            loss += 4e-7 * Math.max(0, bend - (i ? 35 : 20)) ** 2;
          }
        } else {
          const axis = qrot(qinv(J[i].M), J[i].finger.axis);
          next = qmul(Q, qaxis(axis, a[i]));
          if (little && i === 0) next = qmul(qaxis(mul(o.down, -o.side), a[3]), next);
        }
        if (save) result[J[i].name] = qmul(qmul(J[i].M, qmul(qinv(Q), next)), qinv(J[i].M));
        const end = add(p, qrot(next, link));
        for (let j = 0; j <= 6; j++) {
          const v = j / 6,
            b = mix(p, end, v);
          const radius = Math.max(r[i] * (1 - v) + r[i + 1] * v, J[i].thick ?? 0);
          const gap = (localGap(b) - radius) / s;
          const floor = (o.clear + 2 * o.height - dot(b, o.under) - radius) / s;
          loss += 200 * (Math.min(0, gap - 0.0006) ** 2 + Math.min(0, floor - 0.0006) ** 2);
        }
        Q = next;
        p = end;
      }
      const radius = Math.max(J[2].thick ?? 0, r[3]);
      const dx = (dot(p, o.along) - o.at) * (thumb ? -1 : 1),
        d = dot(p, o.under);
      const target = o.half + radius;
      if (o.lateral) {
        const x = dot(sub(p, mul(o.out, o.at)), o.lateral) - o.shift;
        if (thumb || little) {
          if (thumb) loss += 2 * ((dot(p, o.out) - o.at + 0.015 * u) / s) ** 2;
          loss += 12 * ((x - (thumb ? target : -target)) / s) ** 2;
          loss += 5 * ((d - (o.clear + 0.015 * u)) / s) ** 2;
        } else loss += ((localGap(p) - radius - 0.005 * u) / s) ** 2;
        return loss;
      }
      loss += ((localGap(p) - radius) / s) ** 2 * 4;
      loss +=
        ((d - (o.ball ? depth - Math.min(0.022 * u, 0.32 * o.half) : Math.min(depth, o.clear + 0.038 * u))) /
          s) **
        2;
      loss += Math.max(0, ((o.ball ? 0.84 : 1) * target - dx) / s) ** 2 * 6;
      // Thumb and middle finger press against each other near the middle of the thing
      if (o.own) loss += thumb || name === 'middle' ? 0.25 * ((dot(p, o.across) - o.shift) / s) ** 2 : 0;
      else if (thumb) loss += 0.25 * ((dot(p, o.up) - 0.018 * u) / s) ** 2;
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
      // A hand modelled with bent fingers starts from its own bend
      if (o.own && !thumb) a = a.map((v, i) => clamp(v + ranges[i][0] - [-12, 5, 3][i], ...ranges[i]));
      if (little) a.push(20);
      let e = cost(a);
      for (const step of quick ? [20, 8, 3] : [20, 10, 5, 2, 1, 0.4, 0.15])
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
    total += score;
    if (!quick) cost(best, true);
  }
  if (quick) return total;
  // Modelled skin often hangs on two neighbouring fingers at once: moving one shifts the other a little
  for (let k = 0; k < (o.own ? 3 : 1); k++) refinePads(M, h, result, localGap);
  return result;
}

// The skinned pads are narrower than their conservative capsule proxies.
// Close the last millimetres around each MCP using the actual skin weights.
function refinePads(M, h, pose, gap) {
  const o = h.grip.opposed,
    hand = h.h,
    side = hand.name.at(-1);
  const meshes = o.own
    ? M.external.meshes.map(m => ({ ...m, J: m.J.map(L => L.map(k => M.by[k]?.i)) }))
    : [M.skins.find(m => m.name === 'Hand' + side.toUpperCase())?.mesh].filter(Boolean);
  if (!meshes.length) return;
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
  for (const mesh of meshes)
    mesh.pos.forEach((v, i) => {
      let root,
        most = 0,
        weight = 0,
        p = [0, 0, 0];
      mesh.J[i].forEach((j, k) => {
        const w = mesh.W[i][k],
          b = world.get(j);
        if (!w || !b || (!b.root && !o.own)) return;
        if (b.root) {
          if (w > most) root = b.root;
          most = Math.max(most, w);
          weight += w;
        }
        p = add(p, mul(add(b.p, qrot(b.W, sub(v, M.nodes[j].rest))), w));
      });
      if (root && weight > (o.own ? 0.6 : 0.999)) clouds.get(root).push(sub(p, world.get(root.i).p));
    });
  for (const [root, points] of clouds) {
    const thumb = root.name.startsWith('thumb');
    if (o.lateral && !thumb && !root.name.startsWith('pinky')) continue;
    const axis = mul(o.lateral ? o.out : (o.across ?? o.up), (thumb ? 1 : -1) * o.side);
    const origin = world.get(root.i).p;
    const clearance = a => {
      const q = qaxis(axis, a);
      let min = Infinity;
      for (const p of points) {
        const v = add(origin, qrot(q, p));
        // Keep the knuckles clear of the top face while the pads close on the sides.
        const extra =
          !o.ball && !o.lateral && dot(v, o.under) < o.clear + 0.001 * M.scale ? 0.00018 * M.scale : 0;
        min = Math.min(min, gap(v) - extra);
      }
      return min;
    };
    // On a modelled finger the skin may also lie deeper than its measured thickness, then it opens a little
    let lo = o.own ? -14 : 0,
      hi = o.own ? 14 : o.lateral ? 16 : 7;
    const margin = 0.00022 * M.scale;
    if (o.own) {
      // The last angle before the skin touches; if it is inside at every angle, the one that comes nearest to outside
      const all = [];
      for (let a = lo; a <= hi; a += 2) all.push([a, clearance(a)]);
      const k = all.findLastIndex(([, d], i) => d > margin && i < all.length - 1 && all[i + 1][1] <= margin);
      if (k >= 0) [lo, hi] = [all[k][0], all[k][0] + 2];
      else if (all.at(-1)[1] > margin) continue;
      else lo = hi = all.reduce((x, y) => (y[1] > x[1] ? y : x))[0];
    } else if (clearance(lo) <= margin || clearance(hi) > margin) continue;
    for (let j = 0; j < 12; j++) {
      const a = (lo + hi) / 2;
      if (clearance(a) > margin) lo = a;
      else hi = a;
    }
    pose[root.name] = qmul(qaxis(qrot(hand.M, axis), lo), pose[root.name]);
  }
}
