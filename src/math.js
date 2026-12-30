// Vektoren [x,y,z], Quaternionen [x,y,z,w]
export const D = Math.PI / 180;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = a => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const norm = a => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const dist = (a, b) => len(sub(a, b));
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const QI = [0, 0, 0, 1];
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = q => {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
  return q.map(v => v / l);
};
export const qaxis = (axis, deg) => {
  const h = (deg * D) / 2,
    s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
};
export const qrot = (q, v) => {
  const [x, y, z, w] = q,
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
export const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const qang = (a, b) => (2 * Math.acos(clamp(Math.abs(qdot(a, b)), 0, 1))) / D;
export const slerp = (a, b, t) => {
  let d = qdot(a, b);
  if (d < 0) {
    b = b.map(v => -v);
    d = -d;
  }
  if (d > 0.9995) return qnorm(a.map((v, i) => lerp(v, b[i], t)));
  const th = Math.acos(d),
    s = Math.sin(th),
    p = Math.sin((1 - t) * th) / s,
    r = Math.sin(t * th) / s;
  return a.map((v, i) => v * p + b[i] * r);
};
// Euler in Grad: erst z, dann y, dann x (R = Rx*Ry*Rz)
export const qeuler = ([x, y, z]) =>
  qmul(qmul(qaxis([1, 0, 0], x), qaxis([0, 1, 0], y)), qaxis([0, 0, 1], z));
// kuerzeste Drehung von Richtung a nach b
export const qfromto = (a, b) => {
  a = norm(a);
  b = norm(b);
  const d = dot(a, b);
  if (d < -0.99999) {
    const o = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const c = norm(cross(a, o));
    return [...c, 0];
  }
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
};
export const qbasis = (X, Y, Z) => {
  // Spalten X,Y,Z orthonormal
  const m00 = X[0],
    m10 = X[1],
    m20 = X[2],
    m01 = Y[0],
    m11 = Y[1],
    m21 = Y[2],
    m02 = Z[0],
    m12 = Z[1],
    m22 = Z[2],
    tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  return qnorm(q);
};
// Drehung, die das Paar (d,h) auf (d2,h2) abbildet
export const qframe = (d, h, d2, h2) => {
  const f = (d, h) => {
    d = norm(d);
    h = norm(sub(h, mul(d, dot(h, d))));
    return qbasis(d, h, cross(d, h));
  };
  return qmul(f(d2, h2), qinv(f(d, h)));
};
// Lineares Gleichungssystem A x = b (klein, dicht)
export function solveLin(A, b) {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i] || 1e-12;
    for (let r = i + 1; r < n; r++) {
      const f = M[r][i] / d;
      if (f) for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c];
    x[i] = s / (M[i][i] || 1e-12);
  }
  return x;
}
