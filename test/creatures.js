// Körper aus Zahlen für die Tests: Knochen mit Röhren als Haut, keine fremden Modelle
import { Bin } from '../src/gltf.js';
import { add, sub, mul, norm, cross, len } from '../src/math.js';

// bones: [[name, parent, [x, y, z], radius, end?, endRadius?]]. Ein Endknochen reicht bis end und kann sich dorthin verjüngen
export function body(bones, { rigid = false, turn = p => p, things = [], rings = 4 } = {}) {
  const g = { asset: { version: '2.0' }, scene: 0, nodes: [], meshes: [], accessors: [], bufferViews: [] },
    bin = new Bin(g),
    B = bones.map(([name, up, p, r, end, r2]) => ({ name, up, p: turn(p), r, r2, end: end && turn(end) })),
    id = n => B.findIndex(b => b.name === n),
    kids = i => B.filter(b => b.up === B[i].name),
    tube = (a, b, r, r2 = r) => {
      const d = len(sub(b, a)) > 1e-6 ? norm(sub(b, a)) : [0, 0, 1],
        u = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
        v = cross(d, u),
        pos = [],
        tri = [];
      for (let k = 0; k <= rings; k++)
        for (let s = 0; s < 8; s++) {
          const w = (s / 8) * 2 * Math.PI,
            e = mul(add(mul(u, Math.cos(w)), mul(v, Math.sin(w))), r + ((r2 - r) * k) / rings);
          pos.push(add(add(a, mul(sub(b, a), k / rings)), e));
        }
      for (let k = 0; k < rings; k++)
        for (let s = 0; s < 8; s++) {
          const [i, j] = [k * 8 + s, k * 8 + ((s + 1) % 8)];
          tri.push(i, j, i + 8, j, j + 8, i + 8);
        }
      return { pos, tri };
    };
  B.forEach((b, i) => {
    const P = b.up ? B[id(b.up)].p : [0, 0, 0];
    g.nodes.push({ name: b.name, translation: sub(b.p, P) });
    if (b.up) (g.nodes[id(b.up)].children ??= []).push(i);
  });
  const pos = [],
    J = [],
    W = [],
    tri = [];
  B.forEach((b, i) => {
    const K = kids(i),
      ends = b.end ? [b.end] : K.map(k => k.p);
    for (const e of ends.length ? ends : [add(b.p, [0, 0, 0.02])]) {
      const t = tube(b.p, e, b.r, b.r2),
        n = pos.length;
      if (rigid) {
        const m = {
          POSITION: bin.f32(
            t.pos.map(p => sub(p, b.p)),
            'VEC3',
            true,
          ),
        };
        g.meshes.push({
          primitives: [{ attributes: m, indices: bin.add(new Uint16Array(t.tri), 'SCALAR', 5123) }],
        });
        g.nodes.push({ name: b.name + '_mesh', mesh: g.meshes.length - 1 });
        (g.nodes[i].children ??= []).push(g.nodes.length - 1);
        continue;
      }
      t.pos.forEach((p, k) => {
        pos.push(p);
        // Am Anfang der Röhre zieht der Knochen davor mit
        const w = b.up && k < 8 ? 0.5 : 0;
        J.push([i, b.up ? id(b.up) : 0, 0, 0]);
        W.push([1 - w, w, 0, 0]);
      });
      tri.push(...t.tri.map(k => k + n));
    }
  });
  if (!rigid) {
    g.meshes.push({
      primitives: [
        {
          attributes: {
            POSITION: bin.f32(pos, 'VEC3', true),
            JOINTS_0: bin.add(new Uint16Array(J.flat()), 'VEC4', 5123),
            WEIGHTS_0: bin.f32(W, 'VEC4'),
          },
          indices: bin.add(new Uint16Array(tri), 'SCALAR', 5123),
        },
      ],
    });
    const ibm = B.map(b => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...b.p.map(v => -v), 1]);
    g.skins = [{ joints: B.map((_, i) => i), inverseBindMatrices: bin.f32(ibm, 'MAT4') }];
    g.nodes.push({ name: 'skin', mesh: 0, skin: 0 });
  }
  g.scenes = [{ nodes: [0, ...(rigid ? [] : [g.nodes.length - 1])] }];
  // things: [[name, Mitte, Kantenlängen]], feste Kisten in der Szene. Mit einer Zahl statt der Kantenlängen eine Kugel mit diesem Radius
  for (const [name, at, r] of things.filter(t => !Array.isArray(t[2]))) {
    const P = [],
      q = [];
    for (let a = 0; a <= 8; a++)
      for (let b = 0; b < 12; b++) {
        const [u, w] = [(Math.PI * a) / 8, (2 * Math.PI * b) / 12];
        P.push(turn(add(at, mul([Math.sin(u) * Math.cos(w), Math.cos(u), Math.sin(u) * Math.sin(w)], r))));
        if (a < 8) {
          const [i, j] = [a * 12 + b, a * 12 + ((b + 1) % 12)];
          q.push(i, j, i + 12, j, j + 12, i + 12);
        }
      }
    g.meshes.push({
      primitives: [
        {
          attributes: { POSITION: bin.f32(P, 'VEC3', true) },
          indices: bin.add(new Uint16Array(q), 'SCALAR', 5123),
        },
      ],
    });
    g.nodes.push({ name, mesh: g.meshes.length - 1 });
    g.scenes[0].nodes.push(g.nodes.length - 1);
  }
  for (const [name, at, dims] of things.filter(t => Array.isArray(t[2]))) {
    const P = Array.from({ length: 8 }, (_, k) =>
        turn(
          add(
            at,
            [k & 1 ? 0.5 : -0.5, k & 2 ? 0.5 : -0.5, k & 4 ? 0.5 : -0.5].map((v, i) => v * dims[i]),
          ),
        ),
      ),
      q = [
        0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1,
        7, 5,
      ];
    g.meshes.push({
      primitives: [
        {
          attributes: { POSITION: bin.f32(P, 'VEC3', true) },
          indices: bin.add(new Uint16Array(q), 'SCALAR', 5123),
        },
      ],
    });
    g.nodes.push({ name, mesh: g.meshes.length - 1 });
    g.scenes[0].nodes.push(g.nodes.length - 1);
  }
  return bin.glb();
}

const chain = (name, up, pts, r) =>
  pts
    .slice(0, -1)
    .map((p, i) => [
      `${name}${i}`,
      i ? `${name}${i - 1}` : up,
      p,
      r * (1 - (0.6 * i) / pts.length),
      i === pts.length - 2 ? pts.at(-1) : undefined,
    ]);
const line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => add(a, mul(sub(b, a), i / n)));

export const snake = o => body([...chain('s', undefined, line([0, 0.05, -1], [0, 0.05, 1], 14), 0.05)], o);

export const spider = o =>
  body(
    [
      ['core', undefined, [0, 0.35, 0], 0.12, [0, 0.35, 0.1]],
      ['back', 'core', [0, 0.38, -0.12], 0.17, [0, 0.42, -0.45]],
      ['skull', 'core', [0, 0.35, 0.14], 0.08, [0, 0.33, 0.28]],
      ...[-1, 1].flatMap(s =>
        [0, 1, 2, 3].flatMap(k => {
          const w = ((k - 1.5) * 34 * Math.PI) / 180,
            d = [s * Math.cos(w), 0, Math.sin(w)],
            at = (r, y) => [d[0] * r, y, d[2] * r];
          return chain(
            `x${s > 0 ? 'a' : 'b'}${k}_`,
            'core',
            [at(0.1, 0.35), at(0.35, 0.6), at(0.65, 0.3), at(0.8, 0.015)],
            0.025,
          );
        }),
      ),
    ],
    o,
  );

export const octopus = o =>
  body(
    [
      ['mantle', undefined, [0, 0.3, 0], 0.2, [0, 0.75, -0.1]],
      ...Array.from({ length: 8 }, (_, k) => {
        const w = ((k + 0.5) / 8) * 2 * Math.PI,
          at = (r, y) => [Math.sin(w) * r, y, Math.cos(w) * r];
        return chain(
          `q${k}_`,
          'mantle',
          [
            at(0.15, 0.22),
            at(0.3, 0.13),
            at(0.45, 0.07),
            at(0.6, 0.045),
            at(0.75, 0.04),
            at(0.9, 0.035),
            at(1.05, 0.03),
          ],
          0.04,
        );
      }).flat(),
    ],
    o,
  );

export const centipede = o =>
  body(
    [
      ...Array.from({ length: 10 }, (_, k) => [
        `seg${k}`,
        k ? `seg${k - 1}` : undefined,
        [0, 0.12, 0.9 - 0.2 * k],
        0.06,
        k === 9 ? [0, 0.12, -1.05] : undefined,
      ]),
      ['nose', 'seg0', [0, 0.12, 0.95], 0.06, [0, 0.12, 1.15]],
      ...Array.from({ length: 10 }, (_, k) =>
        [-1, 1].flatMap(s => {
          const z = 0.9 - 0.2 * k;
          return chain(
            `l${s > 0 ? 'a' : 'b'}${k}_`,
            `seg${k}`,
            [
              [0.05 * s, 0.12, z],
              [0.18 * s, 0.17, z],
              [0.28 * s, 0.01, z],
            ],
            0.014,
          );
        }),
      ).flat(),
    ],
    o,
  );

// Zweibeinige Maschine aus starren Teilen, ohne Haut
export const walker = o =>
  body(
    [
      ['hull', undefined, [0, 1.6, 0], 0.35, [0, 1.7, 0.4]],
      ['turret', 'hull', [0, 2.05, 0], 0.2, [0, 2.1, 0.7]],
      ...[-1, 1].flatMap(s => [
        [`thigh${s}`, 'hull', [0.4 * s, 1.5, 0], 0.12],
        [`shank${s}`, `thigh${s}`, [0.45 * s, 0.95, 0.3], 0.1],
        [`heel${s}`, `shank${s}`, [0.45 * s, 0.35, -0.15], 0.08],
        [`plate${s}`, `heel${s}`, [0.45 * s, 0.08, 0], 0.08, [0.45 * s, 0.08, 0.35]],
      ]),
    ],
    { rigid: true, ...o },
  );

// Vierbeiner mit zwei Flügeln und einem langen Schwanz: lose Ketten an der Seite und in der Mitte
export const griffin = o =>
  body(
    [
      ['trunk', undefined, [0, 0.6, 0], 0.16, [0, 0.62, 0.35]],
      ['neck', 'trunk', [0, 0.68, 0.38], 0.08],
      ['skull', 'neck', [0, 0.85, 0.5], 0.08, [0, 0.83, 0.68]],
      ...chain('t', 'trunk', line([0, 0.6, -0.3], [0, 0.45, -1.1], 5), 0.04),
      ...[-1, 1].flatMap(s => [
        ...chain(
          `w${s > 0 ? 'a' : 'b'}`,
          'trunk',
          [
            [0.12 * s, 0.78, 0.1],
            [0.4 * s, 0.9, 0.05],
            [0.75 * s, 0.85, 0],
            [1.05 * s, 0.7, -0.05],
          ],
          0.03,
        ),
        ...[0.3, -0.25].flatMap((z, k) =>
          chain(
            `f${s > 0 ? 'a' : 'b'}${k}_`,
            'trunk',
            [
              [0.14 * s, 0.55, z],
              [0.16 * s, 0.3, z + 0.04],
              [0.16 * s, 0.02, z],
            ],
            0.04,
          ),
        ),
      ]),
    ],
    o,
  );

// Hüpfer auf zwei großen Hinterbeinen, mit kurzen Armen und schwerem Schwanz
export const hopper = o =>
  body(
    [
      ['trunk', undefined, [0, 0.7, 0], 0.15, [0, 0.9, 0.3]],
      ['neck', 'trunk', [0, 0.95, 0.32], 0.07],
      ['skull', 'neck', [0, 1.15, 0.38], 0.08, [0, 1.13, 0.55]],
      ...chain('t', 'trunk', line([0, 0.65, -0.15], [0, 0.1, -1.0], 4), 0.07),
      ...[-1, 1].flatMap(s => [
        ...chain(
          `h${s > 0 ? 'a' : 'b'}`,
          'trunk',
          [
            [0.15 * s, 0.65, -0.05],
            [0.17 * s, 0.35, 0.15],
            [0.17 * s, 0.08, -0.1],
            [0.17 * s, 0.03, 0.2],
          ],
          0.06,
        ),
        ...chain(
          `a${s > 0 ? 'a' : 'b'}`,
          'trunk',
          [
            [0.12 * s, 0.85, 0.25],
            [0.13 * s, 0.7, 0.35],
            [0.13 * s, 0.6, 0.42],
          ],
          0.03,
        ),
      ]),
    ],
    o,
  );

// Arm auf einem Sockel: vier Glieder, das letzte ein langer Taster, der sich zur Spitze verjüngt und kein Kind hat
export const prober = o =>
  body(
    [
      ['base', undefined, [0, 0, 0], 0.12, [0, 0.3, 0]],
      ['upper', 'base', [0, 0.3, 0], 0.06],
      ['fore', 'upper', [0, 0.75, 0.05], 0.05],
      ['wrist', 'fore', [0, 1.1, 0.2], 0.04],
      ['feeler', 'wrist', [0, 1.25, 0.4], 0.04, [0, 1.25, 0.61], 0.012],
    ],
    o,
  );

// Vielbeiner mit kurzen, dicken, schrägen Beinen. Bis 0.51 las animscribe ihn falsch: Die Knochen enden über dem Boden, nur die Haut reicht
// hinunter. Sein Rumpf galt als Schwanz mit Fingern und nur ein Paar als Beine. Seit 0.52 zählt das sichtbare Ende
export const crawler = o =>
  body(
    [
      ...Array.from({ length: 5 }, (_, k) => [
        `seg${k}`,
        k ? `seg${k - 1}` : undefined,
        [0, 0.2, 0.6 - 0.3 * k],
        0.1,
        k === 4 ? [0, 0.2, -0.85] : undefined,
      ]),
      ['nose', 'seg0', [0, 0.2, 0.7], 0.08, [0, 0.2, 0.95]],
      ...Array.from({ length: 4 }, (_, k) =>
        [-1, 1].map(s => [
          `shin${s > 0 ? 'L' : 'R'}${k}`,
          `seg${k}`,
          [0.1 * s, 0.2, 0.6 - 0.3 * k],
          0.05,
          [0.35 * s, 0.06, 0.6 - 0.3 * k],
          0.1,
        ]),
      ).flat(),
    ],
    { rings: 12, ...o },
  );

// Kriecher: Der Bauch liegt fast am Boden, und die Wurzel ist das hinterste Glied. Kippt die Nase hoch, drückt das hintere Ende nach unten
export const creeper = o =>
  body(
    [
      ...Array.from({ length: 6 }, (_, k) => [
        `seg${k}`,
        k ? `seg${k - 1}` : undefined,
        [0, 0.07, -0.38 + 0.15 * k],
        0.055,
        k === 5 ? [0, 0.07, 0.45] : undefined,
      ]),
      ['tailend', 'seg0', [0, 0.07, -0.38], 0.055, [0, 0.07, -0.45]],
      ...Array.from({ length: 6 }, (_, k) =>
        [-1, 1].flatMap(s => {
          const z = -0.34 + 0.15 * k;
          return chain(
            `l${s > 0 ? 'a' : 'b'}${k}_`,
            `seg${k}`,
            [
              [0.05 * s, 0.07, z],
              [0.13 * s, 0.1, z],
              [0.19 * s, 0.006, z],
            ],
            0.012,
          );
        }),
      ).flat(),
    ],
    o,
  );

// Raupe: liegt fast am Boden, die Wurzel ist das hinterste Glied. Hinten vier Stummelbeine aus je einem Knochen, vorn sechs Beine mit
// Knie. Am Kopf hängt ein Kiefer mit zwei Zangen: Die zweite Zange sitzt hinter zwei Ketten und gehört selbst zu keiner
export const looper = o =>
  body(
    [
      ...Array.from({ length: 6 }, (_, k) => [
        `seg${k}`,
        k ? `seg${k - 1}` : undefined,
        [0, 0.07, -0.3 + 0.15 * k],
        0.055,
      ]),
      ['tailend', 'seg0', [0, 0.07, -0.3], 0.055, [0, 0.07, -0.37]],
      ['skull', 'seg5', [0, 0.07, 0.47], 0.05, [0, 0.07, 0.6]],
      ['jaw', 'skull', [0, 0.05, 0.56], 0.015],
      ['fangL', 'jaw', [0.008, 0.045, 0.6], 0.006, [0.012, 0.03, 0.66]],
      ['fangR', 'jaw', [-0.008, 0.045, 0.6], 0.006, [-0.012, 0.03, 0.66]],
      ['hornL', 'skull', [0.03, 0.11, 0.5], 0.008, [0.05, 0.17, 0.5]],
      ['hornR', 'skull', [-0.03, 0.11, 0.5], 0.008, [-0.05, 0.17, 0.5]],
      ...[0, 1].flatMap(k =>
        [-1, 1].map(s => [
          `stub${s > 0 ? 'L' : 'R'}${k}`,
          `seg${k}`,
          [0.05 * s, 0.06, -0.27 + 0.15 * k],
          0.02,
          [0.1 * s, 0.009, -0.27 + 0.15 * k],
          0.012,
        ]),
      ),
      ...[3, 4, 5].flatMap(k =>
        [-1, 1].flatMap(s => {
          const z = -0.26 + 0.15 * k;
          return chain(
            `l${s > 0 ? 'a' : 'b'}${k}_`,
            `seg${k}`,
            [
              [0.05 * s, 0.07, z],
              [0.13 * s, 0.1, z],
              [0.19 * s, 0.006, z],
            ],
            0.012,
          );
        }),
      ),
    ],
    o,
  );

// Three legs, one of them in front, right under the trunk. With fins: two of them on a bone of their own on the back
export const tripod = ({ fins = false, things = [], front = true } = {}) => {
  const P = Array.from({ length: 8 }, (_, i) => [0, 0.72 - 0.3 * Math.sin((Math.PI * i) / 14), 0.26 + i / 8]);
  return body(
    [
      ['core', undefined, [0, 0.62, 0], 0.13, [0, 0.62, 0.22]],
      ...(front
        ? [
            [0, 0.34],
            [0.3, -0.2],
            [-0.3, -0.2],
          ]
        : []
      ).flatMap(([x, z], i) => [
        ['hip' + i, 'core', [x * 0.5, 0.55, z * 0.55], 0.05],
        ['knee' + i, 'hip' + i, [x * 1.3, 0.33, z * 1.5], 0.04],
        ['foot' + i, 'knee' + i, [x * 1.1, 0.04, z * 1.15], 0.04, [x * 1.1, 0.04, z * 1.15 + 0.08]],
      ]),
      ...P.slice(0, -1).map((p, i) => [
        'nose' + i,
        i ? 'nose' + (i - 1) : 'core',
        p,
        0.05,
        i === 6 ? P[7] : undefined,
      ]),
      ...(fins
        ? [
            ['back', 'core', [0, 0.8, -0.05], 0.05],
            ...[1, -1].flatMap(s =>
              [0, 1, 2].map(k => [
                `fin${s}${k}`,
                k ? `fin${s}${k - 1}` : 'back',
                [s * (0.1 + 0.17 * k), 0.84 + 0.02 * k, -0.12],
                0.02,
                k === 2 ? [s * 0.62, 0.9, -0.12] : undefined,
              ]),
            ),
          ]
        : []),
    ],
    { things },
  );
};
