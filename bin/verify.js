import { readFileSync, writeFileSync } from 'node:fs';
import { dist, qang, qinv, qmul, qnorm } from '../src/math.js';
import { checkBare } from '../src/bare.js';
import { check, solveAll } from '../src/index.js';
import { sheet } from '../src/render.js';
import { brief } from '../src/prove.js';
import { checkBody, loadBody, picture } from '../src/any/tools.js';
import { readClips } from '../src/any/clips.js';
import { isStrange } from '../src/any/command.js';
import { kept, rigOf } from '../src/face/clip.js';

// Die Bewegung aus der Datei auf die Knoten der Quelle, an den Zeiten der Quelle
export function reopened(B, M, source) {
  const at = new Map(B.g.nodes.map((n, i) => [n.name, i])),
    lost = M.nodes.filter(n => n.out && !at.has(n.out)).map(n => n.out);
  if (lost.length) return { lost };
  const [R] = readClips(B, [source.name], 60, source.times, true),
    ids = M.nodes.map(n => at.get(n.out)),
    inverseRest = M.nodes.map(n => qinv(n.R));
  let way = 0,
    turn = 0,
    positionNode = M.nodes[0]?.out,
    rotationNode = M.nodes[0]?.out,
    positionTime = 0,
    rotationTime = 0;
  const frames = source.frames.map((f, k) => {
    const g = { ...f, p: [...f.p], W: [...f.W] };
    M.nodes.forEach((n, i) => {
      if (ids[i] === undefined) return;
      const q = R.frames[k].nodes[ids[i]],
        // writeGLB stores world orientation W * R. The solver and check()
        // use W relative to the source rest axes, including for fixed parts.
        W = qnorm(qmul(q.W, inverseRest[i])),
        d = dist(q.p, f.p[i]),
        a = qang(W, f.W[i]);
      if (d > way) {
        positionNode = n.out;
        positionTime = source.times[k];
      }
      if (a > turn) {
        rotationNode = n.out;
        rotationTime = source.times[k];
      }
      way = Math.max(way, d);
      turn = Math.max(turn, a);
      g.p[i] = q.p;
      g.W[i] = W;
    });
    return g;
  });
  return { S: { ...source, frames }, way, turn, positionNode, rotationNode, positionTime, rotationTime };
}

export function verifyTimes(problems, dur) {
  const clamp = t => Math.min(dur, Math.max(0, t));
  // A number with a unit is a length or an angle, not a time: `enters Table by 4.0mm at 0.68s`
  const at =
    problems.map(p => /\b(?:at|by) (\d*\.?\d+)(?![\d.]*(?:mm|cm|m\b|°|%|,-?[\d.]))/.exec(p)).find(Boolean) ??
    problems.map(p => /t=(\d+(?:\.\d+)?)/.exec(p)).find(Boolean);
  if (at) {
    const t = +at[1];
    return [-0.05, 0, 0.05].map(d => clamp(t + d));
  }
  const last = problems.map(p => /\blast (\d*\.?\d+)\b/.exec(p)).find(Boolean);
  if (last && +last[1] > 0) {
    const w = Math.min(dur, +last[1]);
    return [clamp(dur - w), clamp(dur - w / 2), dur];
  }
  if (problems.some(p => /\bend\b/.test(p))) return [clamp(dur - 0.1), clamp(dur - 0.05), dur];
  if (problems.some(p => /\bstart\b/.test(p))) return [0, clamp(0.05), clamp(0.1)];
  const mid = dur / 2;
  return [-0.05, 0, 0.05].map(d => clamp(mid + d));
}

// Re-open the bytes actually delivered. A clean source check does not imply
// a clean sampled clip. Keep the two sets of findings separate.
export function verifyFile(file, sources, spec = {}, model = null, log = console.log, { full = false } = {}) {
  const bytes = readFileSync(file);
  const nodes = model?.nodes ?? model?.J ?? [];
  const any = !!spec.file || isStrange('check', file, bytes);
  const B = loadBody(bytes, spec);
  let failed = false;
  for (const source of sources) {
    const name = source.name;
    // Compare matching joint origins at the original sample times. The independent
    // GLB checks below may use a finer grid and different contact criteria.
    const [sampled] = readClips(B, [name], (source.frames.length - 1) / source.dur, source.times);
    const matching = nodes.flatMap(n => {
      const joint = B.J.find(j => j.out === n.out);
      return joint && n.out ? [[n.i, joint.i]] : [];
    });
    if (
      matching.length &&
      sampled.frames.length === source.frames.length &&
      Math.abs(sampled.dur - source.dur) < 1e-4
    ) {
      let worst = 0;
      for (const [k, f] of sampled.frames.entries())
        for (const [i, j] of matching) worst = Math.max(worst, dist(source.frames[k].p[i], f.p[j]));
      log(
        'GLB sample ' +
          name +
          ': ' +
          matching.length +
          ' joints, ' +
          sampled.frames.length +
          ' samples, maximum world position delta ' +
          (1000 * worst).toFixed(3) +
          'mm',
      );
    } else log('GLB sample ' + name + ': no common joint/time grid');
    const asks = (source.clip?.expect ?? []).map(e => e.text ?? e.line);
    let result, preview, how;
    // Tier oder Maschine aus einer .rig: Welcher Knoten welches Teil ist, weiß die Quelle. Aus der Datei allein müsste man es raten,
    // und eine freie Kiste gehört zu keiner Kette. Geprüft wird die Bewegung aus der Datei mit den Namen und Regeln der Quelle
    const own = any && !spec.file && nodes.length && !model.external ? reopened(B, model, source) : null;
    if (own?.S) {
      how = 'source names, motion from the file';
      result = check(model, own.S);
      preview = times => sheet(model, own.S, ['side', 'front'], 3, times);
      // Rutschende Füße und Sprünge sucht bei einem Tier dazu die Prüfung an der Datei selbst, mit 60 Bildern je Sekunde und ohne Vorwissen
      if (model.beast) {
        const [s] = readClips(B, [name]),
          more = checkBody(B, s).problems.filter(p => /^(SLIDE|JUMP) /.test(p));
        const n = result.problems.length + more.length;
        if (more.length)
          result = {
            ...result,
            text: `${result.text.replace(/^(OK|\d+ ISSUES?)/, `${n} ISSUE${n > 1 ? 'S' : ''}`)}\n  in the file at 60 frames a second:\n${more.map(p => '  ' + p).join('\n')}`,
            problems: [...result.problems, ...more],
          };
      }
      const continuous = source.clip?.march?.opt.continuous;
      if (continuous) {
        const contacts = JSON.stringify(check(model, source).phases) === JSON.stringify(result.phases);
        log(
          `GLB fidelity ${name}: max ${(1000 * own.way).toFixed(4)}mm, ${own.turn.toFixed(5)}°, foot phases ${contacts ? 'unchanged' : 'changed'} (limits 0.5mm, 0.05°)`,
        );
        if (!contacts) failed = true;
      }
      if (continuous ? own.turn > 0.05 || own.way > 0.0005 : own.turn > 1 || own.way > 0.005 * B.size) {
        failed = true;
        log(
          `GLB motion ${name}: ${(1000 * own.way).toFixed(3)}mm at ${own.positionNode} (${own.positionTime.toFixed(3)}s), ${own.turn.toFixed(3)}° at ${own.rotationNode} (${own.rotationTime.toFixed(3)}s) against the source`,
        );
      }
    } else if (any) {
      if (own) {
        failed = true;
        log(`GLB nodes ${name}: missing in the file: ${own.lost.join(' ')}`);
      }
      const [s] = readClips(B, [name]);
      s.clip = { expect: asks.map(line => ({ line, a: line.replace(/^hips\./, 'body.').split(/\s+/) })) };
      result = checkBody(B, s);
      preview = times => picture(B, s, ['side', 'front'], 3, times);
    } else {
      const { M, results } = checkBare(bytes, { clips: [name], asks, intentRows: source.clip?.poses?.rows });
      result = results[0];
      // Gesichtsformen: Was die Quelle rechnet, muss in der Datei stehen. Verglichen an den Zeiten der Quelle
      const morph = (source.face?.tracks ?? []).filter(t => t.w);
      if (morph.length) {
        const R = rigOf(M),
          tracks = R && kept(M.external, R, M.clips[0], source, true);
        let worst = 0,
          at = 0,
          count = 0;
        for (const { node, w } of morph) {
          const actual = tracks?.find(t => t.node === node)?.w;
          if (!actual || actual[0].length !== w[0].length) {
            failed = true;
            log(`GLB morph ${name}: the face shapes at node ${node} are missing in the file`);
            continue;
          }
          count += w[0].length;
          w.forEach((v, i) =>
            v.forEach((x, j) => {
              const d = Math.abs(x - actual[i][j]);
              if (d > worst) {
                worst = d;
                at = source.times[i];
              }
            }),
          );
        }
        // Der Export dünnt Schlüssel aus, 0,004 ist üblich. Ab 0,05 sähe man es
        if (worst > 0.05) failed = true;
        log(
          `GLB morph ${name}: ${count} weights, max delta ${worst.toFixed(3)} at ${at.toFixed(2)}s${worst > 0.05 ? ' (limit 0.05)' : ''}`,
        );
      }
      preview = times => sheet(M, solveAll(M)[0], ['side', 'front'], 3, times);
    }
    log(
      'GLB CHECK ' +
        name +
        ' (reopened, ' +
        (how ?? (any ? 'chain checks' : 'figure checks')) +
        ', ' +
        asks.length +
        ' expectations)',
    );
    log(full ? result.text : brief(result.text));
    if (!result.problems.length) continue;
    failed = true;
    const path = file + '.' + name.replace(/[^\w-]/g, '_') + '.verify.png';
    writeFileSync(path, preview(verifyTimes(result.problems, source.dur)));
    log('GLB detail ' + path);
  }
  return failed;
}
