// Bilder zum Ablesen der Gelenke: genau von links, von vorn und von oben, mit Linien in Zentimetern
import { png, render, text } from './render.js';
import { norm, cross, dot, sub, add, mul } from './math.js';
import { pointColours } from './skeleton.js';

const SIDES = {
  side: { dir: [1, 0, 0], across: 2, up: 1 },
  front: { dir: [0, 0, 1], across: 0, up: 1 },
  top: { dir: [0, 1, 0.0001], across: 0, up: 2 },
};
const TINT = [[230, 40, 40], [30, 110, 240], [20, 150, 60], [200, 90, 0], [150, 40, 200], [0, 140, 150]];

export function pointsPicture(M, joints = [], views = ['side', 'front', 'top'], width = 900, near = null) {
  // Nahaufnahme: nur ein Würfel um eine Stelle, etwa eine Hand
  if (near) M = { ...M, lo: near.p.map(v => v - near.r), hi: near.p.map(v => v + near.r) };
  const cols = pointColours(M),
    D = M.prims.map((p, k) => ({ n: p.pos.length, idx: p.idx, smooth: true, col: cols[k], xf: () => p.pos })),
    scene = { ground: false, external: {} },
    size = M.hi.map((v, k) => v - M.lo[k]),
    ctr = mul(add(M.lo, M.hi), 0.5),
    big = Math.max(...size) * 100,
    step = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find(s => big / s <= 14) ?? 1000,
    shots = [];
  for (const v of views) {
    const S = SIDES[v];
    if (!S) throw new Error(`unknown view "${v}", allowed: ${Object.keys(SIDES).join(' ')}`);
    const W = width,
      ex = size[S.across] / 2,
      ey = size[S.up] / 2,
      H = Math.round(Math.max(260, Math.min(width, (width * (ey * 1.1 + 0.02)) / (ex * 1.08 + 0.02)))),
      sc = Math.min(W / 2 / (ex * 1.08 + 0.02), H / 2 / (ey * 1.1 + 0.02)),
      img = render(scene, D, null, S.dir, W, H, { lo: M.lo, hi: M.hi, floor: 0 }),
      dir = norm(S.dir),
      R = norm(cross([0, 1, 0], dir)),
      U = cross(dir, R),
      pr = p => [W / 2 + dot(sub(p, ctr), R) * sc, H / 2 - dot(sub(p, ctr), U) * sc],
      dot2 = (x, y, c, a = 1) => {
        x = Math.round(x);
        y = Math.round(y);
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        const o = (y * W + x) * 3;
        for (let k = 0; k < 3; k++) img[o + k] = img[o + k] * (1 - a) + c[k] * a;
      };
    for (const [k, vertical] of [
      [S.across, true],
      [S.up, false],
    ])
      for (let c = Math.ceil((M.lo[k] * 100) / step) * step; c <= M.hi[k] * 100 + 1e-6; c += step) {
        const p = ctr.slice();
        p[k] = c / 100;
        const [x, y] = pr(p),
          zero = Math.abs(c) < 1e-6;
        for (let q = 0; q < (vertical ? H : W); q++) dot2(vertical ? x : q, vertical ? q : y, [40, 60, 90], zero ? 0.75 : 0.3);
        text(img, W, Math.round(vertical ? x + 2 : 3), Math.round(vertical ? H - 13 : y - 12), String(+c.toFixed(1)));
      }
    const by = new Map(joints.map(j => [j.name, j]));
    joints.forEach((j, i) => {
      const c = TINT[i % TINT.length],
        b = pr(j.p);
      if (j.parent) {
        const a = pr(by.get(j.parent).p),
          l = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1;
        for (let q = 0; q <= l; q++)
          for (const [x, y] of [[0, 0], [1, 0], [0, 1]]) dot2(a[0] + ((b[0] - a[0]) * q) / l + x, a[1] + ((b[1] - a[1]) * q) / l + y, c);
      }
      for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) if (x * x + y * y < 18) dot2(b[0] + x, b[1] + y, c);
      if (b[0] > 0 && b[1] > 6 && b[0] < W - 24 && b[1] < H - 6) text(img, W, Math.round(b[0]) + 7, Math.round(b[1]) - 5, String(i + 1));
    });
    text(img, W, 3, 3, v);
    shots.push({ img, W, H });
  }
  const H = shots.reduce((a, s) => a + s.H, 0);
  return png(Buffer.concat(shots.map(s => s.img)), width, H);
}
