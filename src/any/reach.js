// Eine Kette greift nach einem Ort: Sie biegt sich gleichmäßig über alle Knochen, statt an einem Gelenk zu knicken.
import {
  add,
  sub,
  mul,
  dot,
  cross,
  len,
  norm,
  clamp,
  slerp,
  qmul,
  qinv,
  qrot,
  qaxis,
  qfromto,
} from '../math.js';

const Y = [0, 1, 0],
  QI = [0, 0, 0, 1],
  sum = (V, L) => V.reduce((a, v, k) => add(a, mul(v, L[k])), [0, 0, 0]);

// u von -1 (gerade) bis 1 (fast ein Kreis): so weit biegen, bis die Enden den Abstand want haben.
// snake: statt eines Bogens eine Schlangenlinie. Sie verlässt den Rumpf geradeaus und kommt geradeaus an, ein Bogen knickte am ersten Gelenk
// und drehte den Kopf zur Seite. Ab 2,4 im Bogenmaß träfen sich die Enden
// hook über 1: Die Biegung sitzt mehr am Ende, das letzte Glied kommt steiler an
function bow(D, L, n, want, all, snake = false, hook = 1) {
  const chord = norm(sum(D, L)),
    at = [];
  let run = 0;
  for (const l of L) {
    at.push(((run + l / 2) / all) ** hook - 0.5);
    run += l;
  }
  const turn = u =>
      D.map((d, k) =>
        u < 0
          ? slerp(QI, qfromto(d, chord), Math.min(1, -u))
          : qaxis(n, snake ? u * 137 * Math.sin(2 * Math.PI * (at[k] + 0.5)) : u * 330 * at[k]),
      ),
    size = u =>
      len(
        sum(
          turn(u).map((q, k) => qrot(q, D[k])),
          L,
        ),
      );
  let [lo, hi] = [-1, 1];
  for (let r = 0; r < 26; r++) {
    const m = (lo + hi) / 2;
    if (size(m) > want) lo = m;
    else hi = m;
  }
  return turn((lo + hi) / 2);
}

// f: ein Bild mit W, p. side: zu welcher Seite der Bogen geht, over: von oben her. w: 0 = bisherige Haltung, 1 = am Ort. Ergebnis: neue Drehungen
export function reachTo(
  B,
  c,
  f,
  goal,
  { side = 1, w = 1, low = -Infinity, over = false, top = false, hook = 1 } = {},
) {
  const { J } = B,
    js = c.joints,
    P = [...js.map(j => f.p[j]), add(f.p[js.at(-1)], qrot(f.W[js.at(-1)], sub(c.tip, J[js.at(-1)].rest)))],
    seg = P.slice(1).map((v, k) => sub(v, P[k])),
    L = seg.map(v => Math.max(1e-6, len(v))),
    dirs = seg.map((v, k) => mul(v, 1 / L[k])),
    all = L.reduce((a, b) => a + b, 0),
    o = P[0],
    to = sub(goal, o),
    now = len(sub(P.at(-1), o));
  let R;
  if (B.lies && c.kind === 'spine' && js.length > 4 && o[1] - B.floor < 0.12 * all) {
    // Eine Schlange bleibt hinten liegen und hebt nur so viel vom Vorderteil, wie die Höhe braucht
    const h = clamp(to[1], Math.min(0, low - o[1]), 0.5 * all),
      s0 = 1 - clamp((1.9 * Math.abs(h)) / all, 0.3, 1),
      up = s => {
        const x = clamp((s - s0) / (1 - s0), 0, 1);
        return h * x * x * (3 - 2 * x);
      };
    let run = 0;
    const dy = L.map(l => {
        const a = up(run / all);
        return up((run += l) / all) - a;
      }),
      H = L.map((l, k) => Math.sqrt(Math.max(1e-9, l * l - dy[k] ** 2))),
      flat = dirs.map(d => norm(Math.hypot(d[0], d[2]) > 1e-3 ? [d[0], 0, d[2]] : B.fwd)),
      long = H.reduce((a, b) => a + b, 0),
      // Mit wenigen Gliedern wäre die Schlangenlinie eine Zickzacklinie
      q = bow(flat, H, mul(Y, side), Math.min(Math.hypot(to[0], to[2]), 0.985 * long), long, js.length >= 8),
      end = sum(
        q.map((r, k) => qrot(r, flat[k])),
        H,
      ),
      aim = qfromto(end, [to[0], 0, to[2]]);
    R = q.map((r, k) => {
      const yaw = qmul(aim, r),
        d = add(mul(qrot(yaw, flat[k]), H[k] / L[k]), [0, dy[k] / L[k], 0]);
      return qmul(qfromto(qrot(yaw, dirs[k]), d), yaw);
    });
  } else if (top && js.length >= 3 && Math.hypot(to[0], to[2]) > 1e-6) {
    // Beim Griff von oben darf eine Gegenbewegung der Grundpose die
    // Biegeebene nicht umklappen. Den Bogen direkt in der Zielebene bauen.
    const axis = norm(to),
      normal = norm(cross(Y, axis)),
      rotations = bow(
        dirs.map(() => axis),
        L,
        normal,
        Math.min(len(to), all),
        all,
        false,
        hook,
      ),
      offsets = rotations.map(q => qrot(q, axis)),
      aim = qfromto(sum(offsets, L), axis);
    R = offsets.map((v, k) => qfromto(dirs[k], qrot(aim, v)));
  } else {
    // In welcher Ebene sie sich biegt: weiter in die Richtung, in die sie schon gebogen ist, sonst mittlere Ketten nach oben, die anderen zur Seite
    const d = now > 0.05 * all ? norm(sub(P.at(-1), o)) : dirs[0],
      bent = dirs.slice(1).reduce((a, v, k) => add(a, cross(dirs[k], v)), [0, 0, 0]),
      N0 =
        c.mid || over
          ? add(cross(Y, d), mul(B.left, 0.3))
          : mul(add(sub(Y, mul(d, d[1])), mul(sub(B.fwd, mul(d, dot(B.fwd, d))), 0.15)), side),
      n = norm(add(bent, mul(norm(N0), 0.2))),
      q = bow(dirs, L, n, Math.min(len(to), Math.max(now, 0.985 * all)), all),
      end = sum(
        q.map((r, k) => qrot(r, dirs[k])),
        L,
      ),
      aim = len(end) < 1e-6 || len(to) < 1e-6 ? QI : qfromto(end, to);
    R = q.map(r => qmul(aim, r));
  }
  // Überblendet werden die Gelenke, nicht der Ort: So läuft die Spitze einen Bogen, und nichts schnappt
  const T = js.map((j, k) => qmul(R[k], f.W[j])),
    base = J[js[0]].parent >= 0 ? f.W[J[js[0]].parent] : QI,
    W = [];
  js.forEach((j, k) => {
    const a = qmul(qinv(k ? f.W[js[k - 1]] : base), f.W[j]),
      b = qmul(qinv(k ? T[k - 1] : base), T[k]);
    W[k] = qmul(k ? W[k - 1] : base, w >= 1 ? b : slerp(a, b, w));
  });
  return W;
}
