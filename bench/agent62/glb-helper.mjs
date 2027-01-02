// Minimal GLB builder for independent task authoring (no solver/checker logic)
import { body } from '../../test/creatures.js';
import { Bin, readGLB } from '../../src/gltf.js';

export { body };

export function addMeshThing(bytes, name, pos, tri) {
  const { g, bin } = readGLB(bytes),
    b = new Bin(g, bin),
    m =
      g.meshes.push({
        name,
        primitives: [
          {
            attributes: { POSITION: b.f32(pos, 'VEC3', true) },
            indices: b.add(new Uint16Array(tri), 'SCALAR', 5123),
          },
        ],
      }) - 1,
    n = g.nodes.push({ name, mesh: m }) - 1;
  g.scenes[0].nodes.push(n);
  return Buffer.from(b.glb());
}

// Cylinder centered at [cx,cy,cz], axis 'x'|'y'|'z', radius r, length L
export function addCylinder(bytes, name, [cx, cy, cz], r, L, axis = 'z', segs = 24) {
  const pos = [],
    tri = [],
    pt = (u, v, w) =>
      axis === 'x'
        ? [cx + w, cy + u, cz + v]
        : axis === 'y'
          ? [cx + u, cy + w, cz + v]
          : [cx + u, cy + v, cz + w];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * 2 * Math.PI,
      u = r * Math.cos(a),
      v = r * Math.sin(a);
    pos.push(pt(u, v, -L / 2), pt(u, v, L / 2));
  }
  const c0 = pos.push(pt(0, 0, -L / 2)) - 1,
    c1 = pos.push(pt(0, 0, L / 2)) - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs,
      a0 = i * 2,
      a1 = a0 + 1,
      b0 = j * 2,
      b1 = b0 + 1;
    tri.push(a0, b0, a1, b0, b1, a1, c0, b0, a0, c1, a1, b1);
  }
  return addMeshThing(bytes, name, pos, tri);
}

// Box rotated around Z by deg degrees
export function addTiltedBox(bytes, name, [cx, cy, cz], [w, h, d], deg) {
  const rad = (deg * Math.PI) / 180,
    co = Math.cos(rad),
    si = Math.sin(rad),
    P = [];
  for (const x of [-w / 2, w / 2])
    for (const y of [-h / 2, h / 2])
      for (const z of [-d / 2, d / 2]) P.push([cx + x * co - y * si, cy + x * si + y * co, cz + z]);
  const tri = [
    0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7,
    5,
  ];
  return addMeshThing(bytes, name, P, tri);
}
