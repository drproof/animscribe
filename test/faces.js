// Figuren mit Gesicht zum Prüfen, aus der eingebauten Figur selbst gebaut: einmal mit Formen, einmal mit Knochen, ohne fremde Dateien
import { load, solveAll, writeGLB } from '../src/index.js';
import { Bin } from '../src/gltf.js';
import { add } from '../src/math.js';

const open = file => {
  const b = Buffer.from(file),
    n = b.readUInt32LE(12);
  return { g: JSON.parse(b.subarray(20, 20 + n)), bin: b.subarray(28 + n) };
};
export const inside = file => open(file).g;

// Kleine Platte vor dem Kopf: 4 Ecken, die jede Form anders verschiebt
const plate = (at, w, h) => [
  add(at, [-w, -h, 0]),
  add(at, [w, -h, 0]),
  add(at, [w, h, 0]),
  add(at, [-w, h, 0]),
];

export function withFace(kind, { own = false } = {}) {
  const M = load(`figure h 1.75\nclip Alt 1\nidle\n`),
    { g, bin } = open(writeGLB(M, solveAll(M))),
    B = new Bin(g, bin),
    head = g.nodes.findIndex(n => /Head$/.test(n.name)),
    put = (name, translation, more = {}) => {
      g.nodes.push({ name, translation, ...more });
      (g.nodes[head].children ??= []).push(g.nodes.length - 1);
      return g.nodes.length - 1;
    };
  if (kind === 'shapes') {
    const parts = {
        mouth: plate([0, 0.05, 0.1], 0.025, 0.006),
        eyeL: plate([0.032, 0.11, 0.095], 0.012, 0.006),
        eyeR: plate([-0.032, 0.11, 0.095], 0.012, 0.006),
        browL: plate([0.032, 0.13, 0.095], 0.014, 0.003),
        browR: plate([-0.032, 0.13, 0.095], 0.014, 0.003),
      },
      keys = Object.keys(parts),
      P = keys.flatMap(k => parts[k]),
      idx = keys.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map(k => k + 4 * i)),
      forms = {
        eyeBlinkLeft: ['eyeL', [0, -0.012, 0], [2, 3]],
        eyeBlinkRight: ['eyeR', [0, -0.012, 0], [2, 3]],
        jawOpen: ['mouth', [0, -0.03, 0], [0, 1]],
        mouthSmileLeft: ['mouth', [0.006, 0.008, 0], [1, 2]],
        mouthSmileRight: ['mouth', [-0.006, 0.008, 0], [0, 3]],
        mouthFrownLeft: ['mouth', [0, -0.008, 0], [1, 2]],
        mouthFrownRight: ['mouth', [0, -0.008, 0], [0, 3]],
        browInnerUp: ['browL', [0, 0.008, 0], [0, 3]],
        browDownLeft: ['browL', [0, -0.008, 0], [0, 1, 2, 3]],
        browDownRight: ['browR', [0, -0.008, 0], [0, 1, 2, 3]],
      };
    g.meshes.push({
      name: 'Miene',
      extras: { targetNames: Object.keys(forms) },
      primitives: [
        {
          attributes: { POSITION: B.f32(P, 'VEC3', true) },
          indices: B.add(new Uint16Array(idx), 'SCALAR', 5123),
          targets: Object.values(forms).map(([k, d, which]) => ({
            POSITION: B.f32(
              P.map((_, i) => (which.some(w => w + 4 * keys.indexOf(k) === i) ? d : [0, 0, 0])),
              'VEC3',
              true,
            ),
          })),
        },
      ],
    });
    const node = put('Miene', [0, 0, 0], { mesh: g.meshes.length - 1 });
    if (own) {
      const n = Object.keys(forms).length,
        jaw = Object.keys(forms).indexOf('jawOpen'),
        A = g.animations[0],
        W = [0, 1, 0].flatMap(v => Array.from({ length: n }, (_, i) => (i === jaw ? v : 0)));
      A.samplers.push({
        input: B.f32([[0], [0.5], [1]], 'SCALAR', true),
        output: B.add(new Float32Array(W), 'SCALAR', 5126),
      });
      A.channels.push({ sampler: A.samplers.length - 1, target: { node, path: 'weights' } });
    }
  } else {
    const at = {
        Jaw: [0, 0.04, 0.03],
        LeftEye: [0.032, 0.11, 0.075],
        RightEye: [-0.032, 0.11, 0.075],
      },
      // Ruhelage des Kopfs in der Szene: Summe der Orte, die eingebaute Figur ist nirgends gedreht
      up = i => g.nodes.findIndex(n => n.children?.includes(i)),
      place = i => (i < 0 ? [0, 0, 0] : add(g.nodes[i].translation ?? [0, 0, 0], place(up(i)))),
      H = place(head),
      joints = Object.entries(at).map(([k, p]) => put(k, p)),
      patch = [
        plate([0, 0.01, 0.1], 0.02, 0.01),
        plate([0.032, 0.11, 0.095], 0.01, 0.01),
        plate([-0.032, 0.11, 0.095], 0.01, 0.01),
      ],
      pos = patch.flat().map(p => add(p, H)),
      of = pos.map((_, i) => Math.floor(i / 4)),
      idx = [0, 1, 2].flatMap(i => [0, 1, 2, 0, 2, 3].map(k => k + 4 * i));
    g.skins.push({
      joints,
      inverseBindMatrices: B.add(
        new Float32Array(
          Object.values(at).flatMap(p => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...add(p, H).map(v => -v), 1]),
        ),
        'MAT4',
        5126,
      ),
    });
    g.meshes.push({
      name: 'Miene',
      primitives: [
        {
          attributes: {
            POSITION: B.f32(pos, 'VEC3', true),
            JOINTS_0: B.add(new Uint16Array(of.flatMap(k => [k, 0, 0, 0])), 'VEC4', 5123),
            WEIGHTS_0: B.f32(
              of.map(() => [1, 0, 0, 0]),
              'VEC4',
            ),
          },
          indices: B.add(new Uint16Array(idx), 'SCALAR', 5123),
        },
      ],
    });
    g.nodes.push({ name: 'Miene', mesh: g.meshes.length - 1, skin: g.skins.length - 1 });
    g.scenes[0].nodes.push(g.nodes.length - 1);
  }
  return Buffer.from(B.glb());
}
