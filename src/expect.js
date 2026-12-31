// Forderungen aus der Aufgabe als Zeile: `expect fist.l touches Sack .6`. Gemessen wird, was man sieht: die Haut mit ihren Gewichten
// und die genaue Form der Teile, auch zwischen zwei Bildern. So muss niemand ein eigenes Messskript schreiben.
import { add, sub, mul, dot, cross, len, norm, dist, qmul, qinv, qrot, clamp, mix, D } from './math.js';
import { roundCone } from './shapes.js';
import { worldAnchor } from './joints.js';
import { ANCH } from './parse.js';
import { beside, bodySpot, flatHand, isPlace } from './touch.js';

const USE =
    'use: expect WHO touches|clear|still|planted|above|near|speed|tilt ... [TIME], expect WHO.x|y|z|top|low <N or >N or LO..HI [TIME], expect stands [TIME], expect length LO..HI; TIME = 1.2, 1-2, start, end, last .3',
  VERBS = ['touches', 'near', 'clear', 'still', 'above', 'planted', 'speed', 'tilt'];
const size = s => {
  const q = /^(-?[\d.]+)(cm|m)?$/.exec(s ?? '');
  return q && Number.isFinite(+q[1]) ? +q[1] * (q[2] === 'cm' ? 0.01 : 1) : null;
};
function bounds(s) {
  let q = /^([<>])=?(.+)$/.exec(s ?? '');
  if (q && size(q[2]) !== null) return q[1] === '<' ? [-Infinity, size(q[2])] : [size(q[2]), Infinity];
  q = /^(-?(?:\d+\.?\d*?|\.\d+)(?:cm|m)?)\.\.(-?[\d.]+(?:cm|m)?)$/.exec(s ?? '');
  if (q && size(q[1]) !== null && size(q[2]) !== null) return [size(q[1]), size(q[2])];
  // Offen nach einer Seite: `..-.4` und `1.3..`
  q = /^\.\.(-?[\d.]+(?:cm|m)?)$|^(-?(?:\d+\.?\d*?|\.\d+)(?:cm|m)?)\.\.$/.exec(s ?? '');
  if (q?.[1] && size(q[1]) !== null) return [-Infinity, size(q[1])];
  return q?.[2] && size(q[2]) !== null ? [size(q[2]), Infinity] : null;
}
// Liest eine Zeile. `place` und `both` kommen aus parse.js, damit Orte und .lr überall gleich geschrieben werden
export function parseExpect(tok, { fail, place, both }) {
  const t = [...tok],
    e = { text: tok.join(' ') };
  // Die Zeit steht am Ende
  const last = t.at(-1);
  if (last === 'end' || last === 'start') {
    e.when = last;
    t.pop();
  } else if (t.length > 2 && ['last', 'first'].includes(t.at(-2)) && size(last) > 0) {
    e.when = t.at(-2);
    e.s = size(last);
    t.splice(-2);
  } else {
    const q = /^([\d.]+)-([\d.]+)$/.exec(last ?? '');
    if (q) {
      e.when = [+q[1], +q[2]];
      if (!(e.when[1] >= e.when[0])) fail('expect: the time range must ascend');
      t.pop();
    } else if (
      t.length > 2 &&
      /^\d*\.?\d+$/.test(last ?? '') &&
      !['for', 'touches', 'near'].includes(t.at(-2))
    ) {
      e.when = +last;
      t.pop();
    }
  }
  if (t.at(-1) === 'at') t.pop();
  const many = s => s.split(',').flatMap(n => both({ feet: 'foot.lr', hands: 'hand.lr' }[n] ?? n));
  if (t[0] === 'stands' && t.length === 1) return { ...e, verb: 'stands' };
  if (t[0] === 'length') {
    e.range = bounds(t[1]) ?? fail(USE);
    return { ...e, verb: 'length' };
  }
  // `morph.jawOpen >.4 .8`, `index.r.bend <25 2.9`, `head.yaw -15..15 2.2`: Gewicht 0 bis 1, Grad, Grad
  if (/^(morph\.[\w.-]+|head\.(?:yaw|pitch)|(thumb|index|middle|ring|pinky)\.[lr]\.bend)$/.test(t[0])) {
    if (t.length !== 2 || !bounds(t[1]) || /m$/.test(t[1]))
      fail(`expect ${t[0]}: write a range without unit, like <25, >.4 or -15..15, then a time or a span`);
    return { ...e, verb: 'expression', channel: t[0], range: bounds(t[1]) };
  }
  const axis = /^(.+)\.(x|y|z|top|low)$/.exec(t[0] ?? '');
  if (axis && bounds(t[1])) {
    if (t.length > 2) fail(`expect: unknown "${t[2]}"; ${USE}`);
    return { ...e, verb: 'value', who: many(axis[1]), axis: axis[2], range: bounds(t[1]) };
  }
  // `expect still last .3` meint die ganze Figur
  if (VERBS.includes(t[0])) t.unshift('figure');
  if (!VERBS.includes(t[1])) fail(t[1] ? `expect: unknown "${t[1]}"; ${USE}` : USE);
  e.who = many(t[0]);
  e.verb = t[1];
  let i = 2;
  if (['touches', 'near', 'clear', 'above'].includes(e.verb)) {
    if (!t[i]) fail(USE);
    e.what =
      /^[-+.\d]/.test(t[i]) || /[+@]|\.(top|bottom|left|right|front|back|center)$/.test(t[i])
        ? { at: place(t[i]) }
        : { name: t[i] };
    i++;
  }
  if (e.verb === 'speed') e.range = bounds(t[i++]) ?? fail('use: expect WHO speed >2 [TIME] (m/s)');
  else if (e.verb === 'tilt') e.range = bounds(t[i++]) ?? fail('use: expect WHO tilt <15 [TIME] (degrees)');
  else if (/^[\d.]+c?m$/.test(t[i] ?? '')) e.max = size(t[i++]);
  else if (size(t[i]) !== null)
    fail(
      `expect: write the distance with its unit, ${t[i]}m or ${+(size(t[i]) * 100).toFixed(1)}cm (a plain number is a time)`,
    );
  if (e.verb === 'near' && e.max === undefined) fail('use: expect WHO near WHAT 5cm [TIME]');
  if (t[i] === 'for') {
    e.for = size(t[i + 1]) ?? fail('use: ... for SECONDS');
    i += 2;
  }
  if (i < t.length) fail(`expect: unknown "${t[i]}"; ${USE}`);
  return e;
}

const r2 = v => String(+v.toFixed(2)),
  cm = v => +(v * 100).toFixed(1) + 'cm';

// Nächster Punkt eines Dreiecks
function toTri(p, a, b, c) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(p, a),
    d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dist(p, a);
  const bp = sub(p, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dist(p, b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return dist(p, add(a, mul(ab, d1 / (d1 - d3 || 1))));
  const cp = sub(p, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dist(p, c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return dist(p, add(a, mul(ac, d2 / (d2 - d6 || 1))));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return dist(p, add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6 || 1))));
  const n = cross(ab, ac),
    l = len(n);
  return l < 1e-14 ? dist(p, a) : Math.abs(dot(ap, n)) / l;
}
// Wie oft das Netz den Punkt umschließt: deutlich über einem halben Mal heißt innen
function winding(p, P, T) {
  // Läuft je Abfrage viele tausend Mal, deshalb Zahlen statt Vektoren
  let w = 0;
  const [x, y, z] = p;
  for (const [i, j, k] of T) {
    const a = P[i],
      b = P[j],
      c = P[k],
      a0 = a[0] - x,
      a1 = a[1] - y,
      a2 = a[2] - z,
      b0 = b[0] - x,
      b1 = b[1] - y,
      b2 = b[2] - z,
      c0 = c[0] - x,
      c1 = c[1] - y,
      c2 = c[2] - z,
      A = Math.sqrt(a0 * a0 + a1 * a1 + a2 * a2),
      B = Math.sqrt(b0 * b0 + b1 * b1 + b2 * b2),
      C = Math.sqrt(c0 * c0 + c1 * c1 + c2 * c2);
    w += Math.atan2(
      a0 * (b1 * c2 - b2 * c1) + a1 * (b2 * c0 - b0 * c2) + a2 * (b0 * c1 - b1 * c0),
      A * B * C +
        (a0 * b0 + a1 * b1 + a2 * b2) * C +
        (b0 * c0 + b1 * c1 + b2 * c2) * A +
        (c0 * a0 + c1 * a1 + c2 * a2) * B,
    );
  }
  return Math.abs(w / (2 * Math.PI));
}

// Die sichtbare Oberfläche, nach Gelenken getrennt
export function surface(M) {
  if (M.surface) return M.surface;
  const { nodes, by } = M,
    skins = [
      ...(M.figureSkin ? [M.figureSkin] : []),
      ...M.skins.filter(s => s.mesh).map(s => s.mesh),
      ...(M.external?.meshes ?? []).map(m => ({ ...m, J: m.J.map(r => r.map(k => by[k].i)) })),
    ].map(m => ({
      m,
      on: m.on,
      own: m.J.map((r, i) => r[m.W[i].reduce((b, w, k) => (w > m.W[i][b] ? k : b), 0)]),
    }));
  const cache = new Map(),
    gear = new Set(nodes.filter(n => n.finger || /^(hand|elbow)\./.test(n.name)).map(n => n.i));
  // Haut aller Gelenke in `ids`
  function skin(ids) {
    const key = [...ids].sort((a, b) => a - b).join();
    if (cache.has(key)) return cache.get(key);
    const pts = [],
      tris = [];
    for (const { m, own, on } of skins) {
      const at = new Map();
      own.forEach((n, i) => {
        // Was die Figur in der Hand trägt, ist nicht ihre Hand
        if (!ids.has(n) || (on && gear.has(n))) return;
        at.set(i, pts.length);
        pts.push({
          n,
          on,
          k: m.J[i].flatMap((j, q) =>
            m.W[i][q] > 0 ? [{ j, w: m.W[i][q], p: sub(m.pos[i], nodes[j].rest) }] : [],
          ),
        });
      });
      const add3 = (a, b, c) => {
        if (at.has(a) && at.has(b) && at.has(c)) tris.push([at.get(a), at.get(b), at.get(c)]);
      };
      if (Array.isArray(m.idx[0])) for (const T of m.idx) add3(...T);
      else for (let q = 0; q + 2 < m.idx.length; q += 3) add3(m.idx[q], m.idx[q + 1], m.idx[q + 2]);
    }
    const r = {
      pts,
      tris,
      at: f =>
        pts.map(v => {
          let x = 0,
            y = 0,
            z = 0;
          // Läuft je Bild über jeden Punkt der Haut: `qrot` ausgeschrieben, ohne neue Listen
          for (let i = 0; i < v.k.length; i++) {
            const { j, w, p } = v.k[i],
              q = f.W[j],
              o = f.p[j],
              tx = 2 * (q[1] * p[2] - q[2] * p[1]),
              ty = 2 * (q[2] * p[0] - q[0] * p[2]),
              tz = 2 * (q[0] * p[1] - q[1] * p[0]);
            x += w * (o[0] + (p[0] + q[3] * tx + q[1] * tz - q[2] * ty));
            y += w * (o[1] + (p[1] + q[3] * ty + q[2] * tx - q[0] * tz));
            z += w * (o[2] + (p[2] + q[3] * tz + q[0] * ty - q[1] * tx));
          }
          return [x, y, z];
        }),
    };
    cache.set(key, r);
    return r;
  }
  return (M.surface = { skin });
}

const HANDS = n => /^(hand|fist|palm)\.[lr]$/.exec(n);
// Was ein Name meint: ein Gelenk mit seinem Stück Haut, eine Gruppe oder ein Teil
function thing(M, name) {
  const { nodes, by } = M,
    fig = f => new Set(nodes.filter(n => (n.fig || n.finger) && f(n)).map(n => n.i)),
    body = (ids, node) => ({ name, ids, node, skin: surface(M).skin(ids) });
  if (name === 'figure' || name === 'body') {
    const r = body(
      fig(() => true),
      by.hips ?? nodes.find(n => n.fig),
    );
    return r.skin.pts.length ? r : null;
  }
  let q = /^arms?(?:\.([lr]))?$/.exec(name);
  if (q && (name === 'arms' || name.startsWith('arms.')))
    return body(
      fig(n =>
        n.finger
          ? !q[1] || n.finger.c === q[1]
          : new RegExp(`^(arm|elbow|hand)\\.${q[1] ?? '[lr]'}$`).test(n.name),
      ),
      by['hand.' + (q[1] ?? 'r')],
    );
  q = HANDS(name);
  const n = by[q ? 'hand.' + name.at(-1) : name];
  // Dieselben Wörter wie in der Posentabelle: belly, chest, face
  if (!n && isPlace(name)) {
    const near = beside(name),
      r = body(
        fig(k => near.test(k.name)),
        bodySpot(M, name, 'r')?.n,
      );
    return r.node && r.skin.pts.length ? r : null;
  }
  if (!n) return null;
  // Die Spitze einer Waffe ist nur ein Punkt
  if (n.blade)
    return { name, part: n, node: n, all: [{ ...n, samples: [{ p: [0, 0, 0], r: 0 }], sdf: len }] };
  if (!n.fig && !n.finger) {
    // Ein Teil mit allem, was fest daran sitzt
    const all = nodes.filter(k => {
      for (let i = k.i; i >= 0; i = nodes[i].parent) if (i === n.i) return !k.fig;
      return false;
    });
    return { name, part: n, node: n, all: all.filter(k => k.samples?.length) };
  }
  const ids = new Set([n.i]);
  if (q) for (const k of nodes) if (k.finger?.c === name.at(-1)) ids.add(k.i);
  if (/^foot\./.test(name) && by['toe.' + name.at(-1)]) ids.add(by['toe.' + name.at(-1)].i);
  const r = body(ids, n);
  // Manchem Rumpfknochen gehört kein Punkt der Haut allein. Dann ist die Stelle gemeint, an der er sitzt: die Nachbarn darüber und darunter
  if (!r.skin.tris.length && /^(hips|spine\d?|chest|neck)$/.test(name))
    for (const step of [
      k => nodes[k.parent],
      k => nodes.find(o => o.fig && o.parent === k.i && /^(spine|neck)/.test(o.name)),
    ]) {
      let k = step(n);
      while (k?.fig && !surface(M).skin(new Set([k.i])).tris.length) k = step(k);
      if (k?.fig) ids.add(k.i);
    }
  return ids.size > 1 && !r.skin.tris.length ? body(ids, n) : r;
}
const field = n => n.sdf ?? (p => Math.min(...(n.segs ?? []).map(q => roundCone(p, q.a, q.b, q.ra, q.rb))));

// Abstand zweier Dinge in einer Haltung: negativ heißt, so tief steckt das eine im anderen
function gap(M, A, B, f, deepOnly, rest, some = 150) {
  if (!A.part && B.part) {
    const P = A.skin.at(f);
    let d = Infinity,
      who = null;
    for (const n of B.all) {
      const q = qinv(qmul(f.W[n.i], n.R)),
        s = field(n),
        o = f.p[n.i],
        far = (n.far_ ??= Math.max(...n.samples.map(x => len(x.p) + x.r)));
      P.forEach((p, i) => {
        if (dist(p, o) - far > Math.min(d, deepOnly ? 0 : Infinity)) return;
        const v = s(qrot(q, sub(p, o)));
        if (v < d) [d, who] = [v, A.skin.pts[i]];
      });
      // Kleine Teile treffen auch mitten in ein großes Dreieck
      if (d > 0 && !deepOnly) {
        const Q = qmul(f.W[n.i], n.R),
          lo = [0, 1, 2].map(k => P.reduce((m, p) => Math.min(m, p[k]), Infinity)),
          hi = [0, 1, 2].map(k => P.reduce((m, p) => Math.max(m, p[k]), -Infinity)),
          wide = A.skin.tris.map(([a, b, e]) => dist(P[a], P[b]) + dist(P[a], P[e]));
        for (const x of n.samples) {
          const c = add(o, qrot(Q, x.p));
          // Die meisten Punkte eines großen Teils sind weit weg vom ganzen Stück Haut
          if (len(c.map((v, k) => Math.max(0, lo[k] - v, v - hi[k]))) - x.r > d) continue;
          for (let j = 0; j < A.skin.tris.length; j++) {
            const [a, b, e] = A.skin.tris[j];
            if (dist(P[a], c) - x.r - wide[j] > d) continue;
            const v = toTri(c, P[a], P[b], P[e]) - x.r;
            if (v < d) [d, who] = [Math.max(0, v), A.skin.pts[a]];
          }
        }
      }
    }
    return { d, who };
  }
  if (A.part && !B.part) return gap(M, B, A, f, deepOnly, rest, some);
  if (A.part && B.part) {
    let d = Infinity,
      who = null;
    for (const [X, Y] of [
      [A, B],
      [B, A],
    ])
      for (const n of X.all)
        for (const m of Y.all) {
          const q = qinv(qmul(f.W[m.i], m.R)),
            s = field(m);
          for (const x of n.samples) {
            const v = s(qrot(q, sub(add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), x.p)), f.p[m.i]))) - x.r;
            if (v < d) [d, who] = [v, { n: X === A ? n.i : m.i }];
          }
        }
    return { d, who };
  }
  // Haut gegen Haut. Was zu beiden gehört, zählt nur auf der ersten Seite, und am Ansatz liegt der Oberarm immer am Rumpf.
  if ([...A.ids].some(i => B.ids.has(i))) {
    const ids = new Set([...B.ids].filter(i => !A.ids.has(i)));
    B = { ...B, ids, skin: surface(M).skin(ids) };
  }
  if (A.ids.size > 1)
    A = {
      ...A,
      ids: (A.free ??= new Set(
        [...A.ids].filter(i => !(/^arm\./.test(M.nodes[i].name) && B.ids.has(M.nodes[i].parent))),
      )),
    };
  if (A.ids !== A.skinIds) A = { ...A, skin: surface(M).skin(A.ids), skinIds: A.ids };
  // Was schon in der Grundhaltung innen liegt, etwa ein Ärmel im Umhang, zählt nicht
  if (rest) {
    const key = [some, '|', ...A.ids, '|', ...B.ids].join();
    A.skin.inner ??= new Map();
    if (!A.skin.inner.has(key)) {
      A.skin.inner.set(key, new Set());
      const P = A.skin.at(rest),
        Q = B.skin.at(rest),
        each = Math.max(1, Math.floor(P.length / some));
      A.skin.inner.set(
        key,
        new Set(P.flatMap((p, i) => (i % each === 0 && winding(p, Q, B.skin.tris) > 0.5 ? [i] : []))),
      );
    }
    rest = A.skin.inner.get(key);
  }
  const P = A.skin.at(f),
    Q = B.skin.at(f),
    T = B.skin.tris,
    lo = [0, 1, 2].map(k => Q.reduce((m, q) => Math.min(m, q[k]), Infinity)),
    hi = [0, 1, 2].map(k => Q.reduce((m, q) => Math.max(m, q[k]), -Infinity)),
    // Kanten ändern ihre Länge kaum, etwas Zuschlag genügt
    size = (B.skin.size ??= T.map(([a, b, c]) => 1.3 * Math.max(dist(Q[a], Q[b]), dist(Q[a], Q[c])))),
    step = Math.max(1, Math.floor(P.length / some));
  let d = Infinity,
    deep = 0,
    who = null,
    out = null;
  for (let i = 0; i < P.length; i += step) {
    const p = P[i],
      box = Math.hypot(...p.map((v, k) => Math.max(0, lo[k] - v, v - hi[k])));
    if (box > Math.min(d, deepOnly ? 0 : Infinity) || rest?.has(i)) continue;
    let near = Infinity,
      side = 0;
    const [px, py, pz] = p;
    for (let k = 0; k < T.length; k++) {
      const t = T[k],
        a = Q[t[0]],
        x = a[0] - px,
        y = a[1] - py,
        z = a[2] - pz,
        reach = near + size[k];
      if (x * x + y * y + z * z > reach * reach) continue;
      const v = toTri(p, a, Q[t[1]], Q[t[2]]);
      if (v < near) {
        near = v;
        side = k;
      }
    }
    // Ob er innen liegt, ist teuer zu messen und zählt nur, wenn er tiefer läge als der bisher tiefste
    const inside = box === 0 && (near > deep || !deep) && winding(p, Q, T) > 0.5;
    if (deepOnly && !inside) continue;
    if (inside && near > deep) {
      [deep, who] = [near, A.skin.pts[i]];
      out = { p, side };
    }
    if (near < d) {
      d = near;
      if (!deep) who = A.skin.pts[i];
    }
  }
  // Wo es vom tiefsten Punkt aus am schnellsten hinausgeht
  if (out) {
    const [a, b, c] = T[out.side].map(k => Q[k]),
      n = norm(cross(sub(b, a), sub(c, a)));
    out = dot(sub(a, out.p), n) < 0 ? mul(n, -1) : n;
  }
  return { d: deep ? -deep : d, who, out };
}

// Wie tief Hand oder Unterarm wirklich im Rumpf, im Kopf oder in den Beinen steckt, am Netz gemessen
export function inBody(M, S, name) {
  const A = thing(M, name),
    B = thing(M, 'figure');
  if (!A?.skin?.pts.length || !B) return null;
  const arms = thing(M, 'arms').ids;
  B.ids = new Set([...B.ids].filter(i => !arms.has(i)));
  B.skin = surface(M).skin(B.ids);
  return f => Math.max(0, -gap(M, A, B, f, true, S.restPose, 60).d);
}

// Wie tief zwei Körperteile im Netz wirklich ineinander stecken, etwa Kopf und Schulter
export function inPart(M, S, a, b) {
  const A = thing(M, a),
    B = thing(M, b);
  if (!A?.skin?.pts.length || !B?.skin?.pts.length) return null;
  return f => Math.max(0, -gap(M, A, B, f, true, S.restPose, 60).d, -gap(M, B, A, f, true, S.restPose, 60).d);
}

// Abstand zweier Körperteile am Netz, negativ = so tief steckt eines im anderen
export function apart(M, a, b) {
  const A = thing(M, a),
    B = thing(M, b);
  if (!A?.skin?.tris.length || !B?.skin?.tris.length) return null;
  return f => gap(M, A, B, f, false, null, 90);
}

// Haut eines Gelenks. Ein Zeh ohne eigenen Knochen gehört zum Fuß.
const skinOf = (M, name) =>
  thing(M, M.external?.virt.includes(name) && /^toe\./.test(name) ? name.replace('toe', 'foot') : name);

// Wie tief ein Körperteil wirklich in einem festen Teil steckt. null: So nicht messbar, denn eine Fläche ist durchstoßen,
// ohne dass ein Punkt des Netzes darin liegt
export function inThing(M, name, part) {
  const A = skinOf(M, name),
    B = thing(M, part);
  if (!A?.skin?.pts.length || !B?.part) return null;
  // Eine Stange geht zwischen den Punkten der Haut verloren. Hier zählen Punkte im Teil, die auch in der Haut liegen
  if (B.all.some(n => -field(n)([0, 0, 0]) < 0.06)) return f => overlap(M, A, B, f);
  return f => {
    const { d } = gap(M, A, B, f);
    return d > 1e-6 ? 0 : d < 0 ? -d : null;
  };
}

// Überlappung von Haut und dünnem Teil auf einem Gitter: Tiefe unter der Haut plus Tiefe im Teil, so weit müsste man sie auseinanderziehen
function overlap(M, A, B, f) {
  const P = A.skin.at(f),
    T = A.skin.tris,
    lo = [0, 1, 2].map(k => Math.min(...P.map(p => p[k]))),
    hi = [0, 1, 2].map(k => Math.max(...P.map(p => p[k]))),
    step = Math.max(0.008, Math.max(...sub(hi, lo)) / 40);
  let deep = 0;
  for (const n of B.all) {
    const s = field(n),
      q = qinv(qmul(f.W[n.i], n.R));
    for (let x = lo[0]; x <= hi[0]; x += step)
      for (let y = lo[1]; y <= hi[1]; y += step)
        for (let z = lo[2]; z <= hi[2]; z += step) {
          const p = [x, y, z],
            d = -s(qrot(q, sub(p, f.p[n.i])));
          if (d < 0 || winding(p, P, T) < 0.5) continue;
          let near = Infinity;
          for (const [a, b, c] of T) near = Math.min(near, toTri(p, P[a], P[b], P[c]));
          deep = Math.max(deep, near + d);
        }
  }
  return deep;
}

// Abstand der Hand zu dem, worüber sie gerade ist: Oberschenkel, Knie oder ein Teil. null: Es liegt nicht unter ihr
export function under(M, hand, what) {
  const A = thing(M, hand),
    B = thing(M, what);
  if (!A?.skin?.pts.length || !(B?.part ? B.all.length : B?.skin?.pts.length)) return null;
  const mid = (f, k) => {
      const q = M.by[k + hand.slice(4)];
      return q && f.p[q.i];
    },
    above = f => {
      const p = mid(f, 'middle1') ?? f.p[A.node.i];
      if (!B.part) {
        const a = f.p[B.node.i],
          b = f.p[M.by[what.replace('leg', 'knee')].i],
          ab = sub(b, a),
          u = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab))),
          d = sub(p, add(a, mul(ab, u)));
        return Math.abs(ab[1]) < 0.6 * len(ab) && d[1] > 0.7 * len(d);
      }
      return B.all.some(n => {
        const s = field(n),
          q = qinv(qmul(f.W[n.i], n.R)),
          at = y => s(qrot(q, sub(add(p, [0, y, 0]), f.p[n.i])));
        return at(0) > 0 && at(0) - at(-0.01) > 0.0085;
      });
    };
  return f => (above(f) ? gap(M, A, B, f, false, undefined, 400).d : null);
}

// Höhe des tiefsten sichtbaren Punkts eines Körperteils
export function lowest(M, name) {
  const A = skinOf(M, name);
  return A?.skin?.pts.length ? f => Math.min(...A.skin.at(f).map(p => p[1])) : null;
}

export function expectations(M, S) {
  const list = S.clip.expect ?? [];
  if (!list.length) return [];
  const { frames, times } = M.fine?.(S) ?? S,
    end = times.at(-1),
    N = frames.length,
    // Zwischen zwei Bildern wie im fertigen Clip: Orte auf der Geraden, Drehungen auf dem kürzesten Weg
    pose = t => {
      let i = 0;
      while (i < N - 2 && times[i + 1] < t) i++;
      const u = clamp((t - times[i]) / (times[i + 1] - times[i] || 1), 0, 1);
      if (u < 1e-6) return frames[i];
      if (u > 1 - 1e-6) return frames[i + 1];
      const [a, b] = [frames[i], frames[i + 1]];
      return {
        p: a.p.map((p, k) => mix(p, b.p[k], u)),
        W: a.W.map((q, k) => {
          const o = b.W[k],
            s = q[0] * o[0] + q[1] * o[1] + q[2] * o[2] + q[3] * o[3] < 0 ? -1 : 1,
            r = q.map((v, j) => v * (1 - u) + s * o[j] * u),
            l = Math.hypot(...r);
          return r.map(v => v / l);
        }),
      };
    };
  let lost = 0;
  return list.map(e => {
    const no = s => ({ ok: false, e, line: `NO ${e.text}: ${s}` }),
      ok = s => ({ ok: true, e, line: `OK ${e.text}${s ? `: ${s}` : ''}` });
    if (e.verb === 'length')
      return (end >= e.range[0] - 1e-6 && end <= e.range[1] + 1e-6 ? ok : no)(`${r2(end)}s`);
    // Zeitraum
    let [a, b] =
      e.when === undefined
        ? [0, end]
        : e.when === 'end'
          ? [end, end]
          : e.when === 'start'
            ? [0, 0]
            : e.when === 'last'
              ? [Math.max(0, end - e.s), end]
              : e.when === 'first'
                ? [0, Math.min(end, e.s)]
                : Array.isArray(e.when)
                  ? e.when
                  : [e.when, e.when];
    if (a > end + 1e-6) return no(`the clip ends at ${r2(end)}s`);
    b = Math.min(b, end);
    const span = a === b ? [a] : [a, ...times.filter(t => t > a + 1e-6 && t < b - 1e-6), b],
      single = a === b;
    if (e.verb === 'stands') return stands(M, S, pose(b), b, ok, no);
    // Ausdruck in Zahlen: Gewicht einer Gesichtsform, Beuge eines Fingers, Richtung des Kopfs. Gemessen an dem, was die Datei bekommt
    if (e.verb === 'expression') {
      const key = e.channel;
      let measure;
      if (key.startsWith('morph.')) {
        const g = M.external?.g,
          name = key.slice(6),
          named = node => g?.meshes[g.nodes[node].mesh]?.extras?.targetNames ?? [],
          tracks = (S.face?.tracks ?? []).filter(q => q.w),
          found = tracks.filter(q => named(q.node).includes(name));
        if (found.length !== 1) {
          const all = [...new Set(tracks.flatMap(q => named(q.node)))];
          return no(
            found.length
              ? `${found.length} animated meshes have a shape "${name}"`
              : `no animated shape "${name}"${all.length ? '; there are ' + all.slice(0, 60).join(' ') : ': this clip moves no face shapes'}`,
          );
        }
        const [{ node, w }] = found,
          k = named(node).indexOf(name);
        measure = t => {
          const x = clamp((t / S.dur) * (w.length - 1), 0, w.length - 1),
            i = Math.floor(x);
          return w[i][k] + (x - i) * (w[Math.min(i + 1, w.length - 1)][k] - w[i][k]);
        };
      } else if (/^head\.(yaw|pitch)$/.test(key)) {
        const head = M.by.head;
        if (!head) return no('no head');
        // Gegen die Ruhe gemessen: Der Knochen eines fremden Skeletts zeigt in Ruhe nicht nach +Z
        measure = t => {
          const [x, y, z] = qrot(qmul(pose(t).W[head.i], qinv(head.M ?? [0, 0, 0, 1])), [0, 0, 1]);
          return key === 'head.yaw' ? Math.atan2(x, z) / D : Math.atan2(-y, Math.hypot(x, z)) / D;
        };
      } else {
        const [finger, side] = key.split('.'),
          joints = [1, 2, 3].map(i => M.by[finger + i + '.' + side]);
        if (joints.some(j => !j))
          return no(
            `${finger}.${side} needs three finger joints, this figure has ${joints.filter(Boolean).length}`,
          );
        measure = t => {
          const f = pose(t),
            [u, v, w] = joints.map(j => f.p[j.i]);
          return Math.acos(clamp(dot(norm(sub(v, u)), norm(sub(w, v))), -1, 1)) / D;
        };
      }
      const values = span.map(measure),
        bad = values.findIndex(v => !Number.isFinite(v) || v < e.range[0] - 1e-6 || v > e.range[1] + 1e-6);
      return bad < 0
        ? ok(r2(Math.min(...values)) + '..' + r2(Math.max(...values)))
        : no(`${r2(values[bad])} at ${r2(span[bad])}`);
    }
    const who = e.who.map(n => [n, thing(M, n)]),
      bad = who.find(([, x]) => !x);
    const missing = n =>
      no(
        lost++
          ? `no part or joint "${n}"`
          : `no part or joint "${n}"; there are figure arms hand.lr ${M.nodes
              .filter(k => !k.finger)
              .slice(0, 40)
              .map(k => k.name)
              .join(' ')}`,
      );
    if (bad) return missing(bad[0]);
    let what = null;
    if (e.what?.name) {
      what = thing(M, e.what.name);
      if (!what) return missing(e.what.name);
    } else if (e.what?.at.ref && !M.by[e.what.at.ref]) return missing(e.what.at.ref);
    const R = who.map(([n, A]) => one(A, n)),
      worst = R.find(r => !r.ok) ?? R[0];
    return (R.every(r => r.ok) ? ok : no)(
      R.length > 1 && R.every(r => r.ok)
        ? R.map(r => `${r.n} ${r.s}`).join(', ')
        : `${R.length > 1 ? worst.n + ' ' : ''}${worst.s}`,
    );

    function one(A, n) {
      const res = (good, s) => ({ ok: good, s, n });
      if (e.verb === 'touches' || e.verb === 'near') {
        // Berühren heißt anliegen: Wer tiefer als ein paar Zentimeter darin steckt, hat es verfehlt
        const most = e.max ?? 0.01,
          inside = Math.max(most, 0.025),
          at = t => {
            const f = pose(t);
            if (what) return gap(M, A, what, f).d;
            return faceGap(M, A, e.what.at, f, points) ?? pointGap(A, spot(M, e.what.at, f), f);
          },
          say = d =>
            d < -0.001
              ? `${cm(-d)} deep${d < -0.012 && d >= -inside ? `, better pull it back ${cm(-d - 0.003)}` : ''}`
              : `${cm(Math.max(0, d))} away`;
        const best = (x, y, k = 12) => {
          let r = [Infinity, x];
          for (let i = 0; i <= k; i++) {
            const t = x + ((y - x) * i) / k,
              d = Math.abs(at(t));
            if (d < r[0]) r = [d, t];
          }
          return r;
        };
        if (single && !e.for) {
          // Eine einzelne Zeit gilt mit 0,04 s Spiel, sonst entscheidet bei einem schnellen Schlag das Bild davor oder danach
          const now = at(a),
            fits = v => v <= most && v >= -inside;
          if (fits(now)) return res(true, say(now));
          const [d, t] = best(Math.max(0, a - 0.04), Math.min(end, a + 0.04), 8);
          if (fits(at(t))) return res(true, `${say(at(t))} at ${r2(t)}`);
          const [w, tw] = best(Math.max(0, a - 0.5), Math.min(end, a + 0.5), 30);
          return res(
            false,
            `${say(now)} at ${r2(a)}, ${w < 0.001 ? 'on its surface' : `nearest ${cm(w)}`} at ${r2(tw)}`,
          );
        }
        const L = span.map(t => [t, at(t)]),
          good = L.map(([, d]) => d <= most && d >= -inside),
          runs = [];
        L.forEach(([t], i) => {
          if (!good[i]) return;
          if (i && good[i - 1]) runs.at(-1)[1] = t;
          else runs.push([t, t]);
        });
        const near = L.reduce((x, y) => (Math.abs(y[1]) < Math.abs(x[1]) ? y : x)),
          list = runs
            .map(r => `${r2(r[0])}-${r2(r[1])}`)
            .slice(0, 4)
            .join(', ');
        if (e.for !== undefined) {
          const long = Math.max(0, ...runs.map(r => r[1] - r[0]));
          return res(
            long >= e.for - 0.02,
            runs.length ? `${r2(long)}s (${list})` : `never, nearest ${cm(near[1])} at ${r2(near[0])}`,
          );
        }
        if (e.when === undefined)
          return res(runs.length > 0, runs.length ? list : `never, nearest ${cm(near[1])} at ${r2(near[0])}`);
        const far = L.reduce((x, y) => (y[1] > x[1] ? y : x)),
          low = L.reduce((x, y) => (y[1] < x[1] ? y : x));
        if (far[1] <= most && low[1] < -inside)
          return res(false, `${say(low[1])} at ${r2(low[0])}, more than ${cm(inside)}`);
        return res(good.every(Boolean), `${say(far[1])} at most, at ${r2(far[0])}`);
      }
      if (e.verb === 'clear') {
        const most = e.max ?? 0.01;
        let r = [0, a, null];
        for (const t of span) {
          const f = pose(t);
          if (!what) {
            const d = -pointGap(A, spot(M, e.what.at, f), f);
            if (d > r[0]) r = [d, t, null];
            continue;
          }
          const g = gap(M, A, what, f, true, S.restPose);
          if (-g.d > r[0]) r = [-g.d, t, g.who];
        }
        return res(
          r[0] <= most,
          r[0] < 0.0005
            ? 'free'
            : `${r[0] <= most ? 'only ' : ''}${cm(r[0])} deep at ${r2(r[1])}${r[2] && A.ids?.size !== 1 ? ` (${r[2].on ?? nameOf(M, r[2].n)})` : ''}`,
        );
      }
      if (e.verb === 'still') {
        const most = e.max ?? 0.02,
          P0 = points(A, pose(a));
        let r = [0, a, null];
        for (const t of span)
          points(A, pose(t)).forEach((p, i) => {
            if (A.skin?.pts[i].on) return; // die Hutspitze übertreibt jede kleine Kopfbewegung
            const d = dist(p, P0[i]);
            if (d > r[0]) r = [d, t, i];
          });
        const at = A.skin && r[2] !== null && A.ids.size > 1 ? ` (${nameOf(M, A.skin.pts[r[2]].n)})` : '';
        return res(r[0] <= most, `moves ${cm(r[0])}${at}${r[0] > most ? ` by ${r2(r[1])}` : ''}`);
      }
      if (e.verb === 'planted') {
        // Wie weit die Stelle am Boden wandert, solange der Fuß aufsteht. Die Ferse darf sich heben.
        const low = P => Math.min(...P.map(p => p[1])),
          // Oberhalb des Bodens steht ein Fuß nur, wenn er dort eine Weile auf gleicher Höhe bleibt. Im Scheitel eines Schritts tut er das nicht
          rests = new Map(),
          floorOf = t => {
            const k = Math.round(t * 30);
            if (!rests.has(k)) {
              const L = [-0.1, -0.05, 0, 0.05, 0.1].map(d => low(points(A, pose(clamp(t + d, 0, end)))));
              rests.set(
                k,
                L[2] > 0.04 * M.scale && Math.max(...L) - Math.min(...L) < 0.004 ? Math.min(...L) : 0,
              );
            }
            return rests.get(k);
          },
          most = e.max ?? 0.02,
          near = 0.01 * Math.min(1, M.scale),
          inPlace = !S.clip.gait?.opt.travel && (S.belt || S.gait),
          fwd = S.belt ? 0 : inPlace ? S.gait.speed : 0,
          sideways = S.belt || !inPlace ? 0 : (S.gait.side ?? 0),
          // Zu einem einzelnen Zeitpunkt zählt das Stück darum herum
          part = single
            ? [-3, -2, -1, 0, 1, 2, 3]
                .map(k => clamp(a + k / 30, 0, end))
                .filter((t, i, L) => !i || t > L[i - 1])
            : span,
          track = (T, i) => (T ? T[Math.min(i, T.length - 1)] : 0);
        let r = [0, a],
          x = 0,
          z = 0,
          on = 0,
          P = points(A, pose(part[0]));
        for (let i = 1; i < part.length; i++) {
          const Q = points(A, pose(part[i])),
            dt = part[i] - part[i - 1],
            // Auch auf Stufen und Podesten: Es zählt die Höhe, auf der die Sohle gerade ruht
            EPS = floorOf(part[i]) + near,
            L = P.flatMap((p, k) => (p[1] < EPS && Q[k][1] < EPS ? [sub(Q[k], p)] : [])),
            mid = k => L.map(v => v[k]).sort((u, v) => u - v)[L.length >> 1],
            f = Math.round((part[i - 1] / end) * (N - 1));
          P = Q;
          if (L.length < 2) {
            x = z = 0;
            continue;
          }
          on += dt;
          x += mid(0) + (track(S.beltX, f) + sideways) * dt;
          z += mid(2) + (track(S.belt, f) + fwd) * dt;
          if (Math.hypot(x, z) > r[0]) r = [Math.hypot(x, z), part[i]];
        }
        return on
          ? res(
              r[0] <= most + 0.0005,
              `slides ${cm(r[0])}${r[0] > most + 0.0005 ? ` while it stands until ${r2(r[1])}, allowed ${cm(most)}` : ''}`,
            )
          : res(false, 'never on the floor');
      }
      if (e.verb === 'above') {
        let r = [Infinity, a];
        for (const t of span) {
          const f = pose(t),
            low = Math.min(...points(A, f).map((p, i) => p[1] - rad(A, i))),
            top = what
              ? Math.max(...points(what, f).map((p, i) => p[1] + rad(what, i)))
              : spot(M, e.what.at, f)[1];
          if (low - top < r[0]) r = [low - top, t];
        }
        return res(
          r[0] >= (e.max ?? 0),
          `${cm(Math.abs(r[0]))} ${r[0] < 0 ? 'below' : 'above'}${single ? '' : ` at ${r2(r[1])}`}`,
        );
      }
      const [lo, hi] = e.range,
        judge = (V, unit) => {
          const out = V.map(([t, v]) => [t, v, Math.max(lo - v, v - hi)]),
            w = out.reduce((x, y) => (y[2] > x[2] ? y : x)),
            vs = V.map(v => v[1]);
          return res(
            w[2] <= 1e-6,
            single || w[2] > 1e-6
              ? `${unit === 'm' && w[2] > 1e-6 ? +w[1].toFixed(5) : r2(w[1])}${unit}${single ? '' : ` at ${r2(w[0])}`}${unit === 'm' && w[2] > 1e-6 ? ' (' + (w[1] > hi ? '+' : '-') + (w[2] * 1000).toFixed(2) + 'mm outside)' : ''}`
              : `${r2(Math.min(...vs))}..${r2(Math.max(...vs))}${unit}`,
          );
        };
      if (e.verb === 'value')
        return judge(
          span.map(t => {
            const f = pose(t);
            if (e.axis === 'top') return [t, Math.max(...points(A, f).map((p, i) => p[1] + rad(A, i)))];
            if (e.axis === 'low') return [t, Math.min(...points(A, f).map((p, i) => p[1] - rad(A, i)))];
            return [t, spotOf(A, f)['xyz'.indexOf(e.axis)]];
          }),
          'm',
        );
      if (e.verb === 'tilt')
        return judge(
          span.map(t => {
            const f = pose(t),
              k = A.node.i,
              hand = HANDS(A.name);
            // Bei der Hand zählt der Handteller: 0 heißt, sie liegt flach
            if (hand)
              return [
                t,
                Math.acos(clamp(Math.abs(qrot(f.W[k], flatHand(M, A.name.at(-1)).palm)[1]), -1, 1)) / D,
              ];
            const up = qrot(qmul(f.W[k], qinv(S.restPose.W[k])), [0, 1, 0]);
            return [t, Math.acos(clamp(up[1], -1, 1)) / D];
          }),
          '°',
        );
      // Tempo: mindestens einmal so schnell, oder die ganze Zeit langsamer
      const h = 1 / 60,
        V = (single ? [-2, -1, 0, 1, 2].map(k => clamp(a + (k * h) / 2, 0, end)) : span).map(t => {
          const x = Math.max(0, t - h / 2),
            y = Math.min(end, t + h / 2);
          return [t, dist(spotOf(A, pose(x)), spotOf(A, pose(y))) / (y - x)];
        }),
        top = V.reduce((x, y) => (y[1] > x[1] ? y : x));
      return res(top[1] >= lo && top[1] <= hi, `${r2(top[1])}m/s${single ? '' : ` at ${r2(top[0])}`}`);
    }
  });
  function rad(A, i) {
    return A.part ? (A.pts_[i]?.r ?? 0) : 0;
  }
  function points(A, f) {
    if (!A.part) return A.skin.at(f);
    A.pts_ ??= A.all.flatMap(n => n.samples.map(q => ({ n, p: q.p, r: q.r })));
    return A.pts_.map(({ n, p }) => add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), p)));
  }
  // Ein Gelenk zählt an seinem Drehpunkt, Hand und Kopf an ihrer Mitte, ein Teil an der Mitte seiner Form
  function spotOf(A, f) {
    const mid = A.part || /^(hand|fist|palm|head)/.test(A.name);
    if (!mid) return f.p[A.node.i];
    const P = points(A, f),
      k = [0, 1, 2];
    return k.map(j => (Math.min(...P.map(p => p[j])) + Math.max(...P.map(p => p[j]))) / 2);
  }
}
const nameOf = (M, i) => {
  let n = M.nodes[i];
  while (n.finger && n.parent >= 0) n = M.nodes[n.parent];
  return n.name;
};
// Ein Ort wie in `ik`. An einem Teil gilt immer, wo es gerade ist.
function spot(M, v, f) {
  if (!v.ref) return v.off;
  const n = M.by[v.ref];
  return add(worldAnchor(n, f, v.anchor), v.live ? qrot(f.W[n.i], v.off) : v.off);
}
// `touches Tisch.top` meint die ganze Seite, nicht ihre Mitte
function faceGap(M, A, v, f, points) {
  const n = v.ref && M.by[v.ref],
    way = v.anchor && ANCH[v.anchor],
    k = way?.findIndex(x => x);
  if (!n?.geo?.ext || !way || k < 0 || v.off.some(x => x)) return null;
  const q = qinv(qmul(f.W[n.i], n.R)),
    side = n.geo.off[k] + way[k] * n.geo.ext[k];
  let d = Infinity;
  points(A, f).forEach((p, i) => {
    const l = qrot(q, sub(p, f.p[n.i])),
      r = A.part ? A.pts_[i].r : 0;
    d = Math.min(
      d,
      Math.hypot(
        ...l.map((x, j) => (j === k ? x - side : Math.max(0, Math.abs(x - n.geo.off[j]) - n.geo.ext[j]))),
      ) - r,
    );
  });
  return d;
}
function pointGap(A, p, f) {
  if (A.part) return Math.min(...A.all.map(n => field(n)(qrot(qinv(qmul(f.W[n.i], n.R)), sub(p, f.p[n.i])))));
  const P = A.skin.at(f),
    T = A.skin.tris;
  let d = Infinity;
  for (const [a, b, c] of T) d = Math.min(d, toTri(p, P[a], P[b], P[c]));
  return d < 0.2 && winding(p, P, T) > 0.5 ? -d : d;
}
// Endet die Figur im Stand: beide Sohlen am Boden, Becken fast so hoch wie zu Beginn, Rumpf aufrecht
function stands(M, S, f, t, ok, no) {
  const { by } = M;
  if (!by['foot.l'] || !by.hips) return no('needs a figure');
  const low = c =>
      Math.min(
        ...thing(M, 'foot.' + c)
          .skin.at(f)
          .map(p => p[1]),
      ),
    [l, r] = ['l', 'r'].map(low),
    hips = f.p[by.hips.i][1] / S.restPose.p[by.hips.i][1],
    up = qrot(qmul(f.W[by.hips.i], qinv(S.restPose.W[by.hips.i])), [0, 1, 0]),
    lean = Math.acos(clamp(up[1], -1, 1)) / D,
    s = [
      Math.max(l, r) > 0.03 && `foot.${l > r ? 'l' : 'r'} ${cm(Math.max(l, r))} above the floor`,
      hips < 0.88 && `hips at ${Math.round(hips * 100)}% of their height`,
      lean > 25 && `hips lean ${Math.round(lean)}°`,
    ].filter(Boolean);
  return s.length ? no(`${s.join(', ')} at ${r2(t)}`) : ok(`hips at ${Math.round(hips * 100)}%`);
}
