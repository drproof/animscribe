import { load, solveAll, check } from '../src/index.js';

export function generate(id) {
  let state = 12345 + id * 7919;
  const rand = (a, b) =>
    +(a + (b - a) * ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296)).toFixed(3);
  const pairs = 2 + (id % 4),
    h = rand(0.65, 1.35),
    x = rand(0.18, 0.4),
    z = rand(0.48, 1.1),
    feet = [];
  const lines = [`part trunk box ${2 * x},.24,${2 * z} at 0,${h},0 free`];
  const bias = id < 25 ? 0 : rand(0.15, 0.43) * (id % 3 === 0 ? -1 : 1);
  for (let j = 0; j < pairs; j++) {
    const p = +(z * (bias + (1 - Math.abs(bias)) * (1 - (2 * j) / (pairs - 1)))).toFixed(4),
      w = x + rand(0.55, 0.95) * h;
    const a = [x, h, p],
      b = [(x + w) / 2, h * rand(1.09, 1.3), p + rand(-0.08, 0.08)],
      c = [w, 0.06, p + rand(-0.11, 0.11)];
    lines.push(
      `part hip${j}.l ball .05 < trunk at ${a} hinge y -85..85`,
      `bar upper${j}.l .05 from ${a} to ${b} < hip${j}.l hinge z -100..100`,
      `bar lower${j}.l .04 from ${b} to ${c} < upper${j}.l hinge z -120..120`,
      `part foot${j}.l ball .06 < lower${j}.l at ${c}`,
    );
    feet.push('foot' + j + '.lr');
  }
  lines.push(
    'mirror',
    'clip Walk ' + rand(1.1, 2.1) + ' loop',
    'march trunk ' + feet.join(' ') + ' adaptive 1 stride ' + rand(0.18, 0.46) + ' dynamic ',
  );
  return lines.join('\n');
}

// Largest violation of an inward support half-plane. Null means no polygon.
function excess(points, p) {
  let worst = -Infinity;
  for (const a of points)
    for (const b of points) {
      const x = b[0] - a[0],
        z = b[2] - a[2],
        length = Math.hypot(x, z);
      if (length < 1e-8) continue;
      const side = q => (x * (q[2] - a[2]) - z * (q[0] - a[0])) / length;
      if (points.every(q => side(q) >= -1e-7) && points.some(q => side(q) > 1e-7))
        worst = Math.max(worst, -side(p));
    }
  return worst === -Infinity ? null : Math.max(0, worst);
}
export function measure(src) {
  const M = load(src + '\n'),
    S = solveAll(M)[0];
  return measureSolved(S, check(M, S));
}
export function measureSolved(S, report) {
  const { frames, march } = S,
    n = frames.length - 1,
    dt = S.dur / n;
  const centre = i => frames[(i + n) % n].p[march.b.i];
  let accel = 0,
    outside = 0,
    missing = 0,
    slip = 0;
  for (let i = 0; i < n; i++) {
    const c = centre(i),
      a = c.map((v, j) => (centre(i + 1)[j] + centre(i - 1)[j] - 2 * v) / (dt * dt));
    accel += a[0] ** 2 + a[2] ** 2;
    const points = [];
    for (const { f } of march.feet) {
      const p = frames[i].p[f.i],
        q = frames[i + 1].p[f.i];
      if (p[1] > 0.07) continue;
      points.push(p);
      if (q[1] <= 0.07) slip = Math.max(slip, Math.hypot(q[0] - p[0], q[2] - p[2] + dt * march.speed));
    }
    const e = excess(
      points,
      c.map((v, j) => v - (c[1] * a[j]) / 9.81),
    );
    if (e === null) missing++;
    else if (e > 0.01) outside++;
  }
  return { frames: n, missing, outside, accel: Math.sqrt(accel / n), slip, issues: report.problems };
}
export function compare(id, continuous = false) {
  const src = generate(id);
  try {
    const before = measure(src + (continuous ? 1 : 0)),
      after = measure(src + (continuous ? '1 continuous 1' : '1'));
    return { id, legs: 4 + 2 * (id % 4), before, after };
  } catch (e) {
    return { id, error: e.message };
  }
}
