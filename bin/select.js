import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, resolve, join, basename } from 'node:path';
import { load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { isBody, openBody, exportBody, checkBody } from '../src/any/tools.js';
import { qrot } from '../src/math.js';
import { verifyFile } from './verify.js';
import { viewerHTML } from '../src/viewer.js';

// Evaluate signed world yaw and elevation of the designated head nodes at authored beats.
function gaze(bytes, targets, name) {
  const {
    B,
    clips: [s],
  } = openBody(bytes, null, [name]);
  return Math.max(
    ...targets.map(([pivot, t, degrees]) => {
      const j = B.J.find(j => j.out === pivot);
      const f = s.frames[Math.round((t / s.dur) * (s.frames.length - 1))];
      const [x, , z] = qrot(f.W[j.i], [0, 0, 1]);
      const a = (degrees * Math.PI) / 180;
      return (Math.acos(Math.max(-1, Math.min(1, x * Math.sin(a) + z * Math.cos(a)))) * 180) / Math.PI;
    }),
  );
}

export function select(file, name, out = 'out', horizontal = false) {
  const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const read = p => readFileSync(resolve(dirname(file), p));
  const body = isBody(src),
    lines = src.split(/\r?\n/);
  const start = lines.findIndex(
    l => l.trim().split(/\s+/)[0] === 'clip' && l.trim().split(/\s+/)[1] === name,
  );
  if (start < 0) throw Error('unknown clip ' + name);
  let end = start + 1;
  while (end < lines.length && !/^\s*clip\s/.test(lines[end])) end++;
  const inputs = new Map([[src, 'original']]),
    targets = [];
  function change(label, edit) {
    const copy = lines.slice();
    edit(copy);
    const text = copy.join('\n');
    if (!inputs.has(text)) inputs.set(text, label);
  }
  let metric;
  if (body && horizontal) {
    metric = 'max gaze error (deg)';
    const { spec } = openBody(src, read, [name]);
    const heads = spec.pivots.filter(r => r.kind === 'head' && r.pivot);
    for (const r of heads) {
      for (const l of lines.slice(start + 1, end)) {
        const [t, ...words] = l.trim().split(/\s+/);
        const v = words.find(w => w.startsWith(r.chain + '='));
        if (v && Number.isFinite(+t)) targets.push([r.pivot, +t, Number(v.split('=')[1].split(',')[0])]);
      }
    }
    if (!targets.length) throw Error('need role CHAIN head PIVOT and keyed yaw values');
    for (const axis of ['x', 'y', 'z', '-y'])
      change('axis' + axis, a => {
        for (const r of heads) a[r.ln - 1] = 'role ' + r.chain + ' head ' + r.pivot + ' ' + axis;
      });
  } else if (!body && !horizontal) {
    const c = load(src, read).clips.find(c => c.name === name);
    if (c.poses?.fill && !c.motion) {
      metric = 'GLB unrest';
      for (const style of ['urgent', 'steady', 'weary', 'natural'])
        change(style, a => {
          const i = c.poses.ln - 1;
          a[i] = a[i].replace(/\s+style\s+\w+/, '').replace(/^(\s*poses)\b/, '$1 style ' + style);
          if (style === 'natural' && !/\bstyle\b/.test(lines[i])) a[i] = lines[i];
        });
    } else if (c.chain) {
      metric = 'source sole slide (cm/s)';
      const i = lines.findIndex((l, k) => k > start && k < end && /^\s*chain\s/.test(l));
      if (i < 0 || !/\bfit\b/.test(lines[i])) throw Error('chain selection needs fixed duration and fit');
      for (const v of [0.8, 1.2, 1.4, 1.6, 1.8, 2])
        change('blend' + v, a => {
          a[i] = a[i].replace(/\s+blend\s+[\d.]+/, '').replace(/\bfit\b/, 'blend ' + v + ' fit');
        });
    }
  }
  if (!metric) throw Error('select supports poses, chain with fit or head roles with --horizontal');
  mkdirSync(out, { recursive: true });
  const dir = mkdtempSync(join(out, basename(file, '.rig') + '-'));
  const rows = [],
    models = [];
  for (const [text, label] of inputs) {
    const path = join(dir, label + '.glb');
    let s, report, bytes, model, spec;
    if (body) {
      const b = openBody(text, read, [name]);
      s = b.clips[0];
      spec = b.spec;
      model = b.B;
      report = checkBody(b.B, s);
      bytes = exportBody(b.B, [s], true);
    } else {
      const m = load(text, read);
      m.clips = m.clips.filter(c => c.name === name);
      [s] = solveAll(m);
      report = check(m, s);
      model = m;
      bytes = m.external ? appendAnims(m.external, m, [s], true) : writeGLB(m, [s]);
    }
    writeFileSync(path, bytes);
    const log = [];
    const failed = verifyFile(path, [s], spec, model, line => log.push(line), { full: true });
    const exported = log.join('\n');
    const score = horizontal
      ? gaze(readFileSync(path), targets, name)
      : Number(
          metric === 'GLB unrest'
            ? /unrest ([\d.]+)/.exec(exported)?.[1]
            : /sole slide avg ([\d.]+)/.exec(report.text)?.[1],
        );
    if (!Number.isFinite(score)) throw Error('missing metric ' + metric);
    const ok = !failed && !report.problems.length && (!horizontal || score <= 10);
    rows.push({ label, ok, score, sourceIssues: report.problems.length, exportFailed: failed });
    models.push({
      name: label,
      start: name,
      sync: true,
      src: text,
      glb: Buffer.from(bytes).toString('base64'),
      report: report.text + '\n' + exported,
      note: (ok ? 'OK ' : 'REJECT ') + metric + ' ' + score.toFixed(2),
    });
    console.log(label, models.at(-1).note);
  }
  const winner = rows.filter(r => r.ok).sort((a, b) => a.score - b.score)[0]?.label ?? null;
  writeFileSync(join(dir, 'ranking.json'), JSON.stringify({ metric, winner, rows }, null, 2));
  if (winner) writeFileSync(join(dir, 'winner.glb'), readFileSync(join(dir, winner + '.glb')));
  models.sort((a, b) => Number(b.name === winner) - Number(a.name === winner));
  writeFileSync(join(dir, 'compare.html'), viewerHTML(models, name));
  console.log(winner ? 'SELECT ' + winner + '.glb' : 'NO VALID VARIANT', dir);
  return winner ? 0 : 2;
}
