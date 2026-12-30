// Godot-Animationen: je Clip eine Textdatei (.tres), die sich wie eine in Godot gespeicherte Animation laden laesst.
// Die Spurpfade entsprechen dem, was Godot 4 beim Import derselben .glb erzeugt.
import { readGLB, readAcc } from './gltf.js';
const num = v => String(+v.toFixed(6)),
  node = s => s.replace(/[.:@/"%]/g, '_'),
  bone = s => s.replace(/[:/]/g, '_'),
  str = s => s.replace(/["\\]/g, '_');

const shapeTrack = (n, path, times, v) =>
  `tracks/${n}/type = "blend_shape"\ntracks/${n}/imported = true\ntracks/${n}/enabled = true\ntracks/${n}/path = NodePath("${path}")\ntracks/${n}/interp = 1\ntracks/${n}/loop_wrap = true\ntracks/${n}/keys = PackedFloat32Array(${times.flatMap((t, i) => [num(t), 1, num(v(i))]).join(', ')})`;

export function godotAnims(bytes) {
  const { g, bin } = readGLB(bytes),
    par = g.nodes.map(() => -1);
  g.nodes.forEach((n, i) =>
    n.children?.forEach(c => {
      par[c] = i;
    }),
  );
  const joints = new Set((g.skins ?? []).flatMap(s => s.joints)),
    up = i => {
      const r = [];
      for (; i >= 0; i = par[i]) r.unshift(node(g.nodes[i].name ?? `Node${i}`));
      return r.join('/');
    };
  const path = i => {
    if (!joints.has(i)) return up(i);
    let a = i;
    while (a >= 0 && joints.has(a)) a = par[a];
    return `${a < 0 ? '' : up(a) + '/'}Skeleton3D:${bone(g.nodes[i].name)}`;
  };
  return (g.animations ?? []).map(A => {
    const T = [],
      seen = new Set(),
      add = (type, i, times, vals) => {
        const n = T.length,
          k = times.flatMap((t, j) => [num(t), 1, ...vals[j].map(num)]);
        seen.add(type + i);
        T.push(
          `tracks/${n}/type = "${type}"\ntracks/${n}/imported = true\ntracks/${n}/enabled = true\ntracks/${n}/path = NodePath("${str(path(i))}")\ntracks/${n}/interp = 1\ntracks/${n}/loop_wrap = true\ntracks/${n}/keys = PackedFloat32Array(${k.join(', ')})`,
        );
      };
    let len = 0;
    const KIND = {
      translation: ['position_3d', [0, 0, 0]],
      rotation: ['rotation_3d', [0, 0, 0, 1]],
      scale: ['scale_3d', [1, 1, 1]],
    };
    for (const c of A.channels) {
      const s = A.samplers[c.sampler],
        t = readAcc({ g, bin }, s.input).flat();
      len = Math.max(len, t.at(-1));
      if (KIND[c.target.path]) add(KIND[c.target.path][0], c.target.node, t, readAcc({ g, bin }, s.output));
      if (c.target.path === 'weights') {
        const V = readAcc({ g, bin }, s.output).flat(),
          of = V.length / t.length;
        (g.meshes[g.nodes[c.target.node].mesh]?.extras?.targetNames ?? []).forEach((name, k) =>
          T.push(shapeTrack(T.length, `${up(c.target.node)}:${str(name)}`, t, i => V[i * of + k])),
        );
      }
    }
    // Knochen ohne Bewegung (Finger, Endknochen) auf Grundstellung halten, sonst bliebe die Haltung der vorigen Animation stehen
    for (const i of joints)
      for (const [k, [type, d]] of Object.entries(KIND))
        if (k !== 'scale' && !seen.has(type + i)) add(type, i, [0], [g.nodes[i][k] ?? d]);
    return {
      name: A.name,
      text: `[gd_resource type="Animation" format=3]\n\n[resource]\nresource_name = "${str(A.name)}"\nlength = ${num(len)}\nloop_mode = ${A.extras?.loop ? 1 : 0}\nstep = 0.0333333\n${T.join('\n')}\n`,
    };
  });
}
