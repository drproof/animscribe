// Kontakte in der Posentabelle: `knee.r=floor`, `hand.l=floor`, `hand.l=Tisch`, `hand.r=chest`. Eine Zeile sagt nur, was wo aufliegt.
// Woher Hüfthöhe, Rumpfneigung und Handgelenk kommen, rechnet poses.js aus.
import { add, sub, mul, dot, cross, len, dist, norm, clamp, qaxis, qrot, qinv } from './math.js';
import { palmFrame } from './weapon.js';
import { apart, surface } from './expect.js';

const BODY = {
    chest: ['spine2', 'spine1', 'spine'],
    belly: ['spine', 'spine1', 'hips'],
    stomach: ['spine', 'spine1', 'hips'],
    head: ['head'],
    face: ['head'],
    'head.top': ['head'],
    'head.front': ['head'],
    neck: ['neck', 'head'],
    hip: ['hips'],
    hips: ['hips'],
    'knee.l': ['leg.l'],
    'knee.r': ['leg.r'],
    'leg.l': ['leg.l'],
    'leg.r': ['leg.r'],
    'arm.l': ['arm.l'],
    'arm.r': ['arm.r'],
    'shoulder.l': ['arm.l'],
    'shoulder.r': ['arm.r'],
    'elbow.l': ['elbow.l'],
    'elbow.r': ['elbow.r'],
  },
  RAD = Math.PI / 180,
  ease = u => u * u * (3 - 2 * u);
// Schützend über den Kopf, an die Stirn: Richtung nach außen, x zur Seite der Hand
const HEAD = { 'head.top': [0.4, 1, 0.4], 'head.front': [0.5, 0.5, 1] };
// Darüber kann die Hand streichen: `head.front:-5,0` und in der nächsten Zeile `head.front:6,1`
// Nur dort: Am Bauch sah dasselbe unnatürlich aus
export const SLIDES = ['head.front', 'face'];
export const slides = name => SLIDES.includes(name);
export const USE =
  'floor, floor:X,Z (cm), a part like Table or Table.left, or a body part: chest belly head head.top head.front face neck hip knee.l arm.l';

// Zusammenhängende Zeilen mit demselben Kontakt: Ankommen von t0 bis a, aufliegen bis b, lösen bis t1
export function phases(rows, dur) {
  const out = [];
  for (const limb of ['knee.r', 'knee.l', 'hand.r', 'hand.l']) {
    let now = null;
    rows.forEach((r, i) => {
      const c = r.on?.[limb];
      if (now && (!c || c.to !== now.to || (!slides(c.to) && String(c.at) !== String(now.at)))) {
        now.t1 = r.t;
        now = null;
      }
      if (c && now) {
        now.b = r.t;
        now.way.push({ t: r.t, at: c.at ?? now.way.at(-1).at });
      } else if (c)
        out.push(
          (now = {
            limb,
            side: limb.at(-1),
            ...c,
            ln: r.ln,
            a: r.t,
            b: r.t,
            t0: rows[i - 1]?.t ?? 0,
            row: r,
            way: [{ t: r.t, at: c.at ?? [0, 0] }],
          }),
        );
    });
    if (now) now.b = now.t1 = dur;
  }
  const knee = out.filter(q => /^knee/.test(q.limb));
  // Auf beide Knie geht es nacheinander, und beim Aufstehen kommt zuerst ein Fuß nach vorn
  for (const r of knee.filter(q => q.side === 'r')) {
    const l = knee.find(q => q.side === 'l' && q.a <= r.b && q.b >= r.a);
    if (!l) continue;
    if (l.a === r.a && r.a > 0) {
      r.a -= 0.45 * (r.a - r.t0);
      l.t0 = r.a;
    }
    if (l.b === r.b && r.t1 > r.b) {
      const gap = r.t1 - r.b;
      l.t1 = r.b += 0.45 * gap;
    }
  }
  for (const q of out) {
    const most = /^knee/.test(q.limb) ? 1.3 : 1;
    q.t0 = Math.max(q.t0, q.a - most);
    if (q.t1 > q.b) q.t1 = Math.min(q.t1, q.b + most);
    q.w = t =>
      t < q.a
        ? ease(clamp((t - q.t0) / (q.a - q.t0 || 1), 0, 1))
        : t > q.b
          ? 1 - ease(clamp((t - q.b) / (q.t1 - q.b || 1), 0, 1))
          : 1;
  }
  return out;
}

// Wo eine fertige Bewegung die Hand an den Kopf legt, etwa schützend oder erschrocken. Dort soll sie auch nach einer Änderung liegen.
// Jeder Kontakt merkt sich, wie die Hand zum Kopf steht, und wie weit sie heraus muss, damit sie nicht darin steckt
export function restsOnHead(M, S) {
  if (S.rests) return S.rests;
  const { head } = M.by,
    out = [],
    n = S.frames.length - 1,
    step = Math.max(1, Math.round(0.1 / (S.times[1] - S.times[0]))),
    idx = Array.from({ length: Math.floor(n / step) + 1 }, (_, k) => k * step);
  if (idx.at(-1) !== n) idx.push(n);
  for (const c of head ? ['l', 'r'] : []) {
    const h = M.by['hand.' + c],
      far = h && apart(M, 'hand.' + c, 'head');
    if (!far) continue;
    const ids = handIds(M, c),
      mid = L => mul(L.reduce(add, [0, 0, 0]), 1 / L.length),
      near = idx.map(i => {
        const f = S.frames[i];
        return dist(f.p[h.i], f.p[head.i]) > 0.9 * M.scale ? Infinity : far(f).d;
      }),
      on = near.map(d => d < 0.045 * M.scale);
    // Eine kurze Lücke gehört dazu
    on.forEach((v, k) => {
      if (!v && on[k - 1] && [1, 2].some(m => on[k + m])) on[k] = true;
    });
    for (let k = 0; k < idx.length; k++) {
      if (!on[k]) continue;
      let e = k;
      while (on[e + 1]) e++;
      const [a, b] = [S.times[idx[k]], S.times[idx[e]]];
      if (b - a > 0.3) {
        const L = Array.from({ length: e - k + 1 }, (_, m) => {
            const f = S.frames[idx[k + m]];
            return {
              f,
              t: S.times[idx[k + m]],
              up: [0, 0, 0],
              // Vom Kopf zur Hand, falls sie ganz darin steckt
              way: norm(sub(mid(skinAt(M, ids, f)), mid(skinAt(M, new Set([head.i]), f)))),
            };
          }),
          turn = (q, v) => qrot(qinv(q.f.W[head.i]), v);
        // Hebt sie dazwischen kurz ab, geht sie wieder heran
        const over = L.map((_, m) => Math.max(0, near[k + m] - 0.015 * M.scale)),
          part = [1, 2, 3, 2, 1];
        L.forEach((q, m) => {
          const [sum, all] = part.reduce(
            ([v, w], x, j) => {
              const d = over[m + j - 2];
              return d === undefined ? [v, w] : [v + x * d, w + x];
            },
            [0, 0],
          );
          q.up = mul(q.way, -sum / all);
        });
        // Heraus auf dem kürzesten Weg, über die Zeit weich, und noch einmal nachmessen
        for (let r = 0; r < 3; r++) {
          const more = L.map(q => {
            const g = far({ ...q.f, p: q.f.p.map((p, i) => (ids.has(i) ? add(p, q.up) : p)) });
            return g.d > -0.006 * M.scale
              ? [0, 0, 0]
              : mul(norm(add(g.out ?? q.way, mul(q.way, 0.5))), -g.d + 0.001 * M.scale);
          });
          if (!more.some(v => len(v))) break;
          const local = more.map((v, m) => turn(L[m], v)),
            most = m => Math.max(...[-1, 0, 1].map(x => len(more[m + x] ?? [0, 0, 0])));
          L.forEach((q, m) => {
            const sum = [-2, -1, 0, 1, 2].reduce(
              (v, x) => add(v, mul(local[m + x] ?? [0, 0, 0], x ? 1 / Math.abs(x) : 1.5)),
              [0, 0, 0],
            );
            if (len(sum) > 1e-9) q.up = add(q.up, qrot(q.f.W[head.i], mul(norm(sum), most(m))));
          });
        }
        const out1 = L.map(q => ({ t: q.t, up: turn(q, q.up), way: turn(q, q.way) }));
        out.push({ side: c, limb: 'hand.' + c, a, b, out: out1 });
      }
      k = e;
    }
  }
  return (S.rests = out);
}

// Geduckt, und die Hand liegt nur am Ohr: Das sieht nicht nach Schutz aus
export function ducksBeside(M, S, q) {
  const { head, hips } = M.by,
    L = q.keep.out.filter(x => {
      const f = S.frames[Math.round((x.t / S.dur) * (S.frames.length - 1))];
      return f.p[hips.i][1] < 0.8 * hips.rest[1] && qrot(f.W[head.i], [0, 0, 1])[1] < -0.15 && q.w(x.t) > 0.9;
    });
  return (
    L.length > 3 && L.filter(x => x.way[1] < 0.6 * Math.hypot(x.way[0], x.way[2])).length > 0.6 * L.length
  );
}

// Kommt die Hand hier am eigenen Körper an? Dann ist das kein Schlag, der ausholt und durchzieht
export const settles = (M, S, limb, t) =>
  (S.touch ?? restsOnHead(M, S)).some(
    q =>
      q.limb === limb && (q.body || q.keep || q.out) && t > (q.t0 ?? q.a) - 0.25 && t < (q.t1 ?? q.b) + 0.25,
  );

// Lag die Hand in der Bewegung darunter am Kopf und hebt sie sich jetzt ab, weil jemand für sie eigene Zahlen geschrieben hat?
export function leftHead(M, S) {
  const out = [];
  for (const q of S.touch ?? []) {
    if (!q.keep || !q.auto) continue;
    const far = apart(M, q.limb, 'head');
    let most = 0,
      at = 0,
      time = 0;
    for (let t = q.a + 0.1; t <= q.b - 0.1; t += 0.1) {
      if (q.w(t) > 0.9 || S.touch.some(x => !x.auto && x.limb === q.limb && t > x.t0 && t < x.t1)) continue;
      const d = far(S.frames[Math.round((t / S.dur) * (S.frames.length - 1))]).d;
      if (d > 0.055 * M.scale) time += 0.1;
      if (d > most) [most, at] = [d, t];
    }
    if (time > 0.25 && most > 0.08 * M.scale) out.push({ limb: q.limb, a: q.a, b: q.b, most, at });
  }
  return out;
}

// Haut in einem Bild der Posentabelle
export const skinAt = (M, ids, f) => surface(M).skin(ids).at(f);
export const handIds = (M, c) =>
  new Set([M.by['hand.' + c].i, ...M.nodes.filter(n => n.finger?.c === c).map(n => n.i)]);
export const kneeIds = (M, c) => new Set([M.by['leg.' + c].i, M.by['knee.' + c].i]);

// Wie dick das Knie vor seinem Gelenk ist: so hoch liegt es über dem Boden
export function kneeSize(M, c) {
  const k = M.by['knee.' + c],
    L = surface(M).skin(kneeIds(M, c)),
    f = { p: M.nodes.map(n => n.rest), W: M.nodes.map(() => [0, 0, 0, 1]) },
    P = L.at(f)
      .map(p => sub(p, k.rest))
      .filter(v => Math.abs(v[1]) < 0.06 * M.scale);
  return P.length ? Math.max(...P.map(v => v[2])) : 0.05 * M.scale;
}

// Wo die Hand den eigenen Körper berührt: Punkt auf der Haut am Gelenk, Richtung nach außen, Richtung der Finger
// shift: cm daneben, zur linken Seite der Figur und nach oben. Am Kopf geht es um ihn herum
export function bodySpot(M, name, c, place, shift = [0, 0]) {
  const n = (BODY[name] ?? []).map(k => M.by[k]).find(Boolean);
  if (!n) return null;
  const s = M.scale,
    out = c === 'l' ? 1 : -1,
    limb = /^(knee|leg|arm|shoulder|elbow)/.test(name),
    kid = M.nodes.find(k => k.fig && k.parent === n.i && /^(knee|elbow|hand|neck|spine)/.test(k.name)),
    to = kid?.rest ?? add(n.rest, [0, 0.1 * s, 0]),
    along = norm(sub(to, n.rest)),
    far =
      place ??
      { chest: 0.1, 'knee.l': 0.9, 'knee.r': 0.9, 'shoulder.l': 0.15, 'shoulder.r': 0.15 }[name] ??
      0.5,
    mid = /^(head|face)/.test(name)
      ? null
      : add(n.rest, mul(sub(to, n.rest), /^hips?$/.test(name) ? 0.1 : far)),
    skin = L => {
      const f = { p: M.nodes.map(k => k.rest), W: M.nodes.map(() => [0, 0, 0, 1]) },
        P = surface(M)
          .skin(new Set(L.map(k => k.i)))
          .at(f);
      // Ohne sichtbare Haut zählen die Kapseln der Gelenke
      return P.length
        ? P
        : L.flatMap(k => (k.hull ?? k.samples ?? []).map(q => add(add(k.rest, q.p), [0, 0, q.r ?? 0])));
    },
    P = skin([n, ...(limb ? [] : M.nodes.filter(k => /^(spine\d?|hips)$/.test(k.name)))]),
    H = mid ? [] : skin([n]),
    from = mid ?? [0, 1, 2].map(k => (Math.min(...H.map(p => p[k])) + Math.max(...H.map(p => p[k]))) / 2),
    d0 = norm(
      name === 'head'
        ? [out, 0.15, 0.35]
        : HEAD[name]
          ? HEAD[name].map((v, k) => (k ? v : v * out))
          : /^hips?$/.test(name)
            ? [out, 0, 0.25]
            : /^(arm|shoulder|elbow)/.test(name)
              ? sub([0, 0, 1], mul(along, along[2]))
              : [0, 0, 1],
    ),
    round9 = 0.09 * s,
    d = mid
      ? d0
      : norm(
          qrot(
            qaxis([0, 1, 0], shift[0] / 100 / round9 / RAD),
            qrot(qaxis(norm(cross(d0, [0, 1, 0])), shift[1] / 100 / round9 / RAD), d0),
          ),
        ),
    // Beide Hände auf der Brust liegen nebeneinander, nicht ineinander
    at = add(
      /^(chest|belly|stomach)$/.test(name) ? add(from, [0.035 * s * out, 0, 0]) : from,
      mid ? [shift[0] / 100, shift[1] / 100, 0] : [0, 0, 0],
    ),
    pick = r =>
      (mid ? P : H).filter(p => {
        const v = sub(p, at);
        return dot(v, d) > 0 && len(sub(v, mul(d, dot(v, d)))) < r;
      });
  let L = [];
  for (let r = 0.025 * s; r < 0.2 * s && !L.length; r *= 1.4) L = pick(r);
  const deep = L.length ? Math.max(...L.map(p => dot(sub(p, at), d))) : 0.1 * s,
    fingers = limb
      ? /^(knee|leg)/.test(name)
        ? along
        : cross(d, mul([0, 1, 0], out))
      : name === 'head'
        ? [0, 0.8, -0.5]
        : /^head\./.test(name)
          ? // Über den Schädel zeigen die Finger nach hinten innen, an der Stirn zur anderen Seite
            name === 'head.top'
            ? [-0.5 * out, 0, -1]
            : [-out, 0.35, 0]
          : /^hips?$/.test(name)
            ? [0, -0.7, 0.7]
            : [-out, name === 'face' ? 0.8 : 0.5, 0];
  const round = /^(arm|shoulder|elbow)/.test(name) && { along, mid: sub(at, n.rest), r: deep },
    ids = new Set(
      M.nodes.filter(k => k.fig && beside(name).test(k.name) && !/^(hand|clav)/.test(k.name)).map(k => k.i),
    );
  return { n, p: sub(add(at, mul(d, deep)), n.rest), d, o: norm(fingers), ids, round };
}

export const isPlace = name => name in BODY;
// Die Körperteile rund um die Stelle, an der die Hand liegt
export function beside(name) {
  const [, part, c = ''] = /^([a-z]+)(\.[lr])?$/.exec(name.replace(/^head\..*/, 'head')) ?? [];
  if (/^(knee|leg)$/.test(part)) return RegExp(`^(leg|knee)\\${c}$`);
  if (/^(arm|shoulder|elbow)$/.test(part)) return RegExp(`^(arm|elbow|clav)\\${c}$`);
  if (/^(head|face|neck)$/.test(part)) return /^(head|neck\d?|jaw)$/;
  if (/^hips?$/.test(part)) return /^(hips|spine|leg\.[lr])$/;
  return /^(spine\d?|hips|neck\d?|clav\.[lr])$/;
}

// Platz an einem festen Teil: die Seite, die der Schulter am nächsten ist, oder die genannte
export function partSpot(M, name, from) {
  const [, id, face] = /^(.*?)(?:\.(top|left|right|front|back|bottom))?$/.exec(name),
    n = M.by[id];
  if (!n?.geo?.ext || n.fig) return null;
  const R = n.R ?? [0, 0, 0, 1],
    mid = add(n.rest, qrot(R, n.geo.off ?? [0, 0, 0])),
    x = qrot(qinv(R), sub(from, mid)),
    e = n.geo.ext,
    ways = { left: [0, 1], right: [0, -1], top: [1, 1], bottom: [1, -1], front: [2, 1], back: [2, -1] },
    // Was niedriger ist als die Brust, etwa ein Tisch, trägt die Hand oben. An einer Wand liegt sie an der Seite
    above = qrot(R, [0, 1, 0])[1] > 0.9 && x[1] > e[1],
    [k, m] = face
      ? ways[face]
      : above
        ? ways.top
        : Object.values(ways)
            .filter(([k]) => k !== 1)
            .concat([[1, 1]])
            .reduce((a, b) => (b[1] * x[b[0]] - e[b[0]] > a[1] * x[a[0]] - e[a[0]] ? b : a)),
    room = Math.min(0.07 * M.scale, 0.5 * Math.min(...e.filter((_, i) => i !== k))),
    at = x.map((v, i) =>
      i === k ? m * e[k] : clamp(v, -e[i] + Math.min(room, e[i]), e[i] - Math.min(room, e[i])),
    ),
    d = [0, 0, 0];
  d[k] = m;
  return { S: add(mid, qrot(R, at)), d: qrot(R, d) };
}

// Die flache Hand: Achsen in der Hand und wie weit der Handteller vom Gelenk entfernt ist
export function flatHand(M, c) {
  const f = palmFrame(M.by, c, M.scale, 0, M.external);
  return { out: f.out, palm: f.palm, along: f.along, up: f.skin + 0.004 * M.scale };
}
// Auf einer flachen Hand liegen auch die Finger auf. Der Daumen geht zur Seite, sonst steht die Hand auf seiner Spitze
export function flatFingers(M, c) {
  const F = flatHand(M, c),
    hand = M.by['hand.' + c],
    f = { p: M.nodes.map(k => k.rest), W: M.nodes.map(() => [0, 0, 0, 1]) },
    high = L => Math.max(...L.map(v => dot(sub(v, hand.rest), F.palm))),
    skin = L => skinAt(M, new Set(L.map(n => n.i)), f),
    palm = skin([hand]),
    out = new Map(),
    all = M.nodes.filter(n => n.finger?.c === c);
  if (palm.length < 6 || !all.length) return out;
  const to = high(palm);
  for (const n of all.filter(n => /1$/.test(n.name.split('.')[0]))) {
    const name = n.name.replace(/1(\..*)?$/, ''),
      chain = all.filter(k => k.name.startsWith(name)),
      // Der Daumenballen gehört zur Handfläche, gezählt werden die Glieder danach
      P = skin(chain.slice(1));
    if (P.length < 4) continue;
    const way = norm(sub(chain.at(-1).rest, n.rest)),
      ax = cross(way, F.palm);
    if (len(ax) < 1e-3) continue;
    const at = deg => high(P.map(v => add(n.rest, qrot(qaxis(norm(ax), deg), sub(v, n.rest)))));
    let [lo, hi] = [-65, 25];
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2;
      if (at(m) > to) hi = m;
      else lo = m;
    }
    out.set(n.i, qaxis(norm(ax), lo));
  }
  return out;
}
// Der Name eines Ortes, wie ihn eine Spalte versteht: ein festes Teil, der Boden oder ein Körperteil
export function placeName(M, name) {
  if (!name) return null;
  if (/^spine[12]$/.test(name)) return 'chest';
  if (name === 'spine') return 'belly';
  if (name === 'hips') return 'hip';
  if (name in BODY || name === 'floor') return name;
  const n = M.by[name];
  return n && !n.fig && !n.finger && n.geo?.ext ? name : null;
}
