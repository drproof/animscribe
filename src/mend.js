// `animscribe fix f.rig`: die Vorschläge aus dem Bericht der Reihe nach ausprobieren. Es bleibt nur stehen, was den Bericht besser macht.
import { load, solveAll } from './index.js';
import { check } from './check.js';
import { applyEdits } from './cure.js';
import { brief, helps, plain, TOO_MANY } from './prove.js';

export function mendRig(src, read, names = [], tries = 16) {
  const done = [],
    run = (src, name) => {
      const M = load(src, read);
      M.clips = M.clips.filter(c => c.name === name);
      const r = check(M, solveAll(M)[0]);
      return { r };
    },
    clips = load(src, read).clips.filter(c => c.poses && (!names.length || names.includes(c.name)));
  if (!clips.length)
    throw new Error('fix needs a clip with a `poses` table; for a finished file: animscribe fix out.glb');
  for (const { name } of clips) {
    let now = run(src, name),
      left = tries;
    const first = now,
      did = [],
      seen = new Set();
    for (let more = true; more && left > 0;) {
      more = false;
      for (const q of now.r.cures) {
        if (!q.edits.length || seen.has(q.say)) continue;
        seen.add(q.say);
        for (const edits of [q.edits, ...(q.more ?? [])]) {
          if (left-- <= 0) break;
          let next, text;
          try {
            text = applyEdits(src, edits);
            next = run(text, name);
          } catch {
            continue; // passt nicht zu dieser Zeile, dann bleibt sie, wie sie ist
          }
          if (helps(now.r.problems, next.r.problems)) {
            did.push(
              edits[0].time !== undefined
                ? 'retimed poses to ' + edits.map(e => e.time).join(', ')
                : q.more
                  ? `\`${edits[0].token}\` for ${q.line.split(' ').slice(0, 2).join(' ')}`
                  : q.say,
            );
            [now, src, more] = [next, text, true];
            break;
          }
        }
        if (more) break;
      }
    }
    done.push({ name, before: first.r, after: now.r, did });
  }
  return { src, done };
}

export const mendReport = ({ done }) =>
  done
    .map(d =>
      [
        `${d.name}: ${d.before.problems.length} issue${d.before.problems.length === 1 ? '' : 's'} before, ${d.after.problems.length} left`,
        ...d.did.map(s => `  done: ${s}`),
        ...(d.did.length
          ? []
          : d.before.problems.length && d.before.problems.length < TOO_MANY
            ? ['  no change of a single row made it better']
            : []),
        // Was jetzt noch hinter -> stünde, hat `fix` gerade ohne Erfolg versucht
        brief(plain(d.after)),
      ].join('\n'),
    )
    .join('\n');
