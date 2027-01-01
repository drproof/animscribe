import { globalPlan } from './global.js';
import { derive, variants } from './intent.js';
// Die Befehle für beliebige Körper: pose, check, fix, path, tell, sheet, export
import { brief } from '../prove.js';
import { applyEdits } from '../cure.js';
import { loadBody, describe } from './body.js';
import { parseBody, isBody } from './parse.js';
import { moveBody } from './move.js';
import { checkBody, pathBody, tellBody } from './check.js';
import { clipNames, readClips, writeClips } from './clips.js';
import { picture } from './view.js';

// Der Bericht zu einem Clip. Hat das Planen ihn schon gerechnet und kam keine Frage dazu, gilt der
export const reportOf = (B, S) =>
  S.report && S.report.asked === S.clip?.expect?.length ? S.report : checkBody(B, S);

export { isBody, loadBody, describe, checkBody, pathBody, tellBody, picture, clipNames };

// Aus einer .rig-Datei oder einer fertigen GLB: der Körper und seine gerechneten Clips
export function openBody(src, read, names = []) {
  if (typeof src !== 'string') {
    const B = loadBody(src);
    return { B, clips: readClips(B, names) };
  }
  const spec = parseBody(src),
    lost = names.find(n => !spec.clips.some(c => c.name === n));
  if (lost) throw new Error(`clip "${lost}" not found: ${spec.clips.map(c => c.name).join(' ')}`);
  return bodyFor(spec, read, B => ({
    B,
    spec,
    clips: spec.clips.filter(c => !names.length || names.includes(c.name)).map(c => solveClip(B, spec, c)),
  }));
}

// Ein Clip mit allem, was das Planen versucht: Umwege, Platz machen, ein anderer Takt
export function solveClip(B, spec, c) {
  if (c.intent) {
    const goals = derive(B, c).filter(line => !c.expect.some(e => e.line === line));
    c = { ...c, expect: [...c.expect, ...goals.map(line => ({ line, a: line.split(' ') }))] };
  }
  const original = planClip(B, spec, c);
  // Bare expect rules are assertions on the authored poses. An intent
  // describes a requested motion and permits the planner to change poses.
  if (!c.intent) return original;
  const preview = pose => {
    const reopened = openBody(writeClips(B, [pose], true));
    const saved = reopened.clips.find(s => s.name === pose.name);
    if (!saved || saved.clip?.expect.length !== c.expect.length) return ['export lost intent constraints'];
    const verified = checkBody(reopened.B, saved);
    return [
      ...verified.problems,
      ...(verified.open ? ['unchecked expectations'] : []),
      ...verified.info.filter(x => /^(MOTION |TIP BALANCE|HEAVY)/.test(x)),
    ];
  };
  const before = reportOf(B, original);
  if (before.open) return original;
  const previous = before.problems.length ? before.problems : preview(original).map(x => 'GLB ' + x);
  if (!previous.length) return original;
  const fingerprint = v => JSON.stringify([v.rows, v.extension]);
  const seen = new Set([fingerprint(c)]);
  for (const { clip, label } of variants(B, c)) {
    const key = fingerprint(clip);
    if (seen.has(key)) continue;
    if (seen.size > 24) break;
    seen.add(key);
    const alt = planClip(B, spec, clip);
    const after = reportOf(B, alt);
    if (after.open || after.problems.length || after.info.some(x => /^(MOTION |TIP BALANCE|HEAVY)/.test(x)))
      continue;
    if (preview(alt).length) continue;
    alt.repair = { label, previous };
    return alt;
  }
  return before.problems.length ? original : { ...original, exportIssues: previous };
}

function planClip(B, spec, c) {
  // Ein Bericht kostet mehr als die Bewegung selbst: Jeder Entwurf wird nur einmal geprüft
  const seen = new Map(),
    check = (B, S) => seen.get(S) ?? seen.set(S, checkBody(B, S)).get(S),
    done = S => {
      if (seen.has(S))
        Object.defineProperty(S, 'report', { value: { asked: S.clip.expect?.length, ...seen.get(S) } });
      return S;
    };
  const plan = (yields, clip = c) => {
    const planned = globalPlan(B, moveBody(B, spec, clip, true, yields), check);
    if (!planned.detours.length) return planned;
    // An obstacle detour must not trade a hit for a slide, self-collision
    // or missed expectation. Check both motions with the ordinary checker.
    const after = check(B, planned);
    if (!after.problems.length) return planned;
    const original = moveBody(B, spec, clip, false, yields);
    const before = check(B, original);
    return after.problems.length < before.problems.length &&
      after.problems.every(p => before.problems.includes(p))
      ? planned
      : globalPlan(B, original, check);
  };
  // Wer ausweicht und dabei etwas anderes verdirbt, weicht besser nicht aus
  const yields = plan(true);
  // Try a neighbouring cadence on rushed walks before asking the agent
  // for more time. Keep all pose times, holds and expectations unchanged.
  const rushed = yields.moves.filter(m => m.n >= 2 && m.least > 1.05 * (m.b - m.a));
  if (
    !c.go?.rate &&
    !c.go?.stride &&
    !c.lines.some(l => l.type === 'step') &&
    ['walk', 'trot'].includes(yields.style) &&
    rushed.length &&
    check(B, yields).problems.some(p => p.startsWith('JUMP ') && p.includes('too fast for these legs'))
  ) {
    for (const delta of [-1, 1, -2]) {
      const stepCounts = new Map(rushed.filter(m => m.n + delta >= 2).map(m => [m.a, m.n + delta]));
      if (!stepCounts.size) continue;
      const alt = plan(true, { ...c, stepCounts });
      const report = check(B, alt);
      if (!report.problems.length && !report.open) return done(alt);
    }
  }
  if (!yields.gave && !yields.cleared.length) return done(yields);
  const { problems } = check(B, yields);
  if (problems.every(p => /^MISS (figure still|length) |: use: /.test(p))) return done(yields);
  const stays = plan(false);
  return done(problems.length <= check(B, stays).problems.length ? yields : stays);
}

// Der Körper zu einer Tabelle. Seit 0.52 ist die Spitze einer Kette ihr sichtbares Ende, und manche Körper werden dadurch anders
// und richtiger gelesen: mehr Beine, ein längerer Rumpf, andere Namen. Nennt eine Tabelle Ketten, die es so nicht mehr gibt,
// aber bis 0.51 gab, wird der Körper für sie gelesen wie damals. `check` sagt das dazu
export function bodyFor(spec, read, use = B => B) {
  const load = legacy =>
    use(
      loadBody(read(spec.file), {
        names: spec.names,
        faces: spec.faces,
        roles: spec.roles,
        pivots: spec.pivots,
        legacy,
      }),
    );
  try {
    return load(false);
  } catch (e) {
    if (!/no (such )?chain|needs an existing/.test(e.message)) throw e;
    try {
      return load(true);
    } catch {
      // Alte und neue Namen in einer Tabelle: Der Fehler nennt die von heute und sagt, woher der fremde Name kommt
      const m = /no chain "([^"]+)"|(?:kind|rename) (\S+): no such chain/.exec(e.message),
        name = (m?.[1] ?? m?.[2] ?? '').replace(/\.(tip|to)$/, '');
      let was = [];
      try {
        was = Object.keys(loadBody(read(spec.file), { faces: spec.faces, legacy: true }).chains);
      } catch {
        was = [];
      }
      if (name && was.some(k => k === name || k === name.replace(/\.lr$/, '.l')))
        e.message += `. "${name}" is a name from animscribe 0.51 or earlier: a table uses either those or the names of today, not both`;
      throw e;
    }
  }
}

export const exportBody = (B, clips, keep) => writeClips(B, clips, keep);

// Wie schlimm ein Bericht ist: erst die Zahl der Fehler, dann ihre Größe
const bad = r =>
  r.problems.reduce((s, l) => s + 10 + Math.min(9, +(/([\d.]+)(?:cm|°)/.exec(l)?.[1] ?? 0) / 10), 0);

// Eine Zeile und alle danach später beginnen lassen. Aus `~` wird dabei eine Zahl
export function moveRows(src, S, from, d) {
  const L = src.split('\n');
  // Only a window exactly spanning a named reach and its hold belongs to
  // those poses. Never stretch a contact or reinterpret an absolute deadline.
  for (const { a, ln, fixed } of S.clip.expect ?? []) {
    if (fixed || !ln || a[1] !== 'touches') continue;
    const span = /^(\d*\.?\d+)-(\d*\.?\d+)$/.exec(a.at(-1));
    if (!span) continue;
    const i = S.rows.findIndex(r => Math.abs(r.t - +span[1]) < 1e-6);
    const row = S.rows[i],
      key = a[0].replace(/\.tip$/, '') + '.to';
    if (
      !row ||
      row.t < from.t - 1e-6 ||
      !row.on?.some(o => o.k === key && (o.v === a[2] || o.v === a[2] + '.top'))
    )
      continue;
    let j = i + 1;
    while (S.rows[j]?.hold && S.rows[j].t < +span[2] - 1e-6) j++;
    if (!S.rows[j]?.hold || Math.abs(S.rows[j].t - +span[2]) > 1e-6) continue;
    const shifted = [row.t, S.rows[j].t].map(t => +(t + d).toFixed(6)).join('-');
    L[ln - 1] = L[ln - 1].replace(/\d*\.?\d+-\d*\.?\d+(?=\s*(?:#.*)?$)/, shifted);
  }
  for (const r of S.rows)
    if (r.t >= from.t - 1e-6 && r.ln)
      L[r.ln - 1] = L[r.ln - 1].replace(/^(\s*)(~|\d*\.?\d+)/, (_, a) => a + +(r.t + d).toFixed(6));
  return L.join('\n');
}

// Die Vorschläge des Berichts der Reihe nach versuchen. Es bleibt nur, was hilft
export function fixBody(src, read, names = [], tries = 24) {
  const out = [];
  for (const { name } of parseBody(src).clips.filter(c => !names.length || names.includes(c.name))) {
    const run = s => {
      const { B, clips } = openBody(s, read, [name]);
      return { r: reportOf(B, clips[0]), S: clips[0] };
    };
    let now = run(src),
      more = true;
    const first = now,
      did = [],
      seen = new Set();
    while (more && tries > 0) {
      more = false;
      for (const l of now.r.problems) {
        const shift = /`\+([\d.]+)s` for row ([\d.]+) and all later/.exec(l),
          m = shift ?? /`([^`]+=[^`]+)` in row ([\d.]+)/.exec(l),
          row = m && now.S.rows.find(r => Math.abs(r.t - +m[2]) < 0.006);
        if (!row || seen.has(m[0]) || tries-- <= 0) continue;
        seen.add(m[0]);
        let text, next;
        try {
          text = shift ? moveRows(src, now.S, row, +m[1]) : applyEdits(src, [{ ln: row.ln, token: m[1] }]);
          next = run(text);
        } catch {
          continue;
        }
        if (
          next.r.problems.some(
            p => p.startsWith('MISS ') && !now.r.problems.some(old => old.startsWith(p.split(':')[0] + ':')),
          )
        )
          continue;
        if (bad(next.r) < bad(now.r) - 0.3) {
          did.push(m[0]);
          [now, src, more] = [next, text, true];
          break;
        }
      }
    }
    const n = first.r.problems.length;
    out.push(
      `${name}: ${n} issue${n === 1 ? '' : 's'} before, ${now.r.problems.length} left`,
      ...did.map(s => `  done: ${s}`),
      ...(n && !did.length ? ['  no change of a single row made it better'] : []),
      brief(now.r.text),
    );
  }
  return { src, text: out.join('\n') };
}
