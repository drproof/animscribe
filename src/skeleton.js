// Ein Skelett für ein fertiges Modell, das keins hat. Wer das Modell in Bildern ansieht, nennt die Gelenke in Zentimetern,
// daraus entstehen hier Knochen und Haut. Netz, Material und Textur der Datei bleiben, wie sie sind
import { inflateSync } from 'node:zlib';
import { add, sub, mul, cross, norm, dist } from './math.js';
import { Bin, readGLB, readAcc, mat4, mm } from './gltf.js';
import { rayTree, weights } from './skinweights.js';
import { cutMouth, MOUTH } from './mouth.js';

const FACES = { '+z': [1, 0, 0, 1], '-z': [-1, 0, 0, -1], '+x': [0, -1, 1, 0], '-x': [0, 1, -1, 0] };

// ---- Die Datei mit den Gelenken
export function parseSkeleton(src) {
  const S = { file: null, faces: '+z', up: 'y', height: null, texture: null, joints: [] },
    by = new Map();
  let last = null;
  src.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim(),
      fail = m => {
        throw new Error(`line ${i + 1}: ${m}`);
      };
    if (!line) return;
    const [w, ...a] = line.split(/\s+/);
    if (w === 'skeleton') {
      if (a[0] !== 'for' || !a[1]) fail('use: skeleton for MODEL.glb or MODEL.obj');
      return void (S.file = a.slice(1).join(' '));
    }
    if (w === 'faces') {
      if (!FACES[a[0]]) fail(`faces: use one of ${Object.keys(FACES).join(' ')}`);
      return void (S.faces = a[0]);
    }
    if (w === 'up') {
      if (!['y', 'z'].includes(a[0])) fail('up: use y or z');
      return void (S.up = a[0]);
    }
    if (w === 'height') {
      if (!(+a[0] > 0)) fail('use: height CM');
      return void (S.height = +a[0] / 100);
    }
    if (w === 'texture') return void (S.texture = a.join(' '));
    if (w === 'lips') {
      const n = a.findIndex(v => /^(teeth|beak)$/.test(v)),
        L = (n < 0 ? a : a.slice(0, n)).map(v => v.split(',').map(x => (x === '' ? NaN : +x / 100)));
      if (L.length < 2 || L.some(p => p.length !== 2 || p.some(Number.isNaN)))
        fail('use: lips UP,FORWARD UP,FORWARD ... [teeth 7] in cm, from the corner of the mouth to just in front of the muzzle');
      if (L.some((p, k) => k && p[1] <= L[k - 1][1])) fail('lips: every point lies further forward than the one before');
      return void (S.lips = { lips: L, teeth: n < 0 || a[n] === 'beak' ? 0 : Math.round(+(a[n + 1] ?? 7)), ln: i + 1 });
    }
    // NAME SEITE,HOCH,VORN [end] [< ELTERN]
    const p = a[0]?.split(',').map(v => (v === '?' ? null : v === '' ? NaN : +v / 100));
    if (!p || p.length !== 3 || p.some(Number.isNaN))
      fail(`"${line}": use NAME LEFT,UP,FORWARD [end] [< PARENT] in cm, ? for one number animscribe should find`);
    if (p.filter(v => v === null).length > 1) fail('only one ? per joint');
    const rest = a.slice(1),
      lt = rest.indexOf('<'),
      parent = lt < 0 ? last : rest[lt + 1],
      other = rest.filter((v, k) => v !== 'end' && v !== 'rigid' && (lt < 0 || (k !== lt && k !== lt + 1)));
    if (other.length) fail(`unknown "${other[0]}"`);
    if (lt >= 0 && !parent) fail('a name is missing after <');
    const m = /^(.*)\.lr$/.exec(w);
    for (const s of m ? ['l', 'r'] : [null]) {
      const name = s ? `${m[1]}.${s}` : w;
      if (by.has(name)) fail(`joint ${name} is there twice`);
      let up = null;
      if (parent) {
        up = /\.lr$/.test(parent) ? (s ? parent.replace(/lr$/, s) : fail(`${name} needs one side of ${parent}`)) : parent;
        if (!by.has(up)) fail(`no joint "${up}" above, there are: ${[...by.keys()].join(' ')}`);
        if (by.get(up).end) fail(`${up} is an end, nothing hangs on it`);
      }
      const j = { name, p: p.slice(), parent: up, end: rest.includes('end'), side: s, ln: i + 1 };
      // Haar, Zopf, Schmuck: gehört ganz zum Gelenk darüber und bekommt keinen Knochen
      j.rigid = !!up && (rest.includes('rigid') || by.get(up).rigid);
      if (rest.includes('rigid') && !up) fail('the first joint can not be rigid');
      if (j.end && !up) fail('the first joint can not be an end');
      by.set(name, j);
      S.joints.push(j);
    }
    // Ein Ende ist kein Gelenk: Was danach ohne `<` kommt, hätte keinen Halt
    last = rest.includes('end') ? null : w;
    if (last === null) S.afterEnd = i + 1;
  });
  if (!S.file) throw new Error('first line: skeleton for MODEL.glb or MODEL.obj');
  if (S.lips) {
    const jaw = by.get('jaw');
    if (!jaw?.parent) throw new Error(`line ${S.lips.ln}: lips needs the hinge of the jaw: \`jaw 0,UP,FORWARD < head\`, under the ear`);
    if (jaw.p[2] >= S.lips.lips[0][1]) throw new Error(`line ${jaw.ln}: the hinge lies behind the corner of the mouth`);
  }
  const roots = S.joints.filter(j => !j.parent);
  if (roots.length > 1)
    throw new Error(
      `line ${roots[1].ln}: ${roots[1].name} hangs on nothing, write \`< PARENT\` behind it (after an \`end\` line it is always needed)`,
    );
  return S;
}

// ---- Das Modell lesen. Alles wird zu einer GLB im Speicher, auch ein OBJ
function objToGLB(text, read, texture) {
  const V = [],
    T = [],
    N = [],
    mtl = {},
    groups = new Map();
  let mat = '';
  const group = () => {
    if (!groups.has(mat)) groups.set(mat, { pos: [], uv: [], nrm: [], idx: [], at: new Map() });
    return groups.get(mat);
  };
  const notes = [];
  for (const raw of text.split(/\r?\n/)) {
    const [w, ...a] = raw.trim().split(/\s+/);
    if (w === 'v') V.push(a.slice(0, 3).map(Number));
    else if (w === 'vt') T.push([+a[0], 1 - +(a[1] ?? 0)]);
    else if (w === 'vn') N.push(a.map(Number));
    else if (w === 'usemtl') mat = a.join(' ');
    else if (w === 'mtllib') {
      let cur = null;
      try {
        for (const l of read(a.join(' ')).toString('utf8').split(/\r?\n/)) {
          const [k, ...b] = l.trim().split(/\s+/);
          if (k === 'newmtl') cur = mtl[b.join(' ')] = {};
          else if (k === 'Kd' && cur) cur.color = b.slice(0, 3).map(Number);
          else if (k === 'map_Kd' && cur) cur.map = b.at(-1);
        }
      } catch {
        notes.push(`${a.join(' ')} is not beside the model, colours are missing`);
      }
    } else if (w === 'f') {
      const G = group(),
        ids = a.map(s => {
          if (!G.at.has(s)) {
            const [v, t, n] = s.split('/').map(Number),
              pick = (L, k) => (k ? L[k < 0 ? L.length + k : k - 1] : undefined);
            G.at.set(s, G.pos.length);
            G.pos.push(pick(V, v));
            G.uv.push(pick(T, t));
            G.nrm.push(pick(N, n));
          }
          return G.at.get(s);
        });
      for (let k = 2; k < ids.length; k++) G.idx.push([ids[0], ids[k - 1], ids[k]]);
    }
  }
  if (!groups.size) throw new Error('no faces in this .obj');
  const g = {
      asset: { version: '2.0', generator: 'animscribe' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'Model', mesh: 0 }],
      meshes: [{ name: 'Model', primitives: [] }],
      materials: [],
    },
    bin = new Bin(g);
  for (const [name, G] of groups) {
    const M = mtl[name] ?? {},
      map = texture ?? M.map,
      pbr = { metallicFactor: 0, roughnessFactor: 0.8 },
      hasUV = G.uv.every(Boolean);
    let img = null;
    if (map && hasUV)
      try {
        img = read(map);
      } catch {
        if (texture) throw new Error(`texture ${texture} not found`);
        notes.push(`${map} is not beside the model, the texture is missing`);
      }
    if (img) {
      const png = img[0] === 0x89;
      if (!png && img[0] !== 0xff) throw new Error(`${map}: only .png and .jpg textures`);
      const image = (g.images ??= []).push({ mimeType: png ? 'image/png' : 'image/jpeg', bufferView: rawView(bin, img) }) - 1;
      pbr.baseColorTexture = { index: (g.textures ??= []).push({ source: image }) - 1 };
    } else pbr.baseColorFactor = [...(M.color ?? [0.6, 0.6, 0.6]), 1];
    g.materials.push({ name: name || 'Model', pbrMetallicRoughness: pbr });
    g.meshes[0].primitives.push({
      attributes: {
        POSITION: bin.f32(G.pos, 'VEC3', true, 34962),
        ...(G.nrm.every(Boolean) && { NORMAL: bin.f32(G.nrm, 'VEC3', false, 34962) }),
        ...(hasUV && { TEXCOORD_0: bin.f32(G.uv, 'VEC2', false, 34962) }),
      },
      indices: bin.add(new Uint32Array(G.idx.flat()), 'SCALAR', 5125, {}, 34963),
      material: g.materials.length - 1,
    });
  }
  return { ...readGLB(bin.glb()), notes };
}
// Bytes ohne eigenen Accessor, etwa ein Bild
function rawView(bin, bytes) {
  const u = new Uint8Array(bytes.length + ((4 - (bytes.length % 4)) % 4));
  u.set(bytes);
  bin.add(u, 'SCALAR', 5121);
  bin.g.accessors.pop();
  bin.g.bufferViews.at(-1).byteLength = bytes.length;
  return bin.g.bufferViews.length - 1;
}

// Modell in Metern, Füße auf dem Boden, in der Mitte, Blick nach +Z
export function loadModel(S, read) {
  const buf = read(S.file),
    { g, bin, notes = [] } = /\.obj$/i.test(S.file)
      ? objToGLB(buf.toString('utf8'), read, S.texture)
      : readGLB(new Uint8Array(buf));
  if (g.skins?.length)
    throw new Error(`${S.file} already has a skeleton: \`animscribe pose ${S.file}\` shows it, nothing to rig`);
  const par = (g.nodes ?? []).map(() => -1),
    W = [],
    world = i => (W[i] ??= par[i] < 0 ? mat4(g.nodes[i]) : mm(world(par[i]), mat4(g.nodes[i]))),
    prims = [];
  g.nodes?.forEach((n, i) => n.children?.forEach(c => (par[c] = i)));
  const [a, b, c, d] = FACES[S.faces],
    turn = p => {
      const [x, y, z] = S.up === 'z' ? [p[0], p[2], -p[1]] : p;
      return [a * x + b * z, y, c * x + d * z];
    };
  g.nodes?.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const m = world(i),
      way = v => [0, 1, 2].map(k => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2]),
      // Normalen brauchen bei ungleicher Skalierung die Kofaktoren statt der Matrix
      C = [
        [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8]],
        [m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9]],
        [m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]],
      ],
      flip = m[0] * C[0][0] + m[4] * C[1][0] + m[8] * C[2][0] < 0;
    for (const p of g.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue;
      if (p.extensions?.KHR_draco_mesh_compression) throw new Error('the mesh is compressed (Draco), save it without compression first');
      let pos, T, nrm, tan;
      try {
        pos = readAcc({ g, bin }, p.attributes.POSITION);
        T = p.indices === undefined ? pos.map((_, k) => k) : readAcc({ g, bin }, p.indices).flat();
        nrm = p.attributes.NORMAL === undefined ? null : readAcc({ g, bin }, p.attributes.NORMAL);
        tan = p.attributes.TANGENT === undefined ? null : readAcc({ g, bin }, p.attributes.TANGENT);
      } catch (e) {
        throw e.message === 'compressed' ? new Error('the mesh is compressed (3D generators often do that), unpack it first: npx @gltf-transform/cli dequantize in.glb out.glb') : e;
      }
      const idx = [];
      for (let k = 0; k + 2 < T.length; k += 3) idx.push(flip ? [T[k], T[k + 2], T[k + 1]] : [T[k], T[k + 1], T[k + 2]]);
      prims.push({
        node: i,
        prim: p,
        flip,
        idx,
        pos: pos.map(v => turn(add(way(v), [m[12], m[13], m[14]]))),
        nrm: nrm?.map(v =>
          norm(turn(mul([0, 1, 2].map(k => C[0][k] * v[0] + C[1][k] * v[1] + C[2][k] * v[2]), flip ? -1 : 1))),
        ),
        tan: tan?.map(v => [...norm(turn(way(v))), flip ? -v[3] : v[3]]),
      });
    }
  });
  if (!prims.length) throw new Error('no mesh in this file');
  const box = () =>
    [Infinity, -Infinity].map((s, e) =>
      [0, 1, 2].map(k => prims.reduce((q, p) => p.pos.reduce((r, v) => (e ? Math.max(r, v[k]) : Math.min(r, v[k])), q), s)),
    );
  const [lo, hi] = box(),
    tall = hi[1] - lo[1];
  let k = S.height ? S.height / tall : 1;
  // KI-Generatoren liefern Modelle oft in einer Einheitsbox oder in Zentimetern
  if (!S.height && (tall > 20 || tall < 0.02)) {
    k = 10 ** -Math.round(Math.log10(tall));
    notes.push(`the file is not in metres, taken as ${(tall * k * 100).toFixed(0)} cm tall: say \`height CM\``);
  }
  const o = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  for (const p of prims) p.pos = p.pos.map(v => mul(sub(v, o), k));
  return { g, bin, prims, notes, lo: mul(sub(lo, o), k), hi: mul(sub(hi, o), k), ...weld(prims) };
}

// Punkte, die nur wegen Textur oder Kante doppelt sind, gehören für Skelett und Haut zusammen
function weld(prims) {
  const at = new Map(),
    P = [],
    tris = [],
    size = Math.max(...prims.flatMap(p => p.pos.slice(0, 1)).flat().map(Math.abs), 0.1),
    grid = 1e-5 * size;
  for (const p of prims) {
    p.weld = p.pos.map(v => {
      const k = v.map(x => Math.round(x / grid)).join();
      if (!at.has(k)) at.set(k, P.push(v) - 1);
      return at.get(k);
    });
    for (const t of p.idx) {
      const q = t.map(i => p.weld[i]);
      if (q[0] !== q[1] && q[1] !== q[2] && q[0] !== q[2]) tris.push(q);
    }
  }
  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of tris) {
    const n = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i][k] += n[k];
  }
  return { P, tris, N: N.map(norm) };
}

// ---- Gelenke an ihren Platz
// Wo eine Gerade im Fleisch läuft: [von, bis] entlang der Achse
function flesh(M, ray, p, k) {
  const o = p.slice(),
    d = [0, 0, 0],
    from = M.lo[k] - 1;
  // Genau durch eine Kante träfe der Strahl doppelt oder gar nicht
  for (let e = 0; e < 3; e++) if (e !== k) o[e] += 1.7e-5 * (e + 1);
  o[k] = from;
  d[k] = 1;
  const out = [];
  let n = 0,
    start = 0;
  for (const h of ray.all(o, d)) {
    const was = n;
    n += h.into ? 1 : -1;
    if (was <= 0 && n > 0) start = h.t + from;
    if (was > 0 && n <= 0) out.push([start, h.t + from]);
  }
  return out;
}
export function placeJoints(S, M) {
  const ray = rayTree(M.P, M.tris),
    cm = v => (v * 100).toFixed(1),
    problems = [];
  const done = new Map();
  for (const j of S.joints) {
    if (j.side === 'r') {
      const l = done.get(j.name.replace(/r$/, 'l'));
      j.p = [-l.p[0], l.p[1], l.p[2]];
    } else {
      const k = j.p.indexOf(null);
      if (k >= 0) {
        let L = flesh(M, ray, j.p, k);
        if (!L.length)
          throw new Error(`line ${j.ln}: ${j.name}: no flesh there, look at the picture again: \`animscribe points\``);
        if (j.side && k === 0) {
          L = L.filter(([, b]) => b > 0);
          const own = L.filter(([a]) => a > -0.005);
          if (!own.length)
            throw new Error(
              `line ${j.ln}: ${j.name}: at this height the body is one piece from ${cm(L[0]?.[0] ?? 0)} to ${cm(L[0]?.[1] ?? 0)}, say how far left the joint is`,
            );
          L = own;
        }
        // Mehrere Stücke hintereinander: das dickste
        const [a, b] = L.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] ? y : x));
        j.p[k] = (a + b) / 2;
      }
    }
    done.set(j.name, j);
  }
  // Ein Ende darf an der Oberfläche liegen, ein Gelenk nicht
  for (const j of S.joints) {
    if (j.end) continue;
    const In = [0, 1, 2].filter(k => flesh(M, ray, j.p, k).some(([a, b]) => a <= j.p[k] && b >= j.p[k])).length;
    if (In < 2) problems.push(`OUTSIDE ${j.name}: ${j.p.map(cm).join(',')} is not inside the body -> move it, or put ? for one number`);
  }
  for (const j of S.joints)
    if (j.parent && dist(j.p, done.get(j.parent).p) < 0.004 * (M.hi[1] - M.lo[1]))
      problems.push(`SAME ${j.name} lies on ${j.parent} -> move or drop one`);
  return { problems, ray };
}

// ---- Alles zusammen: die fertige GLB
export function rigModel(S, read) {
  const M = loadModel(S, read),
    { problems, ray } = placeJoints(S, M),
    parts = S.joints.filter(j => !j.end),
    joints = parts.filter(j => !j.rigid),
    at = new Map(joints.map((j, i) => [j.name, i])),
    pos = new Map(S.joints.map(j => [j.name, j.p]));
  if (joints.length > 255) throw new Error('at most 255 joints');
  // Ein Knochen reicht von seinem Gelenk zu jedem, das daran hängt
  const bones = parts.map((j, i) => {
    const kids = S.joints.filter(k => k.parent === j.name);
    if (kids.length)
      return { i, name: j.name, segs: kids.map(k => [j.p, k.p]), start: !!j.parent, stop: kids.some(k => !k.end) };
    // Ohne `end` läuft der letzte Knochen geradeaus weiter bis kurz vor die Haut, sonst teilte er sich die Spitze mit dem davor
    const d = j.parent ? norm(sub(j.p, pos.get(j.parent))) : [0, 1, 0],
      out = ray.all(j.p, d).find(h => !h.into);
    return { i, name: j.name, segs: [[j.p, add(j.p, mul(d, 0.9 * (out?.t ?? 0)))]], start: !!j.parent };
  });
  const R = weights(M, bones, ray);
  // Starre Teile wurden beim Verteilen der Haut mitgezählt, damit sie nicht an Hals oder Rücken kleben. Ihre Haut geht an ihr Gelenk
  if (parts.length > joints.length) {
    const real = parts.map(j => {
      while (j.rigid) j = parts.find(k => k.name === j.parent);
      return at.get(j.name);
    });
    R.J.forEach((J, v) => {
      const sum = new Map();
      J.forEach((b, k) => R.W[v][k] > 0 && sum.set(real[b], (sum.get(real[b]) ?? 0) + R.W[v][k]));
      const L = [...sum];
      R.J[v] = J.map((_, k) => L[k]?.[0] ?? 0);
      R.W[v] = J.map((_, k) => L[k]?.[1] ?? 0);
    });
    R.most = joints.map(j => R.most[parts.indexOf(j)]);
  }
  // Der Kiefer bekommt seine Haut aus dem Schnitt an den Lippen, nicht aus der Nähe zum Knochen
  let mouth = null;
  if (S.lips) {
    const [jaw, head] = [at.get('jaw'), at.get(S.joints.find(j => j.name === 'jaw').parent)];
    R.J.forEach((J, v) => {
      const k = J.findIndex((b, k) => b === jaw && R.W[v][k] > 0),
        h = J.findIndex((b, k) => b === head && R.W[v][k] > 0);
      if (k < 0) return;
      if (h < 0) J[k] = head;
      else {
        R.W[v][h] += R.W[v][k];
        R.W[v][k] = 0;
      }
    });
    mouth = cutMouth(M, R, S.lips, pos.get('jaw'), jaw, head, ray);
    R.most[jaw] = 1;
  }
  const
    { g, bin } = M,
    B = new Bin(g, bin);
  // Was bisher Netze trug, wird leer. Netz und Skelett stehen danach direkt in der Szene
  const meshOf = new Map();
  for (const p of M.prims) {
    const n = g.nodes[p.node],
      a = { ...p.prim.attributes },
      nrm = p.nrm ?? p.weld.map(i => M.N[i]);
    a.POSITION = B.f32(p.pos, 'VEC3', true, 34962);
    a.NORMAL = B.f32(nrm, 'VEC3', false, 34962);
    if (p.tan) a.TANGENT = B.f32(p.tan, 'VEC4', false, 34962);
    a.JOINTS_0 = B.add(new Uint8Array(p.weld.flatMap(i => R.J[i])), 'VEC4', 5121, {}, 34962);
    a.WEIGHTS_0 = B.f32(p.weld.map(i => R.W[i]), 'VEC4', false, 34962);
    if (!meshOf.has(p.node)) meshOf.set(p.node, { name: g.meshes[n.mesh].name ?? n.name ?? 'Model', primitives: [] });
    const q = { ...p.prim, attributes: a };
    delete q.targets;
    for (const m of p.more ?? []) a[m.k] = B.f32(m.rows, m.type, false, 34962);
    if (p.flip || p.cut) q.indices = B.add(new Uint32Array(p.idx.flat()), 'SCALAR', 5125, {}, 34963);
    meshOf.get(p.node).primitives.push(q);
  }
  if (mouth) {
    const to = meshOf.get(M.prims.find(p => p.cut).node).primitives;
    mouth.forEach((p, k) => {
      if (!p.pos.length) return;
      to.push({
        attributes: {
          POSITION: B.f32(p.pos, 'VEC3', true, 34962),
          NORMAL: B.f32(p.nrm, 'VEC3', false, 34962),
          JOINTS_0: B.add(new Uint8Array(p.J.flatMap(j => [j, 0, 0, 0])), 'VEC4', 5121, {}, 34962),
          WEIGHTS_0: B.f32(p.J.map(() => [1, 0, 0, 0]), 'VEC4', false, 34962),
        },
        indices: B.add(new Uint32Array(p.idx.flat()), 'SCALAR', 5125, {}, 34963),
        material: (g.materials ??= []).push(structuredClone(MOUTH[k])) - 1,
      });
    });
  }
  g.meshes = [...meshOf.values()];
  g.nodes = joints.map((j, i) => ({
    name: j.name,
    translation: j.parent ? sub(j.p, pos.get(j.parent)) : j.p,
    ...(joints.some(k => k.parent === j.name) && {
      children: joints.flatMap((k, n) => (k.parent === j.name ? [n] : [])),
    }),
  }));
  g.skins = [
    {
      name: 'Skeleton',
      skeleton: 0,
      joints: joints.map((_, i) => i),
      inverseBindMatrices: B.f32(joints.map(j => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(j.p, -1), 1]), 'MAT4'),
    },
  ];
  g.meshes.forEach((m, i) => g.nodes.push({ name: m.name, mesh: i, skin: 0 }));
  g.scenes = [{ name: 'Scene', nodes: [0, ...g.meshes.map((_, i) => joints.length + i)] }];
  g.scene = 0;
  // Alte Bewegungen, Kameras und Lichter meinten Knoten, die es nicht mehr gibt
  for (const k of ['animations', 'cameras']) delete g[k];
  if (g.extensions) delete g.extensions.KHR_lights_punctual;
  prune(B);
  joints.forEach((j, i) => {
    if (R.most[i] < 0.2) problems.push(`EMPTY ${j.name} moves no skin -> move it deeper into its part, or drop it`);
  });
  return { M, S, R, joints, problems, notes: [...M.notes, ...R.notes], glb: B.glb(), at };
}
// Daten, auf die nichts mehr zeigt, fallen weg. Sonst stünde jedes Netz zweimal in der Datei
function prune(B) {
  const { g } = B,
    all = new Uint8Array(B.n);
  let o = 0;
  for (const c of B.chunks) {
    all.set(c, o);
    o += c.length;
  }
  const A = new Map(),
    V = new Map(),
    acc = i => (A.has(i) || A.set(i, A.size), A.get(i)),
    view = i => (V.has(i) || V.set(i, V.size), V.get(i));
  for (const m of g.meshes)
    for (const p of m.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = acc(p.attributes[k]);
      if (p.indices !== undefined) p.indices = acc(p.indices);
    }
  for (const s of g.skins) s.inverseBindMatrices = acc(s.inverseBindMatrices);
  g.accessors = [...A.keys()].map(i => {
    const a = { ...g.accessors[i] };
    if (a.bufferView !== undefined) a.bufferView = view(a.bufferView);
    if (a.sparse)
      a.sparse = {
        ...a.sparse,
        indices: { ...a.sparse.indices, bufferView: view(a.sparse.indices.bufferView) },
        values: { ...a.sparse.values, bufferView: view(a.sparse.values.bufferView) },
      };
    return a;
  });
  for (const i of g.images ?? []) if (i.bufferView !== undefined) i.bufferView = view(i.bufferView);
  B.chunks = [];
  B.n = 0;
  g.bufferViews = [...V.keys()].map(i => {
    const v = g.bufferViews[i],
      from = v.byteOffset ?? 0,
      pad = (4 - (B.n % 4)) % 4;
    if (pad) B.chunks.push(new Uint8Array(pad));
    B.n += pad;
    B.chunks.push(all.subarray(from, from + v.byteLength));
    const w = { ...v, byteOffset: B.n };
    B.n += v.byteLength;
    return w;
  });
}

// ---- Farbe je Punkt für Bilder: Augen und Flecken helfen beim Finden der Gelenke
export function pointColours(M) {
  const { g, bin } = M,
    cache = new Map(),
    srgb = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  return M.prims.map(p => {
    const m = g.materials?.[p.prim.material]?.pbrMetallicRoughness ?? {},
      base = (m.baseColorFactor ?? [1, 1, 1]).slice(0, 3).map(srgb),
      t = m.baseColorTexture,
      uv = p.prim.attributes[`TEXCOORD_${t?.texCoord ?? 0}`];
    if (!t || uv === undefined) return m.baseColorFactor ? () => base : () => [0.62, 0.62, 0.62];
    const s = g.textures[t.index].source;
    if (!cache.has(s)) {
      const v = g.bufferViews[g.images?.[s]?.bufferView];
      cache.set(s, v ? readPNG(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)) : null);
    }
    const I = cache.get(s);
    if (!I) return () => [0.62, 0.62, 0.62];
    const L = readAcc({ g, bin }, uv).map(([u, v]) => {
      const x = Math.min(I.w - 1, Math.floor((u - Math.floor(u)) * I.w)),
        y = Math.min(I.h - 1, Math.floor((v - Math.floor(v)) * I.h));
      return I.at(x, y).map((c, k) => c * base[k]);
    });
    return i => L[i];
  });
}
// PNG mit 8 Bit, ohne Zeilensprung. Alles andere wird grau gezeichnet, in der GLB bleibt das Bild unberührt
export function readPNG(b) {
  if (b[0] !== 0x89) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength),
    w = d.getUint32(16),
    h = d.getUint32(20),
    type = b[25],
    n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (b[24] !== 8 || b[28] || !n) return null;
  const parts = [];
  let pal = null;
  for (let o = 8; o + 8 < b.length; ) {
    const l = d.getUint32(o),
      k = String.fromCharCode(...b.subarray(o + 4, o + 8)),
      c = b.subarray(o + 8, o + 8 + l);
    if (k === 'IDAT') parts.push(c);
    if (k === 'PLTE') pal = c;
    o += 12 + l;
  }
  const z = inflateSync(Buffer.concat(parts)),
    row = w * n,
    px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = z[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= n ? px[y * row + x - n] : 0,
        u = y ? px[(y - 1) * row + x] : 0,
        c = x >= n && y ? px[(y - 1) * row + x - n] : 0,
        q = a + u - c,
        [qa, qu, qc] = [Math.abs(q - a), Math.abs(q - u), Math.abs(q - c)],
        e = [0, a, u, (a + u) >> 1, qa <= qu && qa <= qc ? a : qu <= qc ? u : c][f];
      px[y * row + x] = z[y * (row + 1) + 1 + x] + e;
    }
  }
  return {
    w,
    h,
    at: (x, y) => {
      const o = y * row + x * n,
        v = pal && type === 3 ? pal.subarray(px[o] * 3, px[o] * 3 + 3) : n < 3 ? [px[o], px[o], px[o]] : px.subarray(o, o + 3);
      return [v[0] / 255, v[1] / 255, v[2] / 255];
    },
  };
}
