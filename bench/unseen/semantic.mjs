import fs from 'node:fs';
import { openBody, checkBody, exportBody } from '../../src/any/tools.js';
import { completion } from '../../src/any/command.js';
import { bodies } from './models.mjs';
import { extra } from './extra.mjs';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const goals = JSON.parse(read('goals.json'));
const results = [];
const base = 'out/semantic/';
const controls = ['replay', 'r10', 'r11', 'r12', 'r14'];
for (const id of [...goals.map((_, i) => String(i + 1)), ...controls]) {
  const dir = base + id + '/',
    old = 'out/u/' + id + '/out.glb';
  const index = id === 'replay' ? 4 : Number(id.replace(/^r/, ''));
  const model = bodies[index - 1] ?? extra[index - 13];
  const source = read((id.startsWith('r') && id !== 'replay' ? 'corrected-' : '') + index + '.rig').trim();
  const rig = source + '\n' + goals[index - 1].map(x => 'expect ' + x).join('\n') + '\n';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + 'semantic.rig', rig);
  fs.writeFileSync(dir + 'model.glb', model);
  const item = { id };
  function inspect(mode, { B, clips: [s] }) {
    const r = checkBody(B, s);
    const state = completion(r);
    fs.writeFileSync(dir + mode + '.log', r.text + '\n' + state + '\n');
    item[mode] = state.split(' ')[0];
    item[mode + 'Issues'] = r.problems;
  }
  const current = openBody(rig, () => model);
  inspect(
    'without',
    openBody(source, () => model),
  );
  inspect('rig', current);
  const bytes = exportBody(current.B, current.clips, true);
  fs.writeFileSync(dir + 'semantic.glb', bytes);
  const exported = openBody(bytes);
  const expected = current.clips[0].clip.expect;
  if (
    JSON.stringify(exported.clips[0].clip?.expect.map(e => e.line)) !==
    JSON.stringify(expected.map(e => e.line))
  )
    throw new Error('Goal mismatch on export ' + id);
  inspect('exported', exported);
  if (fs.existsSync(old)) {
    const original = openBody(fs.readFileSync(old));
    original.clips[0].clip = { expect: expected };
    inspect('original', original);
  }
  console.log(id, item.without, item.rig, item.exported, item.original ?? 'unavailable');
  results.push(item);
}
fs.writeFileSync(base + 'results.json', JSON.stringify(results, null, 2));
