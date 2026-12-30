// Der Weg eines Clips als kurze Tabelle: Damit wählt ein Agent den passenden Clip und plant seine Änderungen, ohne die Datei selbst zu lesen.
import { sub, len, dot } from './math.js';
import { measureContacts } from './contacts.js';

const cm = v => String(Math.round(v * 100) || 0),
  r2 = v => String(+v.toFixed(2)),
  BEND = { knee: ['leg', 'foot'], elbow: ['arm', 'hand'] };

function standing(M, S, side, h) {
  const J = ['foot', 'toe'].map(k => M.by[`${k}.${side}`]).filter(Boolean),
    d = Math.max(1, Math.round(1 / 30 / h)),
    P = J.map(n => S.frames.map(f => f.p[n.i])),
    low = P.map(L => Math.min(...L.map(p => p[1])));
  return S.frames.map((_, i) =>
    P.some((L, j) => {
      const a = Math.max(0, i - d),
        b = Math.min(L.length - 1, i + d);
      return L[i][1] - low[j] < 0.03 * M.scale && len(sub(L[b], L[a])) / ((b - a) * h) < 0.5;
    }),
  );
}

// names: Gelenke, Teile oder `knee.l.bend`, `elbow.r.bend` (0 = gestreckt). step: Abstand der Zeilen in Sekunden
export function pathTable(M, S, { names = [], step } = {}) {
  const free = [
      ...M.nodes.filter(n => n.joint === 'free' && !n.fig && !n.hung).map(n => n.name),
      // Von einer Waffe zählt die Spitze, den Griff zeigt schon die Hand
      ...(M.carried ?? []).map(k => `${k}.tip`),
    ],
    want = names.length
      ? names
      : ['hips', 'foot.l', 'foot.r', 'hand.l', 'hand.r', 'head', ...free].filter(k => M.by[k]),
    cols = want.map(k => {
      const m = /^(knee|elbow)\.([lr])\.bend$/.exec(k),
        chain = m && [BEND[m[1]][0], m[1], BEND[m[1]][1]].map(j => M.by[`${j}.${m[2]}`]);
      if (m && chain.every(Boolean)) return { k, chain };
      if (!M.by[k])
        throw new Error(
          `no "${k}" here, there are: ${M.nodes.map(n => n.name).join(' ')}; angles: knee.l.bend elbow.l.bend`,
        );
      return { k, i: M.by[k].i };
    }),
    N = S.frames.length,
    h = S.times[1] - S.times[0],
    every = step ?? [0.05, 0.1, 0.2, 0.25, 0.5, 1].find(v => S.dur / v <= 16) ?? S.dur / 16,
    at = [];
  for (let t = 0; t < S.dur - 0.3 * every; t += every) at.push(Math.min(N - 1, Math.round(t / h)));
  at.push(N - 1);
  let { feet, grounded } = M.by.hips && M.ground ? measureContacts(M, S) : { feet: [], grounded: {} };
  // Sammlungen haben oft ein Skelett ohne Netz, dessen Sohle nicht genau am Boden liegt: Dort steht ein Fuß, der ganz unten und ruhig ist
  if (feet.length && !feet.some(e => grounded[e.join('.')].some(Boolean)))
    grounded = Object.fromEntries(feet.map(e => [e.join('.'), standing(M, S, e[1], h)]));
  const down = (k, i) => grounded[k]?.[i],
    speed = i => {
      const a = Math.max(0, i - 2),
        b = Math.min(N - 1, i + 2),
        n = M.by.hips.i;
      return len(sub(S.frames[b].p[n], S.frames[a].p[n])) / (S.times[b] - S.times[a]);
    },
    cell = ({ k, i, chain }, f) => {
      if (!chain) return S.frames[f].p[i].map(cm).join() + (down(k, f) ? '*' : '');
      const [a, b, c] = chain.map(n => S.frames[f].p[n.i]),
        u = sub(b, a),
        v = sub(c, b);
      return cm((Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (len(u) * len(v))))) * 1.8) / Math.PI);
    },
    rows = [
      ['t', ...cols.map(c => c.k), ...(M.by.hips ? ['hips m/s'] : [])],
      ...at.map(i => [
        r2(S.times[i]),
        ...cols.map(c => cell(c, i)),
        ...(M.by.hips ? [String(+speed(i).toFixed(1))] : []),
      ]),
    ],
    wide = rows[0].map((_, j) => Math.max(...rows.map(r => r[j].length))),
    // Zeiten, in denen die Füße stehen: genauer als die Zeilen
    stands = feet.map(e => {
      const k = e.join('.'),
        L = [];
      grounded[k].forEach((v, i) => {
        if (v && !grounded[k][i - 1]) L.push([i, i]);
        if (v) L.at(-1)[1] = i;
      });
      return `${k} ${L.map(([a, b]) => `${r2(S.times[a])}-${r2(S.times[b])}`).join(', ') || 'never'}`;
    });
  return [
    `${S.name} ${r2(S.dur)}s`,
    ...rows.map(r =>
      r
        .map((v, j) => v.padEnd(wide[j]))
        .join('  ')
        .trimEnd(),
    ),
    ...(stands.length ? [`on the floor: ${stands.join('; ')}`] : []),
  ].join('\n');
}
