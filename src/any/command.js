// Kommandozeile für beliebige Körper. Wer kein Mensch ist, landet hier, ohne dass jemand etwas angeben muss
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { loadSkeleton } from '../gltf.js';
import { VIEWS } from '../render.js';
import {
  isBody,
  openBody,
  loadBody,
  describe,
  reportOf,
  pathBody,
  tellBody,
  picture,
  exportBody,
  fixBody,
  clipNames,
  bodyFor,
  edit,
} from './tools.js';
import { brief } from '../prove.js';
import { parseBody } from './parse.js';
import { beastStart, beastTip, knownBeast } from './known.js';

const HERE = ['pose', 'bones', 'check', 'fix', 'path', 'look', 'tell', 'sheet', 'export', 'build'];

export function isStrange(cmd, file, buf) {
  if (/\.glb$/i.test(file)) {
    if (!HERE.includes(cmd) || cmd === 'fix') return false;
    try {
      loadSkeleton(new Uint8Array(buf));
      return false;
    } catch (e) {
      return /skeleton|character must stand|^bone /.test(e.message);
    }
  }
  return isBody(buf.toString('utf8'));
}

// Keep every finding and measurement. A successful check is not an invitation
// to keep polishing, but an untested request must never look complete.
export function completion(r) {
  if (r.problems.some(edit))
    return 'FIX the issues above: `animscribe fix FILE.rig` tries the edits after -> and keeps what helps.';
  if (r.problems.length) return 'FIX the issues above, then check again.';
  if (r.open) return 'REVIEW unchecked expectations before delivery.';
  if (r.info.some(s => s.startsWith('MOTION ')))
    return 'REVIEW whether the measured motion matches the request.';
  if (r.info.some(s => /^(TIP BALANCE|HEAVY)\b/.test(s)))
    return 'REVIEW balance or timing above. No required fixes.';
  return r.motionGoals
    ? 'READY for export. Declared motion goals passed. Stop here unless you want stylistic changes.'
    : 'READY for export. Technical checks passed. No motion goals declared.';
}

export function bodyCommand(cmd, file, names, o) {
  const glb = /\.glb$/i.test(file),
    say = s => console.log(s),
    src = glb ? readFileSync(file) : readFileSync(file, 'utf8'),
    read = p => readFileSync(resolve(dirname(file), p)),
    base = basename(file).replace(/\.\w+$/, '');
  if (cmd === 'pose' || cmd === 'bones') {
    const own = glb ? null : parseBody(src),
      B = glb ? loadBody(src) : bodyFor(own, read);
    if (cmd === 'bones') {
      for (const j of B.J) say(`${B.short(j.i)} ${j.out} ${j.rest.map(v => +v.toFixed(3)).join(',')}`);
      return 0;
    }
    say(describe(B, basename(file)).join('\n'));
    if (!glb) return 0;
    if (B.rigid && B.J.length === 1) {
      say(
        `${basename(file)} is one mesh and has no bones: \`animscribe guide rig\` gives it a skeleton first`,
      );
      return 0;
    }
    const beast = knownBeast(src);
    if (beast) say(beastStart(basename(file), beast).join('\n'));
    else
      say(
        [
          'your file starts like this, `animscribe guide body` has the rest on one page:',
          `creature from ${basename(file)}`,
          'nature body organic   # or mech, fluid; plus heavy light loose stiff playful calm nervous tired sneaky proud angry',
          'clip NAME auto',
          'poses',
          '0 rest',
        ].join('\n'),
      );
    const L = clipNames(B);
    if (L.length)
      say(`clips in the file: ${L.slice(0, 20).join(', ')}${L.length > 20 ? ` +${L.length - 20}` : ''}`);
    return 0;
  }
  if (cmd === 'fix') {
    const R = fixBody(src, read, names);
    say(R.text);
    if (R.src === src) say(`${file} stays as it is`);
    else {
      const to = o.out ?? file;
      if (to === file) writeFileSync(file + '.old', src);
      writeFileSync(to, R.src);
      say(`wrote ${to}${to === file ? `, the version before is ${file}.old` : ''}`);
    }
    const left = R.reports.find(r => r.problems.length);
    say(
      left
        ? 'FIX what is left by hand, then check again.'
        : completion(R.reports.find(r => !/^READY/.test(completion(r))) ?? R.reports[0]),
    );
    return left ? 2 : 0;
  }
  // `look f.rig 2.2,5.4 [CLIP] [CHAIN ...]`: wo Körper und Spitzen zu diesen Zeiten sind, wie bei einer Figur
  let when = null,
    parts = [];
  if (cmd === 'look') {
    const t = names.find(n => /^\d*\.?\d+(,\d*\.?\d+)*$/.test(n)),
      known = glb ? clipNames(loadBody(src)) : parseBody(src).clips.map(c => c.name),
      others = names.filter(n => n !== t);
    when = t?.split(',').map(Number) ?? null;
    parts = others.filter(n => !known.includes(n));
    names = others.filter(n => known.includes(n));
  }
  const { B, clips, spec } = openBody(src, read, cmd === 'sheet' ? names.slice(0, 1) : names);
  if (!clips.length)
    throw new Error(glb ? 'the file has no animation' : 'no clip in this file: clip NAME, poses, rows');
  if (cmd === 'path' || cmd === 'look') {
    say('cm: x to its left, y up from the ground, z forward; chains = where their tip is');
    for (const S of clips)
      say(pathBody(B, S, { names: parts.length ? parts : o.of, step: o.step, times: when ?? undefined }));
    return 0;
  }
  if (cmd === 'tell') {
    for (const S of clips) say(tellBody(B, S, o.moments));
    return 0;
  }
  if (cmd === 'sheet') {
    const lost = o.views.find(v => !VIEWS[v]);
    if (lost) throw new Error(`unknown view "${lost}", allowed: ${Object.keys(VIEWS).join(' ')}`);
    const to = o.out ?? `${base}.${clips[0].name.replace(/[^\p{L}\p{N}_-]/gu, '_')}.sheet.png`;
    writeFileSync(to, picture(B, clips[0], o.views, o.cols, o.at, o.focus));
    say(to);
    return 0;
  }
  for (const S of clips)
    for (const a of o.asks) (S.clip ??= { expect: [] }).expect.push({ line: a, a: a.trim().split(/\s+/) });
  const R = clips.map(S => reportOf(B, S));
  say(
    R.map((r, i) => {
      const note = clips[i].adjustment ?? '';
      if (cmd === 'export') return note + brief(r.text);
      if (cmd !== 'check') return r.text;
      const text = r.text.replace(/^  TIP (STILL|JERK) /gm, '  OPTIONAL style: TIP $1 ');
      return note + text + '\n  ' + completion(r);
    }).join('\n'),
  );
  // Nur wer Schritte oder Flug vom allgemeinen Weg machen lässt, bekommt den Hinweis
  const from =
      !glb &&
      /^\s*go\s+(walk|trot|run|gallop|fly|hover)\b/m.test(src) &&
      src.match(/^\s*creature\s+from\s+(\S+)/m),
    beast = from && knownBeast(read(from[1]));
  if (beast) say(beastTip(beast));
  if (cmd === 'export' || cmd === 'build') {
    if (glb) throw new Error(`${cmd} needs a .rig file`);
    const to = o.out && /\.glb$/i.test(o.out) ? o.out : `${o.out ? o.out + '/' : ''}${base}.export.glb`;
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, exportBody(B, clips, o.keep));
    say(
      `wrote ${to}: your file with ${clips.map(c => c.name).join(' ')}; mesh, skeleton and names unchanged`,
    );
    if (o.verify?.(to, clips, spec, B)) return 2;
  }
  return R.some(r => r.problems.length) ? 2 : 0;
}
