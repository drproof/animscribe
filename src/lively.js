// Woran man eine fertige Bewegung als steif erkennt, obwohl nichts falsch ist: verdrehte Hände, ein Kopf, der nur mitfährt, ein Schlag nur
// aus dem Arm, ein starres Gesicht. Alles Hinweise mit Zahl, keine Fehler: Was gewollt ist, bleibt.
import { sub, len, dot, norm, dist, qrot, qinv, qmul, qang } from './math.js';
import { readAcc } from './gltf.js';
import { settles } from './touch.js';

const r2 = v => String(+v.toFixed(2)),
  deg = v => Math.round(v);

const turned = (F, n) => (n.M ? qmul(F.W[n.i], qinv(n.M)) : F.W[n.i]);

// Handgelenk gegen Unterarm: Knick und Verdrehung getrennt. Ab etwa 60 Grad sieht es verrenkt aus, auch wenn es noch geht
// Ab hier schnürt sich die Haut am Handgelenk ein. In einer Posentabelle ist das ein Fehler, kein Hinweis
const BENT = 95,
  TWISTED = 100;
// Kurz hin und gleich zurück: Selbst ein Schlag kommt an dieser Stelle auf höchstens 25 Grad
const SNAP = 30;
function snapOf(S, turns, hand) {
  const dt = S.times[1] - S.times[0];
  let most = { v: 0 };
  for (const w of [0.1, 0.15, 0.2]) {
    const k = Math.round(w / dt);
    for (let i = k; i + k < turns.length; i++) {
      const there = qang(turns[i], turns[i - k]),
        back = qang(turns[i], turns[i + k]);
      if (Math.min(there, back) - 0.5 * qang(turns[i - k], turns[i + k]) > most.v)
        most = { v: Math.min(there, back), t: S.times[i], w };
    }
  }
  if (most.v <= SNAP) return null;
  // Wer den Winkel dort selbst hinschreibt, etwa beim Winken, meint es so
  const meant = S.clip.tracks.some(
    T =>
      T.type === 'key' &&
      T.node === hand &&
      T.k?.some(([t, v]) => Math.abs(t - most.t) < 0.25 && v.some(x => x)),
  );
  return meant ? null : most;
}

export function wristLine(M, S, bad = false) {
  const { by } = M,
    found = [],
    snaps = [];
  for (const c of 'lr') {
    const e = by[`elbow.${c}`],
      h = by[`hand.${c}`];
    if (!e || !h) continue;
    const along = norm(sub(h.rest, e.rest));
    let bend = { v: 0 },
      twist = { v: 0 };
    const turns = S.frames.map(F => qmul(qinv(turned(F, e)), turned(F, h)));
    turns.forEach((q, i) => {
      const now = qrot(q, along),
        b = (Math.acos(Math.max(-1, Math.min(1, dot(now, along)))) * 180) / Math.PI,
        t = Math.abs((2 * Math.atan2(dot([q[0], q[1], q[2]], along), q[3]) * 180) / Math.PI),
        w = t > 180 ? 360 - t : t;
      if (b > bend.v) bend = { v: b, t: S.times[i] };
      if (w > twist.v) twist = { v: w, t: S.times[i] };
    });
    // Auf einer aufgestützten Hand steht der Unterarm fast senkrecht, das ist kein Fehler
    const props =
        (S.touch ?? []).some(q => q.limb === `hand.${c}` && !q.body && bend.t >= q.t0 && bend.t <= q.t1) ||
        // Eine fertige Datei weiß nichts vom Aufstützen, dort zählt die Höhe
        (!S.touch && M.ground && S.frames[S.times.indexOf(bend.t)]?.p[h.i][1] < 0.05 * M.scale),
      own = S.clip.poses && !S.clip.motion;
    if (bad) {
      if (own && bend.v > (props ? 115 : BENT))
        found.push(`WRIST hand.${c} is bent ${deg(bend.v)}° at ${r2(bend.t)}`);
      if (own && twist.v > TWISTED)
        found.push(`WRIST hand.${c} is twisted ${deg(twist.v)}° at ${r2(twist.t)}`);
      const snap = own && snapOf(S, turns, `hand.${c}`);
      if (snap)
        snaps.push(
          `WRIST hand.${c} snaps ${deg(snap.v)}° and back within ${r2(2 * snap.w)}s at ${r2(snap.t)}, it looks like a twitch`,
        );
      continue;
    }
    if (bend.v > (props ? 85 : 57) && bend.v < 105 && !(own && !props && bend.v > BENT))
      found.push(`hand.${c} is bent ${deg(bend.v)}° at ${r2(bend.t)}`);
    // Den Weg zum eigenen Kopf legt das Werkzeug fest, daran kann eine Zeile wenig ändern
    if (twist.v > (settles(M, S, `hand.${c}`, twist.t) ? 90 : 60) && !(own && twist.v > TWISTED))
      found.push(`hand.${c} is twisted ${deg(twist.v)}° at ${r2(twist.t)}`);
  }
  if (bad) return [...found.map(l => `${l} against the forearm, it looks wrenched`), ...snaps];
  return found.length
    ? `TIP WRIST ${found.join(', ')} against the forearm; past 60° it looks wrenched: turn the forearm and lift the elbow, so that the hand only does the rest`
    : null;
}

// `wave` ist nur die erhobene Hand. Ohne Zeilen, die sie hin und her führen, steht der Arm wie ein Stock
export function waveLine(clip) {
  const rows = (clip.poses?.rows ?? []).filter(r => r.words?.some(w => w.word === 'wave')),
    moved = rows.filter(r =>
      [...Object.keys(r.plus ?? {}), ...Object.keys(r.v ?? {})].some(k => /^(hand|elbow)\./.test(k)),
    );
  return rows.length && moved.length < 2
    ? 'TIP WAVE the word only raises the hand, nothing waves: a clip of its own with `greet to DEG times 3` has gaze, chest, weight and forearm worked out (`chain` joins it to others), or swing it with `hand.r+=14,0,0` and `hand.r+=-10,0,0` every .2s'
    : null;
}

export function headLine(M, S) {
  const { head } = M.by,
    chest = M.by.spine2 ?? M.by.spine1 ?? M.by.spine;
  if (!head || !chest || S.dur < 2.5 || S.loop) return null;
  // Gemessen gegen die Brust: Ein Kopf, der nur mitfährt, zählt nicht
  const step = Math.max(1, Math.floor(S.frames.length / 40)),
    L = S.frames.filter((_, i) => i % step === 0).map(F => qmul(qinv(turned(F, chest)), turned(F, head)));
  let most = 0;
  for (let i = 0; i < L.length; i++)
    for (let k = i + 1; k < L.length; k++) most = Math.max(most, qang(L[i], L[k]));
  return most < 12
    ? `TIP HEAD moves only ${deg(most)}° against the chest in ${r2(S.dur)}s: let it look at what the hands do, a little earlier than they get there, 15-25°`
    : null;
}

// Schneller als das ist eine Hand nur beim Schlagen, Stechen, Werfen
export function blowTimes(M, S) {
  const out = [],
    s = Math.sqrt(M.scale),
    dt = S.times[1] - S.times[0],
    r = Math.max(1, Math.round(0.03 / dt));
  for (const c of 'lr') {
    const h = M.by[`hand.${c}`],
      a = M.by[`arm.${c}`];
    if (!h || !a) continue;
    // Gegen die Schulter gemessen, sonst wäre Rennen ein Schlag
    const P = S.frames.map(F => sub(F.p[h.i], F.p[a.i])),
      v = P.map((_, i) => dist(P[Math.min(P.length - 1, i + r)], P[Math.max(0, i - r)]) / (2 * r * dt));
    v.forEach((x, i) => {
      if (x > 3.6 * s && x >= Math.max(...v.slice(Math.max(0, i - 8 * r), i + 8 * r + 1)))
        if (!out.some(q => q.c === c && Math.abs(q.t - S.times[i]) < 0.25))
          out.push({ c, t: S.times[i], v: x, i });
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function blowLine(M, S) {
  const chest = M.by.spine2 ?? M.by.spine1 ?? M.by.spine,
    dt = S.times[1] - S.times[0],
    L = blowTimes(M, S).filter(
      q =>
        !(S.clip?.poses?.rows ?? S.clip?.intentRows)?.some(
          r =>
            r.t >= q.t - 0.05 && r.t - q.t < 0.3 && r.words?.some(w => ['cover', 'recoil'].includes(w.word)),
        ) && !settles(M, S, 'hand.' + q.c, q.t),
    );
  if (!chest || !L.length || L.length > 6) return null;
  const range = (n, i) => {
      const part = S.frames.slice(Math.max(0, i - Math.round(0.45 / dt)), i + Math.round(0.25 / dt)),
        way = part.map(F => {
          const z = qrot(turned(F, n), [1, 0, 0]);
          return (Math.atan2(-z[2], z[0]) * 180) / Math.PI;
        });
      for (let k = 1; k < way.length; k++) {
        while (way[k] - way[k - 1] > 180) way[k] -= 360;
        while (way[k] - way[k - 1] < -180) way[k] += 360;
      }
      return Math.max(...way) - Math.min(...way);
    },
    weak = L.map(q => ({ ...q, chest: range(chest, q.i), hips: range(M.by.hips, q.i) })).filter(
      q => q.chest < 40,
    );
  return weak.length
    ? `TIP ARM ONLY ${weak
        .slice(0, 3)
        .map(
          q =>
            `hand.${q.c} at ${r2(q.t)}: ${r2(q.v)}m/s, but the shoulders turn only ${deg(q.chest)}° and the hips ${deg(q.hips)}°`,
        )
        .join(
          '; ',
        )}. A strong blow winds the shoulders back first and turns them 60-90° through it, hips a little ahead; the free arm swings the other way`
    : null;
}

// Knochen und Formen im Gesicht der Datei, die nicht zum Skelett gehören
const FACE =
  /jaw|mouth|lip|tongue|chin|eye|lid|brow|cheek|nose|blink|smile|frown|kiefer|mund|auge|lid|braue|boca|sorris|sobranc|olho|bouche|oeil|ojo/i;
export function faceParts(ext) {
  const nodes = ext.g.nodes ?? [],
    head = ext.map?.head,
    mapped = new Set(Object.values(ext.map ?? {})),
    under = i => {
      for (let k = ext.par[i]; k >= 0; k = ext.par[k]) if (k === head) return true;
      return false;
    },
    bones = nodes
      .map((n, i) => ({ i, name: n.name ?? '' }))
      .filter(
        q =>
          !mapped.has(q.i) &&
          head !== undefined &&
          under(q.i) &&
          FACE.test(q.name) &&
          !/_?(end|top)$/i.test(q.name),
      ),
    shapes = nodes.flatMap((n, i) => {
      const m = ext.g.meshes?.[n.mesh],
        names = m?.extras?.targetNames ?? [];
      return names.map((name, k) => ({ i, k, name, of: names.length })).filter(q => FACE.test(q.name));
    });
  return { bones, shapes };
}

export function faceLine(M, clip) {
  const ext = M.external,
    { bones, shapes } = faceParts(ext);
  if (!bones.length && !shapes.length) return null;
  const A = ext.g.animations?.find(a => (a.name ?? '') === clip.motion.name),
    moves = (node, path, k, of) =>
      (A?.channels ?? []).some(c => {
        if (c.target.node !== node || (path && c.target.path !== path)) return false;
        const V = readAcc(ext, A.samplers[c.sampler].output).flat(),
          w = path === 'weights' ? of : c.target.path === 'rotation' ? 4 : 3,
          L = V.filter((_, i) => (path === 'weights' ? i % w === k : true)),
          first = path === 'weights' ? [L[0]] : L.slice(0, w);
        return L.some((v, i) => Math.abs(v - first[i % first.length]) > 0.005);
      });
  if (bones.some(b => moves(b.i)) || shapes.some(q => moves(q.i, 'weights', q.k, q.of))) return null;
  const names = [...new Set([...bones, ...shapes].map(q => q.name))];
  return `TIP FACE stays still, though the figure can move it: ${names.slice(0, 8).join(' ')}${names.length > 8 ? ` +${names.length - 8}` : ''}. In a .rig with \`motion ${clip.motion.name}\` it blinks and looks by itself, \`mood pain\` or another word adds an expression`;
}
