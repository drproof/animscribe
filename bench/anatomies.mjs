export const families = [
  'paired',
  'odd',
  'asymmetric',
  'unequal',
  'extraKnee',
  'reversed',
  'segmented',
  'armsTail',
  'radial',
  'mixed',
];
export function anatomy(id, holdout = false) {
  if (!Number.isInteger(id) || id < 0 || id >= 1000) throw Error('expected ID 0..999');
  let seed = (holdout ? 27012027 : 38171) + id * 104729;
  const rand = (a, b) =>
    +(a + (b - a) * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)).toFixed(4);
  const group = Math.floor(id / 100),
    family = families[group],
    mixed = group === 9;
  const legs = group === 1 ? [5, 7, 9][id % 3] : mixed ? 4 + (id % 7) : 4 + 2 * (id % 4);
  const h = rand(0.72, 1.3),
    x = rand(0.23, 0.39),
    z = rand(0.66, 1.12),
    radial = group === 8;
  const segmented = group === 6 || mixed,
    append = group === 7 || mixed;
  const lines = [
    radial
      ? `part trunk cyl ${z},.24 at 0,${h},0 free`
      : `part trunk box ${2 * x},.24,${segmented ? (2 * z) / 3 : 2 * z} at 0,${h},0 free`,
  ];
  if (segmented)
    for (const d of [-1, 1])
      lines.push(
        `part ${d > 0 ? 'front' : 'rear'} box ${2 * x},.22,${(2 * z) / 3} < trunk at 0,${h},${(d * 2 * z) / 3}`,
      );
  const end = d => (segmented ? (d > 0 ? 'front' : 'rear') : 'trunk');
  const arms = append ? 2 + 2 * (id % 2) : 0;
  for (let j = 0; j < arms; j++) {
    const s = j % 2 ? 1 : -1,
      y = h - 0.09 + 0.18 * Math.floor(j / 2);
    lines.push(
      `bar arm${j} .055 from ${s * x * 0.7},${y},${z} to ${s * x * 1.6},${y + 0.19},${z + 0.33} < ${end(1)} hinge x -70..70`,
      `bar hand${j} .045 from arm${j}.end to ${s * x * 1.4},${y + 0.09},${z + 0.61} < arm${j} hinge z -90..90`,
    );
  }
  if (append)
    lines.push(`bar tail .06 from 0,${h},${-z} to 0,${h + 0.17},${-z - 0.56} < ${end(-1)} hinge y -60..60`);
  const feet = [];
  for (let i = 0; i < legs; i++) {
    const s = i % 2 ? 1 : -1,
      count = i % 2 ? Math.floor(legs / 2) : Math.ceil(legs / 2);
    const p = z * (0.88 - (1.76 * Math.floor(i / 2)) / (count - 1));
    const angle = (2 * Math.PI * (i + 0.5)) / legs,
      dx = radial ? Math.sin(angle) : s,
      // cos(pi/2) is numerically nonzero. Rig coordinates use decimal notation.
      dz = radial && Math.abs(Math.cos(angle)) > 1e-12 ? Math.cos(angle) : 0;
    const a = radial ? [dx * z, h, dz * z] : [s * x, h, p + (group === 2 || mixed ? rand(-0.14, 0.14) : 0)];
    const length = h * (group === 3 || mixed ? rand(0.39, 1.15) : rand(0.59, 0.87));
    const reverse = group === 5 || (mixed && i % 2 === 0);
    const b = [
      a[0] + dx * length * (reverse ? 0.96 : 0.5),
      h * (reverse ? rand(0.48, 0.72) : rand(1.09, 1.29)),
      a[2] + dz * length * 0.5 + rand(-0.05, 0.05),
    ];
    const c = [a[0] + dx * length, 0.06, a[2] + dz * length + rand(-0.08, 0.08)];
    const parent = segmented && Math.abs(a[2]) > z / 3 ? end(a[2]) : 'trunk';
    const axis = radial && Math.abs(dz) > Math.abs(dx) ? 'x' : 'z';
    lines.push(
      `part hip${i} ball .05 < ${parent} at ${a} hinge y -85..85`,
      `bar upper${i} .05 from ${a} to ${b} < hip${i} hinge ${axis} -115..115`,
    );
    let from = b,
      link = 'upper' + i;
    if (group === 4 || (mixed && i % 3 === 0)) {
      const joint = [(b[0] + c[0]) / 2 + 0.1 * h * dx, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2 + 0.08 * h];
      lines.push(`bar mid${i} .04 from ${b} to ${joint} < ${link} hinge x -75..75`);
      from = joint;
      link = 'mid' + i;
    }
    lines.push(
      `bar lower${i} .04 from ${from} to ${c} < ${link} hinge ${axis} -120..120`,
      `part foot${i} ball .06 < lower${i} at ${c}`,
    );
    feet.push('foot' + i);
  }
  lines.push(
    'clip Walk ' + rand(1.2, 2.1) + ' loop',
    'march trunk ' + feet.join(' ') + ' adaptive 1 stride ' + rand(0.18, 0.44) + ' dynamic 1 continuous 1',
  );
  return { id, family, legs, arms, src: lines.join('\n') + '\n' };
}
