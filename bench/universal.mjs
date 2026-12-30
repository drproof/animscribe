import { readFileSync } from 'node:fs';
import { load, solveAll, check } from '../src/index.js';
import { traceRig } from '../src/trace.js';
import { openBody, checkBody } from '../src/any/tools.js';
import { spider } from '../test/creatures.js';
import { compare } from './population.mjs';
const example = name => readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8');
const cases = [
  ['human', 'walk', () => example('walk.rig'), 'stable'],
  [
    'human',
    'lean',
    () => `figure h 1.8
clip Lean 3
plant foot.l
hips.x 0:0 1.2:-.04 3:-.04
ik foot.r 0:-.1,.08,0 1:-.1,.08,0 1.5:-.1,.35,.1 3:-.1,.35,.1
`,
    'unstable',
  ],
  ['animal', 'gallop', () => traceRig(example('gallop.trace')).src, 'transfer'],
  ['animal', 'slow', () => traceRig(example('gallop.trace').replace('Gallop .5 loop', 'Gallop 1 loop')).src],
  ['animal', 'wolf', () => example('wolf.rig')],
  ['fantasy', 'dragon', () => example('dragon.rig')],
  ['machine', 'spider', () => example('spider.rig'), 'six'],
  [
    'foreign',
    'import',
    () => 'creature from x.glb\nclip A loop\ngo walk speed 50\nposes\n0 rest\n2 rest\n',
    'many',
  ],
  ['machine', 'crane', () => example('crane.rig')],
];
const results = [];
for (const [body, id, source, expect = 'observe'] of cases) {
  try {
    const foreign = body === 'foreign';
    const M = foreign ? openBody(source(), () => spider()) : load(source()),
      clips = foreign ? M.clips : solveAll(M);
    if (!clips.length) throw Error('no clips');
    for (const S of clips) {
      const { phases, problems, info } = foreign ? checkBody(M.B, S) : check(M, S);
      const balance = [...problems, ...info].some(p => /^(TIP )?BALANCE/.test(p));
      const touchdowns = phases.events.filter(e => e.type === 'touchdown').length;
      const dynamic = info.some(p => p.startsWith('balance in motion'));
      const feet = new Set(phases.feet.map(f => f.name)).size;
      const pass = {
        observe: null,
        unstable: balance,
        transfer: !balance && dynamic && touchdowns >= 4,
        stable: !balance && touchdowns > 0,
        six: feet === 6 && touchdowns >= 6,
        many: feet > 4 && touchdowns > 0,
      }[expect];
      results.push({ body, id, clip: S.name, expect, pass, balance, dynamic, touchdowns, feet, problems });
    }
  } catch (e) {
    results.push({ body, id, pass: false, error: e.message });
  }
}
const population = [];
const continuous = process.argv.includes('--continuous');
if (process.argv.includes('--population') || continuous) {
  for (let id = 0; id < 100; id++) {
    population.push(compare(id, continuous));
    if (population.at(-1).error) process.exitCode = 1;
    if (id % 10 === 9) console.error('completed', id + 1);
  }
}
console.log(
  JSON.stringify(
    {
      schema: 2,
      comparison: continuous ? 'dynamic-vs-continuous' : 'static-vs-dynamic',
      results,
      population,
    },
    null,
    2,
  ),
);
if (results.some(r => r.pass === false)) process.exitCode = 1;
