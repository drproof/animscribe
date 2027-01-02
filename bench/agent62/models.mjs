import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { body, addCylinder, addTiltedBox, addMeshThing } from './glb-helper.mjs';

// Closed hemisphere resting flat at y = cy, radius r (outward CCW normals)
function addDome(bytes, name, [cx, cy, cz], r, segs = 24, rings = 10) {
  const pos = [];
  const tri = [];
  const topIdx = pos.push([cx, cy + r, cz]) - 1;
  for (let ri = 1; ri <= rings; ri++) {
    const phi = (ri / rings) * (Math.PI / 2);
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let si = 0; si < segs; si++) {
      const th = (si / segs) * 2 * Math.PI;
      pos.push([cx + r * sp * Math.cos(th), cy + r * cp, cz + r * sp * Math.sin(th)]);
    }
  }
  const botIdx = pos.push([cx, cy, cz]) - 1;
  const idx = (ri, si) => 1 + (ri - 1) * segs + (si % segs);

  // Top pole cap
  for (let si = 0; si < segs; si++) {
    tri.push(topIdx, idx(1, si + 1), idx(1, si));
  }
  // Side rings
  for (let ri = 1; ri < rings; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = idx(ri, si);
      const b = idx(ri, si + 1);
      const c = idx(ri + 1, si);
      const d = idx(ri + 1, si + 1);
      tri.push(a, b, c, b, d, c);
    }
  }
  // Flat bottom disk
  for (let si = 0; si < segs; si++) {
    tri.push(botIdx, idx(rings, si), idx(rings, si + 1));
  }
  return addMeshThing(bytes, name, pos, tri);
}

// Vertical standing capsule resting at y = yBottom, total height H >= 2*r (outward CCW normals)
function addCapsule(bytes, name, [cx, yBottom, cz], r, H, segs = 20, hemiRings = 6) {
  const pos = [];
  const tri = [];
  const yBot = yBottom + r;
  const yTop = yBottom + H - r;

  const topIdx = pos.push([cx, yTop + r, cz]) - 1;
  const ringCount = hemiRings * 2; // 1..hemiRings = top hemi (ending at phi=pi/2), hemiRings+1..2*hemiRings = bottom hemi
  for (let ri = 1; ri <= hemiRings; ri++) {
    const phi = (ri / hemiRings) * (Math.PI / 2);
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let si = 0; si < segs; si++) {
      const th = (si / segs) * 2 * Math.PI;
      pos.push([cx + r * sp * Math.cos(th), yTop + r * cp, cz + r * sp * Math.sin(th)]);
    }
  }
  for (let ri = 0; ri < hemiRings; ri++) {
    const phi = (Math.PI / 2) + (ri / hemiRings) * (Math.PI / 2);
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let si = 0; si < segs; si++) {
      const th = (si / segs) * 2 * Math.PI;
      pos.push([cx + r * sp * Math.cos(th), yBot + r * cp, cz + r * sp * Math.sin(th)]);
    }
  }
  const botIdx = pos.push([cx, yBot - r, cz]) - 1;
  const idx = (ri, si) => 1 + (ri - 1) * segs + (si % segs);

  for (let si = 0; si < segs; si++) {
    tri.push(topIdx, idx(1, si + 1), idx(1, si));
  }
  for (let ri = 1; ri < ringCount; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = idx(ri, si);
      const b = idx(ri, si + 1);
      const c = idx(ri + 1, si);
      const d = idx(ri + 1, si + 1);
      tri.push(a, b, c, b, d, c);
    }
  }
  for (let si = 0; si < segs; si++) {
    tri.push(botIdx, idx(ringCount, si), idx(ringCount, si + 1));
  }
  return addMeshThing(bytes, name, pos, tri);
}

// ---------------------------------------------------------------------------
// 1. Articulated Industrial Polishing Arm + horizontal cylinder 'Trommel' (Sweep #1)
// ---------------------------------------------------------------------------
const m1Base = body(
  [
    ['Sockel', null, [0, 0.0, -0.10], 0.16, [0, 0.30, -0.10], 0.13],
    ['Schulter', 'Sockel', [0, 0.30, -0.10], 0.09, [0, 0.75, -0.10], 0.08],
    ['Oberarm', 'Schulter', [0, 0.75, -0.10], 0.055, [0, 1.05, 0.15], 0.048],
    ['Unterarm', 'Oberarm', [0, 1.05, 0.15], 0.044, [0, 0.90, 0.48], 0.036],
    ['Buerste', 'Unterarm', [0, 0.90, 0.48], 0.032, [0, 0.74, 0.60], 0.026],
  ],
  { rigid: true },
);
const model1 = addCylinder(m1Base, 'Trommel', [0, 0.24, 0.48], 0.24, 0.52, 'z', 28);

// ---------------------------------------------------------------------------
// 2. Three-legged Polyp with 5-segment Tentacle + hemispherical 'Kuppel' (Sweep #2)
// ---------------------------------------------------------------------------
const m2Base = body(
  [
    ['Rumpf', null, [0, 0.52, -0.15], 0.13, [0, 0.72, -0.15], 0.11],
    ['BeinH_O', 'Rumpf', [0, 0.52, -0.25], 0.055, [0, 0.28, -0.44], 0.044],
    ['BeinH_U', 'BeinH_O', [0, 0.28, -0.44], 0.042, [0, 0.0, -0.44], 0.045],
    ['BeinL_O', 'Rumpf', [0.10, 0.52, -0.08], 0.055, [0.30, 0.28, 0.06], 0.044],
    ['BeinL_U', 'BeinL_O', [0.30, 0.28, 0.06], 0.042, [0.30, 0.0, 0.06], 0.045],
    ['BeinR_O', 'Rumpf', [-0.10, 0.52, -0.08], 0.055, [-0.30, 0.28, 0.06], 0.044],
    ['BeinR_U', 'BeinR_O', [-0.30, 0.28, 0.06], 0.042, [-0.30, 0.0, 0.06], 0.045],
    ['Tentakel1', 'Rumpf', [0, 0.68, -0.05], 0.058, [0, 0.86, 0.16], 0.048],
    ['Tentakel2', 'Tentakel1', [0, 0.86, 0.16], 0.048, [0, 0.98, 0.40], 0.038],
    ['Tentakel3', 'Tentakel2', [0, 0.98, 0.40], 0.038, [0, 1.00, 0.65], 0.032],
    ['Tentakel4', 'Tentakel3', [0, 1.00, 0.65], 0.032, [0, 0.94, 0.89], 0.027],
    ['Tentakel5', 'Tentakel4', [0, 0.94, 0.89], 0.027, [0, 0.82, 1.10], 0.025],
  ],
  { rigid: false },
);
const model2 = addDome(m2Base, 'Kuppel', [0, 0.0, 0.58], 0.36, 28, 12);

// ---------------------------------------------------------------------------
// 3. Long-necked Running Bird (Ostrich) + obstacle 'Balken' + target 'Kugel'
// ---------------------------------------------------------------------------
const model3 = body(
  [
    ['Rumpf', null, [0, 0.68, -0.08], 0.13, [0, 0.74, 0.14], 0.11],
    ['Schwanz', 'Rumpf', [0, 0.68, -0.08], 0.06, [0, 0.62, -0.34], 0.03],
    ['OberschenkelL', 'Rumpf', [0.14, 0.66, -0.02], 0.055, [0.14, 0.44, 0.08], 0.044],
    ['UnterschenkelL', 'OberschenkelL', [0.14, 0.44, 0.08], 0.040, [0.14, 0.20, -0.04], 0.034],
    ['LaufL', 'UnterschenkelL', [0.14, 0.20, -0.04], 0.032, [0.14, 0.03, 0.04], 0.030],
    ['FussL', 'LaufL', [0.14, 0.03, 0.04], 0.030, [0.14, 0.03, 0.18], 0.028],
    ['OberschenkelR', 'Rumpf', [-0.14, 0.66, -0.02], 0.055, [-0.14, 0.44, 0.08], 0.044],
    ['UnterschenkelR', 'OberschenkelR', [-0.14, 0.44, 0.08], 0.040, [-0.14, 0.20, -0.04], 0.034],
    ['LaufR', 'UnterschenkelR', [-0.14, 0.20, -0.04], 0.032, [-0.14, 0.03, 0.04], 0.030],
    ['FussR', 'LaufR', [-0.14, 0.03, 0.04], 0.030, [-0.14, 0.03, 0.18], 0.028],
    ['Hals1', 'Rumpf', [0, 0.74, 0.14], 0.052, [0, 0.98, 0.22], 0.046],
    ['Hals2', 'Hals1', [0, 0.98, 0.22], 0.044, [0, 1.24, 0.18], 0.040],
    ['Hals3', 'Hals2', [0, 1.24, 0.18], 0.038, [0, 1.48, 0.26], 0.036],
    ['Kopf', 'Hals3', [0, 1.48, 0.26], 0.045, [0, 1.46, 0.48], 0.025],
  ],
  {
    rigid: false,
    things: [
      ['Balken', [0, 0.72, 0.44], [0.76, 0.36, 0.10]],
      ['Kugel', [0, 0.62, 0.68], 0.09],
    ],
  },
);

// ---------------------------------------------------------------------------
// 4. Four-legged Twin-Pincer Crab-Beetle + Z-tilted 'Platte'
// ---------------------------------------------------------------------------
const m4Base = body(
  [
    ['Panzer', null, [0, 0.34, -0.14], 0.14, [0, 0.38, 0.14], 0.15],
    ['BeinVL_O', 'Panzer', [0.15, 0.34, 0.08], 0.042, [0.34, 0.24, 0.16], 0.036],
    ['BeinVL_U', 'BeinVL_O', [0.34, 0.24, 0.16], 0.034, [0.34, 0.0, 0.16], 0.030],
    ['BeinVR_O', 'Panzer', [-0.15, 0.34, 0.08], 0.042, [-0.34, 0.24, 0.16], 0.036],
    ['BeinVR_U', 'BeinVR_O', [-0.34, 0.24, 0.16], 0.034, [-0.34, 0.0, 0.16], 0.030],
    ['BeinHL_O', 'Panzer', [0.15, 0.34, -0.12], 0.042, [0.34, 0.24, -0.22], 0.036],
    ['BeinHL_U', 'BeinHL_O', [0.34, 0.24, -0.22], 0.034, [0.34, 0.0, -0.22], 0.030],
    ['BeinHR_O', 'Panzer', [-0.15, 0.34, -0.12], 0.042, [-0.34, 0.24, -0.22], 0.036],
    ['BeinHR_U', 'BeinHR_O', [-0.34, 0.24, -0.22], 0.034, [-0.34, 0.0, -0.22], 0.030],
    ['ArmL1', 'Panzer', [0.13, 0.45, 0.16], 0.042, [0.30, 0.64, 0.28], 0.036],
    ['ArmL2', 'ArmL1', [0.30, 0.64, 0.28], 0.036, [0.28, 0.64, 0.50], 0.034],
    ['SchereL', 'ArmL2', [0.28, 0.64, 0.50], 0.038, [0.22, 0.58, 0.68], 0.026],
    ['ArmR1', 'Panzer', [-0.13, 0.45, 0.16], 0.042, [-0.30, 0.64, 0.28], 0.036],
    ['ArmR2', 'ArmR1', [-0.30, 0.64, 0.28], 0.036, [-0.28, 0.64, 0.50], 0.034],
    ['SchereR', 'ArmR2', [-0.28, 0.64, 0.50], 0.038, [-0.22, 0.58, 0.68], 0.026],
  ],
  { rigid: true },
);
const model4 = addTiltedBox(m4Base, 'Platte', [0, 0.26, 0.62], [0.56, 0.06, 0.30], 18);

// ---------------------------------------------------------------------------
// 5. Four-legged Horned Mountain Ibex + stone block 'Quader'
// ---------------------------------------------------------------------------
const model5 = body(
  [
    ['Becken', null, [0, 0.68, -0.26], 0.11, [0, 0.70, 0.0], 0.105],
    ['Brust', 'Becken', [0, 0.70, 0.0], 0.105, [0, 0.74, 0.28], 0.115],
    ['Hals', 'Brust', [0, 0.74, 0.28], 0.065, [0, 0.98, 0.42], 0.052],
    ['Kopf', 'Hals', [0, 0.98, 0.42], 0.055, [0, 0.96, 0.60], 0.032],
    ['HornL', 'Kopf', [0.04, 1.02, 0.44], 0.026, [0.09, 1.22, 0.30], 0.025],
    ['HornR', 'Kopf', [-0.04, 1.02, 0.44], 0.026, [-0.09, 1.22, 0.30], 0.025],
    ['Schwanz', 'Becken', [0, 0.69, -0.26], 0.032, [0, 0.62, -0.44], 0.025],
    ['VorderbeinL_O', 'Brust', [0.13, 0.68, 0.24], 0.048, [0.13, 0.44, 0.20], 0.040],
    ['VorderbeinL_U', 'VorderbeinL_O', [0.13, 0.44, 0.20], 0.036, [0.13, 0.20, 0.24], 0.032],
    ['HufVL', 'VorderbeinL_U', [0.13, 0.20, 0.24], 0.030, [0.13, 0.0, 0.24], 0.032],
    ['VorderbeinR_O', 'Brust', [-0.13, 0.68, 0.24], 0.048, [-0.13, 0.44, 0.20], 0.040],
    ['VorderbeinR_U', 'VorderbeinR_O', [-0.13, 0.44, 0.20], 0.036, [-0.13, 0.20, 0.24], 0.032],
    ['HufVR', 'VorderbeinR_U', [-0.13, 0.20, 0.24], 0.030, [-0.13, 0.0, 0.24], 0.032],
    ['HinterbeinL_O', 'Becken', [0.13, 0.66, -0.24], 0.052, [0.13, 0.42, -0.18], 0.042],
    ['HinterbeinL_U', 'HinterbeinL_O', [0.13, 0.42, -0.18], 0.036, [0.13, 0.20, -0.26], 0.032],
    ['HufHL', 'HinterbeinL_U', [0.13, 0.20, -0.26], 0.030, [0.13, 0.0, -0.26], 0.032],
    ['HinterbeinR_O', 'Becken', [-0.13, 0.66, -0.24], 0.052, [-0.13, 0.42, -0.18], 0.042],
    ['HinterbeinR_U', 'HinterbeinR_O', [-0.13, 0.42, -0.18], 0.036, [-0.13, 0.20, -0.26], 0.032],
    ['HufHR', 'HinterbeinR_U', [-0.13, 0.20, -0.26], 0.030, [-0.13, 0.0, -0.26], 0.032],
  ],
  {
    rigid: false,
    things: [['Quader', [0.14, 0.14, 0.56], [0.24, 0.28, 0.24]]],
  },
);

// ---------------------------------------------------------------------------
// 6. Grounded 6-Frond Sea Anemone (Traveling Wave across 6 appendages)
// ---------------------------------------------------------------------------
const anemoneBones = [['Basis', null, [0, 0.08, -0.60], 0.08, [0, 0.08, 0.60], 0.08]];
for (let i = 1; i <= 6; i++) {
  const z = -0.50 + (i - 1) * 0.20;
  anemoneBones.push(
    [`Faden${i}_A`, 'Basis', [0, 0.14, z], 0.034, [0, 0.44, z + 0.02], 0.028],
    [`Faden${i}_B`, `Faden${i}_A`, [0, 0.44, z + 0.02], 0.028, [0, 0.72, z + 0.05], 0.025],
  );
}
const model6 = body(anemoneBones, { rigid: false });

// ---------------------------------------------------------------------------
// 7. Free-Swimming Winged Manta Ray (10 bones)
// ---------------------------------------------------------------------------
const model7 = body(
  [
    ['Rumpf', null, [0, 1.00, -0.15], 0.11, [0, 1.00, 0.25], 0.095],
    ['Kopf', 'Rumpf', [0, 1.00, 0.25], 0.090, [0, 0.99, 0.50], 0.045],
    ['Schwanz1', 'Rumpf', [0, 1.00, -0.15], 0.050, [0, 0.98, -0.52], 0.032],
    ['Schwanz2', 'Schwanz1', [0, 0.98, -0.52], 0.032, [0, 0.96, -0.90], 0.025],
    ['FluegelL1', 'Rumpf', [0.10, 1.00, 0.08], 0.068, [0.38, 1.02, 0.02], 0.052],
    ['FluegelL2', 'FluegelL1', [0.38, 1.02, 0.02], 0.052, [0.66, 1.04, -0.08], 0.038],
    ['FluegelL3', 'FluegelL2', [0.66, 1.04, -0.08], 0.038, [0.92, 1.06, -0.20], 0.025],
    ['FluegelR1', 'Rumpf', [-0.10, 1.00, 0.08], 0.068, [-0.38, 1.02, 0.02], 0.052],
    ['FluegelR2', 'FluegelR1', [-0.38, 1.02, 0.02], 0.052, [-0.66, 1.04, -0.08], 0.038],
    ['FluegelR3', 'FluegelR2', [-0.66, 1.04, -0.08], 0.038, [-0.92, 1.06, -0.20], 0.025],
  ],
  { rigid: false },
);

// ---------------------------------------------------------------------------
// 8. Upright Bipedal Meerkat with Long Tail + standing 'Kapsel'
// ---------------------------------------------------------------------------
const m8Base = body(
  [
    ['Huefte', null, [0, 0.44, -0.02], 0.11, [0, 0.56, 0.0], 0.105],
    ['Brust', 'Huefte', [0, 0.56, 0.0], 0.10, [0, 0.80, 0.02], 0.095],
    ['Kopf', 'Brust', [0, 0.80, 0.02], 0.068, [0, 0.96, 0.12], 0.048],
    ['BeinL_O', 'Huefte', [0.11, 0.42, 0.0], 0.052, [0.12, 0.22, 0.04], 0.042],
    ['BeinL_U', 'BeinL_O', [0.12, 0.22, 0.04], 0.038, [0.12, 0.035, -0.02], 0.035],
    ['FussL', 'BeinL_U', [0.12, 0.035, -0.02], 0.035, [0.12, 0.035, 0.16], 0.032],
    ['BeinR_O', 'Huefte', [-0.11, 0.42, 0.0], 0.052, [-0.12, 0.22, 0.04], 0.042],
    ['BeinR_U', 'BeinR_O', [-0.12, 0.22, 0.04], 0.038, [-0.12, 0.035, -0.02], 0.035],
    ['FussR', 'BeinR_U', [-0.12, 0.035, -0.02], 0.035, [-0.12, 0.035, 0.16], 0.032],
    ['ArmL1', 'Brust', [0.11, 0.76, 0.02], 0.038, [0.32, 0.60, 0.10], 0.032],
    ['ArmL2', 'ArmL1', [0.32, 0.60, 0.10], 0.032, [0.34, 0.46, 0.32], 0.026],
    ['ArmR1', 'Brust', [-0.11, 0.76, 0.02], 0.038, [-0.32, 0.60, 0.10], 0.032],
    ['ArmR2', 'ArmR1', [-0.32, 0.60, 0.10], 0.032, [-0.34, 0.46, 0.32], 0.026],
    ['Schwanz1', 'Huefte', [0, 0.44, -0.10], 0.048, [0, 0.34, -0.34], 0.040],
    ['Schwanz2', 'Schwanz1', [0, 0.34, -0.34], 0.038, [0, 0.36, -0.60], 0.032],
    ['Schwanz3', 'Schwanz2', [0, 0.36, -0.60], 0.030, [0, 0.48, -0.82], 0.025],
  ],
  { rigid: false },
);
const model8 = addCapsule(m8Base, 'Kapsel', [-0.14, 0.0, 0.46], 0.09, 0.72, 24, 6);

export const models = [model1, model2, model3, model4, model5, model6, model7, model8].map((b) => Buffer.from(b));

export const descriptions = [
  '5-bone rigid industrial pedestal polishing arm with horizontal Z-aligned cylinder Trommel in front (curved-surface sweep #1)',
  '12-bone organic tripod polyp creature with 5-segment front tentacle and hemispherical dome Kuppel resting on floor (curved-surface sweep #2)',
  '14-bone organic long-necked running bird biped facing a horizontal obstacle Balken with a target sphere Kugel behind it',
  '15-bone rigid 4-legged twin-pincer crab-beetle facing a Z-tilted flat slab Platte',
  '19-bone organic 4-legged horned mountain ibex standing behind a low stone block Quader aligned with its front-left leg',
  '13-bone organic grounded seafloor anemone with a horizontal base and 6 vertical 2-segment fronds spaced along Z',
  '10-bone organic free-swimming winged manta ray suspended at y=1.0 with 3-segment swept pectoral wings and 2-segment tail',
  '16-bone organic upright bipedal meerkat with two arms, long 3-segment balancing tail, and a standing vertical Kapsel to its front-right',
];

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(__dirname, '../../out/agent62/models');
  fs.mkdirSync(outDir, { recursive: true });
  models.forEach((buf, idx) => {
    const outPath = path.join(outDir, `${idx + 1}.glb`);
    fs.writeFileSync(outPath, buf);
    console.log(`Wrote ${outPath} (${buf.length} bytes) — ${descriptions[idx]}`);
  });
}
