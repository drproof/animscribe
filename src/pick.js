// `motion klettern*` oder `motion best`: alle passenden Bewegungen der Datei durchrechnen und die nehmen, die am saubersten passt.
// So muss niemand dieselbe Zeile auf jedem Clip einzeln probieren.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, cpus } from 'node:os';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load, solveAll, motionList } from './index.js';
import { check, badness } from './check.js';
import { clamp, qrot } from './math.js';
import { RigError } from './parse.js';

const MOST = 24,
  LINE = /^(\s*motion\s+)(best|[^\s#]*\*[^\s#]*)(?=\s|$)/;
const glob = p =>
  p === 'best'
    ? /^/
    : new RegExp(
        '^' +
          p
            .split('*')
            .map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*') +
          '$',
        'i',
      );

// Die Datei mit einer festen Bewegung statt des Musters. Von den Sammlungen bleibt nur, was der Clip braucht.
function fixed(lines, at, name) {
  return lines.map((l, i) => (i === at ? l.replace(LINE, (_, a) => a + name) : l)).join('\n');
}
const clipOf = (lines, at) => {
  for (let i = at; i >= 0; i--) {
    const m = /^\s*clip\s+(\S+)/.exec(lines[i]);
    if (m) return m[1];
  }
  return null;
};

// Eine Bewegung durchrechnen: wie viel ist daran auszusetzen?
export function rate(src, clip, read) {
  try {
    const M = load(src, read);
    M.clips = M.clips.filter(c => c.name === clip);
    const [S] = solveAll(M),
      r = check(M, S),
      c = S.clip.climb,
      // Gleich gut: lieber die, die weniger gedehnt oder gehoben werden muss
      bent = c ? Math.abs(Math.log(c.ratio ?? 1)) + (2 * Math.abs(c.rise ?? 0)) / M.scale : 0;
    return {
      bad: badness(r.problems) + (S.clip.blow && S.strike ? clumsy(M, S) : 0),
      n: r.problems.length,
      first: r.problems[0] ?? '',
      bent,
    };
  } catch (e) {
    return { bad: 1e3, n: 1, first: e.message.replace(/^line \d+: /, ''), bent: 0 };
  }
}

// Was die Prüfung nicht als Fehler zählt, man einem Schlag aber ansieht: kein Ausholen, Blick und Brust am Ziel vorbei, bei niedrigen
// Zielen ein Schlag von unten oder von der Seite
function clumsy(M, S) {
  const { t, c, way } = S.strike;
  if (!c || !M.by.hips?.fig) return 0;
  const f = S.frames[Math.round((t / S.dur) * (S.frames.length - 1))],
    off = n => {
      const p = f.p[n.i],
        z = qrot(f.W[n.i], [0, 0, 1]),
        d = [c[0] - p[0], c[2] - p[2]];
      return Math.hypot(...d) < 0.15 * M.scale
        ? 0
        : (Math.acos(clamp((z[0] * d[0] + z[2] * d[1]) / Math.hypot(z[0], z[2]) / Math.hypot(...d), -1, 1)) *
            180) /
            Math.PI;
    },
    chest = M.by['arm.r'].rest[1];
  return (
    Math.max(0, 0.5 * Math.sqrt(M.scale) - t) * 20 +
    Math.max(0, off(M.by.head) - 30) / 5 +
    Math.max(0, off(M.by.spine2 ?? M.by.spine) - 45) / 6 +
    (c[1] < 0.75 * chest ? Math.max(0, way[1] + 0.6) * 5 : 0)
  );
}

const reader = dir => p => readFileSync(resolve(dir, p));

async function rateAll(jobs, dir) {
  const count = Math.min(jobs.length, 4, (availableParallelism?.() ?? cpus().length) || 1);
  if (count < 2) return jobs.map(j => rate(j.src, j.clip, reader(dir)));
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((ok, no) => {
          const w = new Worker(new URL(import.meta.url), { workerData: { dir } }),
            feed = () => {
              if (next >= jobs.length) return void w.terminate().then(ok);
              const i = next++;
              w.once('message', r => {
                out[i] = r;
                feed();
              });
              w.postMessage(jobs[i]);
            };
          w.on('error', no);
          feed();
        }),
    ),
  );
  return out;
}

// Ersetzt jedes Muster in der Datei. Liefert den neuen Text und eine Zeile Bericht je Muster.
export async function pickMotions(src, dir, want = []) {
  let lines = src.split(/\r?\n/);
  const notes = [];
  // Eine Szene braucht auch die Clips, aus denen sie besteht
  if (want.length) {
    want = [...want];
    lines.forEach((l, i) => {
      const [c, ...names] = l.trim().split(/\s+/);
      if (/^(chain|bridge|end)$/.test(c) && want.includes(clipOf(lines, i))) want.push(...names);
    });
  }
  for (let at = 0; at < lines.length; at++) {
    const m = LINE.exec(lines[at]);
    if (!m) continue;
    const clip = clipOf(lines, at);
    const names = motionList(lines.join('\n'), reader(dir)),
      hits = names.filter(n => glob(m[2]).test(n));
    if (!clip) throw new RigError(`line ${at + 1}: motion belongs under a clip line`);
    // Wer nur andere Clips wissen will, wartet nicht auf den Vergleich
    if (want.length && !want.includes(clip) && hits.length) {
      lines[at] = lines[at].replace(LINE, (_, a) => a + hits[0]);
      continue;
    }
    if (!hits.length)
      throw new RigError(
        `line ${at + 1}: no motion matches ${m[2]}, there are: ${names.slice(0, 60).join(' ')}`,
      );
    if (hits.length > MOST)
      throw new RigError(
        `line ${at + 1}: ${hits.length} motions match ${m[2]}, at most ${MOST} can be compared: narrow it, like ${hits[0].replace(/[_\d]+$/, '')}*`,
      );
    // Beim Rechnen stören andere Muster derselben Datei nicht
    const others = lines.map((l, i) =>
        i !== at && LINE.test(l) ? l.replace(LINE, (_, a) => a + hits[0]) : l,
      ),
      results = await rateAll(
        hits.map(n => ({ src: fixed(others, at, n), clip })),
        dir,
      ),
      order = hits
        .map((name, i) => ({ name, ...results[i] }))
        .sort((a, b) => a.bad - b.bad || a.bent - b.bent),
      best = order[0],
      short = l => l.replace(/ t=[^ ]+ .*| misses .*|, .*|: .*/, '').slice(0, 60),
      say = r =>
        r.n
          ? `${r.name} ${r.n} issue${r.n > 1 ? 's' : ''} (${short(r.first)})`
          : `${r.name} clean${r.bad > 2 ? ' but looks away or hardly winds up' : ''}`;
    notes.push(
      `PICKED for ${clip}: \`motion ${best.name}\` of ${hits.length} (${best.n ? `${best.n} issue${best.n > 1 ? 's' : ''} left` : 'clean'}). ${order.length > 1 ? `Next: ${order.slice(1, 4).map(say).join('; ')}. ` : ''}Write the name into the file to skip the comparison.`,
    );
    lines = lines.map((l, i) => (i === at ? l.replace(LINE, (_, a) => a + best.name) : l));
  }
  return { src: lines.join('\n'), notes };
}
export const hasPattern = src => src.split(/\r?\n/).some(l => LINE.test(l));

if (!isMainThread && workerData?.dir !== undefined)
  parentPort.on('message', j => parentPort.postMessage(rate(j.src, j.clip, reader(workerData.dir))));
