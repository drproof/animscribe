import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join, basename } from 'node:path';
import { load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { viewerHTML } from '../src/viewer.js';
import { verifyFile } from './verify.js';

export function variants(file, names, out) {
  const src = readFileSync(file, 'utf8');
  const read = p => readFileSync(resolve(dirname(file), p));
  const options = load(src, read).clips.filter(
    c => c.poses && !c.motion && (!names.length || names.includes(c.name)),
  );
  if (options.length !== 1 || names.length > 1 || !options[0].poses.fill)
    throw Error('variants needs one standalone poses clip with fill > 0');
  const { name, poses } = options[0];
  const base = basename(file, '.rig');
  mkdirSync(out, { recursive: true });
  const models = [];
  for (const [style, note] of [
    ['urgent', 'Gaze and left hand lead, the guard follows on the right.'],
    ['weary', 'Pelvis leads, head and hands follow later in a wider arc.'],
    ['steady', 'Trunk before the hands, little delay between the sides.'],
  ]) {
    const lines = src.split(/\r?\n/);
    lines[poses.ln - 1] = lines[poses.ln - 1]
      .replace(/\s+style\s+\w+/, '')
      .replace(/^(\s*poses)\b/, '$1 style ' + style);
    const text = lines.join('\n'),
      m = load(text, read);
    m.clips = m.clips.filter(c => c.name === name);
    const ss = solveAll(m),
      report = check(m, ss[0]);
    const glb = m.external ? appendAnims(m.external, m, ss, false) : writeGLB(m, ss);
    const path = join(out, base + '.' + style + '.glb');
    writeFileSync(path, glb);
    console.log(style + ' ' + report.text);
    const checks = [];
    const failed = verifyFile(path, ss, {}, m, line => {
      checks.push(line);
      console.log(line);
    });
    if (failed || report.problems.length) process.exitCode = 2;
    models.push({
      sync: true,
      name: style,
      note: note + (failed ? ' Check the GLB.' : ' GLB checked.'),
      src: text,
      report: [report.text, ...checks].join('\n\n'),
      glb: Buffer.from(glb).toString('base64'),
    });
  }
  writeFileSync(join(out, base + '.variants.html'), viewerHTML(models, name));
}
