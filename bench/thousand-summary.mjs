import { readFileSync } from 'node:fs';
import { families } from './anatomies.mjs';
const rows = readFileSync(process.argv[2], 'utf8')
  .trim()
  .split(/\r?\n/)
  .map(line => JSON.parse(line))
  .sort((a, b) => a.id - b.id);
if (rows.length !== 1000 || rows.some((r, i) => r.id !== i)) throw Error('Expected IDs 0..999 once each');
const holdout = !!rows[0].holdout,
  workspace = !!rows[0].workspace;
if (rows.some(r => !!r.holdout !== holdout || !!r.workspace !== workspace))
  throw Error('Mixed benchmark configurations');
function summarize(group) {
  const count = fn => group.filter(fn).length;
  const types = {};
  for (const r of group)
    for (const tag of new Set((r.issues ?? []).map(s => s.split(' ')[0]))) types[tag] = (types[tag] ?? 0) + 1;
  const worst = key =>
    group
      .filter(r => Number.isFinite(r[key]))
      .sort((a, b) => b[key] - a[key])
      .slice(0, 1)
      .map(r => ({ id: r.id, value: r[key] }))[0];
  return {
    count: group.length,
    plans: group.reduce((counts, row) => {
      const name = row.plan ?? 'unreported';
      counts[name] = (counts[name] ?? 0) + 1;
      return counts;
    }, {}),
    completed: count(r => r.stage === 'done'),
    frames: group.reduce((n, r) => n + (r.frames ?? 0), 0),
    noIssues: count(r => r.issues?.length === 0),
    balance: count(r => r.outside === 0 && r.missing === 0),
    clean: count(r => r.clean),
    faithful: count(r => r.faithful),
    both: count(r => r.clean && r.faithful),
    strict: count(r => r.clean && r.faithful && r.slip <= 0.01 && r.rest === 0),
    restOverlap: count(r => r.rest > 0),
    outside: count(r => r.outside > 0),
    missing: count(r => r.missing > 0),
    wrongTouchdownCount: count(r => r.issues && r.touchdowns !== r.legs),
    slipOver1cm: count(r => r.slip > 0.01),
    contactChanges: count(r => r.contacts === false),
    issueChanges: count(r => r.sameIssues === false),
    types,
    worstSlipMetres: worst('slip'),
    worstMm: worst('mm'),
    worstDeg: worst('deg'),
  };
}
console.log(
  JSON.stringify(
    {
      holdout,
      workspace,
      total: summarize(rows),
      groups: Object.fromEntries(
        families.map((name, i) => [name, summarize(rows.slice(i * 100, i * 100 + 100))]),
      ),
      errors: rows.filter(r => r.error),
      exportFailures: rows.filter(r => !r.faithful).map(r => r.id),
    },
    null,
    2,
  ),
);
