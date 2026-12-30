// Posen aus Bildern: Wer Einzelbilder einer echten Bewegung vor sich hat, schreibt abgelesene Punkte (Pixel) auf, hier werden daraus gewöhnliche .rig-Zeilen.
// Übernommen werden Winkel und Zeiten, keine Maße: Der Körper behält seine eigenen Längen, und Füße im Stand kommen genau auf den Boden.
// Dieser Teil ist ein Zusatz. Wer nur mit Text arbeitet, berührt ihn nie.
import { load, solveAll } from './index.js';
import { add, qrot } from './math.js';
import { RigError } from './parse.js';

const DEG = 180 / Math.PI,
  PARTS = /^(hips|chest|neck|head|(arm|leg)\.[lr])$/,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mean = a => a.reduce((s, v) => s + v, 0) / a.length,
  median = a => [...a].sort((x, y) => x - y)[a.length >> 1],
  turn = d => ((((d + 180) % 360) + 360) % 360) - 180,
  dir = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1])) * DEG; // 0 = nach unten, + = nach vorn. Punkte als [vorn, hoch]

export const isTrace = src => /^\s*trace\s+(left|right)\b/m.test(src);

// Liest die Datei: Zeilen der Bildtabelle heraus, alles andere bleibt, wie es ist
export function parseTrace(src) {
  const lines = src.split(/\r?\n/),
    keep = [],
    rows = [],
    sets = [];
  let clip = null,
    side = 0,
    pictures = 0,
    ground = null,
    camera = null,
    at = -1;
  const fail = (i, m) => {
    throw new RigError(`line ${i + 1}: ${m}`);
  };
  lines.forEach((raw, i) => {
    const l = raw.replace(/(^|\s)#(?![0-9a-fA-F]{6}\b).*$/, '').trim(),
      w = l.split(/\s+/);
    if (w[0] === 'clip') {
      if (clip) fail(i, 'a trace file holds one clip');
      if (!(+w[2] > 0)) fail(i, 'trace needs a fixed length: clip NAME SECONDS [loop]');
      clip = { name: w[1], dur: +w[2], loop: w.includes('loop') };
    }
    if (w[0] === 'trace') {
      if (!clip) fail(i, '`trace` belongs under its clip line');
      if (!/^(left|right)$/.test(w[1] ?? ''))
        fail(i, 'trace left|right = the way the body faces in the pictures');
      side = w[1] === 'right' ? 1 : -1;
      at = keep.length;
    } else if (side && w[0] === 'pictures') {
      pictures = +w[1];
      if (!(pictures >= 3)) fail(i, 'pictures N, at least 3');
    } else if (side && w[0] === 'ground' && w.length === 2 && Number.isFinite(+w[1])) ground = +w[1];
    else if (side && w[0] === 'camera') {
      if (!/^(fixed|follows)$/.test(w[1] ?? '')) fail(i, 'camera fixed|follows');
      camera = w[1];
    } else if (side && w[0] === 'set') sets.push(parseSet(w, i, fail));
    else if (side && /^[\d.]+$/.test(w[0]) && w.length > 1) {
      const r = { n: +w[0], ln: i + 1, p: {}, down: [], ground };
      for (const x of w.slice(1)) {
        const [k, v] = x.split('=');
        if (!v) fail(i, `"${x}": write NAME=x,y`);
        if (k === 'ground') {
          if (!Number.isFinite(+v)) fail(i, `"${x}": a pixel height is needed`);
          r.ground = +v;
        } else if (k === 'down') {
          r.down = v.split(',');
          for (const d of r.down)
            if (!/^(arm|leg)\.[lr]$/.test(d)) fail(i, `down=${d}: only arm.l arm.r leg.l leg.r`);
        } else if (PARTS.test(k)) {
          if (v === 'hidden') {
            if (!/^(arm|leg)/.test(k)) fail(i, `${k} cannot be hidden, only arm.l arm.r leg.l leg.r`);
            r.p[k] = null;
            continue;
          }
          const pts = [];
          for (let a = v.split(','); a.length;) {
            if (a[0] === '?') {
              pts.push(null);
              a = a.slice(1);
              continue;
            }
            if (a.length < 2 || a[0] === '' || a[1] === '' || Number.isNaN(+a[0]) || Number.isNaN(+a[1]))
              fail(i, `"${x}": x,y in pixels, or ? for a hidden joint`);
            pts.push([+a[0], +a[1]]);
            a = a.slice(2);
          }
          r.p[k] = pts;
        } else fail(i, `unknown "${k}", allowed: hips chest neck head arm.l arm.r leg.l leg.r down ground`);
      }
      if (!r.p.hips?.[0] || !r.p.chest?.[0])
        fail(i, 'every picture needs hips=x,y and chest=x,y (the shoulder joint)');
      if (r.ground === null) fail(i, 'say where the floor is: a line `ground Y` or ground=Y in the row');
      rows.push(r);
    } else keep.push(raw);
  });
  if (!clip || !side) throw new RigError('no `trace left|right` under a clip');
  if (rows.length < 3) throw new RigError('trace needs at least 3 pictures');
  if (pictures && pictures < rows.at(-1).n)
    throw new RigError(`pictures ${pictures}, but there is a row ${rows.at(-1).n}`);
  for (const r of rows) {
    r.t = pictures ? ((r.n - 1) / (clip.loop ? pictures : pictures - 1)) * clip.dur : r.n;
    if (r.t > clip.dur + 1e-6 || (clip.loop && r.t > clip.dur - 1e-6))
      throw new RigError(
        `line ${r.ln}: ${clip.loop && r.t < clip.dur + 1e-6 ? 'the last picture of a loop is the first one again, leave it out' : `time ${r.t} is after the end of the clip`}`,
      );
    const X = ([x, y]) => [side * x, r.ground - y];
    for (const k in r.p) r.p[k] = r.p[k] && r.p[k].map(q => q && X(q));
  }
  for (let i = 1; i < rows.length; i++)
    if (!(rows[i].t > rows[i - 1].t)) throw new RigError(`line ${rows[i].ln}: times must rise`);
  if (rows[0].t < 0) throw new RigError(`line ${rows[0].ln}: pictures count from 1`);
  return { clip, rows, sets, keep, at, camera: camera ?? (clip.loop ? 'follows' : 'fixed') };
}

// `set arm.l 1-1.5 hang`: ein Arm oder Bein kommt in dieser Zeit aus dem Text statt aus den Bildern
// Die Wörter sind lockere Haltungen mit gebeugtem Ellbogen: ein gestreckter Arm nach vorn oben sieht nach einem Gruß aus.
// Wer ihn wirklich gestreckt will, schreibt up= und bend=
const WORDS = {
  hang: { up: 0, bend: 14 },
  forward: { up: 45, bend: 45 },
  raise: { up: 95, bend: 90 },
  back: { up: -40, bend: 30 },
  guard: { up: 35, bend: 105 },
  chest: { up: 42, bend: 105, in: 40 }, // Faust halb vor der Brust
};
function parseSet(w, i, fail) {
  const use =
      'set arm.l|arm.r|leg.l|leg.r FROM-TO hang|forward|raise|back|guard|chest|like arm.r, and/or up=DEG bend=DEG out=DEG in=DEG',
    m = /^(\d*\.?\d+)-(\d*\.?\d+)$/.exec(w[2] ?? '');
  if (!/^(arm|leg)\.[lr]$/.test(w[1] ?? '') || !m || !(+m[2] > +m[1]) || w.length < 4) fail(i, use);
  const o = { l: w[1], a: +m[1], b: +m[2], ln: i + 1 };
  for (let k = 3; k < w.length; k++) {
    const n = /^(up|bend|out|in)=(-?\d*\.?\d+)$/.exec(w[k]);
    if (n) o[n[1]] = +n[2];
    else if (w[k] === 'like') {
      o.like = w[++k];
      if (!/^(arm|leg)\.[lr]$/.test(o.like ?? '') || o.like === o.l || o.like[0] !== o.l[0])
        fail(i, `like: name the other ${o.l.slice(0, 3)}`);
    } else if (WORDS[w[k]] && o.l[0] === 'a') Object.assign(o, { ...WORDS[w[k]], loose: true, ...o });
    else fail(i, `"${w[k]}": ${use}`);
  }
  return o;
}

// Glatte Kurve durch die Bilder: Steigung halb gleichmäßig, halb ohne Überschwingen
function through(T, V, t, dur, loop) {
  if (T.length === 1) return t.map(() => V[0]);
  if (loop) {
    const n = T.length;
    T = [...T.map(x => x - dur), ...T, ...T.map(x => x + dur)];
    V = [...V, ...V, ...V];
    if (n < 2) return t.map(() => V[0]);
  }
  const n = T.length,
    s = T.slice(1).map((x, i) => (V[i + 1] - V[i]) / (x - T[i])),
    m = T.map((_, i) => {
      if (!i || i === n - 1) return i ? s[n - 2] : s[0];
      const h0 = T[i] - T[i - 1],
        h1 = T[i + 1] - T[i],
        free = (s[i - 1] * h1 + s[i] * h0) / (h0 + h1),
        tame = s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i]);
      return (free + tame) / 2;
    });
  return t.map(x => {
    if (x <= T[0]) return V[0];
    if (x >= T[n - 1]) return V[n - 1];
    let i = 0;
    while (T[i + 1] < x) i++;
    const h = T[i + 1] - T[i],
      u = (x - T[i]) / h;
    return (
      V[i] * (1 + 2 * u) * (1 - u) ** 2 +
      m[i] * h * u * (1 - u) ** 2 +
      V[i + 1] * u * u * (3 - 2 * u) -
      m[i + 1] * h * u * u * (1 - u)
    );
  });
}

function smooth(v, passes, loop, stay) {
  const n = v.length - 1;
  for (let k = 0; k < passes; k++) {
    const o = [...v];
    for (let i = 0; i <= n; i++) {
      if (!loop && (!i || i === n)) continue;
      const a = o[i ? i - 1 : n - 1],
        b = o[i < n ? i + 1 : 1],
        w = stay ? 1 - stay[i] : 1;
      v[i] = o[i] + ((a + 2 * o[i] + b) / 4 - o[i]) * w;
    }
  }
  return v;
}

// Zwei Glieder zum sichtbaren Gelenk: füllt das verdeckte erste Gelenk. front = Knie zeigt nach vorn, sonst Ellbogen nach hinten
function hidden(a, c, la, lb, front) {
  const d = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-6,
    r = clamp(d, Math.abs(la - lb) + 1e-3, (la + lb) * 0.99),
    k = Math.acos(clamp((la * la + r * r - lb * lb) / (2 * la * r), -1, 1)) * (front ? 1 : -1),
    g = Math.atan2(c[0] - a[0], -(c[1] - a[1])) + k;
  return [a[0] + Math.sin(g) * la, a[1] - Math.cos(g) * la];
}

/** Macht aus einer Datei mit Bildpunkten eine gewöhnliche .rig. Zurück: { src, notes, clip } */
export function traceRig(src, readFile) {
  const P = parseTrace(src),
    { clip, rows, camera } = P,
    { dur, loop } = clip,
    T = rows.map(r => r.t),
    head = P.keep.slice(0, P.at),
    tail = P.keep.slice(P.at),
    solve = key => {
      const M = load([...head, ...key, ...tail].join('\n') + '\n', readFile);
      M.clips = M.clips.filter(c => c.name === clip.name);
      return { M, S: solveAll(M)[0] };
    },
    // Ruhehaltung: Längen und Winkel dieses Körpers, dazu das Zeitraster, in dem er gerechnet wird
    { M, S: S0 } = solve([`hips.y 0:0 ${dur}:0`]),
    N = S0.frames.length - 1,
    t = Array.from({ length: N + 1 }, (_, i) => (i / N) * dur),
    num = (n, v) => `${n} ${t.map((x, i) => `${+x.toFixed(4)}:${+v[i].toFixed(4)}`).join(' ')}`,
    curve = f => {
      const I = rows.map((r, i) => [T[i], f(r, i)]).filter(([, v]) => v !== null && v !== undefined);
      return I.length
        ? through(
            I.map(x => x[0]),
            I.map(x => x[1]),
            t,
            dur,
            loop,
          )
        : null;
    },
    notes = [];
  if (!M.figure || !M.by['leg.l'] || !M.by['arm.l'])
    throw new RigError(
      'trace works on a person (figure ...) or a four-legged body (beast ...), also from your own file',
    );
  const beast = !!M.beast,
    pos = (S, i, n) => {
      const p = S.frames[i].p[M.by[n].i];
      return [p[2], p[1], p[0]];
    },
    // Bei Tieren zählt die Haltung aus dem Skelett, darin stehen alle vier Füße flach. Menschen haben dort die Arme zur Seite
    rest = n => (beast ? [2, 1, 0].map(k => M.by[n].rest[k]) : pos(S0, 0, n)),
    NODES = {
      arm: beast ? ['arm', 'elbow', 'hand', 'paw'] : ['arm', 'elbow', 'hand'],
      leg: ['leg', 'knee', 'foot', 'toe'],
    };
  const limbs = ['arm.l', 'arm.r', 'leg.l', 'leg.r']
    .filter(l => rows.some(r => l in r.p) || P.sets.some(s => s.l === l))
    .map(l => {
      const [kind, s] = l.split('.'),
        names = NODES[kind].map(n => `${n}.${s}`),
        len = names.slice(1).map((n, k) => Math.hypot(...[0, 1].map(c => rest(n)[c] - rest(names[k])[c])));
      for (const r of rows)
        if (r.p[l] && (r.p[l].length < names.length - 1 || r.p[l].length > names.length - (beast ? 0 : 1)))
          throw new RigError(
            `line ${r.ln}: ${l} needs ${names.length - 1} points from ${names[1].slice(0, -2)} down (${names
              .slice(1)
              .map(n => n.slice(0, -2))
              .join(
                ', ',
              )})${beast ? ', plus the tip of the hoof or paw if you see it' : ''}, ? for a hidden one`,
          );
      return { l, kind, s, names, len };
    });
  for (const r of rows)
    for (const d of r.down)
      if (!limbs.some(L => L.l === d))
        throw new RigError(`line ${r.ln}: down=${d}, but no picture shows ${d}`);
  // Maßstab Meter je Pixel aus den sichtbaren Gliedern
  const scales = [];
  for (const L of limbs)
    for (const r of rows) {
      const p = r.p[L.l];
      if (!p) continue;
      for (let k = 1; k < L.len.length; k++)
        if (p[k - 1] && p[k]) {
          const d = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
          if (d > 2) scales.push(L.len[k] / d);
        }
    }
  if (!scales.length)
    throw new RigError(
      'no two neighbouring joints of a limb are visible, so the size of the body in the pictures is unknown',
    );
  const scale = median(scales);
  // Winkel je Glied und Bild
  for (const L of limbs) {
    const A = rows.map(r => {
      const p = r.p[L.l];
      if (!p) return L.len.map(() => null);
      const root = r.p[L.kind === 'arm' ? 'chest' : 'hips'][0],
        q = [root, ...p];
      if (!q[1] && q[2]) q[1] = hidden(root, q[2], L.len[0] / scale, L.len[1] / scale, L.kind === 'leg');
      return L.len.map((_, k) => (q[k] && q[k + 1] ? dir(q[k], q[k + 1]) : null));
    });
    L.want = L.len.map((_, k) => {
      let was = null;
      const V = A.map(a => {
        if (a[k] === null) return null;
        const v = was === null ? turn(a[k]) : was + turn(a[k] - was);
        return (was = v);
      });
      return curve((_, i) => V[i]);
    });
    const none = L.want.findIndex(w => !w);
    L.seen = A.map(a => a.every(v => v !== null));
    if (none >= 0) {
      const all = rows.every(r => !r.p[L.l]);
      if (beast || !all) throw new RigError(`${L.l}: ${L.names[none + 1]} is hidden in every picture`);
      L.want = null;
    }
    // Hufspitze gegen den Fessel
    if (beast) {
      const own = dir(...L.names.slice(-2).map(rest)),
        flat = M.beast.hoof ? 45 : 75;
      L.tip = curve(r => {
        const p = r.p[L.l],
          k = L.len.length;
        if (!p?.[k] || !p[k - 1] || !p[k - 2]) return null;
        return clamp(turn(dir(p[k - 1], p[k]) - flat - (dir(p[k - 2], p[k - 1]) - own)), -50, 4);
      });
    }
    // Standzeiten aus down=
    const down = rows.map(r => r.down.includes(L.l));
    L.stand = [];
    rows.forEach((_, i) => {
      if (!down[i] || (down[i - 1] ?? (loop && down.at(-1) && !down.every(Boolean)))) return;
      let j = i,
        e = T[i];
      while (true) {
        const n = j + 1 < rows.length ? j + 1 : loop ? 0 : -1;
        if (n < 0 || !down[n] || n === i) break;
        e += (T[n] - T[j] + dur) % dur;
        j = n;
      }
      const gap = (a, b) => (((b - a) % dur) + dur) % dur || dur,
        before = i || loop ? gap(T[i ? i - 1 : rows.length - 1], T[i]) * 0.3 : T[0] + 1,
        after = j < rows.length - 1 || loop ? gap(T[j], T[(j + 1) % rows.length]) * 0.3 : dur + 1;
      L.stand.push({ a: T[i] - before, d: e - T[i] + before + after });
    });
  }
  // Verdecktes nach Regeln: Im Schrittzyklus macht der Arm (das Bein) dasselbe wie der andere, einen halben Zyklus später.
  // Sonst schwingt ein Arm aus und hängt, ein Bein geht mit dem sichtbaren mit. Kurze Lücken überbrückt die Kurve
  if (!beast) {
    const own = Object.fromEntries(limbs.map(L => [L.l, L.want && L.want.map(w => [...w])])),
      SHORT = 0.25;
    for (const L of limbs) {
      const other = own[`${L.kind}.${L.s === 'l' ? 'r' : 'l'}`],
        I = rows.map((_, i) => i).filter(i => L.want && L.seen[i]),
        gaps = [];
      if (!I.length) gaps.push({ a: -1, b: dur + 1 });
      else {
        I.forEach((i, k) => {
          const j = I[k + 1];
          if (j !== undefined) j > i + 1 && gaps.push({ a: T[i], b: T[j] });
          else if (loop) {
            if (I[0] + rows.length > i + 1) gaps.push({ a: T[i], b: T[I[0]] + dur });
          } else if (i < rows.length - 1) gaps.push({ a: T[i], b: dur + 1 });
        });
        if (!loop && I[0] > 0) gaps.push({ a: -1, b: T[I[0]] });
      }
      const base = L.want ?? L.len.map((_, k) => t.map(() => (k === 2 ? (L.kind === 'leg' ? 65 : 0) : 0)));
      L.want = base;
      const how = new Set();
      for (const g of gaps) {
        if (g.a >= 0 && g.b <= dur * 2 && g.b - g.a <= SHORT) continue;
        const inside = i => [t[i], t[i] + dur].find(x => x > g.a && x < g.b && (loop || x === t[i])),
          edge = x => clamp(Math.min((x - g.a) / 0.1, (g.b - x) / 0.1), 0, 1),
          put = (i, x, v) => {
            const e = edge(x),
              w = e * e * (3 - 2 * e);
            v.forEach((q, k) => (base[k][i] += (q - base[k][i]) * w));
          };
        if (other && (loop || L.kind === 'leg')) {
          how.add(loop ? 'like the other side half a cycle later' : 'like the other leg');
          for (let i = 0; i <= N; i++) {
            const x = inside(i);
            if (x !== undefined)
              put(
                i,
                x,
                other.map(w => w[loop ? Math.round(i + N / 2) % N : i]),
              );
          }
        } else if (L.kind === 'arm') {
          // Gedämpftes Ausschwingen aus der letzten gesehenen Haltung
          how.add('swings out and hangs');
          const aim = [WORDS.hang.up, WORDS.hang.up + WORDS.hang.bend],
            i0 = g.a < 0 ? 0 : t.findLastIndex(x => x <= g.a + 1e-9),
            dt = dur / N,
            q = aim.map((h, k) => (g.a < 0 ? h : base[k][i0])),
            v = aim.map((_, k) =>
              g.a < 0 || !i0 ? 0 : clamp((base[k][i0] - base[k][i0 - 1]) / dt, -500, 500),
            );
          for (let i = i0; i <= N && t[i] < g.b; i++) {
            if (i > i0 || g.a < 0) {
              const e = clamp((g.b - t[i]) / 0.15, 0, 1),
                w = g.b > dur ? 1 : e * e * (3 - 2 * e);
              q.forEach((x, k) => (base[k][i] = x * w + base[k][i] * (1 - w)));
            }
            for (let n = 0; n < 8; n++)
              q.forEach((x, k) => {
                v[k] += ((70 * (aim[k] - x) - 9 * v[k]) * dt) / 8;
                q[k] = x + (v[k] * dt) / 8;
              });
            q[1] = Math.max(q[1], q[0]); // der Ellbogen knickt nicht nach hinten
          }
        }
      }
      if (how.size)
        notes.push(
          `${L.l} hidden in ${rows.length - I.length} of ${rows.length} pictures: ${[...how].join(', ')}. Another idea: \`set ${L.l} FROM-TO ...\``,
        );
    }
  }
  // Text geht vor Bild: `set`
  for (const s of P.sets) {
    const L = limbs.find(x => x.l === s.l),
      o = s.like && limbs.find(x => x.l === s.like);
    if (s.a > dur) throw new RigError(`line ${s.ln}: the clip ends at ${dur}`);
    if (beast)
      throw new RigError(
        `line ${s.ln}: \`set\` is for a person; on an animal add \`+arm.l.flex T:DEG\` lines`,
      );
    if (s.like && !o) throw new RigError(`line ${s.ln}: no picture shows ${s.like}`);
    L.out ??= t.map(() => 0);
    L.in ??= t.map(() => 0);
    const was = L.want.map(w => [...w]),
      F = clamp((Math.min(s.b, dur) - s.a) * 0.45, 0.12, 0.25),
      // Der Unterarm folgt dem Oberarm etwas später
      ease = (x, lag) => {
        const e = clamp(
          Math.min(s.a <= 0 ? 1 : (x - lag - s.a) / F + 0.5, s.b >= dur ? 1 : (s.b + lag - x) / F + 0.5),
          0,
          1,
        );
        return e * e * (3 - 2 * e);
      },
      sg = L.kind === 'arm' ? 1 : -1,
      fold = was[1].map((v, i) => (v - was[0][i]) * sg),
      span = t.map((_, i) => i).filter(i => t[i] >= s.a && t[i] <= s.b),
      mid = v => span.reduce((a, i) => a + v[i], 0) / (span.length || 1),
      // Ein Wort gibt die Haltung vor, ein Teil des gefilmten Schwungs bleibt darin
      live = s.loose ? 0.3 : 0,
      upMid = mid(was[0]),
      foldMid = mid(fold);
    for (let i = 0; i <= N; i++) {
      const w = ease(t[i], 0),
        wb = ease(t[i], L.kind === 'arm' ? 0.03 : 0),
        up = s.up !== undefined ? s.up + live * (was[0][i] - upMid) : o ? o.want[0][i] : was[0][i],
        bend =
          s.bend !== undefined
            ? Math.max(0, s.bend + live * (fold[i] - foldMid))
            : o
              ? (o.want[1][i] - o.want[0][i]) * sg
              : fold[i],
        a = was[0][i] + (up - was[0][i]) * w,
        b = fold[i] + (bend - fold[i]) * wb;
      if (L.len.length > 2) {
        const f = was[2][i] - was[1][i];
        L.want[2][i] = a + sg * b + f + ((o ? o.want[2][i] - o.want[1][i] : f) - f) * w;
      }
      L.want[0][i] = a;
      L.want[1][i] = a + sg * b;
      if (s.out !== undefined) L.out[i] += (s.out - L.out[i]) * w;
      if (s.in !== undefined) L.in[i] += (s.in - L.in[i]) * w;
    }
  }
  // Rumpf und Kopf
  const trunk = curve(r => {
      const a = r.p.hips[0],
        b = (beast ? r.p.chest : (r.p.neck ?? r.p.chest))[0];
      return beast ? Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG : Math.atan2(b[0] - a[0], b[1] - a[1]) * DEG;
    }),
    mid = beast ? mean(trunk) : 0,
    lean = trunk.map(v => (beast ? mid - v : v)), // + = Nase oder Brust nach unten
    neckWant = rows.some(r => r.p.neck?.[0] && r.p.head?.[0])
      ? curve(r => (r.p.neck?.[0] && r.p.head?.[0] ? dir(r.p.neck[0], r.p.head[0]) : null))
      : null,
    face = curve(r => (r.p.head?.[0] && r.p.head[1] ? dir(r.p.head[0], r.p.head[1]) : null)),
    faceMid = face && mean(face),
    height = curve(r => r.p.hips[0][1] * scale),
    way = curve(r => (r.p.hips[0][0] - rows[0].p.hips[0][0]) * scale),
    yy = t.map(() => 0),
    neck = t.map(() => 0);
  for (const L of limbs) {
    L.goal = L.want.map(w => [...w]);
    L.key = L.len.map(() => t.map(() => 0));
    L.abd = t.map(() => 0);
    L.end = L.tip ?? null;
    // Wie weit die Hufspitze oder die Zehen vor dem letzten Gelenk liegen
    const last = M.by[L.names.at(-1)];
    L.up = t.map(() => 0);
    L.toe = Math.max(0, ...(last.samples ?? []).map(q => q.p[2] + q.r));
    const base = { arm: [1, 1, 1], leg: [1, -1, 1] }[L.kind];
    L.sign = L.len.map((_, k) => base[k]);
    L.lim = L.len.map((_, k) => M.by[L.names[k]].lim?.[0] ?? [-180, 180]);
  }
  let speed = 0;
  const lines = () => {
    const o = [num('hips.y', yy)];
    if (speed > 0) o.push(`runs ${+speed.toFixed(3)}`);
    if (camera === 'fixed') o.push(num('hips.z', way));
    // Hände sind auf Bildern selten lesbar: locker statt flach gestreckt, solange der Text nichts anderes sagt
    if (
      !beast &&
      !/^\s*figure\b.*\bfrom\b/m.test(src) &&
      !P.keep.some(l => /^\s*fingers\b|\bfingers 0\b/.test(l))
    )
      o.push('fingers.lr 0:relaxed');
    if (beast) o.push(num('hips.flex', lean));
    else {
      o.push(
        num(
          'hips.flex',
          lean.map(v => v * 0.35),
        ),
      );
      for (const n of ['spine', 'spine1', 'spine2'])
        if (M.by[n])
          o.push(
            num(
              `${n}.flex`,
              lean.map(v => (v * 0.65) / 3),
            ),
          );
    }
    if (neckWant) {
      const two = !!M.by.neck1;
      o.push(
        num(
          'neck.flex',
          neck.map(v => v * (two ? 0.6 : 1)),
        ),
      );
      if (two)
        o.push(
          num(
            'neck1.flex',
            neck.map(v => v * 0.4),
          ),
        );
      // Der Kopf hält seine Neigung im Raum, das Gesicht schwankt nur so viel wie auf den Bildern
      o.push(
        num(
          'head.flex',
          neck.map((v, i) => clamp(-(v + lean[i]) * 0.7 - (face ? face[i] - faceMid : 0), -30, 30)),
        ),
      );
    }
    for (const L of limbs) {
      L.key.forEach((v, k) => o.push(num(`${L.names[k]}.flex`, v)));
      if (L.end) o.push(num(`${L.names.at(-1)}.flex`, L.end));
      const abd = L.kind === 'arm' ? (beast ? L.abd : t.map(() => 9)) : t.map(() => 0);
      if (L.in?.some(Boolean)) o.push(num(`${L.kind}.${L.s}.twist`, L.in));
      if (L.out?.some(Boolean)) o.push(num(`${L.kind}.${L.s}.abd`, L.out.map((v, i) => v + abd[i])));
      else if (beast && L.kind === 'arm') o.push(num(`arm.${L.s}.abd`, abd));
      else if (abd[0]) o.push(`${L.kind}.${L.s}.abd 0:${abd[0]} ${dur}:${abd[0]}`);
    }
    return o;
  };
  // Stand: Der Fuß bleibt auf Bodenhöhe und gleitet mit dem Tempo des Bodens, die oberen Glieder geben dafür nach
  let raw = null;
  const stand = S => {
    const D = [];
    for (const L of limbs)
      for (const s of L.stand) {
        const u = t.map(x => (loop ? (((x - s.a) % dur) + dur) % dur : x - s.a)),
          I = t.map((_, i) => i).filter(i => u[i] >= 0 && u[i] <= s.d && (!loop || i < N));
        if (!I.length) continue;
        const z = I.map(i => raw[L.l][i]),
          um = mean(I.map(i => u[i])),
          zm = mean(z),
          q = I.reduce((a, i) => a + (u[i] - um) ** 2, 0);
        D.push({ L, s, u, um, zm, k: q ? I.reduce((a, i, n) => a + (u[i] - um) * (z[n] - zm), 0) / q : 0 });
      }
    const reach = L => rest(L.names[0])[1] - rest(L.names.at(-1))[1],
      cap = Math.min(...D.map(({ L, s }) => reach(L) / s.d)),
      V =
        camera === 'fixed' || !D.length
          ? 0
          : clamp(D.reduce((a, d) => a + d.k * d.s.d, 0) / D.reduce((a, d) => a + d.s.d, 0), -cap, 0);
    speed = -V;
    const need = t.map(() => []),
      top = t.map(() => 9);
    for (const L of limbs) {
      const y0 = rest(L.names.at(-1))[1],
        own = D.filter(d => d.L === L),
        last = M.by[L.names.at(-1)],
        W = t.map(() => 0),
        pin = t.map(() => 0),
        n = L.len,
        root = t.map((_, i) => pos(S, i, L.names[0])),
        full = n.reduce((a, b) => a + b, 0);
      // Taucht die Spitze beim Abrollen noch in den Boden, kommt der Huf um so viel höher
      if (beast && L.on)
        L.up = L.up.map((v, i) => {
          const f = S.frames[i],
            low = Math.min(0, ...(last.samples ?? []).map(q => add(f.p[last.i], qrot(f.W[last.i], q.p))[1] - q.r));
          return L.pin[i] ? 0 : v - low;
        });
      for (let i = 0; i <= N; i++) {
        const c = root[i],
          // Beim Abheben rollt der Huf über seine Spitze: Sie bleibt am Boden, das Gelenk darüber steigt und geht nach vorn
          roll = beast && L.end ? clamp(L.want0.at(-1) - L.goal.at(-1)[i] - L.end[i], 0, 80) / DEG : 0,
          rise = L.toe * Math.sin(roll) - y0 * (1 - Math.cos(roll)) + L.up[i],
          ahead = L.toe * (1 - Math.cos(roll)) + y0 * Math.sin(roll),
          stands = y0 + rise,
          p0 = L.want.map(w => w[i] / DEG),
          foot = p => [
            c[0] + p.reduce((a, v, k) => a + n[k] * Math.sin(v), 0),
            c[1] - p.reduce((a, v, k) => a + n[k] * Math.cos(v), 0),
          ],
          at = foot(p0);
        let w = 0,
          to = at;
        for (const d of own) {
          const g = Math.min(0.13 * dur, 0.1),
            v = loop && d.u[i] > d.s.d + (dur - d.s.d) / 2 ? d.u[i] - dur : d.u[i],
            e = clamp(Math.min((v + g) / g, (d.s.d + g - v) / g), 0, 1);
          if (e <= 0) continue;
          w = e * e * (3 - 2 * e);
          const m0 =
              camera === 'fixed'
                ? d.zm
                : clamp(
                    d.zm,
                    mean(root.map(r => r[0])) - 0.27 * full,
                    mean(root.map(r => r[0])) + 0.13 * full,
                  ),
            z = m0 + V * (v - d.um) + ahead;
          if (v >= 0 && v <= 0.8 * d.s.d) pin[i] = 1;
          to = [at[0] + (z - at[0]) * w, at[1] + (stands - at[1]) * w];
          if (w > 0.99) {
            need[i].push(stands - at[1]);
            top[i] = Math.min(
              top[i],
              stands + Math.sqrt(Math.max((0.985 * full) ** 2 - (z - c[0]) ** 2, 0.01 * full)) - c[1],
            );
          }
        }
        W[i] = w;
        // Im Schwung bleibt der Fuß über dem Boden
        const low = stands + (L.kind === 'arm' && !beast ? -9 : (beast ? 0.12 : 0.05) * full * (1 - w)),
          soft = 0.04 * full;
        if (w < 1 && to[1] < low + soft)
          to = [to[0], to[1] + (low + soft * Math.exp((to[1] - low) / soft - 1) - to[1]) * (1 - w)];
        const p = [...p0];
        if (w > 0 || Math.abs(to[1] - at[1]) > 1e-9) {
          const r = [to[0] - c[0], to[1] - c[1]],
            f = Math.min(1, (0.985 * full) / Math.hypot(...r)),
            goal = [c[0] + r[0] * f, c[1] + r[1] * f],
            give = [1, 1, 0.35];
          for (let q = 0; q < 25; q++) {
            const h = foot(p),
              e = [goal[0] - h[0], goal[1] - h[1]],
              A = n.map((v, k) => [v * Math.cos(p[k]) * give[k], v * Math.sin(p[k]) * give[k]]),
              eps = 0.003 * full * full,
              a = A.reduce((s, v) => s + v[0] * v[0], eps),
              b = A.reduce((s, v) => s + v[0] * v[1], 0),
              d = A.reduce((s, v) => s + v[1] * v[1], eps),
              det = a * d - b * b,
              x = [(d * e[0] - b * e[1]) / det, (a * e[1] - b * e[0]) / det];
            A.forEach((v, k) => (p[k] += give[k] * (v[0] * x[0] + v[1] * x[1])));
            // nicht über den Anschlag des oberen Gelenks hinaus
            const own = L.want0[0] + (beast ? lean[i] * -1 : lean[i] * -0.35);
            p[0] = clamp(p[0], (own + L.lim[0][0] + 3) / DEG, (own + L.lim[0][1] - 3) / DEG);
          }
        }
        p.forEach((v, k) => (L.goal[k][i] = v * DEG));
      }
      for (const g of L.goal) smooth(g, 4, loop, beast ? pin : W);
      // Im Stand liegt die Sohle flach: Huf, Pfote oder Zehen gleichen die Neigung des Glieds darüber aus
      if (L.kind === 'leg' || beast)
        L.end = t.map((_, i) => (L.tip?.[i] ?? 0) * (1 - W[i]) + (L.want0.at(-1) - L.goal.at(-1)[i]) * W[i]);
      // Der Huf klappt beim Abheben nicht in drei Bildern um: Im Schwung verteilt sich die Drehung
      if (beast) smooth(L.end, Math.round(2 * (0.045 / (dur / N)) ** 2), loop, pin);
      L.on = W;
      L.pin = pin;
    }
    return { need, top };
  };
  for (const L of limbs) L.want0 = L.names.slice(1).map((n, k) => dir(rest(L.names[k]), rest(n)));
  const passes = 18,
    ROUNDS = 13;
  let miss = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const { S } = solve(lines());
    miss = 0;
    for (const L of limbs) {
      const was = t.map(() => 0);
      L.goal.forEach((g, k) => {
        for (let i = 0; i <= N; i++) {
          const d = turn(g[i] - dir(pos(S, i, L.names[k]), pos(S, i, L.names[k + 1])));
          miss = Math.max(miss, Math.abs(d));
          L.key[k][i] = clamp(
            L.key[k][i] + L.sign[k] * clamp(d - was[i], -60, 60) * 0.9,
            L.lim[k][0],
            L.lim[k][1],
          );
          was[i] = d;
        }
      });
      // Die Vorderbeine hängen schräg am Schulterblatt: Beim Beugen wandert der Huf zur Seite. Im Stand bleibt er in seiner Spur
      if (beast && L.kind === 'arm') {
        const n = L.names.at(-1),
          off = t.map((_, i) => Math.abs(M.by[n].rest[0]) - Math.abs(pos(S, i, n)[2])),
          all = mean(off),
          tall = rest(L.names[0])[1] - rest(n)[1];
        L.abd = L.abd.map((v, i) => clamp(v + ((L.on ? off[i] : all) / tall) * DEG * 0.7, -12, 12));
        if (L.on) smooth(L.abd, 2, loop, L.on);
      }
    }
    if (neckWant)
      for (let i = 0; i <= N; i++)
        neck[i] = clamp(
          neck[i] - turn(neckWant[i] - dir(pos(S, i, 'neck'), pos(S, i, 'head'))) * 0.8,
          -45,
          60,
        );
    if (round === 4)
      raw = Object.fromEntries(limbs.map(L => [L.l, t.map((_, i) => pos(S, i, L.names.at(-1))[0])]));
    if (round < 4) {
      if (camera === 'fixed' && !limbs.some(L => L.stand.length)) continue;
    } else if (round < ROUNDS - 3) {
      const { need, top } = stand(S);
      if (round < ROUNDS - 4) {
        // Höhe des Rumpfs: im Stand, wie die Beine es brauchen, dazwischen wie auf den Bildern
        const I = t.map((_, i) => i).filter(i => need[i].length && (!loop || i < N)),
          H = t.map((_, i) => (need[i].length ? yy[i] + Math.min(top[i], mean(need[i])) : null));
        for (let i = 0; i <= N; i++) {
          if (H[i] !== null) continue;
          if (!I.length) {
            H[i] = height[i] - rest('hips')[1];
            continue;
          }
          let a = I.filter(x => x < i).at(-1),
            b = I.find(x => x > i);
          if (loop) {
            a ??= I.at(-1) - N;
            b ??= I[0] + N;
          }
          const m = x => ((x % N) + N) % N || (x === N ? N : 0),
            e = (x, L) => L[loop ? m(x) : x];
          a ??= b;
          b ??= a;
          const f = a === b ? 0 : (i - a) / (b - a);
          H[i] = e(a, H) * (1 - f) + e(b, H) * f + height[i] - (e(a, height) * (1 - f) + e(b, height) * f);
        }
        if (loop) H[N] = H[0];
        smooth(H, passes, loop);
        H.forEach((v, i) => (yy[i] = v));
      }
    }
  }
  notes.push(
    `${rows.length} pictures on ${beast ? 'four legs' : 'a person'}: 1 pixel = ${(scale * 100).toFixed(2)}cm of this body, joints within ${miss.toFixed(1)}° of the fitted pose${miss > 12 ? ' (a joint is at its limit there)' : ''}`,
  );
  // Boden, Schwung und Anschläge ziehen die Haltung von den Bildern weg: sagen, wie weit
  const away = limbs
    .flatMap(L => L.want.flatMap((w, k) => T.map(x => Math.abs(turn(L.goal[k][Math.round((x / dur) * N)] - w[Math.round((x / dur) * N)])))))
    .sort((a, b) => a - b);
  notes.push(
    `limbs against the pictures: half of the angles within ${away[away.length >> 1].toFixed(0)}°, 9 of 10 within ${away[Math.floor(away.length * 0.9)].toFixed(0)}° (feet kept on the ground, turns kept smooth)`,
  );
  if (limbs.some(L => L.stand.length))
    notes.push(
      camera === 'fixed'
        ? 'planted feet stay on their spot'
        : `in place, the floor runs at ${speed.toFixed(1)}m/s: a game moves the figure forward at that speed`,
    );
  else notes.push('no down= in any row: nothing is planted, feet may slide or float');
  return {
    src: [...head, ...lines(), ...tail].join('\n').replace(/\n*$/, '\n'),
    notes,
    clip: clip.name,
    speed,
  };
}
