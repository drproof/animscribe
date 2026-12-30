import { anatomy } from './anatomy.js';
import { readGLB, worldOf } from './gltf.js';
import { sole, phaseFeet } from './march.js';
import { dist } from './math.js';

// Rigid GLB parts have no joint metadata. Rotation tracks are evidence of mobility.
export function analyzeGLB(bytes) {
  const { g } = readGLB(bytes);
  if (g.skins?.length) throw Error('Expected rigid parts, not a skinned character');
  const moving = new Set();
  for (const clip of g.animations ?? [])
    for (const { target } of clip.channels) if (target.path === 'rotation') moving.add(target.node);
  if (!moving.size) throw Error('No rotation tracks to infer joints');
  const { W, par } = worldOf(g);
  const names = new Set();
  const nodes = g.nodes.map((n, i) => {
    let name = n.name || 'node' + i;
    while (names.has(name)) name += '_';
    names.add(name);
    return { i, name, parent: par[i], rest: W[i].slice(12, 15), joint: moving.has(i) ? 'hinge' : 'fixed' };
  });
  return analyzeAnatomy({ nodes, by: Object.fromEntries(nodes.map(n => [n.name, n])) }, true);
}

// Y up, forward +Z. Split the largest articulated tree at its first mobile joints.
export function analyzeAnatomy(model, inferred = false) {
  const { nodes } = model,
    kids = nodes.map(() => []);
  for (const n of nodes) if (n.parent >= 0) kids[n.parent].push(n);
  const mobile = n => n.joint === 'hinge';
  const descend = n => [n, ...kids[n.i].flatMap(descend)];
  const roots = nodes
    .filter(n => n.parent < 0)
    .map(n => ({ n, count: descend(n).filter(j => mobile(j) || j.joint === 'soft').length }));
  const root = roots.sort((a, b) => b.count - a.count)[0]?.n;
  if (!root || !roots[0].count) throw Error('No articulated root');
  const tree = descend(root);
  const flexible = [];
  for (const n of tree) {
    if (n.joint !== 'soft' || nodes[n.parent]?.joint === 'soft') continue;
    const segments = descend(n).filter(j => j.joint === 'soft');
    flexible.push({ base: n.name, segments: segments.length, roles: ['wave'] });
  }
  const floor = Math.min(...tree.map(n => (inferred ? n.rest[1] : sole(n)[1])));
  const height = root.rest[1] - floor;
  const first = n => (mobile(n) ? [n] : kids[n.i].flatMap(first));
  const chains = [],
    heads = [],
    unknown = [],
    details = [];
  for (const base of kids[root.i].flatMap(first)) {
    const joints = [base];
    let last = base;
    for (;;) {
      const next = kids[last.i].flatMap(first);
      if (next.length !== 1) {
        if (next.length) last = null;
        break;
      }
      last = next[0];
      joints.push(last);
    }
    const info = joints.map(n => ({ name: n.name, axis: n.axis ?? null, limits: n.lim ?? null }));
    if (!last) {
      unknown.push(base.name);
      continue;
    }
    if (joints.length === 1) {
      if (base.rest[1] >= root.rest[1] && kids[base.i].length) heads.push({ name: base.name, joints: info });
      else unknown.push(base.name);
      continue;
    }
    // Stop at the first contact part, before any attached decorations or cargo.
    const tip = kids[last.i].length === 1 ? kids[last.i][0] : last;
    const end = tip === last && !inferred ? sole(last) : tip.rest;
    const low = height > 0 && end[1] - floor < height * 0.22 && base.rest[1] - end[1] > height * 0.45;
    const rear = base.rest[2] < root.rest[2] && end[2] < base.rest[2];
    const kind = low ? 'leg' : rear ? 'tail' : 'arm';
    const roles = low ? ['walk'] : rear ? ['grasp', 'scan'] : ['carry', 'scan'];
    if (tip === last && (inferred || !low)) {
      unknown.push(base.name);
      continue;
    }
    chains.push({ base: base.name, tip: tip.name, roles });
    details.push({ kind, joints: info, end });
  }
  const body = anatomy(model, root.name, chains);
  body.limbs.forEach((l, i) => {
    Object.assign(l, details[i]);
    l.length += dist(l.rest, l.end);
  });
  const feet = body.limbs.filter(l => l.kind === 'leg').map(l => model.by[l.tip]);
  let gait = null;
  if (feet.length >= 2) {
    const ring = body.limbs
      .filter(l => l.kind === 'leg')
      .map(l => ({
        f: model.by[l.tip],
        S: inferred ? l.end : sole(model.by[l.tip]),
        top: l.origin,
      }));
    const L = ring.reduce((sum, f) => sum + f.top[1] - f.S[1], 0) / ring.length;
    phaseFeet(ring, root, L);
    gait = ring.map(f => ({ tip: f.f.name, phase: f.ph }));
  }
  return { ...body, heads, flexible, unknown, gait, inferred };
}
