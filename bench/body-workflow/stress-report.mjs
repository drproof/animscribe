import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'out/workflow/stress-58173-1000.jsonl';
const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));

function summarize(label, subset) {
  const count = fn => subset.filter(r => !r.error && fn(r.before, r.after, r)).length;
  return {
    label,
    total: subset.length,
    errors: subset.filter(r => r.error).length,
    beforeFree: count(b => b.free),
    afterFree: count((b, a) => a.free),
    beforeClean: count(b => b.clean),
    afterClean: count((b, a) => a.clean),
    rescued: count((b, a) => !b.clean && a.clean),
    lost: count((b, a) => b.clean && !a.clean),
    startsBlocked: count(b => b.initial > 1e-6),
    keyBlocked: count(b => b.key > 1e-6),
    block: count((b, a) => a.block > 1e-6),
    self: count((b, a) => a.self > 1e-6),
    checkOnlyPass: count((b, a) => !a.problems.length && !a.clean),
    detours: count((b, a, r) => r.detours > 0),
  };
}
console.table([
  summarize('all', rows),
  summarize('clear keys', rows.filter(r => r.before?.key <= 1e-6)),
  summarize('blocked keys', rows.filter(r => r.before?.key > 1e-6)),
  ...['group', 'model'].flatMap(field =>
    [...new Set(rows.map(r => r[field]))].map(label => summarize(label, rows.filter(r => r[field] === label))),
  ),
]);
for (const [label, filter] of [
  ['check silent', r => !r.after.problems.length && !r.after.clean],
  ['crossing between keys', r => r.after.self > 1e-6 && r.after.key <= 1e-6],
  ['lost', r => r.before.clean && !r.after.clean],
]) {
  const matches = rows.filter(r => !r.error && filter(r));
  console.log(label, matches.length, matches.slice(0, 5).map(r => r.id));
}
