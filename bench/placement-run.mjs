import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { scene } from './placement-cases.mjs';
import { score } from './placement-score.mjs';

if (!isMainThread) {
  const { count, jobs, index, seed } = workerData;
  for (let id = index; id < count; id += jobs) {
    const input = scene(id, seed);
    try {
      parentPort.postMessage(score(input));
    } catch (e) {
      parentPort.postMessage({ ...input, pass: false, error: String(e.stack) });
    }
  }
} else {
  const [count = 1000, jobs = 8, seed = 56001] = process.argv.slice(2).map(Number);
  if (![count, jobs, seed].every(Number.isSafeInteger) || count < 1 || jobs < 1 || jobs > 64)
    throw Error('count jobs seed');
  mkdirSync('out', { recursive: true });
  const file = 'out/placement-' + seed + '-' + count + '.jsonl',
    rows = [];
  writeFileSync(file, '');
  await Promise.all(
    Array.from(
      { length: Math.min(count, jobs) },
      (_, index) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { index, count, jobs, seed } });
          worker.on('message', r => {
            rows.push(r);
            appendFileSync(file, JSON.stringify(r) + '\n');
            if (rows.length % 50 === 0) console.log(rows.length, rows.filter(x => x.pass).length, 'passed');
          });
          worker.on('error', reject);
          worker.on('exit', code => (code ? reject(Error('worker ' + code)) : resolve()));
        }),
    ),
  );
  if (rows.length !== count) throw Error('incomplete run');
  writeFileSync(
    file,
    rows
      .sort((a, b) => a.id - b.id)
      .map(r => JSON.stringify(r) + '\n')
      .join(''),
  );
  console.log(file, rows.filter(r => r.error).length, 'errors');
}
