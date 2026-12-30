// Feine Unruhe aus einer übertragenen Bewegung nehmen: Drehungen und Becken über die Nachbarbilder mitteln,
// danach die Beine neu auf die Füße stellen. Ein stehender Fuß bleibt, wo er ist, denn seine Nachbarbilder liegen am selben Ort.
import {
  add,
  sub,
  mul,
  norm,
  clamp,
  dist,
  dot,
  cross,
  len,
  qmul,
  qinv,
  qrot,
  qnorm,
  qdot,
  qfromto,
} from './math.js';

// Gewichtetes Mittel um jedes Bild. In einer Schleife läuft es über das Ende hinaus weiter
function blur(V, w, loop) {
  const r = w.length >> 1,
    n = V.length,
    at = i => V[loop ? ((i % (n - 1)) + n - 1) % (n - 1) : clamp(i, 0, n - 1)];
  return V.map((v, i) => {
    const o = v.map(() => 0);
    for (let k = -r; k <= r; k++) {
      const u = at(i + k),
        s = v.length === 4 && qdot(u, v) < 0 ? -1 : 1;
      for (let c = 0; c < o.length; c++) o[c] += s * w[k + r] * u[c];
    }
    return v.length === 4 ? qnorm(o) : o;
  });
}

// Ein Bein rastet ein, wenn es ganz gestreckt wird. Kurz davor wird der Weg deshalb weich kürzer
function softReach(d, L) {
  const s = 0.012 * L,
    a = 0.9995 * L - s;
  return d <= a ? d : a + s * (1 - Math.exp(-(d - a) / s));
}

export function calmFrames(M, S, sigma = 0.02) {
  const { frames, times } = S,
    h = times[1] - times[0],
    r = Math.ceil((3 * sigma) / h);
  if (r < 1 || frames.length < 4) return S;
  const w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * (((i - r) * h) / sigma) ** 2)),
    sum = w.reduce((a, b) => a + b, 0),
    G = w.map(v => v / sum),
    fig = M.nodes.filter(n => n.fig),
    loop = S.loop || fig.every(n => dist(frames[0].p[n.i], frames.at(-1).p[n.i]) < 0.02 * M.scale),
    out = frames.map(f => ({ ...f, W: [...f.W], p: [...f.p] })),
    feet = {};
  // Im Gang auf der Stelle läuft der Fuß mit dem Boden mit. Dort bleibt er, wie er ist, sonst rutscht er beim Aufsetzen
  const feetToo = V => (S.belt ? V : blur(V, G, loop));
  for (const c of 'lr') feet[c] = feetToo(frames.map(f => f.p[M.by['foot.' + c].i]));
  for (const n of fig) {
    const V = frames.map(f => f.W[n.i]),
      W = /^(foot|toe)\./.test(n.name) ? feetToo(V) : blur(V, G, loop);
    out.forEach((f, i) => (f.W[n.i] = W[i]));
  }
  const hips = blur(
    frames.map(f => f.p[M.by.hips.i]),
    G,
    loop,
  );
  out.forEach((f, i) => {
    const old = frames[i],
      place = n => {
        if (n.parent < 0) return (f.p[n.i] = n.name === 'hips' ? hips[i] : old.p[n.i]);
        const own = qrot(qinv(old.W[n.parent]), sub(old.p[n.i], old.p[n.parent]));
        f.p[n.i] = add(f.p[n.parent], qrot(f.W[n.parent], own));
      };
    for (const n of fig) {
      place(n);
      const leg = /^foot\.([lr])$/.exec(n.name);
      if (!leg) continue;
      const [a, b] = ['leg.', 'knee.'].map(k => M.by[k + leg[1]]),
        A = f.p[a.i],
        B = f.p[b.i],
        C = f.p[n.i],
        L1 = dist(A, B),
        L2 = dist(B, C),
        to = sub(feet[leg[1]][i], A),
        dir = norm(to),
        far = Math.max(softReach(len(to), L1 + L2), Math.abs(L1 - L2) * 1.02),
        // Das Knie bleibt in der Ebene, die es vorher hatte, auch wenn das Bein gestreckt ist
        axis = norm(add(qrot(f.W[a.i], [1, 0, 0]), qrot(f.W[b.i], [1, 0, 0]))),
        front = cross(dir, axis),
        side = norm(sub(front, mul(dir, dot(front, dir)))),
        c = clamp((L1 * L1 + far * far - L2 * L2) / (2 * L1 * far), -1, 1),
        knee = add(mul(dir, L1 * c), mul(side, L1 * Math.sqrt(1 - c * c)));
      f.W[a.i] = qnorm(qmul(qfromto(norm(sub(B, A)), norm(knee)), f.W[a.i]));
      f.W[b.i] = qnorm(qmul(qfromto(norm(sub(C, B)), norm(sub(mul(dir, far), knee))), f.W[b.i]));
      place(b);
      place(n);
    }
  });
  return { ...S, frames: out };
}
