import { readFileSync } from 'node:fs';
const { population, comparison } = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
if (
  population?.length !== 100 ||
  new Set(population.map(r => r.id)).size !== 100 ||
  population.some(r => r.error)
)
  throw Error('Expected 100 distinct completed pairs');
for (const legs of [4, 6, 8, 10, 'all']) {
  const group = population.filter(r => legs === 'all' || r.legs === legs);
  const counts = { legs, pairs: group.length };
  for (const key of ['before', 'after']) {
    const sum = f => group.reduce((s, r) => s + f(r[key]), 0);
    counts[key] = {
      frames: sum(r => r.frames),
      outside: sum(r => r.outside),
      missing: sum(r => r.missing),
      meanAccel: sum(r => r.accel) / group.length,
      meanPeakSlipMm: (1000 * sum(r => r.slip)) / group.length,
      withIssues: sum(r => Number(r.issues.length > 0)),
      clean: sum(r => Number(!r.issues.length && !r.missing && !r.outside)),
    };
  }
  for (const [metric, delta] of [
    ['outside', 0],
    ['missing', 0],
    ['accel', 0.001],
    ['slip', 0.001],
    ['issues', 0],
  ]) {
    const val = r => (metric === 'issues' ? r.issues.length : r[metric]);
    const diff = r => val(r.after) - val(r.before);
    counts[metric] = {
      better: group.filter(r => diff(r) < -delta).length,
      worse: group.filter(r => diff(r) > delta).map(r => r.id),
    };
  }
  console.log(JSON.stringify(counts));
  if (legs === 'all' && comparison === 'dynamic-vs-continuous' && counts.after.clean < 80)
    process.exitCode = 1;
}
