// Pose-local constraints for biped hand IK. All distances in world metres.
import { add, sub, mul, mix, dist, dot, clamp, qaxis, qrot, qinv, qmul } from './math.js';

function segmentGap(p, a, b) {
  const v = sub(b, a);
  return dist(p, mix(a, b, clamp(dot(sub(p, a), v) / Math.max(1e-10, dot(v, v)), 0, 1)));
}

export function bodyConstraints(M, F, box, held) {
  const { by, scale: s } = M,
    p = name => F.p[by[name].i],
    inverse = qinv(qmul(F.W[box.i], box.R)),
    gap = v => (held ? box.sdf(qrot(inverse, sub(v, F.p[box.i]))) : Infinity),
    right = qrot(F.W[by.hips.i], [1, 0, 0]);
  // Search the circle of possible elbow positions while preserving both lengths.
  // A weighted mean avoids hard switches between neighbouring angles.
  function elbow(c, origin, dir, along, radius, base, target) {
    const side = c === 'l' ? 1 : -1,
      hip = p('leg.' + c),
      knee = p('knee.' + c),
      foot = p('foot.' + c),
      centre = add(origin, mul(dir, along));
    let total = 0,
      angle = 0;
    for (let i = -8; i <= 8; i++) {
      const a = i * 15,
        u = qrot(qaxis(dir, a), base),
        e = add(centre, mul(u, radius));
      let cost = 0.025 * (i * i) + 0.6 * (1 - side * dot(u, right));
      for (const v of [e, mix(origin, e, 0.72), mix(e, target, 0.32)]) {
        const leg = Math.min(segmentGap(v, hip, knee), segmentGap(v, knee, foot));
        cost += Math.max(0, 0.145 - leg / s) ** 2 * 900 + Math.max(0, 0.05 - gap(v) / s) ** 2 * 800;
      }
      const w = Math.exp(-cost);
      total += w;
      angle += w * a;
    }
    return qrot(qaxis(dir, angle / Math.max(1e-30, total)), base);
  }
  return { gap, elbow, right };
}
