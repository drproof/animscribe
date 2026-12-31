// Ein Vorschlag im Bericht gilt erst, wenn er nachgerechnet ist. `check` versucht jede Zeile hinter -> gleich selbst, mehrere zugleich,
// und nennt nur, was hilft. Sonst schreibt der Agent die Zeile, prüft noch einmal und steht wieder am Anfang.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, cpus } from 'node:os';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load, solveAll } from './index.js';
import { readExpect } from './parse.js';
import { badness, check } from './check.js';
import { applyEdits } from './cure.js';

const TRIES = 6;
// Stecken Arme und Beine überall ineinander, ist eine Haltung falsch. Kleine Änderungen helfen da nicht und kosten nur Zeit
export const TOO_MANY = 7;

// Besser heißt: weniger schlimm insgesamt, und keine Forderung geht dafür verloren. Verglichen wird die Forderung selbst, nicht der
// Messwert dahinter: Eine andere, weiter offene Forderung darf um einen Millimeter anders ausfallen
const asked = p => p.split(': ')[0];
// Eine erfüllte Forderung wiegt auch ein, zwei kleine neue Befunde auf, die nimmt sich die nächste Runde vor
export const score = L => badness(L) + 5 * L.filter(p => p.startsWith('NO ')).length;
export const helps = (now, next) =>
  score(next) < score(now) - 0.5 &&
  !next.some(p => p.startsWith('NO ') && !now.some(q => asked(q) === asked(p)));

function attempt({ dir, name, asks }, src) {
  try {
    const M = load(src, p => readFileSync(resolve(dir, p)));
    M.clips = M.clips.filter(c => c.name === name);
    if (asks.length) M.clips[0].expect = [...(M.clips[0].expect ?? []), ...asks.map(a => readExpect(a))];
    const { problems, text, cures } = check(M, solveAll(M)[0]);
    return { problems, text, cures };
  } catch {
    return null; // passt nicht zu dieser Zeile
  }
}

if (!isMainThread && workerData?.prove)
  for (const [i, src] of workerData.prove.jobs) parentPort.postMessage([i, attempt(workerData.prove, src)]);

// Mehrere Fassungen einer Datei zugleich rechnen und prüfen. null, wo eine nicht geht
export async function attempts(job, sources) {
  const n = Math.min(sources.length, 4, Math.max(1, (availableParallelism?.() ?? cpus().length) - 1)),
    out = sources.map(() => null);
  if (sources.length === 1) return [attempt(job, sources[0])];
  await Promise.all(
    Array.from(
      { length: n },
      (_, w) =>
        new Promise((ok, no) => {
          const T = new Worker(new URL(import.meta.url), {
            workerData: {
              prove: { ...job, jobs: sources.map((s, i) => [i, s]).filter(([i]) => i % n === w) },
            },
          });
          T.on('message', ([i, r]) => (out[i] = r));
          T.on('error', no);
          T.on('exit', ok);
        }),
    ),
  );
  return out;
}

// r: Ergebnis von check. Liefert den Text mit geprüften Vorschlägen
export async function proved(r, job) {
  const L = r.cures.filter(q => q.edits.length),
    all = [
      ...L.map(q => ({ q, edits: q.edits, k: 0 })),
      ...L.flatMap(q => (q.more ?? []).map((edits, k) => ({ q, edits, k: k + 1 }))),
    ].slice(0, TRIES);
  if (!all.length) return r.text;
  if (r.problems.length >= TOO_MANY) return plain(r);
  const good = new Set(),
    R = await attempts(
      job,
      all.map(c => {
        try {
          return applyEdits(job.src, c.edits);
        } catch {
          return '';
        }
      }),
    );
  R.forEach((next, i) => next && helps(r.problems, next.problems) && good.add(i));
  let text = r.text;
  for (const q of L) {
    const i = all.findIndex((c, i) => c.q === q && good.has(i)),
      tried = all.some(c => c.q === q),
      at = `${q.line} -> ${q.say}`;
    if (!tried || (i >= 0 && !all[i].k)) continue;
    const won = i >= 0 && all[i].edits[0];
    text = text.replace(
      at,
      () =>
        `${q.line}${won?.token ? ` -> \`${won.token}\` in the same row` : won ? ` -> ${q.say}` : ' (changing one row was tried, no help)'}`,
    );
  }
  return text.replace(
    LINE,
    good.size
      ? '\n  each change behind -> was tried and helps: `animscribe fix FILE.rig` writes them in'
      : '',
  );
}

const LINE = /\n *`animscribe fix FILE\.rig` tries every change[^\n]*/;
// Der Bericht ohne Vorschläge, die nicht (mehr) zu versuchen sind
export const plain = r => {
  const text = r.cures
    .filter(q => q.edits.length)
    .reduce((t, q) => t.replace(`${q.line} -> ${q.say}`, () => q.line), r.text);
  return text.replace(
    LINE,
    r.problems.length >= TOO_MANY
      ? `\n  ${r.problems.length} findings at once come from a wrong pose, small changes were not tried: take back what you changed last, or write the rows around the first times named here anew`
      : '',
  );
};

// Nach dem Export oder einem `fix` ist der Bericht schon bekannt: Kopf, Zahl der erfüllten Forderungen, offene Befunde und Tipps
export const brief = text =>
  text
    .split('\n')
    .filter(
      (l, i) =>
        !i ||
        /^OK |^\d+ ISSUE/.test(l) ||
        /^ +(?!OK )(\+?\d+ more|[A-Z]{2,}|in the file at|\d+ findings)/.test(l),
    )
    .join('\n');
