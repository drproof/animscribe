import { capsules, between } from '../../src/any/capsules.js';
import { add, sub, qrot } from '../../src/math.js';

// Raw capsule depth, including neighbours. No rest subtraction or checker tolerance.
export function depths(B, S, leg, trunk) {
  const links = chain => capsules(B).filter(q => chain.joints.includes(q.j));
  const A = links(leg),
    Z = links(trunk);
  if (!A.length || !Z.length) throw Error('missing capsule');
  return S.frames.map(f => {
    const line = c => [f.p[c.j], add(f.p[c.j], qrot(f.W[c.j], sub(c.end, c.a)))];
    let worst = -Infinity;
    for (const a of A)
      for (const z of Z) worst = Math.max(worst, a.r + z.r - between(...line(a), ...line(z)));
    return worst;
  });
}
