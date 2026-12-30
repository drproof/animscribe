import { dist, sub, dot } from './math.js';

// Sample the horizontal slice of each leg's reach at stance and swing
// heights. Two parallel hinges after a vertical swivel retain a fixed
// component along the bend axis. It sets a lower bound on horizontal reach.
export function planWorkspace(feet, body, L, sweep, lift, plan, nodes) {
  const paths = feet.map(q => {
    const links = [...q.joints].reverse(),
      hip = links[0],
      tip = q.f.rest;
    const lengths = links.map((joint, i) => dist(joint.rest, links[i + 1]?.rest ?? tip));
    const span = lengths.reduce((a, b) => a + b, 0);
    const inner = Math.max(0, 2 * Math.max(...lengths) - span);
    const axis = links[1].axis;
    const planar =
      links.length === 3 &&
      Math.abs(hip.axis[1]) > 0.99 &&
      lengths[0] < 1e-5 &&
      Math.abs(axis[1]) < 0.01 &&
      Math.abs(dot(axis, links[2].axis)) > 0.99;
    const fixed = planar ? Math.abs(dot(axis, sub(tip, hip.rest))) : 0;
    const [x, y, z] = sub(tip, hip.rest);
    const h = -y - 0.07 * L;
    const space = Math.hypot(x, z);
    const radial = space > 0 && Math.abs(z) > 0.32 * space;
    const mount = nodes[hip.parent];
    const localZ = mount ? hip.rest[2] - mount.rest[2] : 0;
    const edge = mount?.geo?.kind === 'box' ? Math.abs(localZ) - mount.geo.ext[2] : Infinity;
    const nearEdge = plan.edge && Math.abs(edge) < 0.1 * L && links.some(n => plan.hits.includes(n.name));
    const candidates = [];
    for (const dx of [0, 0.06, 0.12, 0.18, 0.24])
      for (const dz of [0, -0.06, 0.06, -0.12, 0.12, -0.18, 0.18]) {
        const X = x + Math.sign(x) * dx * L,
          Z = z + dz * L;
        let penalty = 0;
        for (const [forward, up] of [
          [-sweep / 2, 0],
          [0, 0],
          [sweep / 2, 0],
          [0, lift],
          [-sweep * 0.35, lift * 0.6],
          [sweep * 0.35, lift * 0.6],
        ]) {
          const r = Math.hypot(X, Z + forward),
            d = Math.hypot(r, h - up);
          penalty += Math.max(0, inner + 0.06 * L - d, d - span + 0.035 * L, fixed + 0.12 * L - r) ** 2;
        }
        const bias = nearEdge
          ? plan.edge * Math.sign(localZ * edge) * 0.16 * L
          : plan.bias * L * Math.sign(q.top[2] - body.rest[2]);
        const cost = penalty * 200 + ((dx - (nearEdge ? 0.18 : 0)) * L) ** 2 + (dz * L - bias) ** 2;
        candidates.push({ cost, dx: X - x, dz: Z - z });
      }
    const best = candidates.sort((a, b) => a.cost - b.cost)[0];
    return { best, radial };
  });
  feet.forEach((q, i) => {
    const { best } = paths[i];
    q.restSole = q.S;
    q.S = [q.S[0] + best.dx, q.S[1], q.S[2] + best.dz];
  });
  return paths.filter(p => p.radial).length >= feet.length / 2;
}

export const alternatives = [
  { name: 'reach', bias: 0, lift: 0.65 },
  { name: 'inward', bias: -0.16, lift: 0.7 },
  { name: 'outward', bias: 0.16, lift: 0.7 },
  { name: 'edge', bias: 0, lift: 0.65, edge: 1 },
  { name: 'edge-reverse', bias: 0, lift: 0.65, edge: -1 },
  { name: 'compact', bias: 0, lift: 0.4 },
];
