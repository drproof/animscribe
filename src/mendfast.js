// `animscribe fix f.rig` auf der Kommandozeile: alle Vorschläge einer Runde zugleich rechnen, dann alles zusammen nehmen, was einzeln hilft.
// `mendRig` probiert dieselben Vorschläge nacheinander, das dauerte bei vielen Befunden Minuten
import { load } from './index.js';
import { applyEdits } from './cure.js';
import { attempts, helps, score, TOO_MANY } from './prove.js';

const ROUNDS = 3,
  EACH = 6;

const label = ({ q, edits, k }) =>
  edits[0].time !== undefined
    ? 'retimed poses to ' + edits.map(e => e.time).join(', ')
    : k || q.more
      ? `\`${edits[0].token}\` for ${q.line.split(' ').slice(0, 2).join(' ')}`
      : q.say;

export async function mendFast(src, dir, names, read) {
  const clips = load(src, read).clips.filter(c => c.poses && (!names.length || names.includes(c.name))),
    done = [];
  if (!clips.length)
    throw new Error('fix needs a clip with a `poses` table; for a finished file: animscribe fix out.glb');
  for (const { name } of clips) {
    const run = L => attempts({ dir, name, asks: [] }, L);
    let [now] = await run([src]);
    if (!now) throw new Error(`clip "${name}" could not be solved`);
    const before = now,
      did = [],
      seen = new Set();
    for (let n = 0; n < ROUNDS && now.problems.length && now.problems.length < TOO_MANY; n++) {
      const key = c => JSON.stringify(c.edits),
        open = now.cures
          .filter(q => q.edits.length)
          .flatMap((q, i) => [q.edits, ...(q.more ?? [])].map((edits, k) => ({ q, edits, k, i })))
          .filter(c => !seen.has(key(c)))
          .sort((a, b) => a.k - b.k || a.i - b.i)
          .slice(0, EACH);
      if (!open.length) break;
      open.forEach(c => seen.add(key(c)));
      const text = L => {
          try {
            return L.reduce((s, c) => applyEdits(s, c.edits), src);
          } catch {
            return src;
          }
        },
        R = await run(open.map(c => text([c]))),
        good = open
          .map((c, i) => ({ c, r: R[i], src: text([c]) }))
          .filter(x => x.r && helps(now.problems, x.r.problems))
          .sort((a, b) => score(a.r.problems) - score(b.r.problems));
      if (!good.length) break;
      let best = { L: [good[0].c], ...good[0] };
      // Je Befund nur der beste Weg. Andere Zeiten verschieben spätere Zeilen, die kommen einzeln dran
      const one = good.filter(
        (x, i) => good.findIndex(y => y.c.q === x.c.q) === i && x.c.edits[0].time === undefined,
      );
      if (one.length > 1 && best.r.problems.length) {
        const L = one.map(x => x.c),
          [r] = await run([text(L)]);
        if (r && helps(best.r.problems, r.problems)) best = { L, r, src: text(L) };
      }
      did.push(...best.L.map(label));
      [now, src] = [best.r, best.src];
    }
    done.push({ name, before, after: now, did });
  }
  return { src, done };
}
