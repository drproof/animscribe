// glTF 2.0 (GLB) schreiben, lesen und Animationen an vorhandene GLBs anhaengen
import { sub, add, qmul, qinv, qrot, qnorm, qdot, qang, slerp, dist, mix, mul, lerp } from './math.js';
import { rgb } from './model.js';
import { matchBones } from './figure.js';
import { detect } from './detect.js';
import { findFingers } from './fingers.js';

const lin = c => c.map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
export class Bin {
  constructor(g, bytes = []) {
    this.g = g;
    this.chunks = bytes.length ? [bytes] : [];
    this.n = bytes.length;
    g.accessors ??= [];
    g.bufferViews ??= [];
  }
  add(arr, type, comp, extra = {}, target) {
    const w = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type],
      pad = (4 - (this.n % 4)) % 4;
    if (pad) {
      this.chunks.push(new Uint8Array(pad));
      this.n += pad;
    }
    const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    this.g.bufferViews.push({
      buffer: 0,
      byteOffset: this.n,
      byteLength: b.length,
      ...(target && { target }),
    });
    this.chunks.push(b);
    this.n += b.length;
    return (
      this.g.accessors.push({
        bufferView: this.g.bufferViews.length - 1,
        componentType: comp,
        count: arr.length / w,
        type,
        ...extra,
      }) - 1
    );
  }
  f32(rows, type, mm, target) {
    const a = new Float32Array(rows.flat());
    const e = {};
    if (mm) {
      const w = rows[0].length ?? 1;
      e.min = Array(w).fill(Infinity);
      e.max = Array(w).fill(-Infinity);
      for (let i = 0; i < a.length; i++) {
        e.min[i % w] = Math.min(e.min[i % w], a[i]);
        e.max[i % w] = Math.max(e.max[i % w], a[i]);
      }
    }
    return this.add(a, type, 5126, e, target);
  }
  glb() {
    const pad = (4 - (this.n % 4)) % 4;
    if (pad) {
      this.chunks.push(new Uint8Array(pad));
      this.n += pad;
    }
    this.g.buffers = [{ byteLength: this.n }];
    let j = new TextEncoder().encode(JSON.stringify(this.g));
    const jl = Math.ceil(j.length / 4) * 4,
      out = new Uint8Array(12 + 8 + jl + 8 + this.n).fill(32),
      v = new DataView(out.buffer);
    v.setUint32(0, 0x46546c67, true);
    v.setUint32(4, 2, true);
    v.setUint32(8, out.length, true);
    v.setUint32(12, jl, true);
    v.setUint32(16, 0x4e4f534a, true);
    out.set(j, 20);
    let o = 20 + jl;
    v.setUint32(o, this.n, true);
    v.setUint32(o + 4, 0x004e4942, true);
    o += 8;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}
// ueberfluessige Schluessel entfernen
function reduce(ts, vs, err, ip, tol, max = Infinity) {
  // max: groesster Abstand zweier Schluessel, bei Drehungen 90 Grad, damit die Drehrichtung eindeutig bleibt
  const keep = [0];
  let a = 0;
  for (let b = 2; b < ts.length; b++) {
    if (err(vs[a], vs[b]) > max) {
      a = b - 1;
      keep.push(a);
      continue;
    }
    for (let k = a + 1; k < b; k++)
      if (err(vs[k], ip(vs[a], vs[b], (ts[k] - ts[a]) / (ts[b] - ts[a]))) > tol) {
        a = b - 1;
        keep.push(a);
        break;
      }
  }
  keep.push(ts.length - 1);
  return keep;
}
export function anim(bin, S, locals) {
  // locals: [{node, t:[..]|null, r:[..]|null}]
  const A = { name: S.name, samplers: [], channels: [] },
    put = (node, path, vs, type, err, ip, tol) => {
      // full: jedes Bild auf demselben Raster, zum Weiterverarbeiten
      if (!S.full && vs.every(v => err(v, vs[0]) < tol)) vs = [vs[0], vs.at(-1)];
      const ts = vs.length === 2 ? [0, S.dur] : S.times,
        k =
          vs.length === 2
            ? [0, 1]
            : S.full
              ? ts.map((_, i) => i)
              : reduce(ts, vs, err, ip, tol, type === 'VEC4' ? 90 : undefined);
      A.channels.push({ sampler: A.samplers.length, target: { node, path } });
      const key = k.join();
      const inp = (cache[key + ts.length] ??= bin.f32(
        k.map(i => [ts[i]]),
        'SCALAR',
        true,
      ));
      A.samplers.push({
        input: inp,
        output: bin.f32(path === 'weights' ? k.flatMap(i => vs[i].map(v => [v])) : k.map(i => vs[i]), type),
        interpolation: 'LINEAR',
      });
    },
    cache = {};
  for (const l of locals) {
    if (l.r) {
      const q = l.r.map(qnorm);
      for (let i = 1; i < q.length; i++) if (qdot(q[i], q[i - 1]) < 0) q[i] = q[i].map(v => -v);
      put(l.node, 'rotation', q, 'VEC4', qang, slerp, l.rtol ?? 0.06);
    }
    if (l.t) put(l.node, 'translation', l.t, 'VEC3', dist, mix, l.tol ?? 1e-4);
    if (l.w)
      put(
        l.node,
        'weights',
        l.w,
        'SCALAR',
        (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))),
        mix,
        0.004,
      );
  }
  return A;
}
const meshPrim = (bin, m, mat) => ({
  attributes: {
    POSITION: bin.f32(m.pos, 'VEC3', true, 34962),
    NORMAL: bin.f32(m.nrm, 'VEC3', false, 34962),
    ...(m.J && {
      JOINTS_0: bin.add(new Uint8Array(m.J.flat()), 'VEC4', 5121, {}, 34962),
      WEIGHTS_0: bin.f32(m.W, 'VEC4', false, 34962),
    }),
    ...(m.col && { COLOR_0: bin.f32(m.col.map(lin), 'VEC3', false, 34962) }),
  },
  indices: bin.add(new Uint32Array(m.idx.flat()), 'SCALAR', 5125, {}, 34963),
  material: mat,
});

const materials =
  (M, g, at = {}) =>
  n =>
    (at[n] ??=
      (g.materials ??= []).push(
        (x => ({
          name: n,
          pbrMetallicRoughness: {
            baseColorFactor: [...lin(rgb(x.color)), 1],
            metallicFactor: x.metal ?? 0,
            roughnessFactor: x.rough ?? 0.7,
          },
        }))(M.mats[n] ?? { color: '#b8bcc4' }),
      ) - 1);

export function writeGLB(M, solved) {
  const { nodes } = M,
    g = {
      asset: { version: '2.0', generator: 'animscribe 0.1' },
      scene: 0,
      scenes: [{ name: M.name, nodes: [] }],
      nodes: [],
      meshes: [],
      materials: [],
      animations: [],
    },
    bin = new Bin(g);
  const mat = materials(M, g);
  const loc = (n, Wi, pi, Wp, pp) => {
    const P = n.parent < 0 ? null : nodes[n.parent],
      Gi = qmul(Wi, n.R);
    if (!P) return [Gi, pi];
    const q = qinv(qmul(Wp, P.R));
    return [qmul(q, Gi), qrot(q, sub(pi, pp))];
  };
  nodes.forEach((n, i) => {
    const [r, t] = loc(n, [0, 0, 0, 1], n.rest, [0, 0, 0, 1], n.parent < 0 ? null : nodes[n.parent].rest),
      o = { name: n.out ?? n.name, translation: t, rotation: qnorm(r) };
    g.nodes.push(o);
    (n.parent < 0 ? g.scenes[0].nodes : (g.nodes[n.parent].children ??= [])).push(i);
    if (n.geo?.mesh && !n.skinned) {
      g.meshes.push({ name: n.name, primitives: [meshPrim(bin, n.geo.mesh, mat(n.mat ?? 'default'))] });
      o.mesh = g.meshes.length - 1;
    }
  });
  const skin = (mesh, name, mt) => {
    const js = [...new Set(mesh.J.flatMap((j, i) => j.filter((_, k) => mesh.W[i][k] > 0)))].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i < js.length; i++) {
      const p = nodes[js[i]].parent;
      if (p >= 0 && nodes[p].fig === nodes[js[i]].fig && !js.includes(p)) js.push(p);
    }
    js.sort((a, b) => a - b);
    const at = new Map(js.map((j, i) => [j, i]));
    const ibm = js.map(j => {
      const n = nodes[j],
        q = qinv(n.R),
        c = [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ].map(e => qrot(q, e)),
        t = qrot(q, mul(n.rest, -1));
      return [...c[0], 0, ...c[1], 0, ...c[2], 0, ...t, 1];
    });
    (g.skins ??= []).push({ name, joints: js, inverseBindMatrices: bin.f32(ibm, 'MAT4') });
    g.meshes.push({
      name,
      primitives: [
        meshPrim(
          bin,
          { ...mesh, J: mesh.J.map((j, i) => j.map((x, k) => (mesh.W[i][k] > 0 ? at.get(x) : 0))) },
          mt,
        ),
      ],
    });
    g.nodes.push({ name, mesh: g.meshes.length - 1, skin: g.skins.length - 1 });
    g.scenes[0].nodes.push(g.nodes.length - 1);
  };
  if (M.figureSkin) {
    M.mats['figure'] ??= { color: '#ffffff', rough: 0.75 };
    skin(M.figureSkin, 'Body', mat('figure'));
  }
  for (const s of M.skins)
    skin(
      s.colored ? s.mesh : { ...s.mesh, col: null },
      s.name,
      mat(s.colored ? 'figure' : (s.mat ?? 'default')),
    );
  for (const S of solved) {
    const L = [];
    nodes.forEach((n, i) => {
      if (n.joint === 'fixed' || n.shape === 'point') return;
      const v = S.frames.map(f =>
        loc(n, f.W[i], f.p[i], n.parent < 0 ? null : f.W[n.parent], n.parent < 0 ? null : f.p[n.parent]),
      );
      const tr = v.map(x => x[1]),
        mv = tr.some(t => dist(t, g.nodes[i].translation) > 1e-6);
      L.push({
        node: i,
        r: n.joint === 'slide' ? null : v.map(x => x[0]),
        // Small angular errors compound along a planted leg. Retain the
        // solved samples for continuous walkers, still sharing time arrays.
        ...(S.clip?.march?.opt.continuous && { rtol: 0.001, tol: 0.000002 }),
        t: mv || n.joint === 'slide' || n.joint === 'free' ? tr : null,
      });
    });
    if (L.length)
      g.animations.push({
        ...anim(bin, S, L),
        extras: { loop: S.loop, ...((S.gait ?? S.march) && { speed: (S.gait ?? S.march).speed }) },
      });
  }
  for (const k of ['meshes', 'materials', 'animations']) if (!g[k].length) delete g[k];
  return bin.glb();
}

// ---- Lesen
export function readGLB(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (v.getUint32(0, true) !== 0x46546c67)
    throw new Error('not a .glb file (convert .fbx or .gltf to .glb first)');
  let o = 12,
    g,
    bin = new Uint8Array(0);
  while (o < buf.byteLength) {
    const n = v.getUint32(o, true),
      t = v.getUint32(o + 4, true),
      d = buf.subarray(o + 8, o + 8 + n);
    if (t === 0x4e4f534a) g = JSON.parse(new TextDecoder().decode(d));
    else if (t === 0x004e4942) bin = new Uint8Array(d);
    o += 8 + n;
  }
  return { g, bin };
}
export function readAcc({ g, bin }, i) {
  const a = g.accessors[i],
    w = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type],
    [T, m] = {
      5120: ['getInt8', 127],
      5121: ['getUint8', 255],
      5122: ['getInt16', 32767],
      5123: ['getUint16', 65535],
      5125: ['getUint32', 1],
      5126: ['getFloat32', 1],
    }[a.componentType],
    sz = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
  if (a.sparse) {
    // Gesichtsformen speichern oft nur die Punkte, die sich bewegen
    const all =
        a.bufferView === undefined
          ? Array.from({ length: a.count }, () => Array(w).fill(0))
          : readAcc({ g: { ...g, accessors: [{ ...a, sparse: undefined }] }, bin }, 0),
      part = (q, type, componentType) =>
        readAcc({ g: { ...g, accessors: [{ ...q, count: a.sparse.count, type, componentType }] }, bin }, 0);
    const at = part(a.sparse.indices, 'SCALAR', a.sparse.indices.componentType);
    part({ ...a.sparse.values, normalized: a.normalized }, a.type, a.componentType).forEach(
      (v, k) => (all[at[k][0]] = v),
    );
    return all;
  }
  if (a.bufferView === undefined) throw new Error('compressed');
  const b = g.bufferViews[a.bufferView];
  if (b.buffer || b.extensions) throw new Error('compressed');
  const d = new DataView(bin.buffer, bin.byteOffset + (b.byteOffset || 0) + (a.byteOffset || 0)),
    st = b.byteStride || sz * w;
  return Array.from({ length: a.count }, (_, r) =>
    Array.from({ length: w }, (_, c) => {
      const x = d[T](r * st + c * sz, true);
      return a.normalized ? x / m : x;
    }),
  );
}
export const mat4 = n => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1],
    s = n.scale ?? [1, 1, 1],
    t = n.translation ?? [0, 0, 0],
    c = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ].map((e, i) => mul(qrot([x, y, z, w], e), s[i]));
  return [...c[0], 0, ...c[1], 0, ...c[2], 0, ...t, 1];
};
export const mm = (a, b) => {
  const r = Array(16);
  for (let c = 0; c < 4; c++)
    for (let i = 0; i < 4; i++)
      r[c * 4 + i] =
        a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3];
  return r;
};
const mv = (m, p) => [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
export const minv = m => {
  const a = [0, 1, 2].map(c => [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]]),
    cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
    r = [cr(a[1], a[2]), cr(a[2], a[0]), cr(a[0], a[1])],
    d = a[0][0] * r[0][0] + a[0][1] * r[0][1] + a[0][2] * r[0][2];
  const R = r.map(v => mul(v, 1 / d)),
    t = [m[12], m[13], m[14]];
  return [
    R[0][0],
    R[1][0],
    R[2][0],
    0,
    R[0][1],
    R[1][1],
    R[2][1],
    0,
    R[0][2],
    R[1][2],
    R[2][2],
    0,
    ...R.map(v => -(v[0] * t[0] + v[1] * t[1] + v[2] * t[2])),
    1,
  ];
};
export const mrot = m => {
  const n = c => {
    const v = [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]],
      l = Math.hypot(...v);
    return v.map(x => x / l);
  };
  const X = n(0),
    Y = n(1),
    Z = n(2),
    tr = X[0] + Y[1] + Z[2];
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4];
  } else if (X[0] > Y[1] && X[0] > Z[2]) {
    const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2;
    q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s];
  } else if (Y[1] > Z[2]) {
    const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2;
    q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s];
  } else {
    const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2;
    q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s];
  }
  return qnorm(q);
};

export function worldOf(g) {
  const par = g.nodes.map(() => -1),
    W = [];
  g.nodes.forEach((n, i) =>
    n.children?.forEach(c => {
      par[c] = i;
    }),
  );
  const w = i => (W[i] ??= par[i] < 0 ? mat4(g.nodes[i]) : mm(w(par[i]), mat4(g.nodes[i])));
  g.nodes.forEach((_, i) => w(i));
  return { W, par };
}
// Zuordnung über Teile der Namen (upperleg.l, thigh.L, LeftForeArm, ...), wenn sie eine saubere Kette ergeben
function namedBones(names, par) {
  const aid = /ik\b|ikt|ik[-_.]|control|pole|target|twist|roll|scaler|slot|cover|pad|_end|nub|cannon|piston/i,
    sideOf = n =>
      /(^|[^a-z])l([^a-z]|$)|left/i.test(n) ? 'l' : /(^|[^a-z])r([^a-z]|$)|right/i.test(n) ? 'r' : '',
    plain = names.map(n => (n && !aid.test(n) ? n.toLowerCase().replace(/[^a-z]/g, '') : '')),
    above = (i, j) => {
      for (let k = par[i]; k >= 0; k = par[k]) if (k === j) return true;
      return false;
    },
    // Der oberste passende Knochen unter `under`
    find = (re, side, under) => {
      let best = -1;
      const deep = i => (par[i] < 0 ? 0 : 1 + deep(par[i]));
      plain.forEach((n, i) => {
        if (!n || !re.test(n) || sideOf(names[i]) !== side || (under !== undefined && !above(i, under)))
          return;
        if (best < 0 || deep(i) < deep(best)) best = i;
      });
      return best;
    },
    map = {};
  const put = (k, i) => (i >= 0 ? ((map[k] = i), true) : false);
  if (!put('hips', find(/hips?$|pelvis/, ''))) return null;
  if (!put('head', find(/head/, '', map.hips))) return null;
  for (const c of 'lr') {
    if (
      !put('leg.' + c, find(/thigh|upperleg|upleg/, c)) ||
      !put('knee.' + c, find(/shin|calf|lowerleg|(^|left|right)leg/, c, map['leg.' + c])) ||
      !put('foot.' + c, find(/foot|ankle/, c, map['knee.' + c])) ||
      !put('arm.' + c, find(/upperarm|uparm|(left|right)arm/, c, map.hips)) ||
      !put('elbow.' + c, find(/forearm|lowerarm|loarm/, c, map['arm.' + c]))
    )
      return null;
    if (
      !put('hand.' + c, find(/hand/, c, map['elbow.' + c])) &&
      !put('hand.' + c, find(/wrist|palm/, c, map['elbow.' + c]))
    )
      return null;
    put('toe.' + c, find(/toe|ball/, c, map['foot.' + c]));
    const up = par[map['arm.' + c]];
    if (up >= 0 && /shoulder|clav|collar/.test(plain[up])) map['clav.' + c] = up;
  }
  // Was zwischen Becken und Kopf liegt, ist die Wirbelsäule
  const L = [];
  for (let k = par[map.head]; k >= 0 && k !== map.hips; k = par[k]) L.unshift(k);
  while (L.length > 1 && /neck/.test(plain[L.at(-1)])) map.neck = L.pop();
  if (!L.length) return null;
  map.spine = L[0];
  if (L.length > 1) map.spine2 = L.at(-1);
  if (L.length > 2) map.spine1 = L[L.length >> 1];
  return map;
}
// Ein Tier mit den eigenen Namen aus `animscribe guide rig`
function beastNames(names) {
  const map = {},
    at = (k, n) => {
      const i = names.indexOf(n);
      if (i >= 0) map[k] ??= i;
    };
  for (const n of ['hips', 'spine', 'spine1', 'spine2', 'neck', 'neck1', 'neck2', 'neck3', 'head', 'jaw']) at(n, n);
  at('spine2', 'chest');
  at('tail1', 'tail');
  for (let i = 1; i < 9 && names.includes('tail' + i); i++) at('tail' + i, 'tail' + i);
  for (const c of 'lr')
    for (const n of ['clav', 'arm', 'elbow', 'hand', 'paw', 'leg', 'knee', 'foot', 'toe']) at(`${n}.${c}`, `${n}.${c}`);
  // Flügel mit drei Knochen: Oberarm, Unterarm, Hand. Die Hand spielt den vorderen Finger des eigenen Drachen
  if (['wing', 'wing1', 'wing2'].every(n => names.includes(n + '.l') && names.includes(n + '.r')))
    for (const c of 'lr') for (const [k, n] of [['wing', 'wing'], ['wing1', 'wing1'], ['fin1', 'wing2']]) at(`${k}.${c}`, `${n}.${c}`);
  return map;
}
export function loadSkeleton(buf, beast = false, own = {}, weapons = []) {
  // own: Zuordnung aus bone-Zeilen
  const { g, bin } = readGLB(buf),
    par = g.nodes.map(() => -1);
  g.nodes.forEach((n, i) =>
    n.children?.forEach(c => {
      par[c] = i;
    }),
  );
  let W = [],
    root = null;
  const world = i =>
    (W[i] ??=
      par[i] < 0
        ? root
          ? mm(root, mat4(g.nodes[i]))
          : mat4(g.nodes[i])
        : mm(world(par[i]), mat4(g.nodes[i])));
  g.nodes.forEach((_, i) => world(i));
  const used = new Set((g.skins ?? []).flatMap(s => s.joints)),
    names = g.nodes.map((n, i) => (used.size && !used.has(i) ? '' : (n.name ?? '')));
  let map = beast ? beastNames(names) : matchBones(names),
    found = false,
    turned = false;
  const need = [
      'hips',
      'spine',
      'head',
      'arm.l',
      'arm.r',
      'elbow.l',
      'elbow.r',
      'hand.l',
      'hand.r',
      'leg.l',
      'leg.r',
      'knee.l',
      'knee.r',
      'foot.l',
      'foot.r',
      'toe.l',
      'toe.r',
    ],
    miss = need.filter(k => map[k] === undefined);
  const at = i => W[i].slice(12, 15),
    YAW = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1],
    js = used.size ? [...used] : g.nodes.map((_, i) => i),
    ys = js.map(i => at(i)[1]),
    span = Math.max(...ys) - Math.min(...ys);
  if (span > 12 || span < 0.04) {
    const k = 10 ** -Math.round(Math.log10(span / 1.5));
    root = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
    W = [];
    g.nodes.forEach((_, i) => world(i));
  } // Einheit ist nicht Meter
  // `arm.l` heißt auch das Vorderbein eines Tieres: Hände auf dem Boden gehören zu keinem Menschen
  const height = k => at(map[k])[1] - Math.min(...ys),
    paws = !beast && names[map['hand.l']] === 'hand.l' && !miss.length && height('hand.l') < 0.5 * height('leg.l');
  if (paws) map = {};
  if (miss.some(k => !/^toe/.test(k)) || (!beast && miss.length) || paws) {
    // Namen unbekannt: aus Lage und Aufbau erkennen
    const go = () =>
      detect(
        g.nodes.map((_, i) => at(i)),
        par,
        js,
        i => /(_|\.)?(end|top|nub|tip)(_|\.|\d|$)|jaw|mouth|tongue|chin/i.test(names[i]),
      );
    let d = go();
    // Hilfsknochen für IK neben dem Körper verwirren die Erkennung, sprechende Namen helfen dann weiter
    if (!beast && (!d || d.quad)) {
      const byName = namedBones(names, par);
      if (byName) d = { map: byName, quad: false };
    }
    if (d && beast && at(d.map.arm_ ?? d.map['arm.l'])[2] < at(d.map['leg.l'])[2]) {
      root = mm(root ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], YAW);
      W = [];
      g.nodes.forEach((_, i) => world(i));
      d = go();
    }
    if (!d)
      throw new Error(
        'skeleton not recognised: it needs mirrored legs under a hip bone, Y up, facing +Z or -Z; name bones with "bone leg.l NAME"',
      );
    if (d.quad !== beast)
      throw new Error(
        d.quad
          ? 'this skeleton walks on four legs: use "beast from FILE"'
          : 'this skeleton has two legs: use "figure from FILE"',
      );
    map = d.map;
    // Ein Mensch hat hier nur einen Halsknochen. Was ein Zopf dahinter vortäuscht, gehört zum Knochen davor
    if (!beast) for (const k of ['neck1', 'neck2', 'neck3']) delete map[k];
    found = true;
  }
  for (const [k, n] of Object.entries(own)) {
    const i = g.nodes.findIndex(x => x.name === n);
    if (i < 0) throw new Error(`bone ${k}: "${n}" not in the file`);
    map[k] = i;
  }
  // In 3ds Max hängen die Beine an der untersten Wirbelsäule, und das Becken darüber trägt einen Teil der Haut. Dann führt das Becken.
  const boss = par[map.hips];
  if (
    !beast &&
    !own.hips &&
    boss >= 0 &&
    used.has(boss) &&
    /pelvis|hips?\b/i.test(names[boss]) &&
    Math.hypot(...sub(at(boss), at(map.hips))) <
      0.35 * Math.hypot(...sub(at(map['leg.l']), at(map['knee.l'])))
  )
    map.hips = boss;
  const lost = need.filter(k => map[k] === undefined && !/^toe/.test(k));
  if (lost.length)
    throw new Error(`skeleton: no bone for ${lost.join(' ')}; add lines like "bone ${lost[0]} NAME"`);
  const P0 = k => at(map[k]);
  if (!beast && map['toe.l'] !== undefined && P0('toe.l')[2] < P0('foot.l')[2]) {
    root = root ? mm(root, YAW) : YAW;
    turned = true;
    W = [];
    g.nodes.forEach((_, i) => world(i));
  } // Figur blickt nach -Z: im gedrehten Raum rechnen
  const joints = Object.fromEntries(Object.entries(map).map(([k, i]) => [k, W[i].slice(12, 15)]));
  if (joints['foot.l'][0] < joints['foot.r'][0])
    for (const k of Object.keys(joints))
      if (found && k.endsWith('.l')) {
        const r = k.slice(0, -1) + 'r';
        [map[k], map[r]] = [map[r], map[k]];
        [joints[k], joints[r]] = [joints[r], joints[k]];
      }
  if (
    joints['foot.l'][0] < joints['foot.r'][0] ||
    (joints['toe.l'] && joints['toe.l'][2] < joints['foot.l'][2] - 0.02)
  )
    throw new Error('character must stand upright, Y up, facing +Z or -Z');
  if (!beast)
    for (const c of 'lr') {
      if (Object.keys(map).some(k => /^(thumb|index|middle|ring|pinky)\d/.test(k) && k.endsWith(c))) continue;
      const F = findFingers(
        map['hand.' + c],
        map['elbow.' + c],
        i => W[i].slice(12, 15),
        i => (g.nodes[i].children ?? []).filter(k => used.has(k) || !used.size),
        names,
      );
      for (const [k, i] of Object.entries(F)) {
        map[`${k}.${c}`] = i;
        joints[`${k}.${c}`] = W[i].slice(12, 15);
      }
    }
  // Netz im Ruhe-Raum fuer die Vorschau
  const anc = i => {
      while (i >= 0) {
        const k = Object.keys(map).find(k => map[k] === i);
        if (k) return k;
        i = par[i];
      }
      return 'hips';
    },
    meshes = [],
    // Waffen, die schon in der Datei stecken, zählen nicht zum Körper
    held = Object.fromEntries(weapons.map(k => [k, []])),
    weaponAt = i => {
      for (; i >= 0; i = par[i])
        if (held[g.nodes[i].name] && !Object.values(map).includes(i)) return g.nodes[i].name;
    };
  let skipped = 0;
  // Starre Netze neben dem Skelett (Kiste, Ball, Boden) gehören nicht zum Körper
  // Starre Netze an einem Knochen (Waffe, Hut, Buch) lassen sich so ebenfalls messen
  const things = [],
    hung = [],
    apart = i => {
      for (let k = i; k >= 0; k = par[k]) if (used.has(k)) return false;
      return used.size > 0;
    };
  g.nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    if (n.skin === undefined && apart(i)) {
      const t = thing({ g, bin }, n, W[i]);
      if (t) things.push({ ...t, node: i });
      return;
    }
    if (n.skin === undefined && used.size && !weaponAt(i) && hung.length < 40) {
      const bone = anc(i),
        t = thing({ g, bin }, n, W[i], joints[bone]);
      if (t) hung.push({ ...t, node: i, bone });
    }
    for (const p of g.meshes[n.mesh].primitives)
      try {
        if ((p.mode ?? 4) !== 4 || p.extensions?.KHR_draco_mesh_compression) throw 0;
        let pos = readAcc({ g, bin }, p.attributes.POSITION);
        const idx = p.indices === undefined ? pos.map((_, k) => k) : readAcc({ g, bin }, p.indices).flat(),
          sk = n.skin !== undefined && p.attributes.JOINTS_0 !== undefined ? g.skins[n.skin] : null;
        let J, Wt;
        if (sk) {
          const ib = readAcc({ g, bin }, sk.inverseBindMatrices),
            MM = sk.joints.map((j, k) => mm(W[j], ib[k])),
            A = sk.joints.map(anc);
          const j0 = readAcc({ g, bin }, p.attributes.JOINTS_0);
          Wt = readAcc({ g, bin }, p.attributes.WEIGHTS_0);
          pos = pos.map((q, k) =>
            j0[k].reduce((s, j, c) => (Wt[k][c] ? add(s, mul(mv(MM[j], q), Wt[k][c])) : s), [0, 0, 0]),
          );
          J = j0.map(r => r.map(j => A[j]));
        } else {
          const a = anc(i);
          pos = pos.map(q => mv(W[i], q));
          J = pos.map(() => [a]);
          Wt = pos.map(() => [1]);
        }
        const c = g.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [0.7, 0.7, 0.7];
        (held[weaponAt(i)] ?? meshes).push({
          pos,
          idx: Array.from({ length: idx.length / 3 }, (_, k) => idx.slice(k * 3, k * 3 + 3)),
          J,
          W: Wt,
          src: { node: i, prim: p },
          // Hut, Umhang, Buch: starr angehängt, während der Körper selbst eine Haut hat
          on: !sk && used.size ? n.name : undefined,
          col: c.slice(0, 3).map(v => v ** (1 / 2.2)),
          metal: g.materials?.[p.material]?.pbrMetallicRoughness?.metallicFactor ?? 1,
        });
      } catch {
        skipped++;
      }
  });
  // fehlende Gelenke rechnerisch ergaenzen: sie bewegen sich mit, werden aber nicht exportiert
  const virt = [],
    V = (k, p) => {
      if (!joints[k]) {
        joints[k] = p;
        virt.push(k);
      }
    },
    J = joints,
    low = k => {
      const L = [];
      for (const m of meshes)
        m.pos.forEach((p, i) => {
          if (m.J[i].some((j, c) => j === k && m.W[i][c] > 0.5)) L.push(p);
        });
      return L;
    };
  const up = J['leg.l'][1],
    tipOf = (k, o) => {
      const L = low(k),
        y = L.length ? Math.min(...L.map(p => p[1])) : 0,
        F = L.filter(p => p[1] < y + 0.06 * up),
        z = F.length ? Math.max(...F.map(p => p[2])) : o[2] + 0.17 * up;
      return { y, z };
    };
  if (!J.neck) V('neck', mix(J.spine2 ?? J.spine, J.head, 0.6));
  if (!beast) {
    if (!J.spine2) V('spine2', mix(J.spine, J.neck, 0.55));
    if (!J.spine1) V('spine1', mix(J.spine, J.spine2, 0.5));
    for (const c of 'lr')
      if (!J['clav.' + c])
        V(
          'clav.' + c,
          mix([J['arm.' + c][0] * 0.25, J['arm.' + c][1], J['arm.' + c][2]], J['arm.' + c], 0.1),
        );
  }
  const tips = {};
  for (const c of 'lr')
    for (const [f, t] of beast
      ? [
          ['foot', 'toe'],
          ['hand', 'paw'],
        ]
      : [['foot', 'toe']]) {
      const o = J[f + '.' + c],
        q = tipOf(J[t + '.' + c] ? t + '.' + c : f + '.' + c, o),
        z = Math.max(q.z, o[2] + 0.04 * up);
      if (!J[t + '.' + c])
        V(t + '.' + c, [o[0], Math.max(q.y + 0.03 * up, 0), lerp(o[2], z, beast ? 0.45 : 0.62)]);
      tips[t + '.' + c] = [J[t + '.' + c][0], q.y + 0.02 * up, Math.max(z, J[t + '.' + c][2] + 0.05 * up)];
    }
  if (beast) {
    if (!J.spine2) V('spine2', mix(J.hips, J.neck, 0.75));
    if (!J.spine1) V('spine1', mix(J.spine, J.spine2, 0.5));
    if (!J.neck1) V('neck1', mix(J.neck, J.head, 0.5));
  }
  const floor = Math.min(
    ...meshes.flatMap(m => (m.pos.length ? [m.pos.reduce((a, p) => Math.min(a, p[1]), 1e9)] : [])),
    J['foot.l'][1],
  );
  return {
    g,
    bin,
    map,
    joints,
    W,
    par,
    meshes,
    held,
    skipped,
    root,
    virt,
    tips,
    floor,
    found,
    turned,
    things,
    hung,
  };
}
// Form und Maße eines starren Netzes in seinen eigenen Achsen: Kugel, Zylinder oder Quader.
// Besteht es aus mehreren Stücken und füllt seinen Umriss kaum (Besen, Schild am Pfahl), kommen die Stücke einzeln dazu.
// grip: Ort des Knochens, an dem es hängt. Die Spitze ist der Punkt, der am weitesten davon weg ist.
function thing(file, n, world, grip) {
  const size = [0, 4, 8].map(k => Math.hypot(...world.slice(k, k + 3))),
    P = [],
    idxAll = [],
    up = [],
    top = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    },
    // Punkte am selben Ort gehören zusammen, auch wenn jede Seite ihre eigenen hat
    same = new Map();
  for (const p of file.g.meshes[n.mesh].primitives)
    try {
      if ((p.mode ?? 4) !== 4) continue;
      const from = P.length,
        V = readAcc(file, p.attributes.POSITION),
        idx = p.indices === undefined ? V.map((_, k) => k) : readAcc(file, p.indices).flat();
      for (const v of V) {
        const q = v.map((x, k) => x * size[k]),
          key = q.map(x => Math.round(x * 2000)).join();
        if (!same.has(key)) same.set(key, P.length);
        up.push(same.get(key));
        P.push(q);
      }
      for (let k = 0; k + 2 < idx.length; k += 3) {
        const a = top(from + idx[k]);
        up[top(from + idx[k + 1])] = a;
        up[top(from + idx[k + 2])] = a;
        idxAll.push([from + idx[k], from + idx[k + 1], from + idx[k + 2]]);
      }
    } catch {
      return null;
    }
  if (!P.length) return null;
  const whole = form(P),
    real = p =>
      mv(
        world,
        p.map((v, k) => v / (size[k] || 1)),
      ),
    groups = new Map();
  P.forEach((p, i) => {
    const t = top(i);
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(p);
  });
  const pieces = [...groups.values()].map(form).sort((a, b) => room(b) - room(a)),
    split =
      pieces.length > 1 && pieces.length <= 12 && pieces.reduce((v, q) => v + room(q), 0) < 0.6 * room(whole);
  return {
    name: n.name ?? 'thing',
    ...whole,
    ...(split ? { pieces } : {}),
    ...(grip
      ? {
          tip: P.map(p => ({ p, d: dist(real(p), grip) })).reduce((a, b) => (b.d > a.d ? b : a)).p,
          mesh: { pos: P.map(p => sub(p, whole.mid)), idx: idxAll },
        }
      : {}),
    rest: real(whole.mid),
  };
}
const room = q => q.box.reduce((a, b) => a * b, 1);
function form(P) {
  const lo = [0, 1, 2].map(k => Math.min(...P.map(p => p[k]))),
    hi = [0, 1, 2].map(k => Math.max(...P.map(p => p[k]))),
    mid = lo.map((v, k) => (v + hi[k]) / 2),
    half = lo.map((v, k) => Math.max(1e-3, (hi[k] - v) / 2)),
    Q = P.map(p => p.map((v, k) => v - mid[k])),
    like = (a, b) => Math.abs(a - b) < 0.04 * Math.max(a, b),
    r = half[0],
    round = like(r, half[2]) && Q.every(q => Math.hypot(q[0], q[2]) < 1.03 * r),
    // Alle Punkte liegen auf einer Kugel
    ball = round && like(r, half[1]) && Q.every(q => like(Math.hypot(...q), r)),
    box = half.map(v => 2 * v);
  return {
    mid,
    box,
    shape: ball ? 'ball' : round && Q.length > 12 ? 'cyl' : 'box',
    dims: ball ? [r] : round && Q.length > 12 ? [r, 2 * half[1]] : box,
  };
}
// Eigene Teile (Waffen, Ziele, Kisten) in die fremde Datei haengen: an den Knochen oder frei in die Szene
function addParts(ext, M, g, bin) {
  const parts = M.nodes.filter(
      n => !n.fig && (n.geo?.mesh || n.joint !== 'fixed') && !n.soft && !n.skinned && !n.inFile,
    ),
    mat = materials(M, g),
    at = new Map(),
    out = [];
  for (const n of parts) {
    let up = n.parent < 0 ? null : M.nodes[n.parent];
    while (up && !at.has(up) && ext.map[up.name] === undefined)
      up = up.parent < 0 ? null : M.nodes[up.parent];
    const bone = up && !at.has(up) ? ext.map[up.name] : null,
      // Raum des Elternknotens in Ruhe; fremde Knochen sind oft skaliert
      base = bone !== null ? ext.W[bone] : up ? null : ext.root,
      inv = base && minv(base),
      size = base ? 1 / Math.cbrt(Math.abs(det(base))) : 1,
      local = f => {
        const W = f ? qmul(f.W[n.i], n.R) : n.R,
          p = f ? f.p[n.i] : n.rest;
        if (up) {
          // Lage gegenueber dem Elternteil, zurueckgedreht in dessen Ruhelage
          const Wu = f ? f.W[up.i] : [0, 0, 0, 1],
            pu = f ? f.p[up.i] : up.rest,
            d = qrot(qinv(Wu), sub(p, pu)),
            q = qmul(qinv(Wu), W);
          if (!base) return [qmul(qinv(up.R), q), qrot(qinv(up.R), d)];
          return [qmul(qinv(mrot(base)), q), mv(inv, add(up.rest, d))];
        }
        return base ? [qmul(qinv(mrot(base)), W), mv(inv, p)] : [W, p];
      },
      [r, t] = local(null),
      node = { name: n.out ?? n.name, translation: t, rotation: qnorm(r) };
    if (Math.abs(size - 1) > 1e-6) node.scale = [size, size, size];
    if (n.geo?.mesh) {
      g.meshes.push({ name: n.name, primitives: [meshPrim(bin, n.geo.mesh, mat(n.mat ?? 'default'))] });
      node.mesh = g.meshes.length - 1;
    }
    const i = g.nodes.push(node) - 1;
    at.set(n, i);
    if (up) (g.nodes[bone ?? at.get(up)].children ??= []).push(i);
    else g.scenes[g.scene ?? 0].nodes.push(i);
    out.push({
      moves(S) {
        if (n.joint === 'fixed' && !S.clip.holds?.some(h => h.n === n)) return [];
        const v = S.frames.map(local);
        return [{ node: i, r: v.map(x => x[0]), t: v.map(x => x[1]), tol: 1e-4 * size }];
      },
    });
  }
  return out;
}
function apartNode(n) {
  if (!n.matrix) return;
  const w = n.matrix;
  delete n.matrix;
  n.translation = w.slice(12, 15);
  n.rotation = mrot(w);
  n.scale = [0, 1, 2].map(c => Math.hypot(w[c * 4], w[c * 4 + 1], w[c * 4 + 2]));
}
const det = m =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) -
  m[4] * (m[1] * m[10] - m[2] * m[9]) +
  m[8] * (m[1] * m[6] - m[2] * m[5]);
// bare: nur die Animationen kommen dazu, eigene Teile (Waffen, Ziele) bleiben draußen
// others: Spuren desselben Clips, die nicht zum Skelett gehören (Gesicht, Dinge daneben), aus der alten Fassung behalten
export function appendAnims(ext, M, solved, keepOld, bare = false, others = false) {
  const g = structuredClone(ext.g),
    bin = new Bin(g, ext.bin),
    inv = Object.fromEntries(Object.entries(ext.map).map(([k, i]) => [i, k]));
  const before = g.animations ?? [];
  if (!keepOld) g.animations = [];
  g.animations = (g.animations ?? []).filter(
    a => !solved.some(S => (others ? (S.clip.motion?.name ?? S.name) : S.name) === a.name),
  );
  const extra = bare ? [] : addParts(ext, M, g, bin);
  for (const S of solved) {
    const L = [
      ...extra.flatMap(e => e.moves(S)),
      ...(S.hung ?? []).map(l => ({ tol: 1e-5, ...l })),
      ...(S.face?.tracks ?? []),
    ];
    // Gesichtsknochen mit Matrix statt Einzelwerten lassen sich sonst nicht bewegen
    for (const l of S.face?.tracks ?? []) apartNode(g.nodes[l.node]);
    for (const [k, i] of Object.entries(ext.map)) {
      const n = M.by[k];
      let a = ext.par[i];
      while (a >= 0 && inv[a] === undefined) a = ext.par[a];
      const an = a >= 0 ? M.by[inv[a]].i : -1,
        P = ext.par[i],
        WP = P < 0 ? ext.root : ext.W[P],
        Rp = WP ? mrot(WP) : [0, 0, 0, 1],
        Ri = mrot(ext.W[i]);
      const l = {
        node: i,
        r: S.frames.map(f => qmul(qinv(an < 0 ? Rp : qmul(f.W[an], Rp)), qmul(f.W[n.i], Ri))),
      };
      if (k === 'hips') {
        const m = WP && minv(WP);
        l.t = S.frames.map(f => (m ? mv(m, f.p[n.i]) : f.p[n.i]));
        l.tol = 1e-4 * (m ? Math.hypot(m[0], m[1], m[2]) : 1);
      } else if (S.motion || (M.beast && /^(arm|clav)\./.test(k))) {
        // Schulterblatt gleitet: Verschiebung im Raum des echten Elternknochens
        const m = minv(WP),
          A = an < 0 ? null : M.nodes[an],
          T = S.frames.map(f => (A ? mv(m, add(A.rest, qrot(qinv(f.W[an]), sub(f.p[n.i], f.p[an])))) : null));
        const still = S.motion ? mv(m, n.rest) : T[0],
          off = S.motion ? 1e-5 * Math.hypot(m[0], m[1], m[2]) : 1e-9;
        if (A && T.some(t => dist(t, still) > off)) {
          l.t = T;
          l.tol = 1e-4 * Math.hypot(m[0], m[1], m[2]);
        }
      }
      L.push(l);
      if (g.nodes[i].matrix) {
        const w = WP ? mm(minv(WP), ext.W[i]) : ext.W[i];
        delete g.nodes[i].matrix;
        g.nodes[i].translation = w.slice(12, 15);
        g.nodes[i].rotation = mrot(w);
        g.nodes[i].scale = [0, 1, 2].map(c => Math.hypot(w[c * 4], w[c * 4 + 1], w[c * 4 + 2]));
      }
    }
    const made = {
        ...anim(bin, S, L),
        extras: { loop: S.loop, ...((S.gait ?? S.march) && { speed: (S.gait ?? S.march).speed }) },
      },
      old = others && before.find(b => (b.name ?? '') === (S.clip.motion?.name ?? S.name));
    if (old) {
      made.name = old.name;
      if (old.extras) made.extras = old.extras;
      const bones = new Set(Object.values(ext.map));
      for (const c of old.channels) {
        if (bones.has(c.target.node) && c.target.path !== 'scale') continue;
        if (made.channels.some(m => m.target.node === c.target.node && m.target.path === c.target.path))
          continue;
        made.samplers.push(old.samplers[c.sampler]);
        made.channels.push({ ...c, sampler: made.samplers.length - 1 });
      }
    }
    g.animations.push(made);
  }
  return bin.glb();
}
