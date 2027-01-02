import { capsules, between, kin } from './capsules.js';
// Der Bericht für jeden Körper: Boden, Rutschen, Sprünge, Durchdringen, Reichweite, Überbiegen. Namen von Knochen braucht er nicht.
import { toRest, toFrame, inside, nearest } from './things.js';
import { pick } from './move.js';
import { apart, skinOf, skinned, capOf } from './skin.js';
export { skinned };
import { sunk } from './yield.js';
import { contactPhases } from '../phases.js';
import { motion, onto } from './motion.js';
import { D, add, sub, mul, dot, len, norm, dist, mix, clamp, qmul, qinv, qrot } from '../math.js';

const r1 = v => +(+v).toFixed(1),
  r2 = v => +(+v).toFixed(2),
  cm = v => `${r1(100 * v)}cm`,
  ang = q => (2 * Math.acos(clamp(Math.abs(q[3]), 0, 1))) / D,
  span = (a, b) => (b - a < 0.02 ? r2(a) : `${r2(a)}-${r2(b)}`);

const tipOf = (B, c, f) => {
  const e = c.joints.at(-1);
  return add(f.p[e], qrot(f.W[e], sub(c.tip, B.J[e].rest)));
};
const chainOf = B => {
  const out = [];
  for (const c of Object.values(B.chains)) for (const i of c.joints) out[i] = c;
  return i => out[i];
};
// Zusammenhängende Bilder, in denen etwas gilt
function runs(v, ok, gap = 2) {
  const out = [];
  let last = null;
  v.forEach((x, i) => {
    if (!ok(x, i)) return;
    if (last && i - last.b <= gap) last.b = i;
    else out.push((last = { a: i, b: i }));
  });
  return out;
}

export function checkBody(B, S) {
  const { J, fwd: F, left: X } = B,
    T = S.times,
    N = S.frames.length,
    dt = T[1] - T[0],
    size = B.size,
    all = Object.values(B.chains),
    home = chainOf(B),
    skin = skinOf(B),
    out = [...(S.exportIssues ?? [])],
    info = [],
    P = S.frames.map(f => skin.map(L => L.map(v => skinned(B, f, v)))),
    // Die Zeile der Tabelle, die zu einer Zeit am nächsten liegt
    near = t => {
      const L = S.rows ?? [];
      let i = L.reduce((a, r, k) => (a < 0 || Math.abs(r.t - t) < Math.abs(L[a].t - t) ? k : a), -1);
      // `hold` wiederholt nur, geändert wird die Zeile davor
      while (i > 0 && L[i].hold && !Object.keys(L[i].v).length) i--;
      return L[i] ?? null;
    },
    say = r => (r ? `row ${r2(r.t)}` : ''),
    put = (l, cure) => out.push(l + (cure && !S.bare ? ` -> ${cure}` : ''));
  // Ab wann ein Fuß als aufgesetzt gilt
  const thin = c => Math.min(0.01 * size, 0.03 * c.len);
  const nowV = (r, k) => r?.v[k] ?? [];
  const extra = S.rows?.find(r => r.at?.length > 2);
  if (extra)
    put(
      `AXES at takes LEFT,FORWARD only in ${say(extra)}. Extra coordinates are ignored`,
      'use body=0,UP,0 in cm for height and repeat it at the end or hold',
    );

  // Unter dem Boden
  const floor = B.floor ?? 0,
    deepAt = j => P.map(L => Math.max(0, ...L[j].map(p => floor - p[1]))),
    was = J.map(j => Math.max(0, ...skin[j.i].map(v => floor - v.p[1]))),
    under = new Map();
  if (B.lies || B.legs.length || S.frames.some(f => f.p[B.body][1] < 0.5 * J[B.body].rest[1]))
    J.forEach(j => {
      const d = deepAt(j.i).map(v => v - was[j.i]);
      if (Math.max(...d) < 0.012 * size) return;
      // Ein Knochen ohne eigene Kette geht mit der Kette, an der er hängt: Sie hebt ihn heraus, nicht der Rumpf
      let at = j.i;
      while (at >= 0 && at !== B.body && !home(at)) at = J[at].parent;
      const c = at >= 0 ? home(at) : undefined,
        k = c?.name ?? 'body',
        o = under.get(k) ?? { c, d: d.map(() => 0) };
      under.set(k, { c, d: o.d.map((v, i) => Math.max(v, d[i])) });
    });
  else {
    // Who floats need not have a ground below. But it is drawn at 0, so a dip through it is worth a look
    const L = J.map(j => ({ j, d: deepAt(j.i) })).map(({ j, d }) => ({ j, d, most: Math.max(...d) })),
      q = L.reduce((a, b) => (b.most > a.most ? b : a));
    if (q.most > 0.012 * size)
      info.push(
        `MOTION ${home(q.j.i)?.name ?? 'body'} dips ${cm(q.most)} below the ground (height 0) at ${r2(T[q.d.indexOf(q.most)])}. Meant to stay above: raise body there. No ground in this scene: fine as it is`,
      );
  }
  const whole = under.size > 1 && under.size >= 0.6 * all.length;
  for (const [k, { c, d }] of under) {
    const most = Math.max(...d),
      i = d.indexOf(most),
      R = runs(d, v => v > 0.008 * size),
      r = near(T[i]);
    let cure = '';
    if (whole || !c || c.kind === 'spine' || c.ground) {
      const b = nowV(r, 'body');
      cure = `\`body=${r1(b[0] ?? 0)},${r1((b[1] ?? 0) + 100 * most)}\` in ${say(r)}`;
    } else {
      // Die Kette so weit heben, dass ihre Spitze wieder darüber ist
      const v = nowV(r, k),
        up = Math.ceil(1.2 * (Math.asin(clamp(most / Math.max(0.3 * c.len, 1e-3), 0, 0.9)) / D));
      cure = `\`${k}=${r1(v[0] ?? 0)},${r1((v[1] ?? 0) + up)}\` in ${say(r)}`;
    }
    put(
      `FLOOR ${k} sinks ${cm(most)} into the ground t=${R.slice(0, 3)
        .map(q => span(T[q.a], T[q.b]))
        .join(' ')}, deepest at ${r2(T[i])}`,
      cure,
    );
    if (whole) break;
  }

  // Füße: stehen sie, oder rutschen sie?
  const feet = all.filter(c => c.kind === 'leg' && !c.sub),
    touch = new Map(),
    slid = [];
  if (
    S.bare &&
    !S.move &&
    feet.length &&
    S.loop &&
    dist(S.frames[0].p[B.body], S.frames.at(-1).p[B.body]) < 0.02 * size
  ) {
    // Geht sie auf der Stelle? Dann laufen alle stehenden Füße gleich schnell nach hinten
    const V = [];
    for (const c of feet) {
      const L = c.joints.slice(-2);
      for (let i = 1; i < N; i++)
        for (const e of L)
          P[i][e].forEach((p, k) => {
            const q = P[i - 1][e][k];
            if (Math.max(p[1], q[1]) < floor + thin(c)) V.push(-dot(sub(p, q), B.fwd) / dt);
          });
    }
    V.sort((a, b) => a - b);
    const v = V[V.length >> 1] ?? 0;
    if (
      Math.abs(v) > 0.15 * size &&
      V[Math.floor(0.7 * V.length)] - V[Math.floor(0.3 * V.length)] < 0.35 * Math.abs(v)
    )
      S.move = v;
  }
  const back = mul(B.fwd, (S.move ?? 0) * dt);
  // Eine Tabelle mit den Kettennamen von früher läuft weiter, der Körper wird für sie gelesen wie damals
  if (B.legacy)
    info.push(
      'OLD NAMES this table uses chain names from animscribe 0.51 or earlier, the body is read as it was then: `animscribe pose FILE.glb` shows the names of today',
    );
  else if (!B.groups && !S.bare)
    info.push(
      'OLD NAMES this body has a row or ring of equal limbs, and the table names them as animscribe 0.63 did: `animscribe guide FILE.glb` shows the names of today',
    );
  if (S.held)
    info.push(
      `TALL the trunk stays ${cm(S.held.by)} lower than the rows ask at ${r2(S.held.t)}: its legs are straight there and stay on the ground. A jump goes higher and comes down sooner`,
    );
  // `go` allein ist erlaubt (die Gangart zu einem Schritt oder Sprung am Ort), aber oft ist ein Weg gemeint
  if (S.clip?.go && !S.move && !S.moves.length && /^(walk|trot|run|slither|swim)$/.test(S.clip.go.kind))
    info.push(
      `go ${S.clip.go.kind}, but no row goes anywhere: \`at=0,${Math.round(150 * size)}\` in a row leads it there, \`clip ${S.name} loop\` lets it ${S.clip.go.kind} in place`,
    );
  // Der Rumpf sank nicht so tief, wie die Zeile sagt
  const held = (S.rows ?? [])
    .map(r => ({ r, by: S.frames[Math.round((r.t / S.dur) * N)]?.held ?? 0 }))
    .reduce((a, q) => (q.by > (a.r ? 1.1 : 1) * a.by ? q : a), { by: 0.12 * B.tall });
  if (held.r)
    info.push(
      `the legs fold no further: in row ${r2(held.r.t)} the trunk stays ${cm(held.by)} higher than written`,
    );
  if (S.brought)
    info.push(
      `the body goes along so that ${S.brought.who.join(' and ')} ${S.brought.who.length > 1 ? 'get' : 'gets'} there: at ${r2(S.brought.t)} it leans ${Math.round(S.brought.lean)}° more, ${cm(S.brought.down)} lower and ${cm(S.brought.go)} over than your rows`,
    );
  if (S.closed) info.push(`the loop goes back to its first row by itself, at ${r2(S.closed)}s`);
  if (S.move && feet.length)
    info.push(`in place, the ground passes at ${cm(S.move)}/s: move it in the game that fast`);
  for (const c of feet) {
    const ends = [...c.joints.slice(-2), ...c.kids.flatMap(k => k.joints)],
      pts = P.map(L => ends.flatMap(e => L[e])),
      down = pts.map((L, i) => i < N && L.some(p => p[1] < floor + thin(c))),
      v = pts.map((L, i) => {
        if (!i || !down[i] || !down[i - 1]) return 0;
        const on = L.map((p, k) => [p, pts[i - 1][k]]).filter(
          ([p, q]) => Math.max(p[1], q[1]) < floor + thin(c),
        );
        // Beim Abrollen steht immer noch ein Punkt still
        return on.length
          ? Math.min(...on.map(([p, q]) => Math.hypot(p[0] - q[0] + back[0], p[2] - q[2] + back[2]))) / dt
          : 0;
      });
    touch.set(c, down);
    // Liegt der Körper, rutscht kein Fuß, auch wenn das Bein sich noch legt
    v.forEach((_, i) => S.frames[i].tipped > 0 && (v[i] = 0));
    for (const R of runs(v, x => x > 0.12 * Math.sqrt(size), 3)) {
      const way = v.slice(R.a, R.b + 1).reduce((a, x) => a + x * dt, 0);
      if (way > 0.03 * size) slid.push({ c, ...R, way });
    }
  }
  if (slid.length) {
    const by = new Map();
    for (const q of slid) by.set(q.c.name, [...(by.get(q.c.name) ?? []), q]);
    const L = [...by].slice(0, 4).map(
      ([n, q]) =>
        `${n} ${cm(Math.max(...q.map(x => x.way)))} at ${q
          .slice(0, 2)
          .map(x => span(T[x.a], T[x.b]))
          .join(' ')}`,
    );
    put(
      `SLIDE feet slip on the ground: ${L.join('; ')}${by.size > 4 ? ` +${by.size - 4} more` : ''}`,
      'leave the legs to `at=`, or give this leg a `step`',
    );
  }

  // Sprünge und Rucke je Gelenk
  const jumps = [],
    // Auf einen Schlag hin darf es schneller gehen, ein Fausthieb schafft gut 2000° in der Sekunde
    strikes = (S.rows ?? []).flatMap((r, k, L) => (k && r.hit ? [[L[k - 1].t, r.t + 0.05]] : [])),
    snap = T.map(t => (strikes.some(([a, b]) => t > a && t < b) ? 1.5 : 1));
  J.forEach(j => {
    const q = S.frames.map(f => (j.parent >= 0 ? qmul(qinv(f.W[j.parent]), f.W[j.i]) : f.W[j.i])),
      w = q.map((v, i) => (i ? ang(qmul(qinv(q[i - 1]), v)) : 0));
    // Ein Lid schlägt in zwei Bildern zu
    if (home(j.i)?.stem === 'eye') return;
    w.forEach((v, i) => {
      const c = home(j.i),
        // Kleine Beine sind schnell
        few = 10 / Math.sqrt(clamp(c?.kind === 'leg' ? 0.8 * c.len : 1, 0.12, 1));
      if (v < few) return;
      // In einer Schleife geht es nach dem letzten Bild vorn weiter und vor dem ersten hinten
      const beside = k => w[S.loop ? ((i + k - 1 + N - 1) % (N - 1)) + 1 : i + k] ?? 0,
        next = Math.max(beside(-1), beside(1)),
        side = Math.max(beside(-2), beside(2), 0.5);
      // Wo ein Schwanz oder Hals auf den Boden schlägt, endet die Bewegung zu Recht plötzlich
      const lands =
        c && c.kind !== 'leg' && c.joints.some(k => P[i][k].some(p => p[1] < floor + 0.008 * size));
      if (v > 2.4 * few * snap[i] || (!lands && (v > 3 * next || (c?.kind !== 'leg' && v > 4 * side))))
        jumps.push({ j: j.i, i, v });
    });
  });
  const move = S.frames.map((f, i) => (i ? dist(f.p[B.body], S.frames[i - 1].p[B.body]) : 0));
  move.forEach((v, i) => {
    const side = Math.max(move[i - 3] ?? 0, move[i + 3] ?? 0);
    if (v > 0.06 * size && v > 4 * side) jumps.push({ j: B.body, i, v, far: true });
  });
  for (const q of best(
    jumps,
    x => x.v / (x.far ? size / 300 : 1),
    (a, b) => Math.abs(a.i - b.i) < 0.12 / dt,
  ).slice(0, 4)) {
    const L = S.rows ?? [],
      b = L.find(r => r.t >= T[q.i] - 1e-3),
      a = b && L[L.indexOf(b) - 1];
    put(
      `JUMP ${B.short(q.j)} ${q.far ? cm(q.v) : `${Math.round(q.v)}°`} in one frame at ${r2(T[q.i])}`,
      a && later(a, b, home(q.j)),
    );
  }

  // Soll die Spitze an einen Ort, der viel näher liegt, als die Kette lang ist, muss sie sich falten
  const folds = (c, r, i) => {
    const to = nowV(r, c?.name + '.to');
    if (!to.length) return null;
    const f = S.frames[i],
      a = f.p[c.joints[0]],
      b = add(f.p[c.joints.at(-1)], qrot(f.W[c.joints.at(-1)], sub(c.tip, J[c.joints.at(-1)].rest))),
      d = dist(a, b);
    if (d > 0.7 * c.len) return null;
    const far = 0.8 * c.len,
      out = norm([b[0] - a[0], 0, b[2] - a[2]]),
      up = clamp(b[1] - a[1], -0.6 * far, 0.6 * far),
      flat = Math.sqrt(far * far - up * up),
      [side, high, fore] = B.coords([a[0] + out[0] * flat, a[1] + up, a[2] + out[2] * flat]).map(v =>
        Math.round(100 * v),
      );
    return `that place is only ${cm(d)} from where the ${cm(c.len)} long ${c.name} begins, so it folds: \`${c.name}.to=${side},${high},${fore}\` in ${say(r)}`;
  };

  // In einem Ding der Szene
  for (const [name, it] of Object.entries(B.things)) {
    const deep = new Map(),
      // Was in der Ruhehaltung schon darin steckt, soll so sein
      was = J.map(j => skin[j.i].some(v => inside(it, v.p)));
    if (it.hi.every((v, k) => v - it.lo[k] > 0.002 * size))
      P.forEach((L, i) =>
        J.forEach(j => {
          if (was[j.i]) return;
          for (const q of L[j.i]) {
            const p = toRest(it, S.frames[i], q);
            if (!inside(it, p)) continue;
            const d = dist(p, nearest(it, p)),
              k = home(j.i)?.name ?? 'body',
              o = deep.get(k) ?? { d: 0, a: i };
            o.b = i;
            if (d > o.d) [o.d, o.i] = [d, i];
            deep.set(k, o);
          }
        }),
      );
    // For small props a body-relative tolerance can swallow a whole fingertip.
    // A flat landing surface can be sampled precisely. On curved props
    // preserve the full-body planner's original collision threshold, but
    // expose smaller excursions as measured review items as well.
    const planar = it.tris.some(tri => tri.every(p => Math.abs(p[1] - it.hi[1]) < 1e-7));
    const tolerance = Math.min(0.012 * size, planar ? 0.003 : Infinity);
    for (const [k, o] of deep)
      if (o.d > 0.003 && o.d <= tolerance)
        info.push(`MOTION ${k}/${name} skin enters curved surface by ${cm(o.d)} at ${r2(T[o.i])}`);
    for (const [k, o] of [...deep].filter(q => q[1].d > tolerance).slice(0, 3))
      put(
        `HIT ${k}/${name} t=${span(T[o.a], T[o.b])} deepest ${cm(o.d)} at ${r2(T[o.i])}`,
        nowV(near(T[o.i]), k + '.to').length
          ? `come from above or from the side: a row before ${say(near(T[o.i]))} with \`${k}.to\` ${cm(0.15 * size)} beside it`
          : `keep the body ${cm(o.d)} further away with \`at\` around ${say(near(T[o.i]))}`,
      );
  }

  // Mehr Zeit: Diese Zeile und alle danach rücken nach hinten
  function later(a, b, c) {
    const m = (S.moves ?? []).find(m => m.a < b.t - 1e-3 && m.b > a.t + 1e-3 && m.least > 1.05 * (m.b - m.a)),
      d = m && c?.ground ? m.least - (m.b - m.a) : 0.5 * (b.t - a.t) + 0.05,
      why =
        m && c?.ground
          ? `${cm(m.way)}${m.turn > 5 ? ` and ${Math.round(m.turn)}°` : ''} in ${r2(m.b - m.a)}s is too fast for these legs`
          : `rows ${r2(a.t)} and ${r2(b.t)} are only ${r2(b.t - a.t)}s apart, or the way is too big`;
    return `${why}: \`+${r2(Math.max(0.05, d))}s\` for row ${r2(b.t)} and all later ones`;
  }

  // Überbogen: Ein Gelenk gibt nur bis zu einem gewissen Winkel nach, danach klappt die Haut
  const bent = [];
  J.forEach(j => {
    if (j.parent < 0 || j.i === B.body) return;
    const c = home(j.i);
    if (!c || c.kind === 'bit') return;
    const first = c.joints[0] === j.i,
      // Ein Arm, der in Ruhe hängt, darf bis über den Kopf
      hangs = first && c.kind === 'arm' ? clamp(-c.along[1], 0, 1) : 0,
      most = first
        ? 125 + 45 * hangs
        : /^(leg|arm|wing)$/.test(c.kind)
          ? 130
          : c.joints.length >= 5
            ? 65
            : 85;
    let top = 0,
      at = 0;
    S.frames.forEach((f, i) => {
      const a = ang(qmul(qinv(f.W[j.parent]), f.W[j.i]));
      if (a > top) [top, at] = [a, i];
    });
    if (top > most) bent.push({ c, j: j.i, top, at, most });
  });
  for (const q of best(
    bent,
    x => x.top / x.most,
    (a, b) => a.c === b.c,
  ).slice(0, 4))
    put(
      `BEND ${B.short(q.j)} turns ${Math.round(q.top)}° against the bone before it at ${r2(T[q.at])}, past ${q.most}° the skin folds`,
      folds(q.c, near(T[q.at]), q.at) ??
        `make the numbers of \`${q.c.name}\` in ${say(near(T[q.at]))} ${Math.max(10, Math.round(100 - (90 * q.most) / q.top))}% smaller`,
    );

  // Ketten ineinander
  for (const q of hits(B, S, home).slice(0, 4)) {
    const r = near(T[q.i]),
      c = /^(leg|spine)$/.test(q.a.kind) && !/^(leg|spine)$/.test(q.b?.kind) && q.b ? q.b : q.a,
      v = nowV(r, c.name);
    put(
      `HIT ${q.a.name}/${q.b?.name ?? 'body'} t=${span(T[q.from], T[q.to])} deepest ${cm(q.d)} at ${r2(T[q.i])}`,
      folds(c, r, q.i) ??
        (c.mid
          ? `\`${c.name}=${r1(v[0] ?? 0)},${r1((v[1] ?? 0) + 15)}\` in ${say(r)}`
          : `\`${c.name}=${r1((v[0] ?? 0) + (c.kind === 'leg' ? 0 : 12))},${r1((v[1] ?? 0) + 15)}\` in ${say(r)}`),
    );
  }

  function nearer(q, r) {
    const f = S.frames[q.i],
      e = q.c.joints.at(-1),
      tip = add(f.p[e], qrot(f.W[e], sub(q.c.tip, J[e].rest))),
      go = sub(q.far, tip),
      flat = Math.hypot(go[0], go[2]);
    if (flat < 0.5 * q.d) return `choose a ${go[1] > 0 ? 'lower' : 'higher'} place in ${say(r)}`;
    // So weit muss der ganze Körper noch hin
    const k = 1 + (0.02 * size + q.d ** 2 / flat - flat) / flat,
      o = sub(S.ground(T[q.i]).o, S.ground(0).o),
      to = [0, 2].map(n => o[n] + go[n] * Math.max(1, k)),
      at = [X, F].map(v => Math.round(100 * (to[0] * v[0] + to[1] * v[2])));
    // Wer keine Beine hat und den ganzen Clip am Platz bleibt, soll für ein Ziel aus Zahlen nicht losgehen: Dann gilt der Ort, den er von hier erreicht.
    // Fehlt viel, muss er doch hin.
    // Alle Zeilen, denen etwas fehlt, auf einmal, sonst kostet jede eine eigene Runde
    const L = S.rows ?? [],
      key = `${q.c.name}.to`;
    if (!B.legs.length && r?.v[key] && !L.some(x => x.v.at || x.v.face)) {
      const ends = t => S.frames[Math.round(t / dt)]?.ends?.filter(x => x.c === q.c).at(-1),
        reach = p => `${key}=${B.coords(p).map(v => Math.round(100 * v))}`,
        more = L.filter(x => x !== r && x.v[key] && ends(x.t)?.w > 0.995 && ends(x.t).miss > 0.02 * size).map(
          x => `${reach(tipOf(B, q.c, S.frames[Math.round(x.t / dt)]))} in ${say(x)}`,
        );
      return `it stays in place and reaches only \`${reach(tip)}\` in ${say(r)}${more.map(x => ', ' + x).join('')}. This is a reach attempt, not contact. If mobile: at=${at.join()}`;
    }
    return `the body has to stand nearer: \`at=${at.join()}\` in ${say(r)}`;
  }

  // Beine und Spitzen, die ihren Platz nicht erreichen
  // Steckt der Rumpfknochen selbst im Boden, steht das schon bei FLOOR: Der Leib legt sich dann schräg heraus, und kein Bein reicht.
  // Das gilt auch kurz davor und danach, solange er sich hinein- und herausdreht
  const inFloor = deepAt(B.body).map(v => v - was[B.body] > 0.002 * size),
    by = Math.round(0.15 / dt),
    sunk = inFloor.map((_, i) => inFloor.slice(Math.max(0, i - by), i + by + 1).some(Boolean)),
    short = new Map(),
    // Liegt irgendwo der Rumpf auf, hilft tiefer nicht: Er läge nur weiter auf, und das Ende mit dem Bein bliebe oben
    trunk = [B.body, ...(B.chains.spine?.joints ?? [])],
    lies = i => trunk.some(j => P[i][j].some(p => p[1] < floor + 0.004 * size));
  S.frames.forEach((f, i) => {
    const see = (c, d, what, far, low) => {
      const o = short.get(c.name + what);
      if (d > 0.02 * size && (!o || d > o.d)) short.set(c.name + what, { c, d, i, what, far, low });
    };
    for (const x of f.feet ?? [])
      if (
        x.on &&
        (x.own ?? 0) < 0.3 &&
        !f.off &&
        // Kommt der Körper gerade erst aus der Luft herunter, fehlt dem Bein nichts
        f.p[B.body][1] - B.J[B.body].rest[1] < 0.06 * B.tall &&
        !sunk[i]
      )
        see(
          x.c,
          x.miss ?? 0,
          'the ground',
          Math.hypot(...[0, 2].map(k => f.p[x.c.joints[0]][k] - x.goal[k])) >
            1.4 * Math.hypot(...[0, 2].map(k => B.J[x.c.joints[0]].rest[k] - x.c.foot[k])) + 0.35 * x.c.len,
        );
    for (const x of f.ends ?? [])
      if (x.w > 0.995) {
        // Ein Ziel am Boden ist erreicht, wenn die Haut dort aufliegt: Die Mitte der Spitze bleibt um ihre Dicke darüber
        const thick = x.goal[1] > floor - 0.005 * size ? Math.max(0, (x.low ?? -Infinity) - x.goal[1]) : 0;
        see(x.c, Math.sqrt(Math.max(0, x.miss ** 2 - thick ** 2)), 'its place', x.goal, x.low);
      }
  });
  for (const q of [...short.values()].sort((a, b) => b.d - a.d).slice(0, 4)) {
    const r = near(T[q.i]);
    put(
      `REACH ${q.c.name} stays ${cm(q.d)} short of ${q.what} at ${r2(T[q.i])}`,
      (q.what === 'the ground' && q.far) ||
        (q.what === 'the ground' && (nowV(r, 'spine') ?? []).some(v => Math.abs(v) >= 5))
        ? `the body moved away from that foot: make \`spine\` or \`body\` smaller there, or give it a \`step\``
        : q.what === 'the ground' && ((S.frames[q.i].kept ?? 0) > 0.002 * size || lies(q.i))
          ? `the trunk lies on the ground there and cannot come down to that foot: give it a shorter \`step\`, or lean and tilt the body less in ${say(r)}`
          : q.what === 'the ground'
            ? `lower the body: \`body=${r1(nowV(r, 'body')[0] ?? 0)},${r1((nowV(r, 'body')[1] ?? 0) - 100 * q.d)}\` in ${say(r)}`
            : q.far[1] < (q.low ?? -Infinity) - 0.005 * size
              ? `the floor is in the way: the tip of ${q.c.name} cannot go below y=${Math.ceil(1000 * (q.low - floor)) / 10} here, write that or more in ${say(r)}`
              : nearer(q, r),
    );
  }

  // In der Luft, ohne zu fallen oder zu fliegen
  const flies = S.style === 'fly' || S.style === 'swim' || !B.lies,
    // Wer umgefallen ist, liegt und steht nicht
    air = feet.length
      ? T.map((_, i) => !(S.frames[i].tipped > 0.5) && feet.every(c => !touch.get(c)[i]))
      : [];
  if (feet.length && !flies)
    for (const R of runs(air, x => x, 1)) {
      const t = T[R.b] - T[R.a],
        y = S.frames.slice(R.a, R.b + 1).map(f => f.p[B.body][1]),
        rise = Math.max(...y) - Math.min(y[0], y.at(-1)),
        need = (9.8 * t * t) / 8;
      // Wer mit den Flügeln schlägt, fliegt, auch ohne `go fly`
      if (S.flaps?.some(([a, b]) => Math.min(b, T[R.b]) - Math.max(a, T[R.a]) > 0.6 * t)) continue;
      if (t > 0.2 && rise < 0.35 * need)
        put(
          `FLOATS no foot on the ground t=${span(T[R.a], T[R.b])}, but the body rises only ${cm(rise)}: a jump that long rises ${cm(need)}`,
          `make the jump ${r2(Math.sqrt((8 * Math.max(rise, 0.02 * size)) / 9.8))}s long or higher${Object.values(B.chains).some(c => c.kind === 'wing') ? `, or let it fly: \`flap wings 40 ${r2(T[R.a])}-${r2(T[R.b])}\`` : ''}`,
        );
    }
  if (S.loop) {
    const [f, l] = [S.frames[0], S.frames.at(-1)],
      d = J.map(j =>
        ang(
          qmul(
            qinv(j.parent >= 0 ? qmul(qinv(f.W[j.parent]), f.W[j.i]) : f.W[j.i]),
            j.parent >= 0 ? qmul(qinv(l.W[j.parent]), l.W[j.i]) : l.W[j.i],
          ),
        ),
      ),
      most = Math.max(...d);
    if (most > 4)
      put(
        `SEAM ${B.short(d.indexOf(most))} is ${Math.round(most)}° off between the last and the first frame of the loop`,
        'let the last row say the same as the first',
      );
  }

  // Was gut zu wissen ist
  const phases = contactPhases(
    T,
    feet.map(c => [c.name, touch.get(c)]),
    S.loop,
  );
  if (feet.length) {
    const L = feet.map(
      c =>
        `${c.name} ${
          runs(touch.get(c), x => x)
            .filter(q => q.b - q.a > 1)
            .map(q => span(T[q.a], T[q.b]))
            .join(' ') || 'never'
        }`,
    );
    const always = feet.every(c => touch.get(c).every(Boolean));
    info.push(
      always
        ? 'all feet on the ground the whole time'
        : `on the ground: ${L.slice(0, 8).join('; ')}${L.length > 8 ? ` +${L.length - 8} more` : ''}`,
    );
    if (!flies) info.push(...balance(B, S, P, feet, touch));
  }
  if (S.moves?.length)
    info.push(
      `goes by ${S.style}: ${S.moves.map(m => `${r1(100 * m.way)}cm${m.turn > 5 ? ` and ${Math.round(m.turn)}° turn` : ''} in ${r2(m.b - m.a)}s${m.n ? `, ${m.most ?? m.n} step${(m.most ?? m.n) > 1 ? 's' : ''} per leg` : m.dash ? ', too fast to run: it leaps' : m.hop ? ', in the air' : ''}`).join('; ')}`,
    );
  // Was das Werkzeug an der Haltung ändert, sagt es auch. Sonst sucht jemand in seinen Zeilen nach dem Grund
  if (S.gave) {
    const { y, pitch, e, leg, from } = S.gave,
      top = Math.max(...e),
      L = runs(e, v => v > 0.1 * top).map(q => span(T[q.a], T[q.b]));
    if (100 * top * y > 0.5)
      info.push(
        `makes room for ${leg.name} under ${from.name}: body up to ${cm(top * y)} higher${pitch ? ` and ${Math.round(Math.abs(top * pitch))}° ${pitch < 0 ? 'back' : 'forward'}` : ''} than your rows at ${L.join(' ')}. Want it lower? Write a lower \`body\` y there`,
      );
  }
  if (
    !S.bare &&
    !out.length &&
    !S.move &&
    !((S.moves ?? []).reduce((a, m) => a + m.b - m.a, 0) > 0.6 * S.dur)
  )
    info.push(...lifeless(B, S));
  info.push(...astray(B, S));
  info.push(...jolty(B, S));
  // Report observable motion, not guessed intent. A shared swing and a
  // near-ground gesture are legal, but neither proves the requested action.
  for (const c of all) {
    if (c.kind === 'tail' && c.name.endsWith('.l')) {
      const other = B.chains[c.name.slice(0, -1) + 'r'];
      if (!other) continue;
      const lateral = a => S.frames.map(f => dot(sub(tipOf(B, a, f), f.p[B.body]), qrot(f.W[B.body], X)));
      const l = lateral(c),
        r = lateral(other);
      const center = v => {
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        return v.map(x => x - mean);
      };
      const a = center(l),
        b = center(r);
      const product = (u, v) => u.reduce((sum, x, i) => sum + x * v[i], 0);
      if (
        [l, r].every(v => Math.max(...v) - Math.min(...v) > 0.15 * c.len) &&
        product(a, b) > 0.8 * Math.sqrt(product(a, a) * product(b, b))
      )
        info.push(
          `MOTION ${c.name} and ${other.name} swing to the same side. For opposing motion use matching mirrored angles (.lr).`,
        );
    }
    const told = S.clip?.expect?.some(
      e => e.a[1] === 'clear' && e.a[2] === 'floor' && e.a[0].split('.tip')[0] === c.name,
    );
    if (c.kind === 'tentacle' && !told && !c.ground && B.legs.length && !S.moves?.length) {
      const j = c.joints.at(-1),
        heights = P.map(frame => Math.min(...frame[j].map(p => p[1] - floor)));
      const gap = Math.min(...heights);
      if (gap > 0.003 && gap < 0.12 * c.len && Math.max(...heights) - gap > 0.1 * c.len)
        info.push(
          `MOTION ${c.name} stays ${cm(gap)} above the floor. For contact use .to=X,0,Z and expect ${c.name}.tip touches floor T. Meant to stay clear: expect ${c.name} clear floor`,
        );
    }
  }
  // Der Rumpf hat Masse: Wo eine Zeile mehr verlangt, kommt er nicht ganz hin. Fehlt viel, ist es nicht mehr die Bewegung, die geschrieben wurde:
  // Dann ist es ein Befund, und `fix` gibt der Zeile die Zeit
  if (S.late?.length) {
    const q = S.late.reduce((a, b) => (b.miss > a.miss ? b : a)),
      more = Math.max(0.05, Math.ceil(q.more * 20) / 20);
    (q.miss > 0.1 * size ? out : info).push(
      `HEAVY the trunk is ${Math.round(q.miss * 100)}cm short of row ${r2(q.t)}${S.late.length > 1 ? ` (and of ${S.late.length - 1} more)` : ''}: a body of this size cannot change its speed that fast -> \`+${more}s\` for row ${r2(q.row ?? q.t)} and all later ones, or a smaller move`,
    );
  }
  // Links und rechts dasselbe steht in einer Zeile
  for (let i = 0; i < out.length; i++) {
    const m =
      /^(FLOOR|REACH|BEND|JUMP) (\S+?)\.l(\S*) /.exec(out[i]) ??
      /^(FLOOR|REACH|BEND|JUMP) (\S+?)\.r(\S*) /.exec(out[i]);
    if (!m) continue;
    const twin = out.findIndex(
      (l, k) =>
        k > i &&
        l.startsWith(`${m[1]} ${m[2]}.`) &&
        RegExp(`^\\S+ \\S+?\\.[lr]${m[3].replace('.', '\\.')} `).test(l),
    );
    if (twin < 0) continue;
    out[i] = out[i].replace(/\.[lr](\.\d+)? /, '.lr$1 ').replace(/`(\S+?)\.[lr]([=.`])/, '`$1.lr$2');
    out.splice(twin, 1);
  }
  // Zu wenig Zeit steht zuerst: Wer sie gibt, ist die Folgen meist mit los, und `fix` heilt in dieser Reihenfolge
  const late = l => +/and all later ones/.test(l);
  out.sort((a, b) => late(b) - late(a));
  const asked = (S.clip?.expect ?? []).map(e => answer(B, S, e, P, floor)),
    open = asked.filter(a => a.open).length,
    missed = asked.filter(a => !a.ok && !a.open).length,
    n = out.length + missed;
  for (const a of asked) if (a.review) info.push(a.review);
  const text = [
    n ? `${n} ISSUE${n > 1 ? 'S' : ''} ${S.name} ${r2(S.dur)}s` : `OK ${S.name} ${r2(S.dur)}s`,
    ...(asked.length
      ? [
          `  EXPECT ${asked.length - missed - open} of ${asked.length} met${open ? `, ${open} could not be checked` : ''}`,
          ...asked.map(a => `    ${a.line}`),
        ]
      : []),
    ...out.map(l => '  ' + l),
    ...info.map(l => '  ' + l),
  ].join('\n');
  return {
    text,
    phases,
    motionGoals: S.clip?.expect?.filter(e => e.a[0] === 'motion').length ?? 0,
    open,
    problems: [...asked.filter(a => !a.ok && !a.open).map(a => a.line), ...out],
    info,
  };
}

function best(L, v, same) {
  const out = [];
  for (const q of L.sort((a, b) => v(b) - v(a))) if (!out.some(o => same(o, q))) out.push(q);
  return out;
}

function hits(B, S, home) {
  const C = capsules(B),
    { J } = B,
    rest = { p: J.map(j => j.rest), W: J.map(() => [0, 0, 0, 1]) },
    ends = f => C.map(c => [f.p[c.j], add(f.p[c.j], qrot(f.W[c.j], sub(c.end, c.a)))]),
    R = ends(rest),
    pairs = [];
  C.forEach((x, i) =>
    C.forEach((y, k) => {
      if (k <= i) return;
      const [a, b] = [home(x.j), home(y.j)];
      // A common mount does not make the tips of separate chains neighbours.
      // Limit the exception to distinct terminal links that start apart.
      const distal =
        a &&
        b &&
        a !== b &&
        !a.sub &&
        !b.sub &&
        a.joints.length >= 2 &&
        b.joints.length >= 2 &&
        a.joints.at(-1) === x.j &&
        b.joints.at(-1) === y.j &&
        dist(x.a, y.a) > 2 * (x.r + y.r);
      if (
        (a === b && Math.abs((a?.joints.indexOf(x.j) ?? 0) - (a?.joints.indexOf(y.j) ?? 0)) < 5) ||
        (!distal && kin(J, x.j, y.j))
      )
        return;
      if (a?.kind === 'bit' && b?.kind === 'bit') return;
      const gap = between(...R[i], ...R[k]) - x.r - y.r;
      pairs.push({ i, k, a: a ?? b, b: a ? b : null, was: Math.max(0, -gap), r: Math.min(x.r, y.r) });
    }),
  );
  const found = new Map();
  if (pairs.length > 60000) return [];
  S.frames.forEach((f, n) => {
    if (n % 2) return;
    const E = ends(f);
    for (const q of pairs) {
      const [a, b] = [E[q.i], E[q.k]],
        r = C[q.i].r + C[q.k].r;
      // Weit auseinander: gar nicht erst rechnen
      if (dist(a[0], b[0]) > r + dist(...a) + dist(...b)) continue;
      const d = r - between(...a, ...b) - q.was;
      if (d < Math.max(0.35 * q.r, 0.008 * B.size)) continue;
      const key = `${q.a?.name}/${q.b?.name}`,
        o = found.get(key);
      if (!o) found.set(key, { a: q.a, b: q.b, d, i: n, from: n, to: n, n: 1 });
      else {
        o.to = n;
        o.n++;
        if (d > o.d) [o.d, o.i] = [d, n];
      }
    }
  });
  return [...found.values()].filter(q => q.a && q.n > 1).sort((a, b) => b.d - a.d);
}

// Steht der Schwerpunkt noch über den Füßen?
function balance(B, S, P, feet, touch) {
  const off = [],
    mass = P.map(L => {
      const A = L.flat();
      return mul(A.reduce(add, [0, 0, 0]), 1 / A.length);
    });
  S.frames.forEach((f, i) => {
    const on = feet.filter(c => touch.get(c)[i]);
    // Wer sich bewegt, darf kippen
    const k = Math.min(S.frames.length - 1, i + 6);
    // auch wer auf der Stelle läuft: Dann zieht der Boden unter ihm durch
    if (
      !on.length ||
      dist(mass[k], mass[i]) + Math.abs(S.move ?? 0) * (S.times[k] - S.times[i]) > 0.01 * B.size
    )
      return;
    // Landung und Absprung: Eben noch oder gleich sind alle Füße in der Luft, und der Körper steigt oder fällt
    const flies = j =>
        mass[j] && !feet.some(c => touch.get(c)[j]) && Math.abs(mass[j][1] - mass[i][1]) > 0.02 * B.size,
      w = Math.round(0.3 / (S.times[1] - S.times[0]));
    for (let j = Math.max(0, i - w); j <= i + w; j++) if (flies(j)) return;
    const pts = on
      .flatMap(c => c.joints.slice(-2).flatMap(e => P[i][e]))
      .filter(p => p[1] < (B.floor ?? 0) + 0.04 * B.size);
    off[i] = outside(
      pts.map(p => [p[0], p[2]]),
      [mass[i][0], mass[i][2]],
    );
  });
  const R = runs(
    Array.from(off, v => v ?? 0),
    v => v > 0.06 * B.size,
  ).filter(q => S.times[q.b] - S.times[q.a] > 0.25);
  if (!R.length) return [];
  const [q] = R,
    most = Math.max(...off.slice(q.a, q.b + 1).filter(Boolean));
  // Steht der Körper schon in Ruhe so, ist er befestigt, und die Bewegung ist nicht schuld
  const L0 = skinOf(B).map(L => L.map(v => v.p)),
    all0 = L0.flat(),
    m0 = mul(all0.reduce(add, [0, 0, 0]), 1 / all0.length),
    low0 = feet
      .flatMap(c => c.joints.slice(-2).flatMap(e => L0[e]))
      .filter(p => p[1] < (B.floor ?? 0) + 0.04 * B.size);
  if (
    low0.length &&
    most <
      0.06 * B.size +
        outside(
          low0.map(p => [p[0], p[2]]),
          [m0[0], m0[2]],
        )
  )
    return [];
  return [
    `TIP BALANCE it would fall over at ${span(S.times[q.a], S.times[q.b])}: the weight is ${cm(most)} outside the feet; shift the body over the feet that stand`,
  ];
}
function outside(P, m) {
  // Abstand zur konvexen Hülle, 0 = darüber
  const L = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    half = Q => {
      const h = [];
      for (const p of Q) {
        while (h.length > 1 && x(h.at(-2), h.at(-1), p) <= 0) h.pop();
        h.push(p);
      }
      return h.slice(0, -1);
    },
    H = [...half(L), ...half([...L].reverse())];
  if (H.length > 2 && H.every((a, i) => x(a, H[(i + 1) % H.length], m) >= 0)) return 0;
  return Math.min(
    ...(H.length ? H : L).map((a, i, A) => {
      const b = A[(i + 1) % A.length],
        d = [b[0] - a[0], b[1] - a[1]],
        l = d[0] ** 2 + d[1] ** 2,
        t = l ? clamp(((m[0] - a[0]) * d[0] + (m[1] - a[1]) * d[1]) / l, 0, 1) : 0;
      return Math.hypot(m[0] - a[0] - t * d[0], m[1] - a[1] - t * d[1]);
    }),
  );
}

// Rucke: Rumpf oder Spitze ändern ihr Tempo von einem Bild zum nächsten. Bei Treffern und Landungen gehört es dazu
function jolty(B, S) {
  const dt = S.times[1] - S.times[0],
    big = Math.sqrt(B.size / 1.5);
  if (S.natures?.body.kind === 'mech' || S.frames.length < 8 || dt > 0.045) return [];
  const own = [
      { name: 'body', k: B.body, at: f => f.p[B.body], most: 0.38 * big },
      ...Object.values(B.chains)
        .filter(c => !c.sub && !c.ground && c.kind !== 'leg' && c.kind !== 'spine' && c.kind !== 'bit')
        .map(c => ({ name: c.name, at: f => f.p[c.joints.at(-1)], most: 0.95 * big })),
    ],
    hits = (S.rows ?? []).filter(r => r.hit).map(r => r.t),
    // Absprung und Landung: Gleich oder gerade noch waren alle Füße in der Luft
    toe = (f, c) => {
      const j = B.J[c.joints.at(-1)];
      return add(f.p[j.i], qrot(f.W[j.i], sub(c.tip, j.rest)))[1] - c.tip[1];
    },
    low = B.legs.length ? S.frames.map(f => Math.min(...B.legs.map(c => toe(f, c)))) : null,
    lands = i =>
      low &&
      low.slice(Math.max(0, i - Math.ceil(0.12 / dt)), i + Math.ceil(0.2 / dt)).some(v => v > 0.03 * B.size),
    L = [];
  for (const q of own) {
    const P = S.frames.map(q.at);
    for (let i = 1; i + 1 < P.length; i++) {
      const v = Math.hypot(...[0, 1, 2].map(c => P[i + 1][c] - 2 * P[i][c] + P[i - 1][c])) / dt,
        t = S.times[i];
      if (v * Math.min(1, 1 / 60 / dt) > q.most && !hits.some(h => Math.abs(h - t) < 0.12) && !lands(i))
        L.push({ name: q.name, t, over: v / q.most });
    }
  }
  if (!L.length) return [];
  const spots = [];
  for (const q of L.sort((a, b) => b.over - a.over))
    if (!spots.some(o => Math.abs(o.t - q.t) < 0.12)) spots.push(q);
  return [
    `TIP JERK ${spots
      .slice(0, 4)
      .sort((a, b) => a.t - b.t)
      .map(q => `${q.name} at ${r2(q.t)} (${q.over.toFixed(1)}x)`)
      .join(
        ', ',
      )}${spots.length > 4 ? ` +${spots.length - 4}` : ''}: the speed changes within one frame, (2.0x) = twice what looks smooth. Give the rows there more time (0.4s and more) or smaller changes of direction`,
  ];
}

// `body=X,Y,Z` turns with `face`. Written as a path through the scene, it carries a turned body sideways or tail first
function astray(B, S) {
  const rows = (S.rows ?? []).filter(
    r => r.v.body && Math.hypot(r.v.body[0] ?? 0, r.v.body[2] ?? 0) > 25 * B.size,
  );
  if (!rows.length || !S.rows.some(r => Math.abs(r.face?.[0] ?? 0) >= 45)) return [];
  const T = S.times,
    n = Math.max(1, Math.round(0.1 / (T[1] - T[0])));
  let way = 0,
    from,
    to;
  for (let i = n; i < T.length; i++) {
    const [a, b] = [S.frames[i - n], S.frames[i]],
      d = sub(b.p[B.body], a.p[B.body]),
      f = qrot(b.W[B.body], [0, 0, 1]),
      go = Math.hypot(d[0], d[2]),
      look = Math.hypot(f[0], f[2]);
    if (go < 1e-3 * B.size || look < 0.3 || d[0] * f[0] + d[2] * f[2] > 0.1 * go * look) continue;
    way += go / n;
    from ??= T[i - n];
    to = T[i];
  }
  return way > 0.25 * B.size
    ? [
        `MOTION body travels sideways or backwards for ${cm(way)} at ${r2(from)}-${r2(to)}: body offsets turn with face. For a path through the scene use at=LEFT,FORWARD with body=0,UP,0 for height`,
      ]
    : [];
}

// Was sich in der ganzen Bewegung kaum rührt, obwohl der Rest viel tut
function lifeless(B, S) {
  const way = c =>
    Math.max(
      ...c.joints.map(j =>
        Math.max(...S.frames.map(f => ang(qmul(qinv(f.W[B.J[j].parent] ?? [0, 0, 0, 1]), f.W[j])))),
      ),
    );
  if (S.natures?.body.kind === 'mech') return [];
  const L = Object.values(B.chains).filter(
      c => !c.sub && !c.ground && c.kind !== 'bit' && c.kind !== 'spine',
    ),
    dead = L.filter(c => way(c) < 5 && c.len > 0.15 * B.size);
  return dead.length && dead.length < 7
    ? [
        `TIP STILL ${dead.map(c => c.name).join(' ')} hardly move${dead.length > 1 ? '' : 's'}: a few degrees in the rows that matter make it alive`,
      ]
    : [];
}

// `A touches B [Ncm] [T|T-T] [for S]` und `A clear B [Ncm] [T-T]`: A und B sind Ketten, Gruppen, `CHAIN.tip`, body, figure, ein Ding oder floor.
// Gemessen wird der kleinste Abstand der Haut, bei einem Ding auch, wie tief etwas darin steckt
function close(B, S, e, P, floor, fail, good, lost = fail) {
  const [who, verb, what, ...rest] = e.a,
    use = `use: CHAIN|CHAIN.tip|body|figure ${verb} floor|THING|CHAIN [Ncm] [T|T-T]${verb === 'touches' ? ' [for SECONDS]' : ''}`;
  if (!what) return fail(use);
  // Wer gemeint ist: Punkte je Bild
  const side = (word, second) => {
    const tip = /\.tip$/.test(word),
      n = word.replace(/\.tip$/, '');
    if (second && n === 'floor' && !tip) return { floor: true };
    // Als Erstes gemeint ist ein Ding nur, wenn es in einer fertigen Datei steht: In einer Tabelle bewegen sich nur Ketten
    if ((second || S.bare) && B.things[n] && !tip) return { thing: B.things[n] };
    if (n === 'figure' && !tip) return { ids: B.J.map(j => j.i) };
    if (n === 'body' && !tip) return { ids: [B.body] };
    const one = B.chains[n] ?? B.chains[B.alias[n]],
      L = one ? [one] : pick(B, n, () => {});
    if (!L.length) return null;
    return tip ? { caps: L, chains: L } : { ids: L.flatMap(k => k.joints), chains: L };
  };
  const A = side(who, false),
    Z = side(what, true),
    names = `floor body figure ${[...Object.keys(B.things), ...Object.keys(B.chains)].join(' ')}`;
  if (!A || A.floor) return lost(`no chain "${who.replace(/\.tip$/, '')}": ${names.replace('floor ', '')}`);
  if (!Z) return lost(`no "${what}": ${names}`);
  // Maß, Zeit und Dauer in beliebiger Reihenfolge
  let tol = null,
    span = null,
    long = 0;
  for (let k = 0; k < rest.length; k++) {
    let m;
    if ((m = /^(\d*\.?\d+)cm$/.exec(rest[k])) && tol === null) tol = +m[1] / 100;
    else if (rest[k] === 'for' && verb === 'touches' && +rest[k + 1] > 0 && !long) long = +rest[++k];
    else if ((m = /^(\d*\.?\d+)(?:-(\d*\.?\d+))?$/.exec(rest[k])) && !span) span = [+m[1], +(m[2] ?? m[1])];
    else if (/^(start|end)$/.test(rest[k]) && !span) span = rest[k] === 'start' ? [0, 0] : [S.dur, S.dur];
    else return fail(/^(start|end|for|\d|\.)/.test(rest[k]) ? 'unexpected extra arguments' : use);
  }
  if (span && (span[1] < span[0] || span[1] > S.dur + 1e-5)) return fail('time must lie inside the clip');
  let I = S.frames.map((f, i) => i);
  if (span && span[0] === span[1]) {
    const at = S.times.reduce(
      (k, t, i) => (Math.abs(t - span[0]) < Math.abs(S.times[k] - span[0]) ? i : k),
      0,
    );
    I = [at];
  } else if (span) I = I.filter(i => S.times[i] >= span[0] - 1e-6 && S.times[i] <= span[1] + 1e-6);
  if (!I.length) return fail('no samples in time window');
  const pts = (Q, i) =>
      Q.thing
        ? corners(Q.thing).map(p => toFrame(Q.thing, S.frames[i], p))
        : Q.caps
          ? Q.caps.flatMap(c => capOf(B, c).map(v => skinned(B, S.frames[i], v)))
          : Q.ids.flatMap(j => P[i][j] ?? []),
    // Was beide gemeinsam haben, misst nicht gegen sich selbst
    // Eine Spitze misst auch nicht gegen das Glied, an dem sie sitzt, und das davor
    own =
      Z.ids && A.ids
        ? new Set(A.ids)
        : Z.ids && A.caps
          ? new Set(A.caps.flatMap(c => c.joints.slice(-2)))
          : null,
    other = Z.ids ? Z.ids.filter(j => !own?.has(j)) : null;
  if (
    (other && !other.length && !Z.caps) ||
    (Z.caps && A.caps && Z.caps.some(c => A.caps.includes(c))) ||
    (Z.caps && A.ids && Z.caps.every(c => c.joints.slice(-2).every(j => A.ids.includes(j))))
  )
    return fail(`${who} and ${what} are the same`);
  // Bei `clear` zählt nur die engste Stelle: Was weiter ist als der beste Fund bisher, muss niemand genau wissen
  let least = Infinity;
  const gap = i => {
    const parts = (Q, not = []) =>
      Q.ids ? Q.ids.filter(j => !not.includes(j)).map(j => P[i][j] ?? []) : [pts(Q, i)];
    const a = pts(A, i);
    let [d, deep] = [Infinity, 0];
    if (Z.floor) d = Math.min(...a.map(p => p[1])) - floor;
    else if (Z.thing)
      for (const q of a) {
        const p = toRest(Z.thing, S.frames[i], q),
          x = dist(p, nearest(Z.thing, p));
        if (inside(Z.thing, p)) [d, deep] = [0, Math.max(deep, x)];
        else d = Math.min(d, x);
      }
    else {
      const o = Z.caps ? [pts(Z, i)] : other.map(j => P[i][j] ?? []);
      d = apart(parts(A, Z.caps ? Z.caps.flatMap(c => c.joints.slice(-2)) : []), o, least);
      if (verb === 'clear') least = d;
    }
    if (Z.floor && d < 0) [d, deep] = [0, -d];
    return { i, d, deep };
  };
  // Punkte der Haut sagen nur, wie weit etwas weg ist, nie, dass es drinsteckt. Bei Nachbarn am selben Knochen sieht das auch `HIT` nicht:
  // Dort misst `clear` mit Kapseln, wie tief sie über die Ruhelage hinaus ineinander stecken
  const sinks = () => {
    if (A.caps || Z.caps) return null;
    const most = { over: 0 };
    for (const a of A.chains ?? [])
      for (const z of Z.chains ?? [])
        sunk(B, S.frames, a, z).forEach((q, i) => {
          if (q.over > most.over && (!span || I.includes(i))) Object.assign(most, { ...q, i });
        });
    return most.over ? most : null;
  };
  if (e.samplesOnly) return I.map(gap);
  const V = I.map(gap),
    lim = tol ?? 0.03 * B.size,
    most = tol === null ? 0.03 * B.size : Math.max(tol, 0.015 * B.size),
    at = q => r2(S.times[q.i]),
    one = I.length === 1,
    best = V.reduce((a, q) => (q.d + q.deep < a.d + a.deep ? q : a)),
    worst = V.reduce((a, q) => (q.d > a.d ? q : a)),
    deepest = V.reduce((a, q) => (q.deep > a.deep ? q : a));
  if (verb === 'clear') {
    // Frei: nie näher als das Maß, ohne Maß nie darin
    const need = tol ?? 0;
    if (deepest.deep > (tol === null ? 0.006 * B.size : 0))
      return fail(`${cm(deepest.deep)} deep inside at ${at(deepest)}`);
    const low = V.reduce((a, q) => (q.d < a.d ? q : a)),
      deep = tol && sinks();
    // Was da hilft, ist nachgerechnet: Der Körper und die Schritte ändern es, die Zahlen der beiden Ketten nicht
    if (deep)
      return fail(
        `about ${cm(deep.d)} deep inside at ${at(deep)}, where both start on one bone: their own numbers do not help, move \`body\` there (higher, turned away from it)${[...A.chains, ...Z.chains].some(c => c.ground) ? ' or make `lift` and `stride` smaller' : ''}`,
      );
    return low.d >= need
      ? good(`${cm(low.d)} at least${one ? '' : `, at ${at(low)}`}`)
      : fail(`${cm(low.d)} at ${at(low)}`);
  }
  // Berührt eine Kette etwas nur mit der Seite, sagt es die Antwort: Meist ist die Spitze gemeint
  const hint = q => {
    if (!A.chains || A.caps || !Z.thing || A.chains.length !== 1) return '';
    const [c] = A.chains,
      t = { caps: [c] },
      d = Math.min(
        ...pts(t, q.i)
          .map(p => toRest(Z.thing, S.frames[q.i], p))
          .map(p => (inside(Z.thing, p) ? 0 : dist(p, nearest(Z.thing, p)))),
      );
    return d > Math.max(q.d + 0.01 * B.size, 0.012 * B.size) && !c.ground
      ? `, with its side: the tip is ${cm(d)} away (\`expect ${who}.tip touches ${what}\`)`
      : '';
  };
  const ok = q => q.d <= lim && q.deep <= most,
    aim = () => onto(B, S, who, what, S.times[best.i], best.deep > most || !!span, best.deep > most),
    said = q => (q.deep > most ? `${cm(q.deep)} deep inside` : `${cm(q.d)} away`),
    fine = q => `${cm(q.d)}${q.deep > 0.004 * B.size ? `, ${cm(q.deep)} deep inside` : ''}`;
  if (long) {
    // So lange ohne Unterbrechung
    const dt = S.times[1] - S.times[0];
    let [run, top, from] = [0, 0, null];
    V.forEach(q => {
      run = ok(q) ? run + 1 : 0;
      if (run > top) [top, from] = [run, q];
    });
    const sec = Math.max(0, top - 1) * dt;
    return sec >= long - 0.5 * dt
      ? good(`${r2(sec)}s, until ${at(from)}${hint(from)}`)
      : fail(
          top
            ? `only ${r2(sec)}s without a break, until ${at(from)}`
            : `never, ${said(best)} at best, at ${at(best)}`,
        );
  }
  const contactResult = (q, message) => {
    const result = good(message);
    if (tol === null && A.caps && q.d > 0.003 && !Z.floor)
      result.review = `MOTION ${who} to ${what}: ${cm(q.d)} gap at ${at(q)} within default tolerance. For close contact specify 0.3cm after the target.`;
    return result;
  };
  if (span && !one) {
    const off = V.filter(q => !ok(q)),
      bad = off.length && off.reduce((a, q) => (q.d + q.deep > a.d + a.deep ? q : a));
    return bad
      ? fail(
          `${said(bad)} at ${at(bad)}${ok(best) ? `, it touches at ${at(best)}` : ''}${onto(B, S, who, what, S.times[(ok(best) ? bad : best).i], true, bad.deep > most)}`,
        )
      : contactResult(worst, `${fine(worst)} at most${hint(worst)}`);
  }
  const hit = V.find(ok);
  return hit
    ? contactResult(
        one ? hit : best,
        `${fine(one ? hit : best)}${one ? '' : ` at ${at(best)}`}${hint(one ? hit : best)}`,
      )
    : fail(`${said(best)}${one ? '' : ` at best, at ${at(best)}`}${aim()}`);
}

// expect PLACE touches floor|CHAIN [T] · PLACE.x|y|z <N|>N|A..B [T] · LEG planted · length A..B (Meter und Sekunden)
// Die Punkte eines Dings, gemessen wird an ihnen und nicht an seinem Kasten
const corners = it =>
  (it.corners ??= [...new Map(it.tris.flat().map(p => [p.map(v => v.toFixed(5)).join(), p])).values()]);

function answer(B, S, e, P, floor) {
  // `tentacle.tip.y` meint dasselbe wie `tentacle.y`: gemessen wird immer die Spitze
  if (/\.tip\.(x|y|z|low|top)$/.test(e.a[0]))
    e = { ...e, a: [e.a[0].replace('.tip.', '.'), ...e.a.slice(1)] };
  const [who, verb, x, when = 'any'] =
      /^(touches|planted|clear|still)$/.test(e.a[1]) || e.a[0] === 'length'
        ? e.a
        : [e.a[0], '', ...e.a.slice(1)],
    fail = m => ({ ok: false, line: `MISS ${e.line}: ${m}` }),
    good = m => ({ ok: true, line: `OK ${e.line}${m ? ': ' + m : ''}` }),
    // Kennt eine fertige Datei den Namen nicht, sagt das nichts über die Bewegung. In einer eigenen Tabelle ist es ein Tippfehler
    lost = m => (S.bare ? { ok: false, open: true, line: `NOT CHECKED ${e.line}: ${m}` } : fail(m)),
    range = w => {
      if (w === 'any' || w === undefined) return null;
      if (w === 'start') return [0, 0];
      if (w === 'end') return [S.dur, S.dur];
      const m = /^(\d*\.?\d+)(?:-(\d*\.?\d+))?$/.exec(w);
      return m && [+m[1], +(m[2] ?? m[1])];
    },
    fits = (s, v) => {
      let m = /^([<>])(-?\d*\.?\d+)$/.exec(s ?? '');
      if (m) return m[1] === '<' ? v < +m[2] : v > +m[2];
      m = /^(-?\d*\.?\d+)\.\.(-?\d*\.?\d+)$/.exec(s ?? '');
      if (m) return v >= +m[1] && v <= +m[2];
      m = /^\.\.(-?\d*\.?\d+)$/.exec(s ?? '');
      if (m) return v <= +m[1];
      m = /^(-?(?:\d+\.?\d*?|\.\d+))\.\.$/.exec(s ?? '');
      return m ? v >= +m[1] : null;
    };
  if (who === 'motion')
    return motion(B, S, e, {
      good,
      fail,
      lost,
      sample: (a, b) => close(B, S, { a: [a, 'touches', b], samplesOnly: true }, P, floor, fail, good, lost),
    });
  if (
    who === 'figure' &&
    e.a[1] === 'still' &&
    e.a[2] === 'last' &&
    e.a.length === 4 &&
    +e.a[3] > 0 &&
    +e.a[3] <= S.dur
  ) {
    const start = S.times.findIndex(t => t >= S.dur - Number(e.a[3]) - 1e-6);
    let far = 0;
    for (let i = start + 1; i < P.length; i++)
      for (let j = 0; j < P[i].length; j++)
        for (let k = 0; k < P[i][j].length; k++) far = Math.max(far, dist(P[i][j][k], P[start][j][k]));
    // 2 cm bei 1,7 m, größere Körper dürfen entsprechend mehr
    return far <= 0.012 * B.size ? good('moves ' + cm(far)) : fail('moves ' + cm(far));
  }
  const near = verb === 'touches' || verb === 'clear',
    it = S.bare && B.things[near ? who : who.replace(/\.(x|y|z|top|low)$/, '')];
  if (!near && verb !== 'still' && e.a.length > (who === 'length' ? 2 : 3))
    return fail('unexpected extra arguments');
  if (who === 'length') return fits(verb, S.dur) ? good(`${r2(S.dur)}s`) : fail(`it is ${r2(S.dur)}s`);
  const [, name, axis] = /^(.*?)(?:\.([xyz]|yaw|top|low))?$/.exec(near ? who.replace(/\.tip$/, '') : who),
    c = B.chains[name] ?? B.chains[B.alias[name]];
  if (verb === 'still') {
    // `body still 2-3`, `tail still last .3`, `figure still 1-2`: bewegt sich in der Zeit weniger als 2 cm bei 1,7 m
    const span = x === 'last' ? [S.dur - +e.a[3], S.dur] : range(x),
      L = who === 'figure' || who === 'body' || it ? null : pick(B, name, () => {});
    if (
      e.a.length !== (x === 'last' ? 4 : 3) ||
      !span ||
      !(span[1] > span[0]) ||
      span[0] < -1e-6 ||
      span[1] > S.dur + 1e-5
    )
      return fail('use: CHAIN|body|figure still T-T, or still last SECONDS, inside the clip');
    if (L && !L.length) return lost(`no chain "${name}": ${Object.keys(B.chains).join(' ')} body figure`);
    const ids = who === 'figure' ? null : new Set(L ? L.flatMap(k => k.joints) : [B.body]),
      I = S.frames.map((f, i) => i).filter(i => S.times[i] >= span[0] - 1e-6 && S.times[i] <= span[1] + 1e-6);
    let far = 0;
    if (it) {
      const V = I.map(i => corners(it).map(p => toFrame(it, S.frames[i], p)));
      for (const L of V) L.forEach((p, k) => (far = Math.max(far, dist(p, V[0][k]))));
      return far <= 0.012 * B.size ? good('moves ' + cm(far)) : fail('moves ' + cm(far));
    }
    for (const i of I)
      for (let j = 0; j < P[i].length; j++)
        if (!ids || ids.has(j))
          for (let k = 0; k < P[i][j].length; k++) far = Math.max(far, dist(P[i][j][k], P[I[0]][j][k]));
    return far <= 0.012 * B.size ? good('moves ' + cm(far)) : fail('moves ' + cm(far));
  }
  if (!c && !it && name !== 'body' && !(near && name === 'figure')) {
    // `leg2.lr`, `legs`, `tentacle*` wie in den Zeilen: Die Forderung gilt für jede dieser Ketten
    const L = pick(B, name, () => {}),
      each = L.map(k => ({
        k,
        r: answer(
          B,
          S,
          {
            ...e,
            a: [k.name + (axis ? '.' + axis : near && /\.tip$/.test(who) ? '.tip' : ''), ...e.a.slice(1)],
          },
          P,
          floor,
        ),
      })),
      bad = each.find(q => !q.r.ok),
      said = q => q.r.line.slice(q.r.line.indexOf(e.line) + e.line.length).replace(/^: /, '');
    if (!L.length)
      return lost(
        `no chain "${name}": ${[...Object.keys(B.things), ...Object.keys(B.chains)].join(' ')} body`,
      );
    return bad ? fail(`${bad.k.name} ${said(bad)}`) : good(said(each[0]));
  }
  if (near) return close(B, S, e, P, floor, fail, good, lost);
  const ids = c ? c.joints : [B.body],
    frames = w =>
      S.frames.map((f, i) => i).filter(i => !w || (S.times[i] >= w[0] - 1e-6 && S.times[i] <= w[1] + 1e-6));
  const timeArg = verb === 'planted' ? x : when;
  const interval = range(timeArg);
  if (timeArg && timeArg !== 'any' && (!interval || interval[1] < interval[0] || interval[1] > S.dur + 1e-5))
    return fail('time must lie inside the clip');
  if (interval && interval[0] === interval[1]) {
    const nearest = S.times.reduce(
      (k, t, i) => (Math.abs(t - interval[0]) < Math.abs(S.times[k] - interval[0]) ? i : k),
      0,
    );
    interval[0] = interval[1] = S.times[nearest];
  }
  if (interval && !frames(interval).length) return fail('no samples in time window');
  // `head.yaw -40..-30 .65`: wohin sich eine Kette in der Ebene gedreht hat, in Grad gegen ihre Ruhe, + nach links.
  // Gemessen am Drehgelenk der Rolle (`role X head GELENK y`), sonst am letzten Glied: Dort ist die ganze Drehung der Kette angekommen
  if (axis === 'yaw' && it) return fail('a thing has no yaw, use .x .y .z .top .low');
  if (axis === 'yaw') {
    if (fits(x, 0) === null) return fail('write <N, >N or A..B in degrees');
    const values = frames(interval).map(i => {
      const [dx, , dz] = qrot(S.frames[i].W[ids[c?.pivot ?? ids.length - 1]], [0, 0, 1]);
      return Math.atan2(dx, dz) / D;
    });
    const hit = interval ? values.every(v => fits(x, v)) : values.some(v => fits(x, v));
    return (hit ? good : fail)(`${r2(Math.min(...values))}..${r2(Math.max(...values))} degrees`);
  }
  if (axis) {
    const w = interval,
      k = 'xyz'.indexOf(axis),
      V = frames(w).map(i => {
        const f = S.frames[i];
        // Der höchste oder tiefste Punkt der Haut. Bei einem Ding zählt sonst sein eigener Nullpunkt
        if (k < 0) {
          const Y = (it ? corners(it).map(p => toFrame(it, f, p)) : ids.flatMap(j => P[i][j] ?? [])).map(
            p => p[1],
          );
          return axis === 'top' ? Math.max(...Y) : Math.min(...Y);
        }
        return (it ? toFrame(it, f, it.at) : c ? tipOf(B, c, f) : f.p[B.body])[k];
      }),
      hit = w ? V.every(v => fits(x, v)) : V.some(v => fits(x, v));
    if (fits(x, 0) === null) return fail('use <N, >N or A..B in metres');
    // Fehlt nur ein Millimeter, zeigt die Zahl so viele Stellen, dass man es sieht: Gerundet sähe sie sonst erfüllt aus
    const say = v => {
      for (const n of [1e2, 1e3, 1e4, 1e5])
        if (fits(x, Math.round(v * n) / n) === fits(x, v)) return Math.round(v * n) / n;
      return Math.round(v * 1e6) / 1e6;
    };
    return hit ? good() : fail(`it is ${say(Math.min(...V))}..${say(Math.max(...V))}`);
  }
  if (verb === 'planted') {
    const window = interval;
    if (x === 'any') return fail('use LEG planted [T-T] inside the clip');
    const indices = window ? frames(window) : frames(null);
    if (!indices.length) return fail('no samples in planted window');
    // Which corner of a flat sole is the lowest changes by rounding alone.
    // So follow the skin: whatever bears the foot in a frame must still be where it was at the start.
    const soles = indices.map(i => P[i][ids.at(-1)]);
    let d = 0;
    for (const sole of soles) {
      const bears = sole.reduce((y, p) => Math.min(y, p[1]), Infinity) + 1e-3 * B.size;
      sole.forEach((p, k) => p[1] <= bears && (d = Math.max(d, dist(p, soles[0][k]))));
    }
    return d < 0.02 * B.size ? good() : fail(`it moves ${cm(d)}`);
  }
  return fail(
    'use: CHAIN touches|clear floor|CHAIN|THING [T], CHAIN.y <N|>N|A..B [T], LEG planted, CHAIN still T-T, length A..B',
  );
}

// Wo Körper und Spitzen über die Zeit sind, in cm
export function pathBody(B, S, { names, step, times } = {}) {
  const resolve = raw => {
    if (raw === 'body') return [{ label: 'body', kind: 'body' }];
    const tip = /\.tip$/.test(raw),
      base = raw.replace(/\.tip$/, ''),
      exact = B.chains[base] ? base : B.alias[base];
    if (exact) return [{ label: raw, kind: 'chain', name: exact }];
    if (!tip && B.things[base]) return [{ label: base, kind: 'thing', thing: B.things[base] }];
    const group = pick(B, base, () => []);
    if (group?.length)
      return group.map(c => ({ label: tip ? `${c.name}.tip` : c.name, kind: 'chain', name: c.name }));
    throw new Error(
      `no chain "${raw}": body ${[...Object.keys(B.chains), ...Object.keys(B.things)].join(' ')}`,
    );
  };
  const cols = (
      names?.length
        ? names.flatMap(resolve)
        : [
            { label: 'body', kind: 'body' },
            ...Object.values(B.chains)
              .filter(
                c =>
                  !c.sub &&
                  !(c.kind === 'spine' && c.joints.includes(B.body) && Object.keys(B.chains).length > 1),
              )
              .map(c => ({ label: c.name, kind: 'chain', name: c.name })),
          ]
    ).slice(0, 12),
    n = Math.max(1, Math.round((step ?? Math.max(0.1, S.dur / 14)) / (S.times[1] - S.times[0]))),
    // Die Tabelle rechnet wie die Eingabe: x nach links, y hoch, z nach vorn
    // Wer nach einzelnen Zeiten fragt, bekommt Millimeter
    own = p =>
      [B.off(p), p[1] - (B.floor ?? 0), dot(p, B.fwd)].map(v => +(100 * v).toFixed(times ? 1 : 0)).join(','),
    at = times?.map(t =>
      S.times.reduce((k, x, i) => (Math.abs(x - t) < Math.abs(S.times[k] - t) ? i : k), 0),
    ),
    pos = (col, f) => {
      if (col.kind === 'body') return f.p[B.body];
      if (col.kind === 'thing') {
        const T = col.thing,
          ctr = [0, 1, 2].map(k => (T.lo[k] + T.hi[k]) / 2);
        return toFrame(T, f, ctr);
      }
      return tipOf(B, B.chains[col.name], f);
    },
    rows = S.frames
      .map((f, i) => ({ f, i }))
      .filter(q => (at ? at.includes(q.i) : q.i % n === 0 || q.i === S.frames.length - 1))
      .map(({ f, i }) => [r2(S.times[i]), ...cols.map(col => own(pos(col, f)))]);
  return [
    `${S.name} ${r2(S.dur)}s`,
    ['t', ...cols.map(c => c.label)].join(' '),
    ...rows.map(r => r.join(' ')),
  ].join('\n');
}

// Dasselbe in Worten zu den wichtigen Zeiten
export function tellBody(B, S, moments = 7) {
  const keys = (S.rows ?? []).map(r => r.t),
    T =
      keys.length >= 3 && keys.length <= moments
        ? keys
        : Array.from({ length: moments }, (_, i) => (i / (moments - 1)) * S.dur),
    feet = Object.values(B.chains).filter(c => c.kind === 'leg' && !c.sub),
    own = Object.values(B.chains).filter(c => !c.sub && c.kind !== 'leg'),
    rel = d => [dot(d, B.left), d[1], dot(d, B.fwd)],
    words = v => {
      const [x, y, z] = rel(v).map(q => Math.round(100 * q)),
        w = [];
      if (Math.abs(y) >= 1) w.push(`${Math.abs(y)}cm ${y > 0 ? 'up' : 'down'}`);
      if (Math.abs(z) >= 1) w.push(`${Math.abs(z)}cm ${z > 0 ? 'forward' : 'back'}`);
      if (Math.abs(x) >= 1) w.push(`${Math.abs(x)}cm ${x > 0 ? 'left' : 'right'}`);
      return w.join(' ') || 'as at rest';
    };
  return [
    `${S.name} ${r2(S.dur)}s, against the resting pose`,
    ...T.map(t => {
      const f = S.frames[Math.round((t / S.dur) * (S.frames.length - 1))],
        q = f.W[B.body],
        look = rel(qrot(q, B.fwd)),
        yaw = Math.round(Math.atan2(look[0], look[2]) / D),
        lean = Math.round(-Math.asin(clamp(look[1], -1, 1)) / D),
        // Ketten gegen den Körper, sonst sagt jede nur, wohin er geht
        parts = own.map(c => {
          const at = tipOf(B, c, f),
            still = add(f.p[B.body], qrot(q, sub(c.tip, B.J[B.body].rest))),
            v = qrot(qinv(q), sub(at, still));
          return len(v) > 0.03 * B.size ? `${c.name} tip ${words(v)}` : null;
        }),
        up = feet.filter(c => tipOf(B, c, f)[1] - c.tip[1] > 0.025 * B.size).map(c => c.name);
      return `  ${r2(t)}: body ${words(sub(f.p[B.body], B.J[B.body].rest))}${Math.abs(yaw) > 2 ? `, turned ${Math.abs(yaw)}° ${yaw > 0 ? 'left' : 'right'}` : ''}${Math.abs(lean) > 2 ? `, nose ${Math.abs(lean)}° ${lean > 0 ? 'down' : 'up'}` : ''}${parts.filter(Boolean).length ? '; ' + parts.filter(Boolean).join('; ') : ''}${up.length ? `; in the air: ${up.join(' ')}` : ''}`;
    }),
  ].join('\n');
}
