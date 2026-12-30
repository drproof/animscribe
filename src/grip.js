// Trägt der Greifer wirklich? `hold` lässt ein Teil auch dann mitfahren, wenn die Backen offen sind. Hier wird nur an den Formen gemessen, ohne Kräfte
import { add, sub, mul, dot, len, qmul, qrot, qinv } from './math.js';
import { roundCone } from './shapes.js';

const r2 = v => String(+v.toFixed(2)),
  cm = v => +(v * 100).toFixed(1) + 'cm';
const field = n => n.sdf ?? (p => Math.min(...n.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb))));
const solid = n => !n.fig && n.samples?.length && (n.sdf || n.segs?.length);

// 26 Richtungen im Raum
const WAYS = [];
for (const x of [-1, 0, 1])
  for (const y of [-1, 0, 1])
    for (const z of [-1, 0, 1]) if (x || y || z) WAYS.push(mul([x, y, z], 1 / Math.hypot(x, y, z)));

// Kleinster Abstand zweier Teile, das Teil n um go verschoben
function apart(n, k, f, go = [0, 0, 0]) {
  const Qn = qmul(f.W[n.i], n.R),
    Qk = qmul(f.W[k.i], k.R),
    pn = add(f.p[n.i], go),
    pk = f.p[k.i];
  let d = Infinity;
  for (const [a, Qa, pa, b, Qb, pb] of [
    [k, Qk, pk, n, Qn, pn],
    [n, Qn, pn, k, Qk, pk],
  ]) {
    const s = field(b),
      q = qinv(Qb);
    for (const x of a.samples) d = Math.min(d, s(qrot(q, sub(add(pa, qrot(Qa, x.p)), pb))) - x.r);
  }
  return d;
}

export function gripLines(M, S) {
  const out = [],
    { nodes } = M,
    T = S.times,
    F = S.frames,
    up = n => (n.parent >= 0 ? nodes[n.parent] : null),
    under = (n, a) => {
      for (let k = n; k; k = up(k)) if (k === a) return true;
      return false;
    };
  for (const h of S.clip.holds) {
    // Hände, Fangarme und alles an einer Figur prüfen GRIP und REACH
    if (h.fingers || h.reach || h.both || h.h.fig || h.h.soft) continue;
    let top = h.h;
    while (up(top) && !up(top).fig) top = up(top);
    const load = nodes.filter(n => solid(n) && under(n, h.n)),
      machine = nodes.filter(n => solid(n) && under(n, top) && !under(n, h.n)),
      moves = n => {
        for (let k = n; k && k !== h.h; k = up(k)) if (k.joint && k.joint !== 'fixed') return true;
        return false;
      },
      jaws = machine.filter(n => n !== h.h && under(n, h.h) && moves(n));
    if (!load.length || !machine.length) continue;
    const size = Math.min(...load.map(n => 2 * Math.max(...n.samples.map(s => len(s.p) + s.r)))),
      tol = Math.min(0.01, Math.max(0.003, 0.03 * size)),
      bad = [],
      // Bei langem Tragen reicht jedes zweite oder dritte Bild
      step = Math.max(1, Math.round((h.t1 - h.t0) / (T[1] - T[0]) / 30));
    F.forEach((f, i) => {
      if (i % step) return;
      if (T[i] < h.t0 - 1e-6 || T[i] > h.t1 + 1e-6) return;
      // Nur solange es getragen wird. Vor dem Anheben und nach dem Absetzen darf die Backe offen sein
      const a = F[Math.max(0, i - 1)],
        b = F[Math.min(F.length - 1, i + 1)],
        inside = T[Math.max(0, i - 1)] >= h.t0 - 1e-6 && T[Math.min(F.length - 1, i + 1)] <= h.t1 + 1e-6;
      if (!inside || len(sub(b.p[h.n.i], a.p[h.n.i])) < 0.02 * (T[i + 1] - T[i - 1])) return;
      const far = new Map(),
        on = [];
      for (const k of machine)
        for (const n of load) {
          const d = apart(n, k, f);
          far.set(k, Math.min(far.get(k) ?? Infinity, d));
          if (d < tol) on.push([n, k, d]);
        }
      // Ohne bewegliche Backen hält ein Magnet oder Sauger mit einer Berührung
      if (on.length && !jaws.length) return;
      // Ein Teil sperrt die Richtung, in der die Last beim Schieben am stärksten in das Teil hineinliefe.
      // Gehalten ist sie, wenn etwas unter ihr liegt oder zwei Seiten gegeneinander sperren
      const way = 2 * tol,
        shut = on.flatMap(([n, k, d]) => {
          const L = WAYS.map(v => d - apart(n, k, f, mul(v, way))),
            most = Math.max(...L);
          return most < 0.6 * way ? [] : WAYS.filter((_, j) => L[j] > most - 0.02 * way);
        });
      if (shut.some(v => v[1] < -0.5) || shut.some(v => shut.some(w => dot(v, w) < -0.3))) return;
      bad.push({ i, far });
    });
    // Ein einzelnes Bild am Rand zählt nicht
    if (bad.length * step < 3) continue;
    const near = [...bad[0].far].filter(([k]) => (jaws.length ? jaws.includes(k) : true)).sort((x, y) => x[1] - y[1]),
      open = near.filter(([, d]) => d >= tol).slice(0, 3),
      span = `${r2(T[bad[0].i])}-${r2(T[bad.at(-1).i])}`;
    out.push(
      `HOLD ${h.part} rides along with ${h.by} at ${span}, but ${jaws.length ? 'nothing clamps it or carries it from below' : 'nothing touches it'}: ${open.map(([k, d]) => `${k.name} is ${cm(d)} away`).join(', ')} at ${r2(T[bad[0].i])}; ${jaws.length ? 'close them on two opposite sides before' : `bring ${h.by} to it before`} ${r2(h.t0)} and keep the contact until ${r2(h.t1)}`,
    );
  }
  return out;
}
