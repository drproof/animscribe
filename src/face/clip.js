// Gesicht eines Clips: sammelt, was der Agent schreibt (`mood`, `eyes`, `mouth`, `say`), ergänzt, was sich aus der Bewegung ergibt,
// und legt das Ergebnis neben die fertigen Bilder. Hat die Figur kein Gesicht, bleiben Kopf und Schultern.
import { qnorm, slerp, mix } from '../math.js';
import { readAcc } from '../gltf.js';
import { worldAnchor } from '../joints.js';
import { faceRig, fit, pose, faceTracks } from './rig.js';
import { facePlay, moodBody, REACH } from './play.js';
import { moodOf, MOODS } from './units.js';

const DEG = { left: [26, 0], right: [-26, 0], up: [0, 18], down: [0, -22], ahead: [0, 0] };
export const EYES = `${Object.keys(DEG).join(' ')} shut wide, X,Y in degrees or a part`;

// `eyes=Table`, `eyes=left`, `eyes=20,-5`, `eyes=shut`
export function eyeOf(s, place) {
  if (s === 'shut' || s === 'closed') return { shut: true };
  if (s === 'wide') return { wide: true };
  if (DEG[s]) return { deg: DEG[s] };
  if (/^-?[\d.]+,-?[\d.]+$/.test(s)) return { deg: s.split(',').map(Number) };
  return { to: place(s), name: s };
}

// Zeilen unter dem Clip: true, wenn die Zeile zum Gesicht gehört
export function faceLines(clip, t, ln, { fail, place, num }) {
  const F = () => (clip.face ??= { moods: [], eyes: [], mouth: [], say: [], ln }),
    span = (s, use) => {
      const q = /^([\d.]+)(?:-([\d.]+))?:(.+)$/.exec(s) ?? fail(use);
      return { a: +q[1], b: q[2] === undefined ? undefined : +q[2], v: q[3] };
    };
  if (t[0] === 'mood') {
    const use = `use: mood ${MOODS.slice(1, 5).join('|')}...[:K], or mood 0:happy 1.5:sad:.6`;
    if (!t[1]) fail(use);
    for (const s of t.slice(1)) {
      const q = /^\d*\.?\d+:[^\d]/.test(s) ? span(s, use) : { a: 0, v: s };
      moodOf(q.v, fail);
      F().moods.push({ t: q.a, word: q.v });
    }
    return true;
  }
  if (t[0] === 'eyes') {
    const use = `use: eyes from-to:WHERE ..., WHERE = ${EYES}`;
    if (!t[1]) fail(use);
    for (const s of t.slice(1)) {
      const q = /^\d*\.?\d+(-[\d.]+)?:/.test(s) ? span(s, use) : { a: 0, b: Infinity, v: s };
      F().eyes.push({ t0: q.a, t1: q.b ?? q.a, ...eyeOf(q.v, place), ln });
    }
    return true;
  }
  if (t[0] === 'mouth' && t[1]) {
    for (const s of t.slice(1)) {
      const q = span(s, 'use: mouth 0:0 .3:.7 .8:0 (0 shut, 1 wide open)');
      F().mouth.push([q.a, num(q.v)]);
      if (q.b !== undefined) F().mouth.push([q.b, num(q.v)]);
    }
    return true;
  }
  if (t[0] === 'say') {
    const q = /^([\d.]+)-([\d.]+)$/.exec(t[1] ?? '');
    if (!q || !t[2] || !(+q[2] > +q[1])) fail('use: say 1-2.4 the words as text');
    F().say.push({
      a: +q[1],
      b: +q[2],
      text: t
        .slice(2)
        .join(' ')
        .replace(/^["„“]|["“”]$/g, ''),
    });
    return true;
  }
  if (t[0] === 'face' && /^(off|0)$/.test(t[1] ?? '')) {
    F().off = true;
    return true;
  }
  return false;
}

// Dieselben Wörter in einer Zeile der Posentabelle: `mood=angry eyes=Table mouth=.4`
export function faceWord(row, k, v, { fail, place, num }) {
  if (k === 'mood') moodOf(v, fail);
  if (k === 'mouth') v = num(v);
  if (k === 'eyes') v = eyeOf(v, place);
  (row.face ??= {})[k] = v;
}

// Was Worte der Tabelle über das Gesicht sagen, wenn niemand eine Stimmung nennt
const WORDS = { recoil: 'pain', cover: 'scared', cheer: 'happy' },
  // Und was der Name einer fertigen Bewegung sagt, englisch oder deutsch
  NAMES = [
    [/panic|panik|fear|scared|cower|flee|angst/i, 'scared'],
    [/death|dying|\bdie|dead|tod|sterb/i, 'pain'],
    [/hurt|getroffen|get.?hit|hit.?(from|react)|stun|flinch|pain|wound|knock/i, 'pain:.8'],
    [/laugh|cheer|victory|triumph|jubel|dance|tanz|happy|freu|clap|klatsch/i, 'happy'],
    [/cry|sad|traurig|wein|mourn/i, 'sad'],
    [/roar|taunt|angry|shout|yell|brüll|wut|droh/i, 'angry'],
    [/sleep|schlaf/i, 'asleep'],
    [/tired|müde|exhaust/i, 'tired'],
    [/sneak|schleich|aim|ziel/i, 'focused'],
  ];

// Tabelle und Zeilen zu einem Plan zusammenlegen
function planned(clip, S) {
  const F = clip.face ?? {},
    moods = [...(F.moods ?? [])],
    eyes = [...(F.eyes ?? [])],
    mouth = [...(F.mouth ?? [])],
    rows = clip.poses?.rows ?? [],
    given = moods.length > 0 || rows.some(r => r.face?.mood),
    // Bis zur ersten geschriebenen Stimmung sprechen die Worte
    first = Math.min(...moods.map(q => q.t), ...rows.filter(r => r.face?.mood).map(r => r.t));
  let last = null,
    auto = null;
  rows.forEach((r, i) => {
    const f = r.hold ? { ...last, ...r.face, mood: r.face?.mood } : (r.face ?? {}),
      next = rows[i + 1]?.t ?? clip.dur ?? S?.dur ?? r.t;
    if (f.mood) moods.push({ t: r.t, word: f.mood });
    if (f.eyes) {
      const e = eyes.at(-1);
      if (
        e?.row &&
        e.name === f.eyes.name &&
        String(e.deg) === String(f.eyes.deg) &&
        e.shut === f.eyes.shut &&
        e.t1 >= r.t - 1e-6
      )
        e.t1 = Math.max(r.t, next - 0.25);
      else
        eyes.push({
          ...f.eyes,
          t0: r.t,
          t1: Math.max(r.t, rows[i + 1]?.hold ? next : r.t + 0.6 * (next - r.t)),
          ln: r.ln,
          row: true,
        });
    }
    if (f.mouth !== undefined) mouth.push([r.t, f.mouth]);
    // Without a number of its own a row leaves the mouth to the mood. Before, one `mouth=` anywhere kept a later laugh shut
    else if (rows.some(q => q.face?.mouth !== undefined)) mouth.push([r.t, null]);
    last = f;
    if (r.t < first && !r.hold) {
      const w = (r.words ?? []).map(q => WORDS[q.word]).find(Boolean) ?? 'neutral';
      if (w !== (auto ?? 'neutral')) moods.push({ t: r.t, word: w, auto: true });
      auto = w;
    }
  });
  if (!given && !moods.length) {
    const name = `${clip.name} ${clip.motion?.name ?? ''}`,
      hit = !rows.length || clip.motion ? NAMES.find(([re]) => re.test(name)) : null;
    if (hit) moods.push({ t: 0, word: hit[1], auto: true });
  }
  return {
    ...F,
    moods: moods.sort((a, b) => a.t - b.t),
    eyes,
    mouth: mouth.sort((a, b) => a[0] - b[0]),
    given,
  };
}

// Vor dem Rechnen: Kopf und Schultern gehen mit der geschriebenen Stimmung mit, der Kopf hilft den Augen
export function faceBody(clip, fail) {
  if (clip.faced) return;
  clip.faced = true;
  const F = planned(clip);
  if (F.off) return;
  if (F.given) {
    const ln = F.ln ?? clip.poses?.ln ?? clip.ln,
      K = moodBody(
        F.moods.filter(q => !q.auto),
        m => fail(ln, m),
      ),
      put = (node, ch, k, share) => {
        if (K.some(q => Math.abs(q[1][k]) > 0.5))
          clip.tracks.push({
            type: 'key',
            node,
            ch,
            plus: true,
            k: K.map(q => [q[0], [q[1][k] * share]]),
            ease: 'smooth',
            mood: true,
            ln,
          });
      };
    // Eine eigene Angabe für den Kopf geht vor
    if (!clip.poses?.rows.some(r => r.v?.head)) put('head', 'flex', 0, 1);
    put('spine2', 'flex', 1, 1);
    for (const c of 'lr') put('clav.' + c, 'abd', 2, 1);
  }
  // A glance to the side or up takes the head along, a little later than the eyes. Own numbers for the head go first
  const aside = F.eyes.filter(q => q.deg);
  if (
    aside.some(q => Math.hypot(...q.deg) > 8) &&
    !clip.poses?.rows.some(r => r.v?.head || r.plus?.head || r.words?.some(w => /^look/.test(w.word))) &&
    !clip.tracks.some(T => T.type === 'look' || (T.type === 'key' && T.node === 'head' && !T.mood))
  )
    for (const [ch, k, part] of [
      ['twist', 0, 0.5],
      ['flex', 1, -0.35],
    ]) {
      const K = [[0, [0]]],
        put = (t, v) => t > K.at(-1)[0] + 0.01 && K.push([t, [v]]);
      for (const q of aside) {
        const v = part * q.deg[k],
          last = K.at(-1)[1][0];
        if (q.t0 < 0.01) K[0][1] = [v];
        else {
          put(q.t0 - 0.05, last);
          put(q.t0 + 0.3, v);
        }
        const end = Math.min(q.t1, clip.dur ?? q.t1),
          next = aside.find(o => o.t0 > q.t0 + 1e-6);
        if (next && next.t0 < end + 0.3) continue;
        put(end + 0.05, v);
        put(end + 0.45, 0);
      }
      if (K.some(q => Math.abs(q[1][0]) > 0.5))
        clip.tracks.push({
          type: 'key',
          node: 'head',
          ch,
          plus: true,
          k: K,
          ease: 'smooth',
          mood: true,
          ln: aside[0].ln,
        });
    }
  const to = F.eyes.filter(q => q.to);
  if (to.length && !clip.tracks.some(T => T.type === 'look'))
    clip.tracks.push({
      type: 'look',
      k: to.flatMap(q => [
        [q.t0, q.to],
        [Math.max(q.t0 + 0.01, Math.min(q.t1, clip.dur ?? q.t1)), q.to],
      ]),
      fade: 0.35,
      body: 0.4,
      eyes: true,
      ln: to[0].ln,
    });
}

// Welche Teile des Gesichts die fertige Bewegung schon bewegt
function animated(X, name) {
  const A = X.g.animations?.find(a => (a.name ?? '') === name),
    out = [];
  for (const c of A?.channels ?? []) {
    if (!/^(rotation|translation|weights)$/.test(c.target.path)) continue;
    const s = A.samplers[c.sampler];
    if (s.interpolation === 'CUBICSPLINE') continue;
    out.push({ node: c.target.node, path: c.target.path, s });
  }
  return {
    list: out,
    whole: A
      ? Math.max(...A.samplers.map(s => X.g.accessors[s.input].max?.[0] ?? readAcc(X, s.input).at(-1)[0]))
      : 0,
  };
}
// Die eigenen Gesichtsspuren der Vorlage im Takt des neuen Clips
// `still`: auch Formen, die sich nicht bewegen, zählen. Das gilt für eine fertige Datei, die gezeigt wird, wie sie ist
export function kept(X, R, clip, S, still = false) {
  const mine = new Set([
      ...R.bones.map(b => b.node),
      ...R.shapes.map(s => s.node),
      ...R.whole.map(s => s.node),
    ]),
    { list, whole } = animated(X, clip.motion?.name),
    K = clip.pace?.k,
    cycles = clip.motion?.cycles ?? 1,
    time = t => {
      if (K) {
        const i = Math.max(
          0,
          Math.min(
            K.length - 2,
            K.findLastIndex(k => k[0] <= t),
          ),
        );
        return K[i][1][0] + ((K[i + 1][1][0] - K[i][1][0]) * (t - K[i][0])) / (K[i + 1][0] - K[i][0] || 1);
      }
      const u = (t / (S.dur || 1)) * cycles;
      return (u - Math.min(cycles - 1, Math.floor(u + 1e-9))) * whole;
    },
    out = new Map();
  let moves = false;
  for (const q of list) {
    if (!mine.has(q.node)) continue;
    const T = readAcc(X, q.s.input).flat(),
      raw = readAcc(X, q.s.output),
      n = q.path === 'weights' ? raw.length / T.length : 0,
      V = n ? T.map((_, i) => raw.slice(i * n, (i + 1) * n).flat()) : raw,
      l = out.get(q.node) ?? { node: q.node };
    if (V.some(v => v.some((x, i) => Math.abs(x - V[0][i]) > 0.005))) moves = true;
    l[{ rotation: 'r', translation: 't', weights: 'w' }[q.path]] = S.times.map(t => {
      const at = time(t);
      let k = 0;
      while (k < T.length - 2 && T[k + 1] < at) k++;
      if (T.length < 2) return V[0];
      const u = Math.max(0, Math.min(1, (at - T[k]) / (T[k + 1] - T[k] || 1)));
      if (q.s.interpolation === 'STEP') return V[u < 1 ? k : k + 1];
      return q.path === 'rotation' ? slerp(qnorm(V[k]), qnorm(V[k + 1]), u) : mix(V[k], V[k + 1], u);
    });
    out.set(q.node, l);
  }
  return moves || (still && [...out.values()].some(t => t.w)) ? [...out.values()] : null;
}

export function rigOf(M) {
  if (M.face !== undefined) return M.face;
  const X = M.external;
  M.face = X ? faceRig(X, { head: X.map.head, size: M.scale }) : null;
  if (M.face && !M.face.any) M.face = null;
  return M.face;
}

// Nach dem Rechnen: das Gesicht zu jedem Bild
export function faceClip(M, clip, S, kind) {
  if (!M.by.head) return S;
  const F = planned(clip, S),
    R = rigOf(M),
    X = M.external,
    said = F.given || F.eyes.length > 0 || F.mouth.length > 0 || F.say?.length > 0;
  if (F.off) return S;
  if (!R) return said ? { ...S, face: { none: true, F } } : S;
  const own = clip.motion && !clip.motion.foreign ? kept(X, R, clip, S, !!M.bare) : null;
  if (own && !said) {
    // Die Formen der Vorlage auch für das Bild: Vorher zeigte `sheet` an einer fertigen Datei ein stilles Gesicht,
    // obwohl die Gewichte in der Datei standen
    const morph = own.filter(q => q.w);
    const poses = morph.length
      ? S.times.map((_, i) => ({
          bones: new Map(),
          weights: new Map(morph.map(({ node, w }) => [node, new Map(w[i].map((v, k) => [k, v]))])),
        }))
      : undefined;
    return { ...S, face: { own: true, tracks: own, poses, F } };
  }
  // Eine fertige Datei ohne eigene Gesichtsspuren bekommt im Bild kein Gesicht dazu, das nicht in ihr steht
  if (M.bare && !said) return S;
  const head = M.by.head,
    blows = [...(S.blows ?? [])].map(q => q.b),
    moods = [...F.moods];
  // Wer zuschlägt, spannt auch das Gesicht an
  if (!F.given)
    for (const q of S.blows ?? []) {
      if (moods.some(m => Math.abs(m.t - q.b) < 0.4)) continue;
      moods.push(
        { t: Math.max(0.05, q.b - 0.06), word: 'effort:.9', auto: true },
        { t: q.b + 0.55, word: 'neutral', auto: true },
      );
    }
  if (!F.given && clip.gait?.kind === 'run') moods.push({ t: 0, word: 'effort:.25', auto: true });
  const P = facePlay(
    {
      ...F,
      moods,
      eyes: F.eyes.map(q => ({
        ...q,
        ...(q.to && {
          at: i => {
            const n = q.to.ref && M.by[q.to.ref];
            if (!n) return M.locate(q.to, q.ln);
            const f = S.frames[i];
            return worldAnchor(n, f, q.to.anchor, q.to.off);
          },
        }),
      })),
    },
    {
      name: clip.name,
      dur: S.dur,
      loop: S.loop,
      times: S.times,
      head: i => ({ p: S.frames[i].p[head.i], W: S.frames[i].W[head.i] }),
      spot: R.spot,
      neck: head.rest,
      fwd: R.fwd,
      left: R.left,
      kind,
      hits: blows,
    },
  );
  const poses = S.times.map((_, i) => {
    const u = P.at(i);
    return pose(R, X, { l: fit(R, u.l), r: fit(R, u.r), mood: u.mood }, u.e);
  });
  return { ...S, face: { R, poses, play: P, F, moods, tracks: faceTracks(R, X, poses) } };
}

// Eine Zeile für `check`: was das Gesicht tut und was davon von selbst kam
export function faceReport(M, S) {
  const f = S.face,
    r2 = v => String(+v.toFixed(2));
  if (!f) return [];
  if (f.none)
    return f.F.given || f.F.say?.length || f.F.mouth?.length
      ? [
          'TIP FACE this figure has no face bones or shapes: `mood` moves head and shoulders only, `mouth` and `say` show nothing',
        ]
      : [];
  if (f.own) return ['face as in the motion itself; `mood NAME` replaces it'];
  const { play: P, moods, F, R } = f,
    out = [],
    L = moods.filter((q, i) => q.word !== 'neutral' || moods.slice(0, i).some(o => o.word !== 'neutral')),
    said = L.map(q => `${q.word}${q.t > 0 ? ` at ${r2(q.t)}` : ''}`).join(', '),
    auto = L.length > 0 && L.every(q => q.auto),
    miss = [];
  // Was gewollt ist, die Datei aber nicht hergibt
  for (const [k, on] of [
    ['jaw', F.mouth.length || F.say?.length],
    ['gaze', F.eyes.some(q => q.deg)],
    ['blink', F.eyes.some(q => q.shut)],
  ])
    if (on && !R.has.has(k)) miss.push({ jaw: 'mouth', gaze: 'eyes', blink: 'eyelids' }[k]);
  out.push(
    `face: ${
      [
        said && said + (auto ? ' (by itself, `mood NAME` changes it)' : ''),
        ...P.looks.filter(q => q.name).map(q => `eyes on ${q.name} ${r2(q.t0)}-${r2(Math.min(q.t1, S.dur))}`),
        ...(F.say ?? []).map(q => `speaks ${r2(q.a)}-${r2(q.b)}`),
        R.has.has('blink') && P.blinks.length ? `blinks at ${P.blinks.map(r2).join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('; ') || 'calm'
    }`,
  );
  if (miss.length) out.push(`TIP FACE nothing to move here: ${miss.join(', ')}`);
  for (const q of P.looks) {
    const i = Math.round(((q.t0 + Math.min(q.t1, S.dur)) / 2 / S.dur) * (S.times.length - 1)),
      e = P.gaze[i];
    if (q.at && Math.abs(e[0]) >= REACH.side - 0.5)
      out.push(
        `TIP EYES do not get to ${q.name} at ${r2(S.times[i])}, it is too far to the ${e[0] > 0 ? 'left' : 'right'}: turn the body with \`face=\` or the head`,
      );
  }
  return out;
}
