// How a planned correction comes and goes. For every scene: does the clip still start and end in the authored pose where that
// pose was free, how hard is the added body motion, and how many smoothness hints does check add?
// node bench/body-workflow/ease.mjs COUNT SEED JOBS
import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads';
import { writeFileSync, mkdirSync } from 'node:fs';
import { generate, defaultSeed } from './stress-scenes.mjs';
import { measure } from './stress.mjs';
import { openBody, checkBody } from '../../src/any/tools.js';
import { moveBody } from '../../src/any/move.js';
import { sub, add, dist, len } from '../../src/math.js';

const jerks = text =>
  (/TIP JERK (.*?): the speed/.exec(text)?.[1].match(/\([\d.]+x\)/g) ?? []).map(s => parseFloat(s.slice(1)));

export function ease(id, seed) {
  const a = generate(id, seed),
    t0 = performance.now(),
    {
      B,
      spec,
      clips: [S],
    } = openBody(a.src, () => a.glb),
    ms = performance.now() - t0,
    row = { id, seed, group: a.group, model: a.model, ms, detours: S.detours.length };
  const after = measure(B, S, a);
  row.clean = after.clean;
  if (!S.detours.length) return row;
  const O = moveBody(B, spec, spec.clips[0], false),
    before = measure(B, O, a),
    N = S.frames.length - 1,
    off = i => Math.max(...S.frames[i].p.map((p, j) => dist(p, O.frames[i].p[j]))),
    body = S.frames.map((f, i) => sub(f.p[B.body], O.frames[i].p[B.body])),
    dt = S.times[1] - S.times[0];
  row.startFree = before.initial <= 1e-6;
  row.start = off(0);
  row.end = off(N);
  row.shift = Math.max(...body.map(len));
  // Largest added acceleration of the body in m/s2
  row.push = Math.max(
    0,
    ...body.slice(2).map((v, i) => len(add(sub(v, body[i + 1]), sub(body[i], body[i + 1]))) / dt ** 2),
  );
  row.jerkBefore = jerks(checkBody(B, O).text);
  row.jerkAfter = jerks(checkBody(B, S).text);
  row.kinds = S.detours.map(d =>
    d.shift ? (len(d.shift) ? 'shift' : 'global') : d.partner ? 'pair' : d.keys ? 'keys' : 'between',
  );
  return row;
}
if (!isMainThread && workerData?.ease) {
  const { start, count, jobs, seed } = workerData;
  for (let id = start; id < count; id += jobs) parentPort.postMessage(ease(id, seed));
} else if (isMainThread) {
  const [count = 200, seed = defaultSeed, jobs = 4] = process.argv.slice(2).map(Number),
    rows = [];
  await Promise.all(
    Array.from(
      { length: jobs },
      (_, start) =>
        new Promise((ok, no) => {
          const w = new Worker(new URL(import.meta.url), {
            workerData: { ease: true, start, count, jobs, seed },
          });
          w.on('message', r => rows.push(r));
          w.on('error', no);
          w.on('exit', ok);
        }),
    ),
  );
  rows.sort((a, b) => a.id - b.id);
  mkdirSync('out/workflow', { recursive: true });
  writeFileSync(
    `out/workflow/ease-${seed}-${count}.jsonl`,
    rows.map(r => JSON.stringify(r)).join('\n') + '\n',
  );
  const say = (label, R) => {
    const D = R.filter(r => r.detours && r.clean),
      free = D.filter(r => r.startFree),
      mean = L => L.reduce((a, b) => a + b, 0) / (L.length || 1);
    return {
      label,
      scenes: R.length,
      clean: R.filter(r => r.clean).length,
      planned: D.length,
      startFree: free.length,
      startKept: free.filter(r => r.start < 1e-3).length,
      startMeanCm: +(100 * mean(free.map(r => r.start))).toFixed(1),
      startMaxCm: +(100 * Math.max(0, ...free.map(r => r.start))).toFixed(1),
      moreJerk: D.filter(r => r.jerkAfter.length > r.jerkBefore.length).length,
      lessJerk: D.filter(r => r.jerkAfter.length < r.jerkBefore.length).length,
      pushMax: +Math.max(0, ...D.map(r => r.push)).toFixed(1),
      openMs: Math.round(mean(R.map(r => r.ms))),
      openMaxMs: Math.round(Math.max(...R.map(r => r.ms))),
    };
  };
  const kind = k => rows.filter(r => r.kinds?.at(-1) === k);
  console.table([
    say('all', rows),
    ...['between', 'pair', 'keys', 'global', 'shift'].map(k => say(k, kind(k))),
  ]);
}
