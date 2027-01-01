import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { generate, defaultSeed } from './stress-scenes.mjs';
import { openBody, checkBody, exportBody } from '../../src/any/tools.js';
import { moveBody } from '../../src/any/move.js';
import { skinned } from '../../src/any/check.js';
import { add, sub, qrot, dist, dot, mix, clamp } from '../../src/math.js';

// Segment distance, same geometry as any/check.js but no rest or depth exclusions.
function gap(a, b, c, d) {
  const u = sub(b, a),
    v = sub(d, c),
    w = sub(a, c);
  const A = dot(u, u),
    D = dot(v, v),
    H = dot(u, v),
    E = dot(u, w),
    F = dot(v, w),
    den = A * D - H * H;
  let s = den > 1e-12 ? clamp((H * F - D * E) / den, 0, 1) : 0;
  const t = D ? clamp((H * s + F) / D, 0, 1) : 0;
  s = A ? clamp((H * t - E) / A, 0, 1) : 0;
  return dist(mix(a, b, s), mix(c, d, t));
}
export function measure(B, S, a) {
  const problems = checkBody(B, S).problems;
  const boxes = a.things.map(([n]) => B.things[n]);
  const verts = boxes.length ? B.meshes.flatMap(m => m.pos.map((p, i) => ({ p, J: m.J[i], w: m.W[i] }))) : [];
  const keys = new Set(S.rows.map(r => Math.round((r.t / S.dur) * (S.frames.length - 1))));
  let block = 0,
    self = 0,
    key = 0,
    initial = 0;
  for (const [i, f] of S.frames.entries()) {
    let b = 0,
      h = 0;
    for (const v of verts) {
      const [x, y, z] = skinned(B, f, v);
      for (const { lo, hi } of boxes)
        b = Math.max(b, Math.min(x - lo[0], hi[0] - x, y - lo[1], hi[1] - y, z - lo[2], hi[2] - z));
    }
    if (a.pair) {
      const [L, R] = a.pair.names.map(n => {
        const c = B.chains[n],
          j = c.joints.at(-1);
        return [...c.joints.map(k => f.p[k]), add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)))];
      });
      const diameter = 2 * a.pair.r;
      for (let j = 1; j < L.length; j++)
        for (let k = 1; k < R.length; k++) h = Math.max(h, diameter - gap(L[j - 1], L[j], R[k - 1], R[k]));
    }
    block = Math.max(block, b);
    self = Math.max(self, h);
    if (!i) initial = Math.max(b, h);
    if (keys.has(i)) key = Math.max(key, b, h);
  }
  if (!Number.isFinite(block + self)) throw Error('invalid geometry');
  const free = Math.max(block, self) <= 1e-6 && !problems.some(p => /^HIT /.test(p));
  return { problems, block, self, key, initial, free, clean: free && !problems.length };
}
export function run(id, seed = defaultSeed, replay) {
  const a = generate(id, seed);
  const {
    B,
    spec,
    clips: [S],
  } = openBody(a.src, () => a.glb);
  const after = measure(B, S, a);
  const before = S.detours.length ? measure(B, moveBody(B, spec, spec.clips[0], false), a) : after;
  if (replay) {
    mkdirSync(replay, { recursive: true });
    writeFileSync(replay + '/model.glb', a.glb);
    writeFileSync(replay + '/stress.rig', a.src);
    writeFileSync(replay + '/motion.glb', exportBody(B, [S], true));
  }
  return {
    id,
    seed,
    group: a.group,
    model: a.model,
    blocks: a.things.length,
    detours: S.detours.length,
    before,
    after,
  };
}
if (!isMainThread && workerData?.stress) {
  const { start, count, jobs, seed } = workerData;
  for (let id = start; id < count; id += jobs) {
    try {
      parentPort.postMessage(run(id, seed));
    } catch (e) {
      parentPort.postMessage({ id, seed, error: String(e.stack) });
    }
  }
} else if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [arg = '1000', s = defaultSeed, j = '11'] = process.argv.slice(2);
  const seed = Number(s);
  if (arg.startsWith('replay=')) {
    const id = Number(arg.slice(7));
    console.log(run(id, seed, 'out/workflow/replay-' + seed + '-' + id));
  } else {
    const count = Number(arg),
      jobs = Math.min(count, Number(j)),
      rows = [];
    if (![seed, count, jobs].every(Number.isSafeInteger) || count < 1 || jobs < 1 || jobs > 64)
      throw Error('expected count seed jobs');
    await Promise.all(
      Array.from(
        { length: jobs },
        (_, start) =>
          new Promise((resolve, reject) => {
            const worker = new Worker(new URL(import.meta.url), {
              workerData: { stress: true, start, count, jobs, seed },
            });
            worker.on('message', r => {
              rows.push(r);
              if (rows.length % 100 === 0) console.log(rows.length);
              if (r.error && rows.length < 30) console.error(r.error);
            });
            worker.on('error', reject);
            worker.on('exit', code => (code ? reject(Error('worker ' + code)) : resolve()));
          }),
      ),
    );
    if (rows.length !== count) throw Error('missing scenes');
    mkdirSync('out/workflow', { recursive: true });
    writeFileSync(
      'out/workflow/stress-' + seed + '-' + count + '.jsonl',
      rows
        .sort((a, b) => a.id - b.id)
        .map(r => JSON.stringify(r))
        .join('\n') + '\n',
    );
    console.log({
      count,
      clean: rows.filter(r => r.after?.clean).length,
      errors: rows.filter(r => r.error).length,
    });
    if (rows.some(r => r.error)) process.exitCode = 1;
  }
}
