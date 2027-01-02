import { body } from '../../test/creatures.js';
const rng = s => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const both = L =>
  L.flatMap(([n, up, a, r, b, r2]) =>
    ['L', 'R'].map(s => {
      const m = s === 'L' ? 1 : -1,
        f = p => [m * p[0], p[1], p[2]];
      return [n + s, up.endsWith('_') ? up.slice(0, -1) + s : up, f(a), r, f(b), r2];
    }),
  );
function legs(R, n, up, x, h, z, kind) {
  const k = h * R(0.06, 0.03),
    r = h * R(0.055, 0.025),
    out = x + h * kind.splay,
    ft = kind.foot * h,
    y1 = h * kind.knee,
    r3 = Math.max(0.55 * r, 0.02 * h),
    P = [[x, h, z]];
  if (kind.segs === 3) {
    const y2 = h * 0.25;
    P.push(
      [x + (out - x) * 0.5, h * 0.62, z + 2 * k],
      [x + (out - x) * 0.8, y2, z - 1.5 * k],
      [out, r3 * 1.1, z],
    );
  } else P.push([x + (out - x) * kind.bow, y1, z + k * kind.bend], [out, r3 * 1.1, z]);
  const L = [];
  for (let i = 0; i + 1 < P.length; i++)
    L.push([
      `G${n}${i}`,
      i ? `G${n}${i - 1}_` : up,
      P[i],
      r * (1 - 0.2 * i),
      P[i + 1],
      Math.max(r3, r * (1 - 0.2 * (i + 1))),
    ]);
  if (ft) {
    const e = P.at(-1);
    L.push([`G${n}f`, `G${n}${P.length - 2}_`, [e[0], r3, e[2]], r3, [e[0], r3, e[2] + ft], r3 * 0.8]);
  }
  return both(L);
}
function make(seed) {
  const g = rng(seed * 7919 + 13),
    R = (a, b) => b + (a - b) * g(),
    type = seed % 4,
    size = [0.2, 0.6, 1, 1, 2, 5][Math.floor(g() * 6)],
    B = [];
  const kind = {
    segs: g() < 0.35 ? 3 : 2,
    foot: g() < 0.5 ? R(0.12, 0.35) : 0,
    splay: type === 2 ? R(0.3, 0.9) : R(0, 0.12),
    knee: R(0.4, 0.6),
    bow: type === 2 ? R(0.3, 0.6) : 0.5,
    bend: g() < 0.3 ? -1 : 1,
  };
  const h = size * R(0.4, 0.8),
    r = h * R(0.1, 0.22);
  if (type === 0) {
    const t = h * R(0.4, 0.9),
      w = r * R(0.6, 1);
    B.push(
      ['Becken', null, [0, h, 0], r, [0, h + 0.3 * t, 0], r],
      ['Brust', 'Becken', [0, h + 0.3 * t, 0], r, [0, h + t, 0.02 * h], 0.9 * r],
      ['Kopf', 'Brust', [0, h + t + 0.06 * h, 0.02 * h], r * 0.6, [0, h + t + 0.2 * h, 0.14 * h], r * 0.5],
    );
    B.push(...legs(R, 'a', 'Becken', w, h * 0.97, 0, kind));
    if (g() < 0.7) {
      const l = h * R(0.3, 0.5);
      B.push(
        ...both([
          [
            'A',
            'Brust',
            [r * 1.05, h + 0.9 * t, 0],
            0.035 * h,
            [r * 1.05 + 0.5 * l, h + 0.9 * t - 0.8 * l, 0],
            0.03 * h,
          ],
          [
            'U',
            'A_',
            [r * 1.05 + 0.5 * l, h + 0.9 * t - 0.8 * l, 0],
            0.03 * h,
            [r * 1.05 + 0.6 * l, h + 0.9 * t - 1.7 * l, 0.1 * l],
            0.022 * h,
          ],
        ]),
      );
    }
    if (g() < 0.4)
      B.push(
        ['Schwanz1', 'Becken', [0, h, -r], 0.4 * r, [0, h - 0.1 * h, -r - 0.3 * h], 0.3 * r],
        [
          'Schwanz2',
          'Schwanz1',
          [0, h - 0.1 * h, -r - 0.3 * h],
          0.3 * r,
          [0, h - 0.15 * h, -r - 0.7 * h],
          0.15 * r,
        ],
      );
  } else {
    const l = h * (type === 3 ? R(1.8, 3.2) : R(0.9, 2)),
      y = h,
      n = type === 1 ? 2 : type === 2 ? 3 + Math.floor(g() * 2) : 2;
    B.push(
      ['Huefte', null, [0, y, -l / 2], r, [0, y, -l / 6], r],
      ['Bauch', 'Huefte', [0, y, -l / 6], r, [0, y, l / 6], r],
      ['Schulter', 'Bauch', [0, y, l / 6], r, [0, y, l / 2], r],
    );
    const up = h * R(0.05, 0.6);
    B.push(
      ['Hals', 'Schulter', [0, y, l / 2], 0.6 * r, [0, y + up, l / 2 + 0.3 * h], 0.5 * r],
      ['Kopf', 'Hals', [0, y + up, l / 2 + 0.3 * h], 0.6 * r, [0, y + up, l / 2 + 0.6 * h], 0.3 * r],
    );
    if (g() < 0.6)
      B.push(
        ['Schwanz1', 'Huefte', [0, y, -l / 2], 0.3 * r, [0, y - 0.1 * h, -l / 2 - 0.35 * h], 0.2 * r],
        [
          'Schwanz2',
          'Schwanz1',
          [0, y - 0.1 * h, -l / 2 - 0.35 * h],
          0.2 * r,
          [0, y - 0.15 * h, -l / 2 - 0.7 * h],
          0.1 * r,
        ],
      );
    for (let i = 0; i < n; i++) {
      const z = l * (0.42 - (0.84 * i) / (n - 1));
      B.push(
        ...legs(
          R,
          'abcdef'[i],
          z > l / 6 ? 'Schulter' : z < -l / 6 ? 'Huefte' : 'Bauch',
          r * 0.8,
          h * 0.96,
          z,
          kind,
        ),
      );
    }
  }
  return body(B, g() < 0.15 ? { rigid: true } : undefined);
}
export const bodies = Object.fromEntries(
  Array.from({ length: +process.env.NB || 24 }, (_, i) => i + (+process.env.FROM || 0)).map(i => [
    'z' + i,
    () => make(i),
  ]),
);
