// Befunde für Bewegungen, die ein Agent selbst gebaut hat: Rucke gegenüber der Vorlage, gedehnte Knochen, veränderte Figur.
import { sub, len } from './math.js';
import { readAcc } from './gltf.js';

const r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2)),
  WHO = ['hips', 'head', 'hand.l', 'hand.r'],
  // m/s² bei 1,7 m Größe. free: höher kommt in unserer Sammlung höchstens 1 von 100 Bewegungen. least: darunter fällt es nicht auf
  FREE = { hips: 55, head: 60, 'hand.l': 155, 'hand.r': 155 },
  LEAST = { hips: 12, head: 14, 'hand.l': 44, 'hand.r': 44 };

// Wie stark sich die Beschleunigung innerhalb von 1/15 s ändert, je Bild in m/s²
export function jerks(M, S) {
  const h = S.times[1] - S.times[0],
    s = Math.max(1, Math.round(1 / 30 / h)),
    out = {};
  for (const k of WHO) {
    const n = M.by[k];
    if (!n) continue;
    const P = S.frames.map(f => f.p[n.i]),
      a = P.map((p, i) =>
        i < s || i + s >= P.length
          ? null
          : p.map((v, j) => (P[i - s][j] + P[i + s][j] - 2 * v) / (s * h) ** 2),
      );
    out[k] = P.map((_, i) => (a[i - s] && a[i + s] ? len(sub(a[i + s], a[i - s])) : 0));
  }
  return out;
}

const BODY = /^(hips|spine\d?|neck|head|clav|arm|elbow|hand|leg|knee|foot|toe)(\.[lr])?$/;

// Feine Unruhe: wie hart sich die Beschleunigung von Bild zu Bild ändert, bei 60 Bildern je Sekunde und je Gelenk (m/s³ bei 1,7 m Größe).
// at(t) liefert die Orte der Gelenke. Ergebnis: v = Wert, den nur jedes 200. Gelenkbild übertrifft, dazu die Werte je Gelenk
export function unrest(at, dur, scale) {
  const h = 1 / 60,
    P = Array.from({ length: Math.floor(dur / h + 1e-6) + 1 }, (_, i) => at(Math.min(dur, i * h))),
    joints = Object.keys(P[0]).filter(k => BODY.test(k) && P[0][k]),
    by = {},
    all = [];
  for (const k of joints) {
    by[k] = P.map((_, i) =>
      i < 1 || i + 2 >= P.length
        ? 0
        : Math.hypot(
            ...[0, 1, 2].map(
              c => (P[i + 2][k][c] - 3 * P[i + 1][k][c] + 3 * P[i][k][c] - P[i - 1][k][c]) / h ** 3,
            ),
          ) / scale,
    );
    all.push(...by[k]);
  }
  all.sort((a, b) => a - b);
  return { v: all[Math.floor(0.995 * (all.length - 1))] ?? 0, by };
}

// like: { name, peak: { hips, head, … } } der Vorlage auf derselben Figur. Ein einzelner Ruck der Hände ist oft ein Treffer oder ein Loslassen.
export function jerkLines(M, S, like, blows = []) {
  const J = jerks(M, S),
    out = [],
    hints = [];
  for (const [k, L] of Object.entries(J)) {
    const most = like ? Math.max(3 * like.peak[k], LEAST[k] * M.scale) : FREE[k] * M.scale,
      hits = [];
    for (let i = 0; i < L.length; i++)
      if (L[i] > most && L[i] >= Math.max(...L.slice(Math.max(0, i - 4), i + 5)))
        if (!hits.length || S.times[i] - hits.at(-1).t > 0.2) hits.push({ t: S.times[i], v: L[i] });
    if (!hits.length) continue;
    const top = hits.reduce((a, b) => (b.v > a.v ? b : a)),
      once = /^hand/.test(k) && hits.length === 1,
      num = `acceleration changes by ${r1(top.v)}m/s² within .07s at ${r2(top.t)}, ${like ? `in ${like.name} at most ${r1(like.peak[k])}` : `usual is less than ${r1(most)}`}`,
      at = hits
        .filter(q => q !== top)
        .slice(0, 4)
        .map(q => r2(q.t))
        .join(', ');
    // Was zu einem Schlag gehört, ist kein Fehler, auch wenn die Vorlage ruhiger war
    if (once || !like || hits.every(q => blows.some(b => Math.abs(b.t - q.t) < 0.35)))
      hints.push({ k, t: top.t, v: top.v });
    else
      out.push({
        v: top.v / most,
        text: `JERK ${k}: ${num}${at ? `, also at ${at}` : ''}; spread it over more frames`,
      });
  }
  // Alle Hinweise in einer Zeile. Was zu einem Schlag gehört, soll scharf bleiben und wird nicht genannt
  const rest = hints.filter(q => !blows.some(b => Math.abs(b.t - q.t) < 0.35));
  return {
    out: out.sort((a, b) => b.v - a.v).map(q => q.text),
    hints: rest.length
      ? [
          `JERK a sudden change of speed: ${rest.map(q => `${q.k} at ${r2(q.t)}`).join(', ')}. Right for a hit, a tug, a landing or a release, else spread it over .2s`,
        ]
      : [],
  };
}

// Ohne Vorlage gibt es nur den Wert zum Vergleichen, denn ein Schlag ist von Natur aus unruhiger als ein Gruß
export function unrestLine(U, like) {
  const spots = [];
  for (const [k, L] of Object.entries(U.by))
    L.forEach((v, i) => {
      if (v > U.v && v >= Math.max(...L.slice(Math.max(0, i - 6), i + 7))) spots.push({ k, t: i / 60, v });
    });
  spots.sort((a, b) => b.v - a.v);
  // Zuckt ein Knie, zucken Fuß und Zehen mit: je Augenblick nur das stärkste Gelenk
  const some = [];
  for (const q of spots) if (some.length < 3 && !some.some(o => Math.abs(o.t - q.t) < 0.1)) some.push(q);
  const at = some.map(q => `${q.k} ${r2(q.t)}`).join(', '),
    text = `unrest ${Math.round(U.v)}${like ? `, in ${like.name} ${Math.round(like.calm)}` : ''}${at && U.v > 300 ? `, most at ${at}` : ''}`,
    limb = some.some(q => /^(knee|foot|toe|elbow)/.test(q.k));
  // Bei Paaren, deren Ausgang vorher unbekannt war, traf die Zahl fünf von sieben Entscheidungen. Das ist zu wenig für einen Fehler, es bleibt ein Hinweis
  return like && U.v > 1.5 * like.calm && U.v > 300
    ? `${text}: tiny jolts from frame to frame. If you corrected or blended there, smooth all rotations and the hips a little (Gauss, sigma .02-.035s), except at a hit${limb ? '; where a knee or elbow snaps, the limb is almost straight: bring hips or target 1-2cm closer' : ''}`
    : `${text} (tiny jolts, lower = calmer, compare your versions)`;
}

// Knochen dürfen sich drehen, aber nicht länger werden. Verschieben darf sich nur die Hüfte und was über ihr liegt.
export function stretchLines(M, name) {
  const { g, par, map, W } = M.external,
    clip = g.animations.find(a => (a.name ?? '') === name),
    joints = new Set((g.skins ?? []).flatMap(s => s.joints)),
    free = new Set(),
    out = [];
  for (let k = map.hips; k >= 0; k = par[k]) free.add(k);
  for (const { sampler, target } of clip.channels) {
    const i = target.node;
    if (target.path !== 'translation' || !joints.has(i) || free.has(i)) continue;
    const s = clip.samplers[sampler],
      T = readAcc(M.external, s.input).flat(),
      V = readAcc(M.external, s.output),
      rest = g.nodes[i].translation ?? [0, 0, 0],
      m = par[i] < 0 ? null : W[par[i]],
      size = m ? Math.hypot(m[0], m[1], m[2]) : 1;
    let d = 0,
      t = 0;
    V.forEach((v, k) => {
      const x = len(sub(v, rest)) * size;
      if (x > d) [d, t] = [x, T[k]];
    });
    if (d > 0.012 * M.scale) out.push({ d, t, n: g.nodes[i].name });
  }
  out.sort((a, b) => b.d - a.d);
  return out.length
    ? [
        `STRETCH ${out
          .slice(0, 3)
          .map(q => `${q.n} by ${r1(q.d * 100)}cm at ${r2(q.t)}`)
          .join(
            '; ',
          )}${out.length > 3 ? ` +${out.length - 3}` : ''}: this bone leaves its place, only the hips may move, all others just turn`,
      ]
    : [];
}

// Hängt Haut an einem Knochen über der Hüfte, muss er ihr folgen
export function leftBehind(M, name) {
  const { g, par, map } = M.external,
    joints = new Set((g.skins ?? []).flatMap(s => s.joints)),
    clip = g.animations.find(a => (a.name ?? '') === name),
    moves = i => clip.channels.some(c => c.target.node === i && c.target.path === 'translation');
  let top = map.hips;
  while (par[top] >= 0 && joints.has(par[top])) top = par[top];
  if (moves(map.hips) || top === undefined) return [];
  for (let k = par[map.hips]; k >= 0; k = par[k]) if (moves(k)) return [];
  const below = clip.channels.some(
    c => c.target.path === 'translation' && joints.has(c.target.node) && par[c.target.node] === map.hips,
  );
  return below
    ? [
        `LEFT BEHIND ${g.nodes[map.hips].name} never moves, but the bones below it do: move ${g.nodes[map.hips].name}, its skin stays in the air`,
      ]
    : [];
}

// Ist die Figur noch dieselbe wie in der Ausgangsdatei?
export function sameFigure(now, was) {
  const N = f => new Map(f.g.nodes.map((n, i) => [n.name, i])),
    a = N(now),
    b = N(was),
    up = (f, i) => f.g.nodes[f.par[i]]?.name,
    bad = [],
    gone = [...b.keys()].filter(k => !a.has(k)),
    more = [...a.keys()].filter(k => !b.has(k)),
    round = v => (v ?? []).map(x => +x.toFixed(4)).join(),
    moved = [...b].filter(([k, i]) => {
      const j = a.get(k);
      if (j === undefined) return false;
      const [p, q] = [was.g.nodes[i], now.g.nodes[j]];
      return (
        up(was, i) !== up(now, j) ||
        ['translation', 'rotation', 'scale'].some(
          c => round(p[c]) !== round(q[c]) && (p[c] || q[c])?.some(v => Math.abs(v) > 1e-4 && c !== 'scale'),
        )
      );
    }),
    points = f =>
      f.g.nodes.reduce(
        (s, n) =>
          n.mesh === undefined || n.skin === undefined
            ? s
            : s +
              f.g.meshes[n.mesh].primitives.reduce(
                (c, p) => c + f.g.accessors[p.attributes.POSITION].count,
                0,
              ),
        0,
      );
  if (gone.length) bad.push(`missing nodes ${gone.slice(0, 5).join(' ')}`);
  if (moved.length)
    bad.push(
      `rest pose or parent changed: ${moved
        .slice(0, 5)
        .map(q => q[0])
        .join(' ')}`,
    );
  if (points(now) !== points(was)) bad.push(`mesh has ${points(now)} points instead of ${points(was)}`);
  return { bad, more };
}
