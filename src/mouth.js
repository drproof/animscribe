// Fertige Modelle kommen meist mit geschlossenem Maul, und das ist eine zusammenhängende Haut. Ein Kiefergelenk allein zöge sie nur
// lang. Hier wird sie entlang der Lippen aufgeschnitten, und dahinter entsteht der Mund: Gaumen, Mundboden, Zunge und Zähne
import { add, sub, mul, cross, norm, clamp } from './math.js';
import { readAcc } from './gltf.js';

const smooth = u => ((u = clamp(u, 0, 1)), u * u * (3 - 2 * u));

export const MOUTH = [
  { name: 'Mouth', pbrMetallicRoughness: { baseColorFactor: [0.085, 0.012, 0.015, 1], metallicFactor: 0, roughnessFactor: 0.95 }, doubleSided: true },
  { name: 'Tongue', pbrMetallicRoughness: { baseColorFactor: [0.3, 0.055, 0.06, 1], metallicFactor: 0, roughnessFactor: 0.7 }, doubleSided: true },
  { name: 'Teeth', pbrMetallicRoughness: { baseColorFactor: [0.62, 0.55, 0.4, 1], metallicFactor: 0, roughnessFactor: 0.35 } },
];

// lips: [[hoch, vorn], ...] vom Mundwinkel bis vor die Schnauze. jaw, head: Nummern der Knochen, hinge: Platz des Kiefergelenks
export function cutMouth(M, R, { lips, teeth }, hinge, jaw, head, ray) {
  const { g, bin } = M,
    [corner, front] = [lips[0], lips.at(-1)],
    long = front[1] - hinge[2],
    // Höhe der Lippen an einer Stelle, hinter dem Mundwinkel läuft die Linie auf das Gelenk zu
    line = z => {
      const L = [[hinge[1], hinge[2]], ...lips],
        k = clamp(
          L.findIndex(p => p[1] > z),
          1,
          L.length - 1,
        ),
        [a, b] = [L[k - 1], L[k]];
      return z >= front[1] || z <= hinge[2]
        ? z <= hinge[2]
          ? hinge[1]
          : front[0]
        : a[0] + ((b[0] - a[0]) * (z - a[1])) / Math.max(1e-9, b[1] - a[1]);
    },
    over = p => p[1] - line(p[2]),
    // Wie viel ein Punkt der Haut dem Kopf gehört
    mine = R.W.map((w, i) => w.reduce((s, v, k) => s + (R.J[i][k] === head ? v : 0), 0)),
    // Vor dem Mundwinkel ganz oder gar nicht, dahinter weich: Dort dehnt sich die Wange
    share = p => {
      const u = clamp((p[2] - hinge[2]) / (corner[1] - hinge[2]), 0, 1),
        s = over(p),
        deep = 1 - smooth((-s - 0.5 * long) / (0.4 * long));
      // Was über den letzten Punkt hinausragt, ein Schnabelhaken, gehört zum Oberkiefer
      if (p[2] > front[1]) return 0;
      if (p[2] >= corner[1]) return s < 0 ? deep : 0;
      return smooth(u) * smooth(0.5 - s / Math.max(1e-6, (0.12 + 0.5 * (1 - u)) * long)) * deep;
    },
    give = (i, w) => {
      const L = new Map();
      R.J[i].forEach((b, k) => R.W[i][k] > 0 && L.set(b, R.W[i][k]));
      const h = L.get(head) ?? 0;
      if (w > 0 && h > 0) {
        L.set(head, h * (1 - w));
        L.set(jaw, h * w);
      }
      const T = [...L].filter(q => q[1] > 1e-6).sort((a, b) => b[1] - a[1]).slice(0, 4),
        sum = T.reduce((a, q) => a + q[1], 0);
      R.J[i] = [0, 1, 2, 3].map(k => T[k]?.[0] ?? 0);
      R.W[i] = [0, 1, 2, 3].map(k => (T[k]?.[1] ?? 0) / sum);
    },
    n0 = M.P.length,
    seam = new Map(),
    links = [];
  // Neue Punkte auf der Lippenlinie gibt es zweimal: oben am Kopf, unten am Kiefer
  const split = (a, b) => {
    const [i, j] = a < b ? [a, b] : [b, a],
      k = i + ',' + j;
    if (!seam.has(k)) {
      const [p, q] = [M.P[i], M.P[j]],
        [s, t] = [over(p), over(q)],
        u = s / (s - t),
        at = add(p, mul(sub(q, p), u)),
        both = [0, 1].map(low => {
          M.N.push(norm(add(M.N[i], mul(sub(M.N[j], M.N[i]), u))));
          R.J.push([low ? jaw : head, 0, 0, 0]);
          R.W.push([1, 0, 0, 0]);
          return M.P.push(at) - 1;
        });
      seam.set(k, { up: both[0], low: both[1], i, j, u });
    }
    return seam.get(k);
  };
  let cuts = 0;
  for (const p of M.prims) {
    const hit = p.idx.some(t => cutHere(t.map(i => p.weld[i])));
    if (!hit) continue;
    p.more = Object.entries(p.prim.attributes)
      .filter(([k]) => !/^(POSITION|NORMAL|TANGENT|JOINTS_|WEIGHTS_)/.test(k))
      .map(([k, a]) => ({ k, rows: readAcc({ g, bin }, a), type: g.accessors[a].type }));
    p.nrm ??= p.weld.map(i => M.N[i]);
    const own = new Map(),
      idx = [],
      mix = (L, i, j, u) => L.push(L[i].map((v, k) => v + (L[j][k] - v) * u)),
      point = (i, j, side) => {
        const e = split(p.weld[i], p.weld[j]),
          k = `${Math.min(i, j)},${Math.max(i, j)},${side}`;
        if (!own.has(k)) {
          const u = p.weld[i] === e.i ? e.u : 1 - e.u;
          own.set(k, p.pos.length);
          p.pos.push(M.P[e[side]]);
          mix(p.nrm, i, j, u);
          p.nrm[p.nrm.length - 1] = norm(p.nrm.at(-1));
          if (p.tan) mix(p.tan, i, j, u);
          for (const m of p.more) mix(m.rows, i, j, u);
          p.weld.push(e[side]);
        }
        return own.get(k);
      };
    for (const t of p.idx) {
      if (!cutHere(t.map(i => p.weld[i]))) {
        idx.push(t);
        continue;
      }
      cuts++;
      const s = t.map(i => over(p.pos[i]) >= 0),
        k = [0, 1, 2].find(k => s[k] !== s[(k + 1) % 3] && s[k] !== s[(k + 2) % 3]),
        [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]],
        [one, two] = s[k] ? ['up', 'low'] : ['low', 'up'];
      idx.push([a, point(a, b, one), point(a, c, one)]);
      const [x, y] = [point(a, b, two), point(a, c, two)];
      idx.push([x, b, c], [x, c, y]);
      links.push([split(p.weld[a], p.weld[b]), split(p.weld[a], p.weld[c])]);
    }
    p.idx = idx;
    p.cut = true;
  }
  function cutHere(w) {
    if (w.some(i => i >= n0 || M.P[i][2] <= corner[1] || M.P[i][2] > front[1] || mine[i] < 0.5)) return false;
    const s = w.map(i => over(M.P[i]) >= 0);
    return s.some(v => v !== s[0]);
  }
  for (let i = 0; i < n0; i++) give(i, share(M.P[i]));
  if (!cuts) throw new Error('lips: the line touches no skin in front of the corner of the mouth, look at the side view again');

  // Der Rand des Schnitts von einem Mundwinkel um die Schnauze zum anderen
  const next = new Map();
  for (const [a, b] of links)
    if (a !== b)
      for (const [x, y] of [
        [a, b],
        [b, a],
      ])
        next.set(x, [...(next.get(x) ?? []), y]);
  const seen = new Set(),
    walk = from => {
      const L = [from];
      seen.add(from);
      for (let x = from; (x = next.get(x).find(q => !seen.has(q))); ) {
        seen.add(x);
        L.push(x);
      }
      return L;
    };
  const runs = [...[...next].filter(([, L]) => L.length === 1).map(([x]) => x), ...next.keys()].flatMap(x => (seen.has(x) ? [] : [walk(x)])),
    span = L => L.reduce((s, x, i) => (i ? s + Math.hypot(...sub(M.P[x.up], M.P[L[i - 1].up])) : 0), 0),
    // Endet der Schnitt vor der Spitze, liegt der Rand in zwei Stücken da, links und rechts
    [one, two] = runs.sort((a, b) => span(b) - span(a)).map(L => L.map(x => M.P[x.up])),
    middle = L => L.reduce((s, p) => s + p[0], 0) / L.length,
    apart = two && Math.abs(middle(one) - middle(two)) > 0.6 * Math.abs(middle(one)) && middle(one) * middle(two) < 0,
    ahead = L => (L[0][2] < L.at(-1)[2] ? L : L.slice().reverse()),
    // Wo die Linie steil abknickt, geht es nur noch um den Schnitt, dort ist kein Mund mehr
    steep = lips.findIndex((p, i) => i && Math.abs(p[0] - lips[i - 1][0]) > 1.5 * (p[1] - lips[i - 1][1])),
    flat = steep < 0 ? front[1] : lips[steep - 1][1],
    rim = (apart ? [...ahead(one), ...ahead(two).reverse()] : one).filter(p => p[2] <= flat);
  if (rim[0][0] < rim.at(-1)[0]) rim.reverse();
  // Halbe Breite links und rechts an jeder Stelle
  const tip = rim.reduce((a, p) => (p[2] > a[2] ? p : a)),
    k0 = rim.indexOf(tip),
    side = [rim.slice(0, k0 + 1), rim.slice(k0).reverse()],
    wide = (L, z) => {
      for (let i = 1; i < L.length; i++)
        if (L[i][2] >= z) {
          const u = clamp((z - L[i - 1][2]) / Math.max(1e-9, L[i][2] - L[i - 1][2]), 0, 1);
          return L[i - 1][0] + u * (L[i][0] - L[i - 1][0]);
        }
      return tip[0];
    },
    // Wie dick das Fleisch über oder unter einer Stelle der Lippenebene ist. Nichts im Mund kommt außen heraus
    flesh = (p, dir) => ray.all(add(p, [0, dir * 1e-4, 0]), [1e-4, dir, 1e-4]).find(h => !h.into)?.t ?? 0,
    parts = MOUTH.map(() => ({ pos: [], nrm: [], J: [], idx: [] })),
    // Ein Gitter aus Punkten mit weichen Normalen
    sheet = (part, rows, bone, away) => {
      const o = part.pos.length,
        w = rows[0].length;
      rows.forEach((r, i) =>
        r.forEach((p, k) => {
          const a = sub(rows[Math.min(rows.length - 1, i + 1)][k], rows[Math.max(0, i - 1)][k]),
            b = sub(r[Math.min(w - 1, k + 1)], r[Math.max(0, k - 1)]);
          let n = cross(a, b);
          n = Math.hypot(...n) > 1e-12 ? norm(n) : [0, away, 0];
          part.pos.push(p);
          part.nrm.push(n[1] * away < 0 ? mul(n, -1) : n);
          part.J.push(bone);
        }),
      );
      for (let i = 0; i + 1 < rows.length; i++)
        for (let k = 0; k + 1 < w; k++) {
          const a = o + i * w + k,
            up = part.nrm[a][1] * away > 0;
          part.idx.push(...(up ? [[a, a + w, a + 1], [a + 1, a + w, a + w + 1]] : [[a, a + 1, a + w], [a + 1, a + w + 1, a + w]]));
        }
    };
  const Z = [],
    back = side.map(L => L[0]),
    z0 = Math.max(back[0][2], back[1][2]);
  // Hinter den Mundwinkeln geht es schmaler werdend bis zum Gelenk, dort öffnet sich nichts
  for (let i = 0; i <= 5; i++) Z.push(hinge[2] + ((z0 - hinge[2]) * i) / 5);
  for (let i = 1; i <= 26; i++) Z.push(z0 + (tip[2] - z0) * Math.sin(((Math.PI / 2) * i) / 26));
  const half = z => {
      const u = clamp((z - hinge[2]) / (z0 - hinge[2]), 0, 1);
      return z <= z0 ? side.map(L => wide(L, z0) * (0.8 + 0.17 * u)) : side.map(L => wide(L, z));
    },
    wideAt = z => {
      const [a, b] = half(z);
      return Math.abs(a - b);
    },
    most = Math.max(...Z.map(wideAt));
  for (const [bone, dir, deep] of [
    [head, 1, 0.24],
    [jaw, -1, 0.2],
  ]) {
    sheet(
      parts[0],
      Z.map(z => {
        const [a, b] = half(z),
          w = Math.min(1, Math.abs(a - b) / (0.6 * most)) * smooth(((z - hinge[2]) / (z0 - hinge[2])) * 1.2),
          y = line(z);
        return Array.from({ length: 13 }, (_, k) => {
          const u = -Math.cos((Math.PI * k) / 12);
          const x = (a + b) / 2 + ((b - a) / 2) * u,
            room = Math.min(...[-1, 0, 1].map(q => flesh([x + 0.03 * q * most, y, z], dir)));
          return [x, y + dir * Math.min(deep * most * w * (1 - Math.abs(u) ** 5), 0.5 * room), z];
        });
      }),
      bone,
      -dir,
    );
  }
  // Seitlich hinter den Mundwinkeln schließt eine Wand Gaumen und Mundboden aneinander, sonst sähe man dort hindurch
  for (const q of [0, 1]) {
    const part = parts[0],
      o = part.pos.length,
      L = Z.filter(z => z <= z0 + 0.06 * long);
    for (const z of L)
      for (const bone of [head, jaw]) {
        part.pos.push([half(z)[q] * 0.99, line(z), z]);
        part.nrm.push([q ? 1 : -1, 0, 0]);
        part.J.push(bone);
      }
    for (let i = 0; i + 1 < L.length; i++) {
      const a = o + 2 * i;
      part.idx.push([a, a + 1, a + 2], [a + 1, a + 3, a + 2]);
    }
  }
  // Zunge: liegt im Unterkiefer, vorn rund
  const zt = hinge[2] + 0.84 * (tip[2] - hinge[2]),
    rows = 14;
  sheet(
    parts[1],
    Array.from({ length: rows + 1 }, (_, i) => {
      const u = i / rows,
        z = hinge[2] + 0.12 * long + (zt - hinge[2] - 0.12 * long) * u,
        [a, b] = half(z),
        w = 0.3 * Math.min(Math.abs(b - a), most) * Math.sqrt(1 - u ** 5),
        y = line(z) - Math.min(0.09 * most, 0.3 * flesh([(a + b) / 2, line(z), z], -1));
      return Array.from({ length: 9 }, (_, k) => {
        const v = (2 * k) / 8 - 1;
        return [(a + b) / 2 + v * w, y + 0.075 * most * Math.sqrt(1 - v * v) * (1 - u ** 6) - 0.02 * most * (1 - Math.abs(v)) ** 2 - 0.07 * most * u ** 6, z];
      });
    }),
    jaw,
    1,
  );
  // Zähne stehen innen am Rand, die Fangzähne vorn sind die längsten
  if (teeth)
    for (const [bone, dir] of [
      [head, -1],
      [jaw, 1],
    ])
      for (const [q, L] of side.entries()) {
        const n = teeth;
        for (let i = 0; i < n; i++) {
          const u = (i + (dir > 0 ? 0.85 : 0.5)) / (n + 0.35),
            z = z0 + (tip[2] - z0) * (0.12 + 0.75 * Math.sin((Math.PI / 2) * u)),
            mid = (half(z)[0] + half(z)[1]) / 2,
            x = mid + (wide(L, z) - mid) * (0.8 - 0.1 * u),
            fang = i === n - 2 ? 1.9 : 1,
            r = (0.028 + 0.012 * (fang > 1)) * most,
            h = 0.105 * most * fang * (i === n - 1 ? 0.6 : 1),
            y = line(z) - dir * 0.05 * most,
            tall = Math.min(h, 0.8 * flesh([x, line(z), z], dir)),
            part = parts[2],
            o = part.pos.length,
            seg = 8;
          for (const [f, s] of [
            [0, 1],
            [0.45, 0.8],
            [0.8, 0.42],
            [1, 0.04],
          ])
            for (let k = 0; k < seg; k++) {
              const a = (2 * Math.PI * k) / seg,
                N = [Math.cos(a), 0.3 * dir, Math.sin(a)];
              part.pos.push([x + r * s * N[0] - (q ? -1 : 1) * 0.06 * h * f, y + dir * (tall + 0.05 * most) * f, z + 1.15 * r * s * N[2] - 0.25 * h * f * f]);
              part.nrm.push(norm(N));
              part.J.push(bone);
            }
          for (let f = 0; f < 3; f++)
            for (let k = 0; k < seg; k++) {
              const a = o + f * seg + k,
                b = o + f * seg + ((k + 1) % seg),
                T = [
                  [a, a + seg, b],
                  [b, a + seg, b + seg],
                ];
              part.idx.push(...(dir > 0 ? T : T.map(([x, y, z]) => [x, z, y])));
            }
        }
      }
  return parts;
}
