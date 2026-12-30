// Describe chains by their endpoints and capabilities, independent of bone naming.
import { dist } from './math.js';

export function anatomy(model, root, chains) {
  const node = name => {
    const n = model.by[name];
    if (!n) throw Error('Unknown anatomy node: ' + name);
    return n;
  };
  const body = node(root),
    used = new Set();
  const limbs = chains.map(({ base, tip, roles }) => {
    const end = node(tip),
      start = node(base);
    let n = end,
      length = 0,
      hinges = 0,
      found = false;
    while (n && n !== body) {
      if (!found) {
        if (used.has(n.i)) throw Error('Shared limb segment: ' + n.name);
        used.add(n.i);
        if (n.joint === 'hinge') hinges++;
        if (n === start) found = true;
        else if (n.parent >= 0) length += dist(n.rest, model.nodes[n.parent].rest);
      }
      n = model.nodes[n.parent];
    }
    if (!found || n !== body || !length || hinges < 2 || !roles?.length)
      throw Error('Invalid limb chain: ' + base + ' to ' + tip);
    return { base, tip, roles, length, origin: start.rest, rest: end.rest };
  });
  return { root, limbs };
}

// Minimum total effort, one chain per simultaneous task. Targets in rest space.
export function assignTasks(body, tasks) {
  const choices = tasks.map(({ role, targets }) => {
    if (!targets.length) throw Error('Missing targets for ' + role);
    return body.limbs
      .filter(l => l.roles.includes(role))
      .map(l => {
        const extension = Math.max(...targets.map(p => dist(l.origin, p))) / l.length;
        const travel = targets.reduce((a, p) => a + dist(l.rest, p), 0) / targets.length;
        return { limb: l, cost: travel / l.length + extension ** 4, extension };
      })
      .filter(x => x.extension <= 1)
      .sort((a, b) => a.cost - b.cost);
  });
  const path = [],
    busy = new Set();
  let best,
    limit = Infinity;
  function search(i, cost) {
    if (cost >= limit) return;
    if (i === tasks.length) {
      limit = cost;
      best = path.slice();
      return;
    }
    for (const opt of choices[i]) {
      if (busy.has(opt.limb)) continue;
      busy.add(opt.limb);
      path.push({ ...opt, task: tasks[i] });
      search(i + 1, cost + opt.cost);
      path.pop();
      busy.delete(opt.limb);
    }
  }
  search(0, 0);
  if (!best) throw Error('No reachable allocation for ' + tasks.map(t => t.role).join(', '));
  return best;
}
