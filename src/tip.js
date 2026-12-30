// Die Spitze einer Waffe an einen Punkt führen: Arm, Handgelenk, Schulterblatt und Rumpf teilen sich den Weg.
// Gesucht ist die Haltung, die Punkt und Richtung trifft, in den Gelenkgrenzen bleibt und sich am wenigsten von der bisherigen entfernt.
import { D, sub, add, mul, dot, len, norm, qmul, qinv, qrot, qaxis, solveLin } from './math.js';
import { figAngles, figE, nearLimits } from './joints.js';

const turnBy = v => {
  const a = len(v);
  return a < 1e-9 ? [0, 0, 0, 1] : qaxis(mul(v, 1 / a), a);
};

// links: Kette vom ersten Wirbel bis zur Hand, je { n, q, role }. X0, p0: Lage des Knochens davor.
// off: Abstand zum vorigen Gelenk in dessen Achsen. tip und axis in den Achsen der Hand.
// loose: nur der Punkt ist verlangt, keine Richtung. Dann führen Schulter, Ellbogen und Rumpf, das Handgelenk bleibt fast, wie es war
// firm: das Handgelenk ist schon in Stellung
export function reachTip({
  links,
  W0,
  X0,
  p0,
  tip,
  axis,
  target,
  way,
  share = 1,
  scale = 1,
  last,
  loose,
  firm,
}) {
  const spine = links.filter(l => l.role === 'spine').length,
    vars = [],
    // Wie weit ein Gelenk gern mitgeht, in Grad: der Arm am meisten, das Handgelenk und der Rumpf weniger
    want = (link, k, soft) => vars.push({ link, k, soft });
  if (spine && share > 0) [18, 24, 9].forEach((v, k) => want('spine', k, v * share));
  for (const l of links) {
    if (l.role) l.a0 = nearLimits(l.n, figAngles(l.n, l.q));
    if (l.role === 'clav' && share > 0) [1, 2].forEach(k => want(l, k, 10 * share));
    if (l.role === 'upper') [0, 1, 2].forEach(k => want(l, k, 60));
    if (l.role === 'fore' || l.role === 'hand') {
      l.a = l.a0;
      const wrist = firm ? 1 : loose ? 5 : 25;
      want(l, 0, l.role === 'fore' ? 60 : wrist);
      want(l, l.role === 'fore' ? 2 : 1, l.role === 'fore' ? (loose ? 30 : 50) : wrist);
    }
  }
  const at = x => {
    const part = (l, k) => {
      const i = vars.findIndex(v => v.link === l && v.k === k);
      return i < 0 ? 0 : x[i];
    };
    let W = W0,
      X = X0,
      p = p0;
    const Q = links.map(l => {
      let q = l.q;
      if (l.role === 'spine') q = qmul(turnBy([0, 1, 2].map(k => part('spine', k) / spine)), q);
      else if (l.role === 'clav' || l.role === 'upper') q = qmul(turnBy([0, 1, 2].map(k => part(l, k))), q);
      else if (l.a)
        q = figE(
          l.n,
          l.a.map((v, k) => v + part(l, k)),
        );
      p = add(p, qrot(W, l.off));
      X = qmul(X, q);
      W = qmul(X, l.n.M);
      return q;
    });
    return { Q, p: add(p, qrot(W, tip)), dir: qrot(W, axis) };
  };
  const cost = (x, goal, dir) => {
    const s = at(x),
      r = [
        ...mul(sub(s.p, goal), 1500 / scale),
        ...mul(sub(s.dir, dir), loose ? 1 : 12),
        // Nach hinten biegt sich der Rumpf ungern
        ...vars.map(
          (v, i) => (x[i] - like[i]) / (v.link === 'spine' && !v.k && x[i] < 0 ? v.soft / 3 : v.soft),
        ),
      ];
    links.forEach((l, i) => {
      if (!l.role) return;
      const a = nearLimits(l.n, figAngles(l.n, s.Q[i]));
      l.n.lim?.forEach(([lo, hi], k) =>
        r.push(Math.max(0, Math.min(lo + 3, l.a0[k]) - a[k], a[k] - Math.max(hi - 3, l.a0[k])) / 1.5),
      );
    });
    return r;
  };
  const sum = r => r.reduce((a, v) => a + v * v, 0),
    start = at(vars.map(() => 0)),
    aim = loose ? start.dir : way,
    // Beim Ausgreifen bleibt der Ellbogen lieber etwas gebeugt, statt den Arm durchzustrecken
    reach = Math.min(1, len(sub(target, start.p)) / (0.3 * scale)),
    like = vars.map(v => (v.link.role === 'fore' && v.k === 0 ? reach * Math.max(0, 35 - v.link.a[0]) : 0)),
    // Im nächsten Bild geht es von der letzten Lösung weiter, sonst springt der Arm zwischen zwei gleich guten Haltungen
    steps = last ? 1 : 4;
  let x = last ?? [...like];
  // In vier Etappen zum Ziel, damit der Arm den kurzen Weg nimmt und nicht umklappt
  for (let e = 1; e <= steps; e++) {
    const u = e / steps,
      goal = add(mul(start.p, 1 - u), mul(target, u)),
      dir = norm(add(mul(start.dir, 1 - u), mul(aim, u)));
    let r = cost(x, goal, dir),
      now = sum(r),
      damp = 0.05;
    for (let it = 0; it < (e < steps ? 5 : 30); it++) {
      const J = vars.map((_, i) => {
          const y = [...x];
          y[i] += 0.05;
          return cost(y, goal, dir).map((v, k) => (v - r[k]) / 0.05);
        }),
        A = J.map(a => J.map(b => a.reduce((s, v, k) => s + v * b[k], 0))),
        g = J.map(a => -a.reduce((s, v, k) => s + v * r[k], 0));
      let better = false;
      for (let k = 0; k < 6; k++) {
        const step = solveLin(
            A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-9 : v))),
            [...g],
          ),
          big = Math.max(...step.map(Math.abs)),
          y = x.map((v, i) => v + step[i] * Math.min(1, 25 / big)),
          r2 = cost(y, goal, dir),
          s2 = sum(r2);
        if (s2 < now) {
          better = now - s2 > 1e-7 * now;
          [x, r, now] = [y, r2, s2];
          damp = Math.max(1e-6, damp / 5);
          break;
        }
        damp *= 6;
      }
      if (!better) break;
    }
  }
  const end = at(x);
  return {
    x,
    Q: end.Q,
    miss: len(sub(end.p, target)),
    off: Math.acos(Math.max(-1, Math.min(1, dot(end.dir, way)))) / D,
  };
}
