import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { anatomy } from './anatomies.mjs';
import { measureSolved } from './population.mjs';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { loadBody } from '../src/any/tools.js';
import { reopened } from '../bin/verify.js';

function run(id) {
  const r = { id, stage: 'generate' };
  try {
    const { src, ...meta } = input(id);
    Object.assign(r, meta);
    r.stage = 'load';
    const M = load(src);
    r.stage = 'solve';
    const [S] = solveAll(M);
    r.plan = S.march.plan ?? 'original';
    r.stride = S.march.stride;
    r.stage = 'check';
    const report = check(M, S);
    Object.assign(r, measureSolved(S, report));
    r.rest = report.restOverlaps.length;
    r.touchdowns = report.phases.events.filter(e => e.type === 'touchdown').length;
    r.clean = !r.issues.length && !r.outside && !r.missing;
    r.stage = 'export';
    const data = Buffer.from(writeGLB(M, [S]));
    r.stage = 'reopen';
    const result = reopened(loadBody(data), M, S);
    if (result.lost) throw Error('missing ' + result.lost.join(','));
    const file = check(M, result.S);
    const tags = q => JSON.stringify(q.problems.map(p => p.split(' ').slice(0, 2).join(' ')).sort());
    r.mm = result.way * 1000;
    r.deg = result.turn;
    r.contacts = JSON.stringify(report.phases) === JSON.stringify(file.phases);
    r.sameIssues = tags(report) === tags(file);
    if (!r.sameIssues) r.fileIssues = file.problems;
    r.faithful = r.mm <= 0.5 && r.deg <= 0.05 && r.contacts && r.sameIssues;
    r.stage = 'done';
  } catch (e) {
    r.error = e.message;
  }
  return r;
}
function input(id) {
  const flags = workerData?.flags ?? process.argv.slice(2);
  const holdout = flags.includes('--holdout'),
    workspace = flags.includes('--workspace');
  const a = anatomy(id, holdout);
  if (workspace) a.src = a.src.trim() + ' workspace 1\n';
  return { ...a, holdout, workspace };
}
if (!isMainThread) {
  const next = new Int32Array(workerData.counter);
  for (;;) {
    const id = Atomics.add(next, 0, 1);
    if (id >= 1000) break;
    parentPort.postMessage(run(id));
  }
} else if (process.argv[2] === '--rig') {
  process.stdout.write(input(Number(process.argv[3])).src);
} else if (process.argv[2] === '--case') {
  const result = run(Number(process.argv[3]));
  console.log(JSON.stringify(result, null, 2));
  if (result.error) process.exitCode = 1;
} else {
  const step = 5;
  const counter = new SharedArrayBuffer(4);
  let count = 0;
  await Promise.all(
    Array.from(
      { length: step },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { counter, flags: process.argv.slice(2) },
          });
          worker
            .on('message', r => {
              console.log(JSON.stringify(r));
              count++;
              if (r.error) process.exitCode = 1;
            })
            .on('error', reject)
            .on('exit', code => (code ? reject(Error('worker ' + code)) : resolve()));
        }),
    ),
  );
  if (count !== 1000) throw Error('incomplete run');
}
