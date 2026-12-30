// Fertige Bewegung von einem Skelett auf ein anderes übertragen.
// Rumpf, Hals und Kopf übernehmen die Drehung gegenüber ihrer Ruhepose, Arme, Beine und Finger die Richtung im Raum.
// Dadurch ist es gleich, ob die Figuren in T- oder A-Pose modelliert sind. Die Füße werden danach auf den Boden der neuen Figur gesetzt.
import {
  add,
  sub,
  mul,
  dot,
  cross,
  norm,
  mix,
  clamp,
  dist,
  len,
  qmul,
  qinv,
  qrot,
  qnorm,
  qaxis,
  qfromto,
} from './math.js';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'],
  D = Math.PI / 180,
  // Drehung, die das Achsenpaar (Richtung, Seite) a auf b legt
  align = ([da, sa], [db, sb]) => {
    const q = qfromto(da, db),
      flat = v => sub(v, mul(db, dot(v, db))),
      u = flat(qrot(q, sa)),
      v = flat(sb);
    if (len(u) < 1e-3 || len(v) < 1e-3) return q;
    const a = Math.atan2(dot(cross(norm(u), norm(v)), db), dot(norm(u), norm(v)));
    return qnorm(qmul(qaxis(db, a / D), q));
  };

// Tiefster Punkt der Sohle unter dem Knöchel. Ohne Netz zählen Ferse, Ballen und eine geschätzte Fußspitze.
function under(points, J, W, c) {
  const [knee, foot, toe] = ['knee.', 'foot.', 'toe.'].map(n => n + c),
    o = J[toe] ? sub(J[toe], J[foot]) : [0, 0, 0],
    ball = qrot(W[foot], o)[1],
    flat = f => [J[foot][0] + f * o[0], 0, J[foot][2] + f * o[2]],
    guess = [
      { p: flat(-0.3), toe: 0, shin: 0 },
      { p: flat(1), toe: 0, shin: 0 },
      { p: flat(1.6), toe: J[toe] ? 1 : 0, shin: 0 },
    ];
  return Math.min(
    ...(points ?? guess).map(
      s =>
        (1 - s.toe - s.shin) * qrot(W[foot], sub(s.p, J[foot]))[1] +
        (s.shin && s.shin * qrot(W[knee], sub(s.p, J[foot]))[1]) +
        (s.toe && s.toe * (ball + qrot(W[toe] ?? W[foot], sub(s.p, J[toe]))[1])),
    ),
  );
}

// source, target: { joints: Ruhelage der Gelenke { name: [x, y, z] }, soles: { l: [{ p, toe, shin }], r } }. at(t) -> { W, p } der Quelle, siehe readMotion.
// Ergebnis: at(t) -> { W, p } für die Zielfigur, p nur für das Becken
export function retarget(source, target, at) {
  const S = source.joints,
    T = target.joints,
    has = n => S[n] && T[n],
    dir = (J, a, b) => norm(sub(J[b], J[a])),
    A = {},
    legs = J => dist(J['leg.l'], J['knee.l']) + dist(J['knee.l'], J['foot.l']),
    size = legs(T) / legs(S);
  for (const c of 'lr') {
    const k = n => n + '.' + c,
      palm = J => {
        const a = J[k('index1')],
          b = J[k('pinky1')] ?? J[k('ring1')];
        return a && b ? norm(sub(b, a)) : null;
      },
      side = [palm(S), palm(T)],
      out = J => J[k('middle1')] ?? J[k('index1')],
      pair = (a, b) => (side[0] && side[1] ? align([a, side[1]], [b, side[0]]) : qfromto(a, b));
    A[k('arm')] = qfromto(dir(T, k('arm'), k('elbow')), dir(S, k('arm'), k('elbow')));
    A[k('elbow')] = pair(dir(T, k('elbow'), k('hand')), dir(S, k('elbow'), k('hand')));
    A[k('hand')] =
      out(S) && out(T)
        ? pair(norm(sub(out(T), T[k('hand')])), norm(sub(out(S), S[k('hand')])))
        : A[k('elbow')];
    for (const f of FINGERS) {
      let last = A[k('hand')];
      for (const i of [1, 2, 3]) {
        const n = k(f + i),
          next = k(f + (i + 1));
        if (!has(n)) continue;
        if (has(next)) last = qmul(qfromto(qrot(last, dir(T, n, next)), dir(S, n, next)), last);
        A[n] = last;
      }
    }
    A[k('leg')] = qfromto(dir(T, k('leg'), k('knee')), dir(S, k('leg'), k('knee')));
    A[k('knee')] = qfromto(dir(T, k('knee'), k('foot')), dir(S, k('knee'), k('foot')));
    // Die Sohle liegt in beiden Ruheposen flach, nur die Richtung der Fußspitze wird angeglichen
    const toe = J => sub(J[k('toe')], J[k('foot')]),
      turn = ([x, , z]) => Math.atan2(x, z) / D;
    A[k('foot')] = A[k('toe')] =
      S[k('toe')] && T[k('toe')] ? qaxis([0, 1, 0], turn(toe(S)) - turn(toe(T))) : [0, 0, 0, 1];
  }
  const between = c => {
      // breitere Hüfte und ausgestellte Beine der neuen Figur stehen auch in der Bewegung etwas breiter
      const h = T['leg.' + c][0] - size * S['leg.' + c][0],
        f = T['foot.' + c][0] - size * S['foot.' + c][0];
      return h + 0.35 * (f - h);
    },
    apart = { l: between('l'), r: between('r') },
    splay = Object.fromEntries(
      Object.entries(apart).map(([c, v]) => [c, v - (T['leg.' + c][0] - size * S['leg.' + c][0])]),
    );
  // lift: um so viel muss das Becken höher, damit ein liegender oder kniender Körper nicht im Boden steckt
  return (t, lift = 0) => {
    const { W: V, p: q } = at(t),
      W = {},
      moved = n => sub(q[n], S[n]);
    // Ein Gelenk ohne eigenen Knochen dreht sich nicht mit. Sonst müsste sich der nächste Knochen verschieben statt drehen.
    for (const n in V) if (T[n] && !target.virt?.includes(n)) W[n] = A[n] ? qnorm(qmul(V[n], A[n])) : V[n];
    const hips = add(add(T.hips, mul(moved('hips'), size)), [0, lift, 0]),
      right = norm([qrot(V.hips, [1, 0, 0])[0], 0, qrot(V.hips, [1, 0, 0])[2]]);
    for (const c of 'lr') {
      const [leg, knee, foot] = ['leg.', 'knee.', 'foot.'].map(n => n + c),
        // Achse des Kniegelenks in der Quelle, auch bei gestrecktem oder ganz gebeugtem Bein eindeutig
        axis = norm(add(qrot(V[leg], [1, 0, 0]), qrot(V[knee], [1, 0, 0]))),
        a = add(hips, qrot(W.hips, sub(T[leg], T.hips))),
        low = q[foot][1] + under(source.soles?.[c], S, V, c),
        // Nur wer auftritt, wird genau gesetzt. In der Luft genügt die Richtung der Knochen.
        u = clamp((low / legs(S) - 0.03) / 0.3, 0, 1),
        // Liegt oder schwimmt die Figur, zeigt die Sohle zur Seite oder nach oben und trägt nichts
        flat = clamp((qrot(V[foot], [0, 1, 0])[1] - 0.15) / 0.35, 0, 1),
        on = (1 - u * u * (3 - 2 * u)) * flat,
        ankle = add(add(a, qrot(W[leg], sub(T[knee], T[leg]))), qrot(W[knee], sub(T[foot], T[knee])));
      // Die Ferse hängt oft auch am Unterschenkel, deshalb nach dem Beugen einmal nachmessen
      for (let k = 0; k < 2; k++) {
        const down = under(target.soles?.[c], T, W, c),
          // Geringes Einsinken der Quelle zählt als Auftreten
          y = size * (low < 0 ? Math.min(0, low + 0.04 * legs(S)) : low) - down,
          goal = add(
            [size * q[foot][0], y, T.hips[2] + size * (q[foot][2] - S.hips[2])],
            mul(right, apart[c]),
          ),
          free = add([ankle[0], Math.max(ankle[1], Math.min(y, -down)), ankle[2]], mul(right, splay[c]));
        reach(W, a, sub(T[knee], T[leg]), sub(T[foot], T[knee]), mix(free, goal, on), leg, knee, axis);
      }
    }
    return { W, p: { hips } };
  };
}

// Bein so beugen, dass der Knöchel am Ziel ist. Das Knie bleibt in seiner Ebene.
function reach(W, a, thigh, shin, goal, leg, knee, axis) {
  const k0 = qrot(W[leg], thigh),
    s0 = qrot(W[knee], shin),
    L1 = len(thigh),
    L2 = len(shin),
    to = sub(goal, a),
    dir = norm(to),
    far = clamp(len(to), Math.abs(L1 - L2) * 1.02, (L1 + L2) * 0.9995),
    front = cross(dir, axis),
    side = norm(sub(front, mul(dir, dot(front, dir)))),
    c = clamp((L1 * L1 + far * far - L2 * L2) / (2 * L1 * far), -1, 1),
    k1 = add(mul(dir, L1 * c), mul(side, L1 * Math.sqrt(1 - c * c)));
  W[leg] = qnorm(qmul(qfromto(norm(k0), norm(k1)), W[leg]));
  W[knee] = qnorm(qmul(qfromto(norm(s0), norm(sub(mul(dir, far), k1))), W[knee]));
}

export const jointsOf = nodes => Object.fromEntries(nodes.filter(n => n.fig).map(n => [n.name, n.rest]));

// Punkte der Fußsohlen aus dem Netz: [Punkt, Anteil der Zehen]
export function solesOf(meshes, joints) {
  const r = {};
  for (const c of 'lr') {
    const all = [];
    for (const { pos, J, W } of meshes)
      pos.forEach((p, i) => {
        const w = n => J[i].reduce((s, j, k) => s + (j === n ? W[i][k] : 0), 0),
          [shin, foot, toe] = [w('knee.' + c), w('foot.' + c), joints['toe.' + c] ? w('toe.' + c) : 0],
          sum = shin + foot + toe;
        if (sum > 0.9 && foot + toe > 0.3 && p[1] < joints['foot.' + c][1])
          all.push({ p, toe: toe / sum, shin: shin / sum });
      });
    // Es genügen die Punkte, die bei irgendeiner Neigung des Fußes zuunterst liegen können
    const low = new Set();
    for (const ball of [false, true]) {
      const own = all.filter(s => s.toe > 0.5 === ball);
      for (let pitch = -90; own.length && pitch <= 90; pitch += 10)
        for (const roll of [-40, -20, 0, 20, 40]) {
          const d = qrot(qmul(qaxis([0, 0, 1], roll), qaxis([1, 0, 0], pitch)), [0, -1, 0]);
          low.add(own.reduce((a, b) => (dot(b.p, d) > dot(a.p, d) ? b : a)));
        }
    }
    if (low.size) r[c] = [...low];
  }
  return r;
}
