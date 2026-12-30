// Lio: the built-in figure with fingers and a simple face of 14 shapes (mouth, brows, lids, gaze), made entirely by animscribe.
// `node examples/make-lio.mjs` writes examples/Lio.glb for examples/greeting.rig. The file itself is not in the repository.
// Only the model is made here, the motion is in greeting.rig.
import { load, writeGLB } from '../src/index.js';
import { Bin, readGLB } from '../src/gltf.js';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function lio() {
  const { g, bin } = readGLB(writeGLB(load('figure h 1.75 fingers 1 top #156260\nclip Dummy 1\nidle\n'), []));
  const b = new Bin(g, bin);
  for (const node of g.nodes)
    if (['Face', 'Eyes'].includes(node.name)) {
      delete node.mesh;
      delete node.skin;
    }
  const names = [
    'jawOpen',
    'mouthSmileLeft',
    'mouthSmileRight',
    'mouthFrownLeft',
    'mouthFrownRight',
    'browInnerUp',
    'browDownLeft',
    'browDownRight',
    'eyeBlinkLeft',
    'eyeBlinkRight',
    'eyeLookInLeft',
    'eyeLookOutLeft',
    'eyeLookInRight',
    'eyeLookOutRight',
  ];
  const ps = [],
    indices = [],
    delta = names.map(() => []);
  function strip(samples, fn) {
    const first = ps.length;
    for (let i = 0; i <= samples; i++) {
      const u = (i / samples) * 2 - 1;
      for (const v of [-1, 1]) {
        const [x, y, z, offsets] = fn(u, v);
        ps.push([x / 1000, y / 1000, z / 1000]);
        names.forEach((key, k) => {
          const [dx, dy] = offsets[key] ?? [0, 0];
          delta[k].push([dx / 1000, dy / 1000, 0]);
        });
      }
      const j = first + i * 2;
      if (i) indices.push(j - 2, j, j + 1, j - 2, j + 1, j - 1);
    }
  }
  for (const sign of [-1, 1]) {
    const side = sign === 1 ? 'Left' : 'Right';
    strip(16, (u, v) => [
      sign * 32 + u * 7,
      87 + v * 9 * Math.sqrt(1 - u * u),
      106 - sign * u * 3,
      {
        ['eyeBlink' + side]: [0, -v * 8 * Math.sqrt(1 - u * u)],
        ['eyeLookIn' + side]: [-sign * 6, 0],
        ['eyeLookOut' + side]: [sign * 6, 0],
      },
    ]);
    strip(12, (u, v) => [
      sign * (33 + u * 16),
      111 - 3 * u * u + v * 2.7,
      105 - 6 * u - 2 * u * u,
      {
        browInnerUp: [0, 6 * (1 - u)],
        ['browDown' + side]: [0, -5 + 2 * u],
      },
    ]);
  }
  strip(24, (u, v) => {
    const edge = u * u,
      side = u > 0 ? 'Left' : 'Right';
    return [
      u * 22,
      28 + v * 2.4,
      101 - 3 * edge,
      {
        jawOpen: [0, (v === 1 ? 2 : -20) * (1 - edge)],
        ['mouthSmile' + side]: [u * 6, edge * 12],
        ['mouthFrown' + side]: [0, -edge * 9],
      },
    ];
  });
  const mesh =
    g.meshes.push({
      name: 'Expression',
      extras: { targetNames: names },
      primitives: [
        {
          attributes: { POSITION: b.f32(ps, 'VEC3', true) },
          indices: b.add(new Uint16Array(indices), 'SCALAR', 5123),
          material:
            g.materials.push({
              pbrMetallicRoughness: { baseColorFactor: [0.06, 0.018, 0.02, 1], metallicFactor: 0 },
              doubleSided: true,
            }) - 1,
          targets: delta.map(d => ({ POSITION: b.f32(d, 'VEC3', true) })),
        },
      ],
    }) - 1;
  const head = g.nodes.find(n => /Head$/.test(n.name));
  (head.children ??= []).push(g.nodes.push({ name: 'Expression', mesh }) - 1);
  return Buffer.from(b.glb());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('Lio.glb', import.meta.url);
  writeFileSync(file, lio());
  console.log('wrote examples/Lio.glb');
}
