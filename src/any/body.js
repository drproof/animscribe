// Jedes Skelett lesen, auch eins, das keinem bekannten Körperbau gleicht: Schlange, Fisch, Spinne, Krake, Maschine.
// Benutzt nur Lage und Aufbau der Knochen, keine Namen. Ergebnis sind Ketten mit kurzen Namen: spine, head, tail, leg1.l, wing.r ...
import { add, sub, mul, dot, cross, len, norm, dist } from '../math.js';
import { readGLB, readAcc, mat4, mm } from '../gltf.js';
import { thing } from './things.js';

// Was eine Kette sein kann, wenn man es selbst festlegt
export const ROLES = ['leg', 'arm', 'tail', 'head', 'wing', 'fin', 'tentacle'];

// Lage und Aufbau reichen fast immer. Nur zwei Dinge sagt der Name sicherer: ein Lid sieht aus wie ein kleines Ohr, und ein Vorderbein mit
// Schulterblatt, fünf fast gleich langen Knochen und Bodenkontakt wie ein Fangarm
const JAW = /jaw|mandib|kiefer/i,
  EYE = /eye|lid|brow/i,
  STEPS = L =>
    L.filter(
      n =>
        /leg|paw|foot|feet|hoof|toe|scapula|shank|thigh|clav|elbow|wrist|hand|knee|ankle/i.test(n) &&
        !/tentac/i.test(n),
    ).length >= 2;

// Der Unterkiefer ist nicht die Spitze des Kopfs: Wer den Kopf dreht, dreht sonst nur ihn
const outward = (J, i) => J[i].kids.filter(k => !JAW.test(J[k].out) || JAW.test(J[i].out));

const at = m => [m[12], m[13], m[14]],
  mv = (m, v) => [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
  ],
  safe = n => n.replace(/[^\w.-]+/g, '_');

export function loadBody(buf, { names = {}, faces, roles, pivots = [], legacy = false, groups } = {}) {
  const { g, bin } = readGLB(new Uint8Array(buf)),
    par = g.nodes.map(() => -1);
  g.nodes.forEach((n, i) => n.children?.forEach(c => (par[c] = i)));
  let used = new Set((g.skins ?? []).flatMap(s => s.joints));
  const rigid = !used.size;
  // Ohne Haut, etwa bei einer Maschine aus Teilen, ist jeder Knoten mit Netz oder Kindern ein Gelenk
  if (rigid)
    g.nodes.forEach((n, i) => {
      // Ein Netz, das genau an seinem Elternknoten hängt, ist kein eigenes Gelenk
      const same =
        !n.children?.length &&
        par[i] >= 0 &&
        !n.rotation &&
        !n.matrix &&
        !n.translation?.some(v => Math.abs(v) > 1e-6);
      if ((n.mesh !== undefined && !same) || n.children?.length) used.add(i);
    });
  if (!used.size)
    throw new Error('no bones and no parts in this file: `animscribe guide rig` gives a model its skeleton');
  // Neben einer Maschine aus Teilen steht vielleicht eine Kiste: ein einzelnes Teil ohne Verbindung zu ihr
  if (rigid) {
    const under = i => 1 + (g.nodes[i].children ?? []).reduce((a, c) => a + under(c), 0);
    let L = g.nodes.map((_, i) => i).filter(i => par[i] < 0);
    while (L.length === 1 && g.nodes[L[0]].mesh === undefined) L = g.nodes[L[0]].children ?? [];
    if (L.length > 1 && L.filter(i => under(i) > 2).length === 1)
      for (const i of L) if (!g.nodes[i].children?.length) used.delete(i);
  }
  let root = null,
    W = [];
  const world = i =>
    (W[i] ??=
      par[i] < 0
        ? root
          ? mm(root, mat4(g.nodes[i]))
          : mat4(g.nodes[i])
        : mm(world(par[i]), mat4(g.nodes[i])));
  g.nodes.forEach((_, i) => world(i));
  const spread = () => {
    const P = [...used].map(i => at(W[i]));
    return Math.max(...[0, 1, 2].map(k => Math.max(...P.map(p => p[k])) - Math.min(...P.map(p => p[k]))));
  };
  const span = spread();
  // Einheit ist nicht Meter
  if (span > 40 || (span > 0 && span < 0.02)) {
    const k = 10 ** -Math.round(Math.log10(span / 1.5));
    root = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
    W = [];
    g.nodes.forEach((_, i) => world(i));
  }
  const up = i => {
    let p = par[i];
    while (p >= 0 && !used.has(p)) p = par[p];
    return p;
  };
  // Eltern vor Kindern
  const order = [],
    seen = new Set(),
    put = i => {
      if (i < 0 || seen.has(i)) return;
      put(up(i));
      seen.add(i);
      order.push(i);
    };
  [...used].sort((a, b) => a - b).forEach(put);
  const idx = new Map(order.map((n, i) => [n, i])),
    J = order.map((n, i) => ({
      i,
      node: n,
      out: g.nodes[n].name ?? `node${n}`,
      parent: up(n) < 0 ? -1 : idx.get(up(n)),
      rest: at(W[n]),
      kids: [],
    }));
  for (const j of J) if (j.parent >= 0) J[j.parent].kids.push(j.i);
  // Netze in der Ruhehaltung
  const meshes = [],
    things = {};
  g.nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const skin = n.skin === undefined ? null : g.skins[n.skin],
      ibm = skin?.inverseBindMatrices === undefined ? null : readAcc({ g, bin }, skin.inverseBindMatrices);
    let own = i;
    while (!skin && own >= 0 && !used.has(own)) own = par[own];
    for (const p of g.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue;
      const P = readAcc({ g, bin }, p.attributes.POSITION),
        T = p.indices === undefined ? P.map((_, k) => k) : readAcc({ g, bin }, p.indices).flat(),
        tri = [];
      for (let k = 0; k + 2 < T.length; k += 3) tri.push([+T[k], +T[k + 1], +T[k + 2]]);
      const c = g.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [0.62, 0.62, 0.62],
        col = c.slice(0, 3).map(v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
      if (skin && p.attributes.JOINTS_0 !== undefined) {
        const K = readAcc({ g, bin }, p.attributes.JOINTS_0),
          V = readAcc({ g, bin }, p.attributes.WEIGHTS_0),
          M = skin.joints.map((j, k) => (ibm ? mm(W[j], ibm[k]) : W[j]));
        const w = V.map(r => {
          const s = r.reduce((a, b) => a + b, 0) || 1;
          return r.map(v => v / s);
        });
        meshes.push({
          idx: tri,
          col,
          src: { node: i, prim: p },
          J: K.map(r => r.map(k => idx.get(skin.joints[k]))),
          W: w,
          pos: P.map((v, k) =>
            K[k].reduce((s, j, m) => (w[k][m] ? add(s, mul(mv(M[j], v), w[k][m])) : s), [0, 0, 0]),
          ),
        });
      } else if (own >= 0)
        meshes.push({
          idx: tri,
          col,
          src: { node: i, prim: p },
          J: P.map(() => [idx.get(own)]),
          W: P.map(() => [1]),
          pos: P.map(v => mv(W[i], v)),
        });
      else {
        // Gehört zu keinem Knochen: ein Ding in der Szene
        const Q = P.map(v => mv(W[i], v)),
          k = safe(n.name ?? g.meshes[n.mesh].name ?? `thing${i}`);
        (things[k] ??= { node: i, at: at(W[i]), tris: [], meshes: [] }).tris.push(
          ...tri.map(t => t.map(q => Q[q])),
        );
        things[k].meshes.push({ idx: tri, col, pos: Q });
      }
    }
  });
  // legacy: Ketten finden und benennen wie bis 0.51, damit eine Tabelle von damals ihre Namen wiederfindet
  // groups: gleiche Glieder in einer Reihe oder im Kreis zusammen zählen, seit 0.64. Was ein früheres animscribe mit Zielen exportiert hat,
  // behält seine Namen, sonst fände `check out.glb` die Ketten nicht, von denen die Ziele reden
  const made = (g.animations ?? []).map(a => a.extras ?? {});
  groups ??= !legacy && !made.some(x => x.animscribeGoals && !x.groups);
  faces ??= made.map(x => x.faces).find(Boolean);
  const B = { g, bin, par, root, world: W, J, meshes, rigid, legacy, groups, things: {} };
  B.faced = faces;
  for (const [k, t] of Object.entries(things))
    B.things[k] = { ...thing(k, t.tris), meshes: t.meshes, node: t.node, at: t.at };
  dress(B);
  sides(B, faces);
  chains(B);
  // Rollen, die jemand selbst festlegt, gelten den Namen, die `animscribe pose` zeigt
  const own = new Map(),
    alias = {};
  // Eine Datei aus `animscribe export` bringt die Rollen mit, sonst hielte `check out.glb` wieder einen Rüssel für einen Kopf
  roles ??= (g.animations ?? []).map(a => a.extras?.kind).find(Boolean) ?? {};
  B.roles = roles;
  for (const [n, kind] of Object.entries(roles)) {
    if (!ROLES.includes(kind)) throw new Error(`kind ${n} ${kind}: use one of ${ROLES.join(' ')}`);
    const m = /^(.*)\.lr$/.exec(n),
      L = m
        ? [m[1] + '.l', m[1] + '.r']
        : !B.chains[n] && B.chains[n + '.l'] && B.chains[n + '.r']
          ? [n + '.l', n + '.r']
          : [n];
    for (const q of L) {
      const c = B.chains[q];
      if (!c || c.kind === 'spine')
        throw new Error(
          `kind ${n}: no such chain, there are: ${Object.keys(B.chains)
            .filter(k => B.chains[k].kind !== 'spine')
            .join(' ')}`,
        );
      if (c.sub && kind === 'leg')
        throw new Error(`kind ${n}: it hangs on ${c.sub.name}, it can not be a leg`);
      own.set(c.joints[0], kind);
      alias[q] = c.joints[0];
    }
  }
  B.alias = {};
  if (own.size) {
    // Alle anderen behalten ihren Namen, auch wenn jetzt anders gezählt würde
    const was = new Map(Object.values(B.chains).map(c => [c.joints[0], c.name]));
    chains(B, own);
    const L = Object.values(B.chains),
      counted = L.map(c => [c.name, c.joints[0]]),
      by = {},
      free = n => !['', '.l', '.r'].some(s => by[n + s]);
    for (const c of L) if (!own.has(c.joints[0]) && was.has(c.joints[0])) by[was.get(c.joints[0])] = c;
    const stems = new Map();
    for (const c of L) {
      const j = c.joints[0];
      if (by[was.get(j)] === c) continue;
      // Links und rechts gehören zusammen
      const pair = was.get(j)?.replace(/\.[lr]$/, '') ?? c.name,
        kind = own.get(j) ?? c.name;
      if (!stems.has(pair)) {
        let n = kind,
          k = 1;
        while (
          !free(n) ||
          [...stems.values()].includes(n) ||
          (k === 1 && Object.keys(by).some(x => RegExp(`^${kind}\\d`).test(x)))
        )
          n = kind + ++k;
        stems.set(pair, n);
      }
      by[stems.get(pair) + (c.side ? '.' + c.side : '')] = c;
    }
    for (const [n, c] of Object.entries(by)) c.name = n;
    B.chains = by;
    // So hießen sie in 0.45, solange der Name nichts anderes meint
    for (const [n, j] of counted) if (!by[n]) alias[n] ??= j;
  }
  for (const [q, j] of Object.entries(alias)) B.alias[q] = B.J[j].chain.name;
  rename(B, names);
  // `role`: ein Gelenk der Kette dreht um eine feste Achse, oder die Kette ist nur Fracht (`prop`)
  for (const { chain, kind, pivot, axis, ln } of pivots) {
    const c = B.chains[chain] ?? B.chains[B.alias[chain]];
    if (!c?.joints || c.ground || c.kind === 'spine')
      throw Error('line ' + ln + ': role needs an existing non-support chain: ' + chain);
    const k = pivot ? c.joints.findIndex(i => J[i].out === pivot) : 0;
    if (k < 0)
      throw Error(
        'line ' +
          ln +
          ': ' +
          pivot +
          ' is not in ' +
          chain +
          '; choose ' +
          c.joints.map(i => J[i].out).join(', '),
      );
    if (c.override) throw Error('line ' + ln + ': duplicate role for ' + chain);
    c.override = true;
    c.kind = kind;
    if (pivot || kind === 'head') {
      c.pivot = k;
      const dir = axis ?? 'y';
      c.axis = ['x', 'y', 'z'].map(a => (dir.endsWith(a) ? (dir.startsWith('-') ? -1 : 1) : 0));
    }
  }
  // Ein kurzer Name für jeden Knochen: tail.3 ist der dritte der Kette
  const label = B.J.map(j => (j.i === B.body ? 'body' : `trunk${j.i}`));
  for (const c of Object.values(B.chains))
    c.joints.forEach((i, k) => (label[i] = c.joints.length > 1 ? `${c.name}.${k + 1}` : c.name));
  if (B.chains.spine?.joints.includes(B.body))
    label[B.body] = `spine.${B.chains.spine.joints.indexOf(B.body) + 1}`;
  B.short = i => label[i];
  // Gelesen wie früher, gegriffen wie heute: Die Spitze jeder Kette ist auch hier ihr sichtbares Ende
  if (legacy)
    for (const j of B.J) {
      if (!j.end) continue;
      for (const c of Object.values(B.chains))
        if (c.tip === j.tip) {
          c.len += dist(j.rest, j.end) - dist(j.rest, j.tip);
          if (c.foot === c.tip) c.foot = j.end;
          c.tip = j.end;
        }
      j.tip = j.end;
    }
  return B;
}

// Welche Punkte der Haut zu welchem Gelenk gehören, und wie weit der letzte Knochen reicht
function dress(B) {
  for (const j of B.J) j.skin = [];
  B.meshes.forEach((m, k) =>
    m.pos.forEach((p, i) => {
      let b = 0;
      m.W[i].forEach((w, q) => (b = w > m.W[i][b] ? q : b));
      B.J[m.J[i][b]].skin.push([k, i]);
    }),
  );
  const all = B.meshes.flatMap(m => m.pos),
    P = all.length ? all : B.J.map(j => j.rest);
  B.lo = [0, 1, 2].map(k => P.reduce((a, p) => Math.min(a, p[k]), Infinity));
  B.hi = [0, 1, 2].map(k => P.reduce((a, p) => Math.max(a, p[k]), -Infinity));
  B.size = Math.max(...B.hi.map((v, k) => v - B.lo[k]), 1e-3);
  for (const j of B.J) {
    if (outward(B.J, j.i).length) continue;
    const from = j.parent >= 0 ? B.J[j.parent].rest : null,
      S = j.skin.map(([m, i]) => B.meshes[m].pos[i]);
    let d = from && dist(from, j.rest) > 1e-6 ? norm(sub(j.rest, from)) : null;
    if (S.length) {
      // Die Richtung kommt aus der Mitte der Haut: Ein Fuß zeigt anders als das Bein, ein dicker Kopf nicht zu einer Ecke
      const e = Math.max(...S.map(p => dist(p, j.rest))),
        mid = mul(
          S.reduce((a, p) => add(a, p), [0, 0, 0]),
          1 / S.length,
        ),
        u = dist(mid, j.rest) > 0.12 * e ? norm(sub(mid, j.rest)) : (d ?? [0, 0, 1]),
        far = Math.max(...S.map(p => dot(sub(p, j.rest), u))),
        O = S.filter(p => dot(sub(p, j.rest), u) > 0.85 * far),
        mean = mul(
          O.reduce((a, p) => add(a, p), [0, 0, 0]),
          1 / O.length,
        );
      // Die Spitze ist das sichtbare Ende: die Mitte der äußersten Haut, hinausgeschoben bis dorthin, wo die Haut aufhört.
      // Bei einem fein geteilten Netz läge die Mitte allein ein Stück davor, und wer nach etwas greift, bliebe so weit weg
      j.end = add(mean, mul(u, far - dot(sub(mean, j.rest), u)));
      j.tip = B.legacy ? mean : j.end;
    } else j.tip = add(j.rest, mul(d ?? [0, 0, 1], 0.02 * B.size));
  }
}

// Gleich gebaute Glieder, die nebeneinander in einer Reihe stehen: Rückenstacheln, Fäden, Zinken. Links und rechts sind sie nicht
function ranks(J, kidsOf = i => J[i].kids) {
  const leaf = i => {
    const path = [i];
    while (J[i].kids.length === 1) path.push((i = J[i].kids[0]));
    return J[i].kids.length ? null : { root: path[0], path, tip: J[i].tip ?? J[i].rest };
  };
  const out = [];
  for (const j of J) {
    const L = kidsOf(j.i).map(leaf).filter(Boolean);
    for (const n of new Set(L.map(c => c.path.length))) {
      const S = L.filter(c => c.path.length === n).map(c => ({
          ...c,
          at: J[c.root].rest,
          d: sub(c.tip, J[c.root].rest),
        })),
        way = S.length >= 4 && norm(S.reduce((a, c) => add(a, norm(c.d)), [0, 0, 0])),
        R = way ? S.filter(c => dot(norm(c.d), way) > 0.95) : [];
      if (R.length < 4) continue;
      // Auf einer Geraden, quer zu sich selbst, und in etwa gleichen Abständen
      const far = R.reduce((a, c) => (dist(c.at, R[0].at) > dist(a.at, R[0].at) ? c : a)),
        e = R.reduce((a, c) => (dist(c.at, far.at) > dist(a.at, far.at) ? c : a)),
        u = norm(sub(far.at, e.at)),
        s = c => dot(sub(c.at, e.at), u),
        long = dist(far.at, e.at),
        O = R.sort((a, b) => s(a) - s(b)),
        gaps = O.slice(1).map((c, k) => s(c) - s(O[k]));
      if (
        Math.abs(u[1]) > 0.5 ||
        Math.abs(dot(u, way)) > 0.5 ||
        Math.min(...gaps) < 0.4 * Math.max(...gaps) ||
        O.some(c => dist(sub(c.at, e.at), mul(u, s(c))) > 0.1 * long) ||
        O.slice(1).some((c, k) => Math.max(len(c.d), len(O[k].d)) > 1.6 * Math.min(len(c.d), len(O[k].d)))
      )
        continue;
      out.push({ u, L: O });
    }
  }
  return out;
}

// Wo ist vorn? Ein Körper hat links und rechts das Gleiche, vorn und hinten nicht
function sides(B, faces) {
  const tol = 0.035 * B.size,
    // Die Glieder einer Reihe spiegeln sich ineinander. Das sagt nichts über links und rechts
    rank = new Map(
      (B.groups ? ranks(B.J) : []).flatMap(r => r.L.flatMap(c => c.path.map(i => [B.J[i].rest, r]))),
    ),
    mirror = k => {
      const P = B.J.map(j => j.rest),
        mids = P.map(p => p[k]).sort((a, b) => a - b),
        c = mids[mids.length >> 1];
      let pairs = 0,
        lone = 0;
      for (const p of P) {
        if (Math.abs(p[k] - c) < tol) continue;
        const q = [...p];
        q[k] = 2 * c - p[k];
        const mine = rank.get(p);
        P.some(o => dist(o, q) < 1.5 * tol && !(mine && rank.get(o) === mine)) ? pairs++ : lone++;
      }
      return { pairs, lone, c };
    },
    X = mirror(0),
    Z = mirror(2),
    // Eine einzige Kette, etwa eine Schlange, zeigt längs, egal wie sie sich windet
    worm = B.J.every(j => j.kids.length < 2),
    wide = B.hi[0] - B.lo[0] > B.hi[2] - B.lo[2];
  // Ein langer Körper mit vielen Beinen ist in beide Richtungen fast gleich. Dann zählt, wohin sein Rückgrat läuft
  const under = B.J.map(() => 1);
  for (let i = B.J.length - 1; i >= 0; i--) if (B.J[i].parent >= 0) under[B.J[i].parent] += under[i];
  let i = B.J.reduce((a, j) => (j.parent < 0 && under[j.i] > under[a] ? j.i : a), 0),
    n = 1;
  const from = B.J[i].rest;
  while (B.J[i].kids.length) {
    i = B.J[i].kids.reduce((a, k) => (under[k] > under[a] ? k : a));
    if (under[i] < 3) break;
    n++;
  }
  const run = sub(B.J[i].rest, from),
    row =
      n >= 4 && Math.max(Math.abs(run[0]), Math.abs(run[2])) > Math.max(0.4 * B.size, 2 * Math.abs(run[1]));
  // Mixamo, Godot und Blender zeigen nach +Z. Nur wenn die Spiegelung klar quer liegt, geht es nach +X
  let way = (worm ? wide : row ? Math.abs(run[0]) > Math.abs(run[2]) : Z.pairs > 1.5 * X.pairs + 1)
    ? '+x'
    : '+z';
  if (faces) way = /^[+-]/.test(faces) ? faces.toLowerCase() : '+' + faces.toLowerCase();
  const F = { '+z': [0, 0, 1], '-z': [0, 0, -1], '+x': [1, 0, 0], '-x': [-1, 0, 0] }[way];
  if (!F) throw new Error(`faces ${faces}: use +z -z +x -x`);
  B.faces = way;
  B.fwd = F;
  B.left = cross([0, 1, 0], F);
  B.mid = /x/.test(way) ? Z.c : X.c;
  B.even = (/x/.test(way) ? Z : X).pairs > 0;
  const k = /x/.test(way) ? 2 : 0;
  // Abstand von der Mitte, + = links
  B.off = p => (p[k] - B.mid) * (B.left[k] > 0 ? 1 : -1);
  // Hin und zurück zwischen der Welt und den Zahlen, die der Benutzer sieht: links, hoch, vorn
  B.coords = p => [B.off(p), p[1] - (B.floor ?? 0), dot(p, B.fwd)];
  B.point = v => {
    const p = add(mul(B.left, v[0] ?? 0), mul(B.fwd, v[2] ?? 0));
    p[k] += B.mid;
    p[1] = (B.floor ?? 0) + (v[1] ?? 0);
    return p;
  };
}

function chains(B, own = new Map()) {
  const { J } = B,
    tol = 0.035 * B.size,
    way = new Map(),
    // Der längste Weg nach außen
    far = i => {
      if (way.has(i)) return way.get(i);
      const kids = outward(J, i);
      let b = kids.length ? { d: -1 } : { d: dist(J[i].rest, J[i].tip), path: [i] };
      for (const k of kids) {
        const f = far(k),
          d = f.d + dist(J[i].rest, J[k].rest);
        if (d > b.d) b = { d, path: [i, ...f.path] };
      }
      way.set(i, b);
      return b;
    };
  J.forEach((_, i) => far(i));
  const roots = J.filter(j => j.parent < 0),
    top = roots.reduce((a, b) => (far(b.i).d > far(a.i).d ? b : a));
  // Leere Knochen über dem Körper bleiben stehen
  let body = top.i;
  while (J[body].kids.length === 1 && !J[body].skin.length && !B.rigid) body = J[body].kids[0];
  // Zum Rumpf gehört, wovon mindestens zwei nennenswerte Äste abgehen
  const need = 0.1 * B.size,
    ends = i => {
      const c = J[i].kids.filter(k => far(k).d + dist(J[i].rest, J[k].rest) > need);
      return c.length ? c.reduce((a, k) => a + ends(k), 0) : 1;
    },
    // Finger, Ohren und Hörner machen einen Arm oder Kopf nicht zum Rumpf
    whole = far(body).d,
    big = i => J[i].kids.filter(k => far(k).d + dist(J[i].rest, J[k].rest) > Math.max(need, 0.3 * whole)),
    trunk = [body],
    grow = i => {
      for (const k of J[i].kids) {
        if (ends(k) < 2) continue;
        const b = big(k),
          // Dahinter muss noch einmal etwas Großes abzweigen
          on = q => {
            const c = big(q);
            return (
              c.length >= 2 ||
              c.some(on) ||
              J[q].kids.filter(
                x =>
                  Math.abs(B.off(J[far(x).path.at(-1)].tip)) > tol &&
                  (far(x).d > 0.2 * whole || J[far(x).path.at(-1)].tip[1] < B.lo[1] + 0.05 * B.size),
              ).length >= 2
            );
          };
        if ((b.length || on(k)) && Math.abs(B.off(J[k].rest)) < 2 * tol && on(k)) {
          trunk.push(k);
          grow(k);
        }
      }
    };
  grow(body);
  const inTrunk = new Set(trunk);
  for (const j of J) j.trunk = inTrunk.has(j.i);
  B.body = body;
  const list = [],
    branch = (k, from, sub) => {
      const all = far(k),
        // An einer Hand mit Fingern endet der Arm, die Finger sind eigene Ketten
        hand = all.path.findIndex(i => J[i].kids.length > 2),
        path = hand < 0 ? all.path : all.path.slice(0, hand + 1),
        d =
          path.reduce((a, i, m) => a + (m ? dist(J[i].rest, J[path[m - 1]].rest) : 0), 0) +
          (hand < 0 ? dist(J[path.at(-1)].rest, J[path.at(-1)].tip) : 0),
        c = {
          joints: path,
          base: from,
          len: d,
          tip: J[path.at(-1)].tip ?? J[path.at(-1)].rest,
          sub,
          kids: [],
        };
      list.push(c);
      path.forEach((i, m) => {
        for (const q of J[i].kids) if (q !== path[m + 1]) c.kids.push(branch(q, i, c));
      });
      return c;
    };
  for (const i of trunk) for (const k of J[i].kids) if (!inTrunk.has(k)) branch(k, i, null);
  for (const r of roots) if (r !== top) branch(r.i, -1, null);
  const main = list.filter(c => !c.sub);
  const single = trunk.length === 1 && main.length === 1;
  // Der Boden: dort, wo die Figur steht. Ein Fisch schwimmt darüber
  const low = c => {
    let y = Infinity,
      sum = [0, 0, 0],
      n = 0;
    const S = [c, ...deep(c)]
      .flatMap(q => q.joints)
      .flatMap(i => J[i].skin.map(([m, v]) => B.meshes[m].pos[v]));
    for (const p of S) y = Math.min(y, p[1]);
    for (const p of S)
      if (p[1] < y + 0.02 * B.size) {
        sum = add(sum, p);
        n++;
      }
    c.low = S.length ? y : c.tip[1];
    c.foot = n ? mul(sum, 1 / n) : c.tip;
  };
  main.forEach(low);
  const role = c => own.get(c.joints[0]);
  const legs = main.filter(c =>
      role(c)
        ? role(c) === 'leg'
        : B.lo[1] < 0.04 * B.size &&
          c.low < B.lo[1] + 0.025 * B.size &&
          // Ein Bein geht nach unten. Ein gefaltetes wie das hintere eines Frosches ist viel länger als der Weg zum Boden
          J[c.joints[0]].rest[1] - c.low >
            Math.min(0.2 * c.len, c.joints.length > 2 ? 0.5 * dist(J[c.joints[0]].rest, c.foot) : Infinity) &&
          // Ein Schwanz, der den Boden berührt, ist kein Bein
          (Math.abs(B.off(c.tip)) > tol || norm(sub(c.tip, J[c.joints[0]].rest))[1] < -0.8),
    ),
    lo = B.lo[1];
  B.floor = Math.abs(lo) < 0.04 * B.size || (lo > 0 && !legs.length) ? 0 : lo;
  // Wer Beine hat, steht mit ihnen auf dem Boden, egal wo sein Nullpunkt liegt
  if (legs.length) B.floor = own.size ? Math.min(...legs.map(c => c.low)) : lo;
  B.lies = lo - B.floor < 0.04 * B.size;
  const mate = c => {
    const s = J[c.joints[0]].rest,
      flip = p => sub(p, mul(B.left, 2 * B.off(p)));
    return main.find(
      o =>
        o !== c &&
        dist(J[o.joints[0]].rest, flip(s)) < 2 * tol &&
        dist(o.tip, flip(c.tip)) < 4 * tol &&
        Math.abs(o.len - c.len) < 0.15 * c.len + tol,
    );
  };
  // Viele gleich lange Knochen ohne Abzweig: ein Fangarm, kein Bein
  const soft = c => {
    const L = c.joints.slice(1).map((i, k) => dist(J[i].rest, J[c.joints[k]].rest));
    return (
      c.joints.length >= 5 &&
      !c.kids.length &&
      !(c.ground && STEPS(c.joints.map(i => J[i].out))) &&
      Math.max(...L) < 2.2 * Math.min(...L)
    );
  };
  const front = Math.max(...trunk.map(i => dot(J[i].rest, B.fwd)));
  for (const c of main) {
    const s = J[c.joints[0]].rest,
      go = sub(c.tip, c.base >= 0 ? J[c.base].rest : s),
      out = Math.abs(B.off(c.tip) - B.off(s)),
      pair = mate(c);
    c.pair = pair;
    c.ground = B.lies && legs.includes(c);
    c.along = norm(sub(c.tip, s));
    const mid =
      !pair && Math.abs(B.off(s)) < 1.5 * tol && Math.abs(B.off(c.tip)) < Math.max(4 * tol, 0.35 * c.len);
    c.mid = mid;
    if (role(c) && role(c) !== 'leg') c.kind = role(c);
    else if (single) c.kind = 'spine';
    else if (c.ground && soft(c)) [c.kind, c.foot] = ['tentacle', c.tip];
    else if (c.ground) c.kind = 'leg';
    else if (mid)
      c.kind =
        dot(go, B.fwd) > -0.25 * len(go) &&
        (dot(J[c.base]?.rest ?? s, B.fwd) > front - 0.15 * B.size || go[1] > 0.5 * len(go))
          ? 'head'
          : dot(go, B.fwd) < 0
            ? 'tail'
            : 'part';
    else if (soft(c) && !(out > 0.6 * c.len && pair)) c.kind = 'tentacle';
    else if (c.joints.length < 2 || (c.joints.length < 3 && c.len < 0.3 * B.size)) c.kind = 'fin';
    else if (out > 0.55 * c.len && c.len > 0.25 * B.size && !c.kids.length) c.kind = 'wing';
    else c.kind = 'arm';
    c.side = mid || single ? '' : B.off(c.tip) >= 0 ? 'l' : 'r';
  }
  if (B.groups && !single) group(B, main, role);
  // Rund um eine Mitte angeordnet, wie bei Krake, Seestern und Qualle: durchgezählt statt links und rechts
  // Wer Kopf oder Schwanz hat, hat links und rechts
  const ring = new Map(),
    headed = main.some(c => c.mid && Math.abs(c.along[1]) < 0.75);
  for (const c of main)
    if (!c.mid && !single && !headed && !c.set && !role(c))
      ring.set(c.base, [...(ring.get(c.base) ?? []), c]);
  for (const [i, L] of ring) {
    if (L.length < 5) continue;
    const o = i >= 0 ? J[i].rest : [0, 0, 0],
      A = L.map(c => Math.atan2(dot(sub(c.tip, o), B.left), dot(sub(c.tip, o), B.fwd))).sort((a, b) => a - b),
      gap = A.map((a, k) => (k ? a - A[k - 1] : a + 2 * Math.PI - A.at(-1)));
    if (Math.max(...gap) > 1.8 * ((2 * Math.PI) / L.length)) continue;
    const kinds = L.map(c => c.kind),
      most = kinds
        .sort((a, b) => kinds.filter(k => k === a).length - kinds.filter(k => k === b).length)
        .at(-1);
    for (const c of L) {
      c.ring =
        (Math.atan2(dot(sub(c.tip, o), B.left), dot(sub(c.tip, o), B.fwd)) + 4 * Math.PI) % (2 * Math.PI);
      c.kind = most === 'head' || most === 'tail' ? 'arm' : most;
      c.side = '';
    }
  }
  // Namen: von vorn nach hinten gezählt
  const by = {},
    give = (n, c) => {
      while (by[n]) n += '_';
      c.name = n;
      by[n] = c;
    };
  for (const c of main) if (c.set) give(`${c.set.name}${c.set.L.indexOf(c) + 1}`, c);
  for (const kind of new Set(main.map(c => c.kind))) {
    const L = main.filter(c => c.kind === kind && !c.set),
      round = L.filter(c => c.ring !== undefined).sort((a, b) => a.ring - b.ring),
      rest = L.filter(c => c.ring === undefined);
    round.forEach((c, k) => give(`${kind}${k + 1}`, c));
    const rows = [];
    for (const c of [...rest].sort(
      (a, b) => dot(J[b.joints[0]].rest, B.fwd) - dot(J[a.joints[0]].rest, B.fwd),
    )) {
      if (c.extra || rows.some(r => r.includes(c))) continue;
      const o = c.pair && rest.includes(c.pair) ? c.pair : null;
      rows.push(o ? [c, o] : [c]);
    }
    // Das mittlere Bein eines Kreises zählt zuletzt, die anderen behalten ihre Namen
    for (const c of rest) if (c.extra) rows.push([c]);
    rows.forEach((r, k) => {
      const n = rows.length > 1 || round.length ? `${kind}${k + 1 + round.length}` : kind;
      for (const c of r) {
        give(n + (c.side ? '.' + c.side : ''), c);
        c.row = k;
      }
    });
  }
  // Was an einer Kette hängt: Kiefer, Ohren, Finger
  for (const c of main)
    c.kids.forEach((k, m) => {
      const s = J[k.joints[0]].rest,
        off = B.off(k.tip) - (c.mid ? 0 : B.off(c.tip));
      k.kind = role(k) ?? 'bit';
      k.side = c.mid && Math.abs(off) > 0.5 * tol ? (off > 0 ? 'l' : 'r') : '';
      k.along = norm(sub(k.tip, s));
      low(k);
      const n =
        c.kind === 'head'
          ? k.joints.some(i => EYE.test(J[i].out))
            ? 'eye'
            : k.side
              ? 'ear'
              : k.joints.some(i => JAW.test(J[i].out)) || k.tip[1] < J[k.base].rest[1] + 0.02 * B.size
                ? 'jaw'
                : 'crest'
          : null;
      const same = n && c.kids.filter((o, q) => q < m && o.stem === n && o.side === k.side).length;
      k.stem = n;
      give(
        n
          ? `${n}${same ? same + 1 : ''}${k.side ? '.' + k.side : ''}`
          : `${c.name.replace(/\.([lr])$/, '')}.f${m + 1}${c.side ? '.' + c.side : ''}`,
        k,
      );
    });
  if (trunk.length > 1) {
    const path = trunk.slice(1);
    by.spine = {
      name: 'spine',
      kind: 'spine',
      side: '',
      mid: true,
      joints: path,
      base: body,
      kids: [],
      len: path.reduce((a, i) => a + dist(J[i].rest, J[J[i].parent].rest), 0),
      tip: J[path.at(-1)].rest,
      along: norm(sub(J[path.at(-1)].rest, J[body].rest)),
    };
    low(by.spine);
    // Ohne eigene Kopfkette endet das Rückgrat im Kopf. Seine Spitze ist dann dessen sichtbares Ende, nicht das letzte Gelenk
    const e = J[path.at(-1)];
    if (
      B.groups &&
      !by.head &&
      e.skin.length &&
      e.kids.every(k => far(k).d + dist(e.rest, J[k].rest) < 0.5 * by.spine.len)
    ) {
      const S = e.skin.map(([m, v]) => B.meshes[m].pos[v]),
        mid = mul(
          S.reduce((a, p) => add(a, p), [0, 0, 0]),
          1 / S.length,
        ),
        u = norm(sub(mid, e.rest)),
        most = Math.max(...S.map(p => dot(sub(p, e.rest), u)));
      if (most > 0.02 * B.size) {
        by.spine.tip = add(e.rest, mul(u, most));
        by.spine.len += most;
        by.spine.ends = 'head';
      }
    }
  }
  B.chains = by;
  B.legs = Object.values(by).filter(c => c.ground && !c.sub);
  for (const j of J) j.chain = null;
  for (const c of Object.values(by)) c.joints.forEach((i, k) => ((J[i].chain = c), (J[i].at = k)));
  // Die Mittellinie von hinten nach vorn, für alles, was schlängelt oder schwimmt
  const back = by.tail && by.tail.base >= 0 ? [...by.tail.joints].reverse() : [],
    path = [];
  if (single) path.push(body, ...main[0].joints);
  else {
    path.push(...back);
    // Vom Schwanz bis zum Körper, dann den Rumpf entlang
    let i = by.tail ? by.tail.base : body;
    const mid = [];
    while (i >= 0 && i !== body) {
      mid.push(i);
      i = J[i].parent;
    }
    path.push(...mid, body);
    const on = new Set(path);
    path.push(...(by.spine?.joints ?? []).filter(q => !on.has(q)));
    path.push(...(by.head?.joints ?? []));
  }
  if (dot(sub(J[path.at(-1)].rest, J[path[0]].rest), B.fwd) < 0) path.reverse();
  B.line = path;
  B.tall = B.legs.length
    ? B.legs.reduce((a, c) => a + J[c.joints[0]].rest[1] - B.floor, 0) / B.legs.length
    : 0.5 * (B.hi[1] - B.floor);
}
// Reihen und Kreise aus gleichen Gliedern, in denen links, rechts und Kopf nichts heißen: durchgezählt als row1.. und limb1..
// Nur wo die Zählung nach Seiten sie sonst zerrisse, etwa in `head arm1.l arm1.r arm2.l arm2.r` für fünf Blütenblätter
function group(B, main, role) {
  const { J } = B,
    free = c => !role(c) && !c.ground && !c.kids.length,
    set = (name, L) => {
      const kinds = L.map(c => c.kind).filter(k => k !== 'head' && k !== 'tail' && k !== 'part'),
        count = k => kinds.filter(x => x === k).length,
        most = [...new Set(kinds)].sort((a, b) => count(b) - count(a))[0] ?? 'arm',
        it = { name, L };
      for (const c of L)
        Object.assign(c, { set: it, kind: most === 'wing' ? 'arm' : most, side: '', mid: name === 'row' });
    },
    taken = n => main.some(c => c.set?.name === n);
  for (const { u, L } of ranks(J)) {
    const R = L.map(c => main.find(m => m.joints[0] === c.root));
    if (R.some(c => !c || !free(c) || c.set) || taken('row')) continue;
    // Längs von vorn nach hinten, quer von links nach rechts
    const along = Math.abs(dot(u, B.fwd)) > Math.abs(dot(u, B.left)) ? B.fwd : B.left;
    // Zwei Reihen links und rechts sind Paare, keine Reihe
    if (along === B.fwd && R.some(c => c.pair)) continue;
    set('row', dot(u, along) > 0 ? R.reverse() : R);
  }
  for (const base of new Set(main.map(c => c.base))) {
    const all = main.filter(c => c.base === base && !role(c) && !c.set),
      o = base >= 0 ? J[base].rest : [0, 0, 0];
    for (const n of new Set(all.map(c => c.joints.length))) {
      const some = all.filter(c => c.joints.length === n),
        mid = some.map(c => c.len).sort((a, b) => a - b)[some.length >> 1],
        // Gleich lang, gleich hoch, gleich weit draußen: Arme, Beine und Kopf eines Männchens sind das nicht
        up = some.map(c => c.tip[1]).sort((a, b) => a - b)[some.length >> 1],
        alike = some.filter(c => Math.abs(c.len - mid) < 0.15 * mid && Math.abs(c.tip[1] - up) < 0.15 * mid),
        turn = c => Math.atan2(dot(sub(c.tip, o), B.left), dot(sub(c.tip, o), B.fwd)),
        L = alike.sort((a, b) => turn(a) - turn(b)),
        gap = L.map((c, k) => (k ? turn(c) - turn(L[k - 1]) : turn(c) + 2 * Math.PI - turn(L.at(-1))));
      if (L.length < 5 || !L.some(c => c.mid) || Math.max(...gap) > 1.5 * ((2 * Math.PI) / L.length))
        continue;
      // Steht der Körper auf ihnen, trägt auch das mittlere, das sonst als Kopf oder Schwanz gälte
      if (L.filter(c => c.ground).length > L.length / 2) {
        for (const c of L)
          if (!c.ground && B.lies) Object.assign(c, { ground: true, kind: 'leg', side: '', extra: true });
      } else if (L.every(free) && !taken('limb')) {
        set(
          'limb',
          L.sort(
            (a, b) =>
              ((turn(a) + 4 * Math.PI + 1e-6) % (2 * Math.PI)) -
              ((turn(b) + 4 * Math.PI + 1e-6) % (2 * Math.PI)),
          ),
        );
        for (const c of L) c.ring = (turn(c) + 4 * Math.PI) % (2 * Math.PI);
      }
    }
  }
}

// Eigene Namen
function rename(B, names) {
  const by = B.chains;
  for (let [old, now] of Object.entries(names)) {
    old = B.alias[old] ?? old;
    if (!by[old]) throw new Error(`rename ${old}: no such chain, there are: ${Object.keys(by).join(' ')}`);
    by[now] = by[old];
    by[now].name = safe(now);
    delete by[old];
  }
}
const deep = c => c.kids.flatMap(k => [k, ...deep(k)]);

const cm = v => `${Math.round(100 * v)}cm`;
// Der Körper in wenigen Zeilen
export function describe(B, file = 'x.glb', compact = false) {
  const { J } = B,
    place = i =>
      i < 0
        ? 'its own root'
        : J[i].trunk || !J[i].chain
          ? i === B.body
            ? 'body'
            : 'spine'
          : J[i].chain.name,
    C = Object.values(B.chains),
    done = new Set(),
    lines = [];
  const L = [0, 1, 2].map(k => B.hi[k] - B.lo[k]),
    side = B.left[0] ? 0 : 2;
  lines.push(
    `${file}: ${cm(L[2 - side])} long, ${cm(L[side])} wide, ${cm(L[1])} high, ${J.length} ${B.rigid ? 'parts' : 'bones'}, faces ${B.faces.toUpperCase()} (wrong? \`faces ${B.faces === '-z' ? '+z' : '-z'}\`)${B.lies ? '' : `, floats ${cm(B.lo[1])} above the ground`}`,
    `body = ${J[B.body].out}, ${cm(J[B.body].rest[1] - B.floor)} above the ground: carries everything`,
  );
  for (const c of C) {
    if (c.base < 0 && !c.joints.includes(B.body))
      lines.push(
        'REVIEW ' +
          c.name +
          ' separate root ' +
          J[c.joints[0]].out +
          '; possible prop, use role ' +
          c.name +
          ' prop',
      );
    else if (!c.sub && c.kind === 'head' && c.len < 0.12 * B.size)
      lines.push(
        'REVIEW ' + c.name + ' short head candidate ' + J[c.joints[0]].out + '; check for decoration',
      );
    else if (c.kind === 'arm' && c.along[1] > 0.55 && c.kids.length)
      lines.push(
        'REVIEW ' +
          c.name +
          ' upward branch, possible head; pivots: ' +
          c.joints.map(i => J[i].out).join(', '),
      );
  }
  // Viele gleiche Ketten, etwa die Beine eines Tausendfüßlers, stehen in einer Zeile
  const alike = c => {
    if (c.set) return c.set.L;
    const m = /^([a-z]+)(\d+)(\.[lr])?$/.exec(c.name);
    if (!m || c.sub) return [c];
    const L = [c];
    for (let n = +m[2] + 1; ; n++) {
      const o = C.find(k => k.name === m[1] + n + (m[3] ?? ''));
      if (
        !o ||
        o.joints.length !== c.joints.length ||
        Math.abs(o.len - c.len) > 0.2 * c.len ||
        o.ground !== c.ground
      )
        break;
      L.push(o);
    }
    return L.length > 3 ? L : [c];
  };
  for (let c of C) {
    if (done.has(c)) continue;
    const row = alike(c);
    if (row.length > 1) {
      c = row[0];
      const both =
          c.side && C.some(k => k.name === c.name.replace(/\.([lr])$/, (_, s) => (s === 'l' ? '.r' : '.l'))),
        n = both ? '.lr' : c.side ? '.' + c.side : '';
      for (const k of row) {
        done.add(k);
        if (both)
          for (const q of C) if (q.name.replace(/\.[lr]$/, '') === k.name.replace(/\.[lr]$/, '')) done.add(q);
      }
      lines.push(
        `${c.name.replace(/\.[lr]$/, '')}${n} to ${row.at(-1).name.replace(/\.[lr]$/, '')}${n}: ${c.joints.length} bones, ${cm(c.len)}${Math.abs(row.at(-1).len - c.len) > 0.2 * c.len ? ` to ${cm(row.at(-1).len)}` : ' each'}, ${c.ring !== undefined ? 'counted from the front over its left all around' : c.set && Math.abs(dot(sub(J[row.at(-1).joints[0]].rest, J[c.joints[0]].rest), B.fwd)) < Math.abs(dot(sub(J[row.at(-1).joints[0]].rest, J[c.joints[0]].rest), B.left)) ? 'counted from its left to its right' : 'counted from front to back'}${c.ground ? `, ${c.kind === 'leg' ? 'stand' : 'lie'} on the ground` : ''}; ${c.name.replace(/\d+(\.[lr])?$/, '')}s = all`,
      );
      continue;
    }
    const o =
        c.side && C.find(k => k.name === c.name.replace(/\.([lr])$/, (_, s) => (s === 'l' ? '.r' : '.l'))),
      n = o ? c.name.replace(/\.[lr]$/, '.lr') : c.name;
    done.add(c);
    if (o) done.add(o);
    const t = c.along,
      way = [
        [dot(t, B.fwd), 'forward', 'back'],
        [t[1], 'up', 'down'],
        [
          dot(t, B.left) * (c.side === 'r' ? -1 : 1),
          c.side ? 'outward' : 'to its left',
          c.side ? 'inward' : 'to its right',
        ],
      ]
        .filter(q => Math.abs(q[0]) > 0.4)
        .sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))
        .map(q => (q[0] > 0 ? q[1] : q[2]))
        .join(' and ');
    lines.push(
      `${n}: ${c.joints.length} bone${c.joints.length > 1 ? 's' : ''}, ${cm(c.len)}, from ${place(c.base)} ${way}${c.ground ? `, ${c.kind === 'leg' ? 'stands' : 'lies'} on the ground` : ''} (${J[c.joints[0]].out}..${J[c.joints.at(-1)].out})`,
    );
  }
  if (!compact && C.some(c => c.kind !== 'spine'))
    lines.push(
      `a role is wrong? \`kind CHAIN ${ROLES.join('|')}\` below \`creature from\`: legs carry the body and step, the others are free`,
    );
  const T = Object.values(B.things);
  if (T.length)
    lines.push(
      `things in the file (left, height, forward in cm): ${T.slice(0, 12)
        .map(t => {
          const [a, b] = [B.coords(t.lo), B.coords(t.hi)],
            r = k => `${Math.round(100 * Math.min(a[k], b[k]))}..${Math.round(100 * Math.max(a[k], b[k]))}`;
          return `${t.name} ${r(0)}, ${r(1)}, ${r(2)}`;
        })
        .join('; ')}${T.length > 12 ? ` +${T.length - 12}` : ''}`,
    );
  return lines;
}
