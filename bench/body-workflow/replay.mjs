// Replay the recorded CLI attempts. No motion is generated here.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
const dir = 'out/workflow/',
  base = 'bench/body-workflow/',
  cli = process.argv[2] ?? 'bin/animscribe.js',
  commands = [];
let current = 'shared';
function run(...args) {
  const t = performance.now();
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (r.error || ![0, 2].includes(r.status)) throw r.error ?? Error(r.stderr + r.stdout);
  const output = r.stdout + r.stderr;
  const ms = performance.now() - t;
  commands.push({ task: current, args, ms, status: r.status, output });
  console.log(
    args[0],
    Math.round(ms),
    output.length,
    r.status,
    output
      .split('\n')
      .filter(l => /^\d+ ISSUE|^OK |issues? before/.test(l))
      .join(' / '),
  );
  return output;
}
run('guide', 'body');
for (const [task, model] of [
  ['fruit', 'tripod'],
  ['pearl', 'octo'],
]) {
  current = task;
  const rig = dir + task + '.rig';
  copyFileSync(base + task + '.rig', rig);
  run('pose', dir + model + '.glb');
  const first = run('check', rig);
  if (/^\d+ ISSUE/m.test(first)) run('fix', rig);
  const exportClip = () => run('export', rig, '--keep', '--verify', '-o', dir + task + '.glb');
  if (!/^\d+ ISSUE/m.test(exportClip())) continue;
  const edit = (...pairs) => {
    let src = readFileSync(rig, 'utf8');
    for (const [a, b] of pairs) src = src.replaceAll(a, b);
    writeFileSync(rig, src);
  };
  if (task === 'fruit') {
    edit(['4 at=0,72 head=0,55', '4.6 at=0,72 head=0,55']);
    run('check', rig);
    edit(['4.6 at=0,72 head=0,55', '4 at=0,72 head.to=0,85,155']);
    exportClip();
  } else {
    edit(['tentacle1.tip=0,30,0', 'tentacle1.to=60,45,65'], ['Pearl.top', '33,26,85']);
    run('check', rig);
    edit(['33,26,85', '33,34,85'], ['tentacle1.tip=0,40,0', 'tentacle1.to=60,56,60']);
    if (/^\d+ ISSUE/m.test(exportClip())) {
      edit(['33,34,85', '25,19,85']);
      exportClip();
    }
  }
}
for (const name of ['shared', 'fruit', 'pearl', 'total']) {
  const list = commands.filter(c => name === 'total' || c.task === name);
  console.log(
    name,
    list.length,
    Math.round(list.reduce((s, c) => s + c.ms, 0)),
    list.reduce((s, c) => s + c.output.length, 0),
    list.filter(c => c.status !== 0).length,
  );
}
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(commands, null, 2));
