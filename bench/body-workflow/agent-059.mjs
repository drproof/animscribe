// Run from the repository root, optionally passing an archived checkout as argument.
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as C from '../../test/creatures.js';
import { tripod } from './fixtures.mjs';
import { depths } from './clearance.mjs';

const root = resolve(process.argv[2] ?? '.');
const { openBody, exportBody, checkBody } = await import(pathToFileURL(resolve(root, 'src/any/tools.js')));
const dir = 'out/workflow/';
mkdirSync(dir, { recursive: true });
writeFileSync(dir + 'tripod.glb', tripod);
copyFileSync('bench/body-workflow/fruit.rig', dir + 'fruit.rig');
const calls = [];
function cli(...args) {
  const r = spawnSync(process.execPath, [resolve(root, 'bin/animscribe.js'), ...args], { encoding: 'utf8' });
  if (r.error || ![0, 2].includes(r.status)) throw r.error ?? Error(r.stderr);
  const output = r.stdout + r.stderr;
  calls.push({ args, chars: [...output].length, status: r.status, output });
}
if (process.argv[2]) {
  cli('guide', 'body');
  cli('pose', dir + 'tripod.glb');
} else cli('guide', 'body', dir + 'tripod.glb');
cli('check', dir + 'fruit.rig');
cli('export', dir + 'fruit.rig', '--keep', '--verify', '-o', dir + 'fruit.glb');
console.log(
  calls.map(c => [c.args[0], c.chars, c.status]),
  'total',
  calls.reduce((s, c) => s + c.chars, 0),
);
writeFileSync(dir + (process.argv[2] ? 'before' : 'after') + '-059.json', JSON.stringify(calls, null, 2));

// New radial walkers. Different leg counts, mount heights, reach and taper.
function walker(legs, height, links, reach) {
  const bones = [['base', undefined, [0, height, 0], 0.1, [0, height, 0.18]]];
  for (let i = 0; i < legs; i++) {
    const a = (2 * Math.PI * i) / legs;
    const at = (d, h) => [Math.sin(a) * d, h, Math.cos(a) * d];
    bones.push(
      ['root' + i, 'base', at(0.16, height - 0.07), 0.05],
      ['knee' + i, 'root' + i, at(0.48, height * 0.55), 0.042],
      ['toe' + i, 'knee' + i, at(0.36, 0.04), 0.035, at(0.44, 0.04)],
    );
  }
  const pos = i => [0, height + 0.09 - 0.28 * Math.sin((i / links) * 1.5), 0.24 + (reach * i) / links];
  for (let i = 0; i < links; i++)
    bones.push([
      'probe' + i,
      i ? 'probe' + (i - 1) : 'base',
      pos(i),
      0.053 - (0.018 * i) / links,
      i === links - 1 ? pos(links) : undefined,
    ]);
  return C.body(bones);
}
const low =
  'go walk stride 28 lift 8\nposes\n0 rest\n1.5 at=0,25 body=0,-12,0,0,8\n3 at=0,50 body=0,-12,0,0,8\n4 rest at=0,50\n5 hold';
for (const [name, glb] of [
  ['tripod', C.tripod()],
  ['five', walker(5, 0.6, 5, 0.8)],
  ['seven', walker(7, 0.66, 7, 1)],
  ['nine', walker(9, 0.7, 9, 1.1)],
  ['spider', C.spider()],
  ['hopper', C.hopper()],
  ['centipede', C.centipede()],
]) {
  const radial = ['tripod', 'five', 'seven', 'nine'].includes(name);
  const rows = radial ? low : 'poses\n0 rest\n2 at=0,40\n3 hold';
  const {
    B,
    clips: [S],
  } = openBody('creature from x.glb\nclip Walk auto\n' + rows, () => glb);
  const file = openBody(exportBody(B, [S], true));
  for (const [stage, b, s] of [
    ['rig', B, S],
    ['glb', file.B, file.clips[0]],
  ]) {
    const issues = checkBody(b, s).problems;
    const byBone = n => Object.values(b.chains).find(c => c.joints.some(j => b.J[j].out === n));
    const d = radial
      ? depths(
          b,
          s,
          byBone(name === 'tripod' ? 'hip0' : 'root0'),
          byBone(name === 'tripod' ? 'nose0' : 'probe0'),
        )
      : [];
    console.log(
      name,
      stage,
      issues.length,
      issues.map(p => p.split(' ')[0]).join(','),
      d.length ? [d.filter(v => v > 0.01).length, d.length, +(100 * Math.max(...d)).toFixed(3)] : [],
    );
  }
}
