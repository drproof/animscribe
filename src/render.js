// Software-Vorschau ohne Abhaengigkeiten: Kontaktbogen (PNG) und Bildfolge fuer Video
import { deflateSync } from 'node:zlib';
import { add, sub, mul, dot, cross, norm, qrot, qmul, mix } from './math.js';
import { rgb } from './model.js';
import { facedMesh } from './face/rig.js';

export const VIEWS = {
  '3/4': [-0.62, 0.38, 0.75],
  side: [1, 0.06, 0],
  front: [0, 0.06, 1],
  top: [0, 1, 0.001],
  back: [0, 0.06, -1],
};
export function drawables(M) {
  const o = [];
  const mat = n => rgb((M.mats[n] ?? { color: '#b8bcc4' }).color);
  for (const n of M.nodes)
    if (n.geo?.mesh && !n.skinned) {
      const g = n.geo.mesh,
        c = mat(n.mat);
      o.push({
        n: g.pos.length,
        idx: g.idx,
        col: () => c,
        xf: f => g.pos.map(p => add(f.p[n.i], qrot(f.W[n.i], qrot(n.R, p)))),
      });
    }
  const sk = (m, J, col, faced) =>
    o.push({
      n: m.pos.length,
      idx: m.idx,
      smooth: true,
      col,
      xf: f =>
        (f.face && faced ? faced(f.face) : m.pos).map((p, i) => {
          let s = [0, 0, 0];
          for (let k = 0; k < J[i].length; k++) {
            const w = m.W[i][k];
            if (!w) continue;
            const j = J[i][k],
              n = M.nodes[j];
            s = add(s, mul(add(f.p[j], qrot(f.W[j], sub(p, n.rest))), w));
          }
          return s;
        }),
    });
  if (M.figureSkin) sk(M.figureSkin, M.figureSkin.J, i => M.figureSkin.col[i]);
  for (const s of M.skins) {
    const c = mat(s.mat);
    sk(s.mesh, s.mesh.J, s.colored ? i => s.mesh.col[i] : () => c);
  }
  if (M.external)
    for (const m of M.external.meshes)
      sk(
        m,
        m.J.map(r => r.map(k => M.by[k].i)),
        () => m.col,
        M.face && facedMesh(M.face, M.external, m),
      );
  return o;
}
export function bounds(M, frames, D) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  frames.forEach((f, k) => {
    if (k % Math.ceil(frames.length / 12) && k !== frames.length - 1) return;
    for (const d of D)
      for (const p of d.xf(f))
        for (let i = 0; i < 3; i++) {
          if (p[i] < lo[i]) lo[i] = p[i];
          if (p[i] > hi[i]) hi[i] = p[i];
        }
  });
  return { lo, hi };
}

const BG = {};
export function render(M, D, f, view, W, H, B, { ground = M.ground, scroll = 0 } = {}) {
  const ss = 2,
    w = W * ss,
    h = H * ss,
    dir = norm(VIEWS[view] ?? view),
    R = norm(cross([0, 1, 0], dir)),
    U = cross(dir, R),
    px = Buffer.alloc(w * h * 3),
    Z = new Float32Array(w * h).fill(-1e9),
    ctr = mul(add(B.lo, B.hi), 0.5);
  let ex = 0,
    ey = 0;
  for (const x of [0, 1])
    for (const y of [0, 1])
      for (const z of [0, 1]) {
        const p = sub([x ? B.hi[0] : B.lo[0], y ? B.hi[1] : B.lo[1], z ? B.hi[2] : B.lo[2]], ctr);
        ex = Math.max(ex, Math.abs(dot(p, R)));
        ey = Math.max(ey, Math.abs(dot(p, U)));
      }
  const sc = Math.min(w / 2 / (ex * 1.08 + 0.02), h / 2 / (ey * 1.1 + 0.02)),
    L = norm(add(add(mul(dir, 0.6), mul(R, -0.45)), [0, 0.8, 0])),
    Ls = [-0.35, 1, 0.3],
    gy = B.floor ?? Math.min(0, B.lo[1] > -0.02 ? 0 : B.lo[1]);
  const pr = p => {
    const q = sub(p, ctr);
    return [w / 2 + dot(q, R) * sc, h / 2 - dot(q, U) * sc, dot(q, dir)];
  };
  const cell = Math.max(B.hi[0] - B.lo[0], B.hi[1] - B.lo[1], B.hi[2] - B.lo[2]) > 1 ? 0.5 : 0.1;
  const key = [view, w, h, sc, ctr, gy, ground, scroll].join(); // Hintergrund nur bei Aenderung neu rechnen
  if (BG.key !== key) {
    const g = (BG.px = Buffer.alloc(w * h * 3)),
      hit = ground && dir[1] > 0.05,
      far = Math.max(ex, ey) * 6;
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 3) {
        let c = 246;
        if (hit) {
          const a = (x - w / 2) / sc,
            b = (h / 2 - y) / sc,
            t = (gy - ctr[1] - R[1] * a - U[1] * b) / dir[1];
          if (dir[1] > 0.2 || Math.abs(t) < far)
            c =
              (Math.floor((ctr[0] + R[0] * a + U[0] * b + dir[0] * t) / cell) +
                Math.floor((ctr[2] + R[2] * a + U[2] * b + dir[2] * t + scroll) / cell)) &
              1
                ? 226
                : 234;
        }
        g[i] = c - 2;
        g[i + 1] = c;
        g[i + 2] = c + 2;
      }
    BG.key = key;
  }
  BG.px.copy(px);
  const tri = (a, b, c, fn) => {
    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)),
      x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5)),
      y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)),
      y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5)),
      A = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(A) < 1e-9) return;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const X = x + 0.5,
          Y = y + 0.5,
          u = ((b[0] - X) * (c[1] - Y) - (b[1] - Y) * (c[0] - X)) / A,
          v = ((c[0] - X) * (a[1] - Y) - (c[1] - Y) * (a[0] - X)) / A,
          t = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || t < -1e-6) continue;
        fn(y * w + x, u, v, t);
      }
  };
  const geo = D.map(d => d.xf(f)),
    mark = new Uint8Array(w * h);
  if (ground && dir[1] > 0.05)
    D.forEach((d, k) => {
      const s = geo[k].map(p => pr([p[0] - Ls[0] * (p[1] - gy), gy, p[2] - Ls[2] * (p[1] - gy)]));
      for (const t of d.idx)
        tri(s[t[0]], s[t[1]], s[t[2]], i => {
          if (!mark[i]) {
            mark[i] = 1;
            px[i * 3] = px[i * 3] * 0.8;
            px[i * 3 + 1] = px[i * 3 + 1] * 0.81;
            px[i * 3 + 2] = px[i * 3 + 2] * 0.83;
          }
        });
    });
  D.forEach((d, k) => {
    const P = geo[k],
      s = P.map(pr),
      N = d.smooth ? P.map(() => [0, 0, 0]) : null;
    if (N) {
      for (const t of d.idx) {
        const n = cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]]));
        for (const i of t) {
          N[i][0] += n[0];
          N[i][1] += n[1];
          N[i][2] += n[2];
        }
      }
      N.forEach((n, i) => {
        N[i] = norm(n);
      });
    }
    const sh = n => {
      let l = dot(n, L);
      return 0.46 + 0.58 * Math.max(0, l) + 0.1 * Math.max(0, dot(n, dir));
    };
    for (const t of d.idx) {
      let fn = norm(cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]])));
      if (dot(fn, dir) < 0) {
        if (d.smooth) {
          if (dot(fn, dir) < -0.02 && !M.external) continue;
        } else continue;
      }
      const [a, b, c] = t,
        I = N ? t.map(i => sh(N[i])) : [sh(fn), sh(fn), sh(fn)],
        C = t.map(d.col);
      tri(s[a], s[b], s[c], (i, u, v, q) => {
        const z = s[a][2] * u + s[b][2] * v + s[c][2] * q;
        if (z <= Z[i]) return;
        Z[i] = z;
        const l = (I[0] * u + I[1] * v + I[2] * q) * 255;
        for (let e = 0; e < 3; e++)
          px[i * 3 + e] = Math.min(255, (C[0][e] * u + C[1][e] * v + C[2][e] * q) * l);
      });
    }
  });
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let e = 0; e < 3; e++) {
        const i = (y * 2 * w + x * 2) * 3 + e;
        out[(y * W + x) * 3 + e] = (px[i] + px[i + 3] + px[i + w * 3] + px[i + w * 3 + 3]) >> 2;
      }
  return out;
}
const FONT = {
  0: 31599,
  1: 11415,
  2: 29671,
  3: 29647,
  4: 23497,
  5: 31183,
  6: 31215,
  7: 29257,
  8: 31727,
  9: 31695,
  '.': 2,
  '-': 448,
  '/': 5284,
  s: 31183,
  t: 11923,
  o: 31599,
  p: 31716,
  r: 27565,
  i: 9362,
  d: 27502,
  e: 31143,
  f: 31140,
  n: 27501,
  b: 27566,
  a: 11245,
  c: 29263,
  k: 23469,
  '=': 3640,
  ' ': 0,
  x: 23213,
};
export const text = (img, W, x, y, s, z = 2) => {
  for (const ch of s) {
    const g = FONT[ch] ?? 0;
    for (let i = 0; i < 15; i++)
      if ((g >> (14 - i)) & 1)
        for (let a = 0; a < z; a++)
          for (let b = 0; b < z; b++) {
            const X = x + (i % 3) * z + a,
              Y = y + Math.floor(i / 3) * z + b,
              k = (Y * W + X) * 3;
            img[k] = img[k + 1] = 40;
            img[k + 2] = 48;
          }
    x += 4 * z;
  }
};
// Zeitpunkte: die Schluesselzeiten des Clips, sonst gleichmaessig verteilt
function moments(S, cols) {
  const K = [
      ...new Set([
        0,
        ...S.clip.tracks.flatMap(t => (t.k ?? []).map(k => k[0])),
        ...S.clip.holds.flatMap(h => [h.t0, h.t1]),
        ...(S.loop ? [] : [S.dur]),
      ]),
    ]
      .filter(t => t <= S.dur - (S.loop ? 1e-6 : 0))
      .sort((a, b) => a - b),
    n = cols ?? 6;
  if (S.gait || K.length < 4)
    return Array.from({ length: n }, (_, c) => S.dur * (S.loop ? c / n : c / Math.max(1, n - 1)));
  const m = cols ?? Math.min(8, K.length);
  return m >= K.length
    ? K
    : Array.from({ length: m }, (_, i) => K[Math.round((i * (K.length - 1)) / Math.max(1, m - 1))]);
}
// Nahaufnahme: ein Teil samt allem, was daran haengt; die Kamera folgt ihm bei gleichem Massstab
function closeUp(M, S, idx, names) {
  const ids = new Set();
  for (const n of names) {
    const hit = M.nodes.filter(k => k.name === n || k.name.startsWith(n + '.'));
    if (!hit.length) throw new Error(`--focus: "${n}" does not exist`);
    hit.forEach(k => ids.add(k.i));
  }
  for (const n of M.nodes) if (ids.has(n.parent)) ids.add(n.i);
  const L = M.nodes.filter(n => ids.has(n.i)),
    box = f => {
      const lo = [1e9, 1e9, 1e9],
        hi = [-1e9, -1e9, -1e9];
      for (const n of L)
        for (const q of n.samples?.length ? n.samples : [{ p: [0, 0, 0], r: 0.03 * (M.scale ?? 1) }]) {
          const p = add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), q.p));
          for (let i = 0; i < 3; i++) {
            lo[i] = Math.min(lo[i], p[i] - q.r);
            hi[i] = Math.max(hi[i], p[i] + q.r);
          }
        }
      return { lo, hi };
    };
  const B = idx.map(i => box(S.frames[i])),
    r = Math.max(...B.flatMap(b => b.hi.map((v, i) => v - b.lo[i]))) * 0.56;
  return B.map(b => {
    const c = mul(add(b.lo, b.hi), 0.5);
    return { floor: 0, lo: c.map(v => v - r), hi: c.map(v => v + r) };
  });
}
export function sheet(M, S, views, count, at, focus) {
  if (S.face?.poses) S = { ...S, frames: S.frames.map((f, i) => ({ ...f, face: S.face.poses[i] })) };
  const times = at ?? moments(S, count),
    cols = times.length,
    cw = Math.max(150, Math.min(520, Math.floor(1300 / cols))),
    ch = Math.round(cw * (cols < 4 || focus ? 1 : 1.25));
  const D = drawables(M),
    idx = times.map(t => Math.round(Math.max(0, Math.min(1, t / S.dur)) * (S.frames.length - 1))),
    near = focus && closeUp(M, S, idx, focus),
    B = near ? null : bounds(M, S.frames, D),
    W = cw * cols,
    H = ch * views.length,
    img = Buffer.alloc(W * H * 3);
  views.forEach((v, r) => {
    for (let c = 0; c < cols; c++) {
      const i = idx[c],
        im = render(M, D, S.frames[i], v, cw - 2, ch - 2, near?.[c] ?? B, { scroll: S.move * S.times[i] });
      for (let y = 0; y < ch - 2; y++)
        im.copy(img, ((r * ch + y) * W + c * cw) * 3, y * (cw - 2) * 3, (y + 1) * (cw - 2) * 3);
      text(img, W, c * cw + 6, r * ch + 6, (c === 0 ? v + ' ' : '') + 't=' + S.times[i].toFixed(2));
    }
  });
  return png(img, W, H);
}
export function png(rgbBuf, W, H) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) rgbBuf.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const tab = Array.from({ length: 256 }, (_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
      return n >>> 0;
    }),
    crc = b => {
      let c = ~0;
      for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8);
      return ~c >>> 0;
    };
  const chunk = (t, d) => {
      const o = Buffer.alloc(12 + d.length);
      o.writeUInt32BE(d.length, 0);
      o.write(t, 4, 'latin1');
      d.copy(o, 8);
      o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length);
      return o;
    },
    h = Buffer.alloc(13);
  h.writeUInt32BE(W, 0);
  h.writeUInt32BE(H, 4);
  h[8] = 8;
  h[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', h),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
