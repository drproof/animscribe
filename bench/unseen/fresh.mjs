import fs from 'node:fs';
import { openBody, checkBody, exportBody } from '../../src/any/tools.js';
import { bodies } from './models.mjs';
import { extra } from './extra.mjs';
import { completion } from '../../src/any/command.js';
const goals = JSON.parse(fs.readFileSync(new URL('goals.json', import.meta.url)));
const tasks = JSON.parse(fs.readFileSync(new URL('tasks.json', import.meta.url)));
for (const [i, rules] of goals.entries()) {
  const replay = process.argv.includes('--replay');
  const dir = (replay ? 'out/intent-replay/' : 'out/fresh/') + (i + 1) + '/';
  const read = p => fs.readFileSync(dir + p);
  if (replay) {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL('fresh/' + (i + 1) + '.rig', import.meta.url), dir + 'f.rig');
    fs.writeFileSync(dir + 'model.glb', bodies[i] ?? extra[i - 12]);
  }
  const src = read('f.rig').toString();
  const rig = openBody(src, read);
  if (replay) fs.writeFileSync(dir + 'out.glb', exportBody(rig.B, rig.clips, true));
  const {
    B,
    clips: [s],
  } = openBody(read('out.glb'));
  const auto = checkBody(B, s);
  const expected = rules.map(line => line.replace(/still 0-[\d.]+/, 'still 0-' + s.dur));
  if (i === 8) expected[0] = expected[0].replace('wave', 'ripple');
  const reference = checkBody(B, {
    ...s,
    clip: { expect: expected.map(line => ({ line, a: line.split(' ') })) },
  });
  const r = checkBody(rig.B, rig.clips[0]);
  fs.writeFileSync(
    dir + 'audit.log',
    [r.text, completion(r), auto.text, completion(auto), reference.text, completion(reference)].join('\n'),
  );
  console.log(
    i + 1,
    src.includes(tasks[i]) ? 'exact' : 'check intent',
    ...[r, auto, reference].map(q => completion(q).split(' ')[0]),
    rig.clips[0].repair?.label ?? '',
    ...reference.problems,
  );
}
