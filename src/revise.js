// Ein Agent überarbeitet einen vorhandenen Clip: Was hat sich gegenüber der alten Fassung geändert, was blieb steif, wurde ein Schlag langsamer?
// Und was in allen Clips einer Datei gleich auffällig ist, etwa ein dauernd geknicktes Handgelenk. Alles Hinweise, kein Fehler: Es kann gewollt sein.
import { sub, len, qmul, qinv, qang } from './math.js';
import { readMotion, motionNames } from './motion.js';

const r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2)),
  BODY = /^(hips|spine\d?|neck|head|clav|arm|elbow|hand|leg|knee|foot)(\.[lr])?$/,
  BLOW =
    /attack|strike|slash|swing|punch|jab|stab|kick|cleave|chop|smash|throw|schlag|hieb|tritt|stich|wurf|angriff/i;

// Drehung jedes Gelenks gegen seinen Elternknochen
function locals(M) {
  const up = n => {
      let p = M.nodes[n.parent];
      while (p && !p.fig) p = M.nodes[p.parent];
      return p?.name;
    },
    list = M.nodes.filter(n => n.fig && !n.virtual).map(n => [n.name, up(n)]);
  return f =>
    Object.fromEntries(
      list.filter(([k]) => f.W[k]).map(([k, p]) => [k, p && f.W[p] ? qmul(qinv(f.W[p]), f.W[k]) : f.W[k]]),
    );
}

function fastest(clip, hand) {
  let v = 0,
    t = 0;
  const h = 1 / 30;
  for (let s = 0; s + h <= clip.dur + 1e-6; s += h / 2) {
    const a = clip.at(s).p[hand],
      b = clip.at(s + h).p[hand];
    if (!a || !b) return null;
    const w = len(sub(b, a)) / h;
    if (w > v) [v, t] = [w, s + h / 2];
  }
  return { v, t };
}

// before: Skelett und Clips der alten Datei
export function revisionLines(M, name, before) {
  if (!before || !motionNames(before).includes(name)) return [];
  const now = readMotion(M.external, name),
    old = readMotion(before, name),
    turn = locals(M),
    n = Math.max(8, Math.round(now.dur * 30)),
    A = [],
    B = [];
  for (let i = 0; i <= n; i++) {
    A.push(turn(old.at((old.dur * i) / n)));
    B.push(turn(now.at((now.dur * i) / n)));
  }
  const joints = Object.keys(B[0]).filter(k => BODY.test(k) && A[0][k]);
  if (joints.length < 8) return [];
  const diff = joints.map(k => {
      const D = B.map((b, i) => qang(A[i][k], b[k]));
      return { k, v: D.reduce((x, y) => x + y, 0) / D.length };
    }),
    most = [...diff].sort((a, b) => b.v - a.v),
    range = k => {
      const mid = B[n >> 1][k];
      return Math.max(...B.map(b => Math.max(qang(b[k], B[0][k]), qang(b[k], mid))));
    };
  if (most[0].v < 0.2) return [];
  const span = Object.fromEntries(joints.map(k => [k, range(k)])),
    lively = Math.max(...joints.filter(k => /^(arm|elbow|leg)/.test(k)).map(k => span[k])) > 30,
    // In Aufnahmen drehen sich diese Gelenke fast immer mit. Eine Wirbelsäule braucht nur eine Stelle, die sich biegt
    still = joints.filter(k => /^(hips|neck|clav|hand)/.test(k) && span[k] < 2),
    out = [
      `against the old ${name}: turned most ${most
        .slice(0, 3)
        .map(q => `${q.k} ${Math.round(q.v)}°`)
        .join(', ')} on average, all joints ${r1(diff.reduce((s, q) => s + q.v, 0) / diff.length)}°`,
    ];
  // Zwei bewertete Fassungen mit höchstens 15 und 16 Grad sahen aus wie vorher oder nicht besser, zwei mit 31 und 42 nicht. Das ist eine grobe Marke, kein Beweis
  if (most[0].v < 20)
    out.push(
      `TIP SMALL CHANGE nothing turns 20° on average, people will hardly see a difference. If the task is to improve the look, no findings is not the goal yet: enlarge the main pose, let the body lead and the limbs follow, vary the timing`,
    );
  if (lively && still.length)
    out.push(
      `TIP STILL ${still.join(', ')} never turn${still.length > 1 ? '' : 's'}: in recordings they join in (neck and hips 10-30°, shoulders and wrists 10-40°), let them follow the motion a little later`,
    );
  const speeds = ['hand.l', 'hand.r'].map(k => ({ k, a: fastest(old, k), b: fastest(now, k) })),
    main = speeds.filter(q => q.a && q.b).sort((p, q) => q.a.v - p.a.v)[0];
  if (main && main.a.v > 4 * M.scale) {
    const text = `${main.k} reaches ${r1(main.b.v)}m/s at ${r2(main.b.t)}, before ${r1(main.a.v)} at ${r2(main.a.t)}`;
    if (BLOW.test(name) && main.b.v < 0.75 * main.a.v)
      out.push(
        `TIP WEAK ${text}: smoothing took the force out of the blow. Leave the .15s before the hit unsmoothed, or pull back further and strike in fewer frames`,
      );
    else out[0] += `; ${text}`;
  }
  return out;
}

// Was in fast allen Clips einer Datei gleich bleibt, fällt an einem einzelnen nicht auf
export function habitLines(M, name) {
  const ext = M.external,
    names = motionNames(ext);
  if (names.length < 5) return [];
  const turn = locals(M),
    all = (M.habits ??= names.map(c => {
      const m = readMotion(ext, c),
        F = Array.from({ length: 9 }, (_, i) => m.at((m.dur * i) / 8));
      return { c, L: F.map(turn) };
    })),
    own = all.find(q => q.c === name),
    out = [];
  if (!own) return [];
  const swing = (L, k) => Math.max(...L.map(f => qang(f[k], L[0][k]))),
    bend = (L, k) => qang([0, 0, 0, 1], L[L.length >> 1][k]);
  for (const c of ['l', 'r']) {
    const hand = `hand.${c}`,
      tips = M.nodes.filter(n => n.finger?.c === c).map(n => n.name),
      known = k => own.L[0][k];
    if (!known(hand)) continue;
    const now = bend(own.L, hand),
      // Der Anfang jedes Clips zählt, denn dort steht die Figur meist in ihrer gewohnten Haltung
      alike = all.filter(
        q => q.L[0][hand] && Math.abs(bend([q.L[0]], hand) - bend([own.L[0]], hand)) < 8,
      ).length;
    if (now > 20 && bend([own.L[0]], hand) > 20 && alike >= 0.8 * all.length)
      out.push(
        `${hand} starts bent ${Math.round(bend([own.L[0]], hand))}° in ${alike} of ${all.length} clips`,
      );
    const f = tips.filter(known);
    if (f.length < 5) continue;
    // Beugung der vier Finger, alle Glieder zusammen: entspannt hängen sie bei 50 bis 60 Grad, eine Faust hat 230. Dazwischen hält die Hand etwas
    const four = f.filter(k => !/^thumb/.test(k)),
      curl =
        four.reduce((s, k) => s + bend(own.L, k), 0) /
        (new Set(four.map(k => k.replace(/\d/, ''))).size || 1),
      frozen = all.filter(q => f.every(k => !q.L[0][k] || swing(q.L, k) < 2)).length;
    if (
      !M.carried?.some(k => M.by[k].hung.bone === hand) &&
      curl > 80 &&
      curl < 200 &&
      frozen >= 0.7 * all.length &&
      f.every(k => swing(own.L, k) < 2)
    )
      out.push(`fingers of ${hand} keep one half-closed grip in ${frozen} of ${all.length} clips`);
  }
  const text = `habit of the whole file: ${out.join('; ')}. Fine if the game puts a thing into that hand, else straighten it`;
  // Einmal je Prüfung reicht, auch bei vielen Clips
  if (!out.length || M.habitSaid === text) return [];
  M.habitSaid = text;
  return [text];
}
