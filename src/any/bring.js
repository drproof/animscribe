// Der Körper geht mit, wenn eine Hand oder ein Maul nicht bis ans Ziel reicht: Er beugt sich, geht in die Knie und rückt heran,
// so wenig wie nötig. Die Füße bleiben stehen, der Schwerpunkt bleibt über ihnen, der Bauch über dem Boden.
//
// Der Rumpf ist ein starrer Körper, an dem die Ketten ziehen. Jede Bedingung schiebt und dreht ihn ein Stück, reihum, bis alle stimmen
import {
  D,
  QI,
  add,
  clamp,
  cross,
  dot,
  len,
  mul,
  norm,
  qaxis,
  qmul,
  qnorm,
  qrot,
  slerp,
  sub,
} from '../math.js';

// wants: { from, goal, long } · feet: { hip, goal, most, least } · hull: Punkte des Rumpfs · room: So weit darf der Schwerpunkt wandern.
// Beugt sich auch der Rücken, liegt ein Punkt hinter mehreren Gelenken: Er ist dann eine Liste der Stücke bis zu ihm, und `part` sagt,
// welchen Teil der Drehung jedes Stück mitmacht
export function bring(o, wants, feet, hull, { floor, room, size, part = [1], most = 72 }) {
  let t = [0, 0, 0],
    q = QI,
    heavy = 1;
  let Q = part.map(() => QI);
  const turned = next => {
      q = next;
      Q = part.map(f => (f === 1 ? q : slerp(QI, q, f)));
    },
    at = L => L.reduce((a, r, k) => add(a, qrot(Q[k], r)), add(o, t)),
    // Der Hebel, an dem ein Zug den Rumpf dreht
    lever = L => L.reduce((a, r, k) => add(a, mul(qrot(Q[k], r), part[k])), [0, 0, 0]),
    plain = L => L.reduce(add, o),
    points = hull.map(plain),
    mid = mul(
      points.reduce((a, p) => add(a, p), [0, 0, 0]),
      1 / hull.length,
    ),
    // Wie schwer er sich dreht: nach seiner Ausdehnung
    inertia = Math.max(1e-6, points.reduce((a, p) => a + len(sub(p, mid)) ** 2, 0) / hull.length),
    push = (r, n, far) => {
      const k = cross(lever(r), n),
        stiff = heavy * inertia,
        l = far / (1 + dot(k, k) / stiff);
      t = add(t, mul(n, l));
      const a = (len(k) * l) / stiff;
      if (a > 1e-9) turned(qnorm(qmul(qaxis(norm(k), a / D), q)));
    },
    toward = (r, goal, least, far) => {
      const d = sub(goal, at(r)),
        l = len(d);
      if (l < 1e-9) return 0;
      if (l > far) push(r, mul(d, 1 / l), l - far);
      else if (l < least) push(r, mul(d, -1 / l), least - l);
      return l - far;
    },
    low = points.map(p => Math.min(p[1], floor + 0.01 * size)),
    // Der Schwerpunkt: aus jedem Gelenkstück das Mittel
    weight = part.map((_, k) =>
      mul(
        hull.reduce((a, L) => add(a, L[k] ?? [0, 0, 0]), [0, 0, 0]),
        1 / hull.length,
      ),
    );
  // Aufrecht hilft es nicht, an der Schulter zu ziehen: Er neigt sich zuerst selbst zum Ziel hin, für die Hälfte der fehlenden Höhe
  const need = wants.reduce((a, w) => Math.max(a, plain(w.from)[1] - w.goal[1] - 0.9 * w.long), 0),
    high = Math.min(...wants.map(w => lever(w.from)).map(r => r[1] - 0.6 * Math.hypot(r[0], r[2])));
  if (need > 0 && high > 0.05 * size) {
    const way = wants.reduce((a, w) => add(a, sub(w.goal, mid)), [0, 0, 0]),
      flat = Math.hypot(way[0], way[2]) > 1e-3 ? norm([way[0], 0, way[2]]) : null;
    // Mehr in die Knie als in den Rücken
    heavy = 30;
    if (flat)
      turned(qaxis(norm(cross([0, 1, 0], flat)), Math.acos(1 - clamp((0.3 * need) / high, 0, 0.5)) / D));
  }
  for (let round = 0; round < 60; round++) {
    if (round < 50) for (const w of wants) toward(w.from, w.goal, 0, w.long);
    // Der Schwerpunkt bleibt, wo ihn die Füße tragen
    const c = sub(at(weight), mid),
      off = Math.hypot(c[0], c[2]);
    if (off > room) t = sub(t, mul([c[0], 0, c[2]], (off - room) / off));
    for (const x of feet) toward(x.hip, x.goal, x.least, x.most);
    const under = hull.map((r, k) => low[k] - at(r)[1]),
      k = under.indexOf(Math.max(...under));
    if (under[k] > 0) push(hull[k], [0, 1, 0], under[k]);
    const a = (2 * Math.acos(clamp(Math.abs(q[3]), 0, 1))) / D;
    if (a > most) turned(slerp(QI, q, most / a));
  }
  return {
    t,
    q,
    // Was jeder Kette noch fehlt
    left: wants.map(w => Math.max(0, len(sub(w.goal, at(w.from))) - w.long)),
  };
}
