import { generate } from './population.mjs';
import { load, solveAll, writeGLB, check } from '../src/index.js';
import { loadBody } from '../src/any/tools.js';
import { reopened } from '../bin/verify.js';

const results = [];
for (let id = 0; id < 200; id++) {
  try {
    const M = load(generate(id) + '1 continuous 1\n'),
      [S] = solveAll(M);
    const data = Buffer.from(writeGLB(M, [S])),
      B = loadBody(data);
    const r = reopened(B, M, S);
    if (r.lost) throw Error('missing ' + r.lost.join(','));
    const source = check(M, S),
      file = check(M, r.S);
    const mm = r.way * 1000,
      deg = r.turn;
    const contacts = JSON.stringify(source.phases) === JSON.stringify(file.phases);
    const types = report => report.problems.map(p => p.split(' ').slice(0, 2).join(' ')).sort();
    const sameIssues = JSON.stringify(types(source)) === JSON.stringify(types(file));
    results.push({
      id,
      bytes: data.length,
      frames: S.frames.length,
      nodes: M.nodes.length,
      mm,
      deg,
      contacts,
      sameIssues,
      source: source.problems,
      file: file.problems,
      pass: mm <= 0.5 && deg <= 0.05 && contacts && sameIssues,
    });
  } catch (e) {
    results.push({ id, error: e.message, pass: false });
  }
}
const valid = results.filter(x => !x.error);
const summary = {
  count: results.length,
  passed: valid.filter(x => x.pass).length,
  clean: valid.filter(x => !x.file.length).length,
  contactChanges: valid.filter(x => !x.contacts).length,
  issueChanges: valid.filter(x => !x.sameIssues).length,
  bytes: valid.reduce((s, x) => s + x.bytes, 0),
  samples: valid.reduce((s, x) => s + x.frames * x.nodes, 0),
  maxMm: Math.max(...valid.map(x => x.mm)),
  maxDeg: Math.max(...valid.map(x => x.deg)),
};
console.log(JSON.stringify({ summary, results }, null, 2));
if (summary.passed !== 200) process.exitCode = 1;
