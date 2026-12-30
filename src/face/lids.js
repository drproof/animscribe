// Augenlider: wie weit und um welche Achse sie zugehen. Am besten zeigt es ein Lidschlag, der schon in der Datei steckt,
// sonst folgt es aus der Haut: bis der Rand des Oberlids auf dem des Unterlids liegt.
import { add, sub, mul, dot, clamp, qaxis, qrot, slerp, mix } from '../math.js';
import { readAcc, mat4, mm, minv, mrot } from '../gltf.js';

const at = m => [m[12], m[13], m[14]],
  QI = [0, 0, 0, 1];

// Der Rand eines Lids: die Punkte, die ihm am stärksten folgen und am weitesten zum anderen Lid liegen
function rim(b, value, top) {
  const most = Math.max(...b.wts, 0),
    A = b.pts
      .map((p, k) => [value(p), b.wts[k]])
      .filter(q => Number.isFinite(q[0]) && q[1] > 0.6 * most)
      .sort((a, b) => (top ? a[0] - b[0] : b[0] - a[0]));
  if (!A.length) return null;
  const L = A.slice(0, Math.max(1, Math.ceil(A.length / 5)));
  return { v: L[L.length >> 1][0], firm: L.reduce((s, q) => s + q[1], 0) / L.length };
}

// Der Lidschlag der Datei: die Stellung, in der das Oberlid am tiefsten steht (das Unterlid am höchsten)
function ownBlink(X, b, low, E, need) {
  const { g, W, par } = X,
    n = g.nodes[b.i],
    up = par[b.i] < 0 ? X.root : W[par[b.i]],
    // Über die ganzen Matrizen, denn manche Knochen sind gespiegelt
    back = minv(W[b.i]),
    P = b.pts.filter((_, k) => b.wts[k] > 0.4);
  if (!P.length || n.matrix) return null;
  let best = null;
  for (const a of g.animations ?? []) {
    const by = {};
    try {
      for (const c of a.channels)
        if (c.target.node === b.i && a.samplers[c.sampler].interpolation !== 'CUBICSPLINE')
          by[c.target.path] = readAcc(X, a.samplers[c.sampler].output);
    } catch {
      continue;
    }
    const N = Math.max(by.rotation?.length ?? 0, by.translation?.length ?? 0),
      step = Math.max(1, Math.floor(N / 60)),
      pick = (L, i) => L && L[Math.round((i / Math.max(1, N - 1)) * (L.length - 1))];
    for (let i = 0; i < N; i += step) {
      const own = mat4({
          ...n,
          ...(by.rotation && { rotation: pick(by.rotation, i) }),
          ...(by.translation && { translation: pick(by.translation, i) }),
        }),
        w = up ? mm(up, own) : own,
        R = mrot(mm(w, back)),
        p = at(w),
        fall = P.reduce((s, q) => s + q[1] - add(p, qrot(R, sub(q, b.p)))[1], 0) / P.length,
        v = low ? -fall : fall;
      // Weiter als bis zum anderen Lid ist kein Lidschlag, sondern ein abgerissenes Lid
      if (v > 1.25 * need || Math.abs(R[3]) < 0.8) continue;
      if (v < (low ? 0.01 : 0.03) * E) continue;
      // Der kürzeste Weg, der das Auge schließt: Verdrehtes zählt weniger
      const good = Math.min(1, v / need) - (2 * Math.acos(Math.min(1, Math.abs(R[3])))) / 2;
      if (good > (best?.good ?? -9)) best = { good, R, p };
    }
  }
  return best;
}

// b: Knochen mit Haut, mate: das Lid darunter, C: Mitte des Auges. Ergebnis: (Einheiten, Blick) -> { R, p }
export function lidMove(X, b, { mate, low, C, E, L, F }) {
  const Y = [0, 1, 0],
    turn = a => ({ R: qaxis(L, a), p: add(C, qrot(qaxis(L, a), sub(b.p, C))) }),
    shut = u => clamp(u.blink + 0.24 * u.squint - 0.22 * u.wide, -0.3, 1),
    y = p => p[1],
    [mineY, mateY] = [rim(b, y, !low), mate && rim(mate, y, false)],
    // So weit ist es in der Höhe bis zum anderen Lid
    way = low ? 0.2 * E : Math.max(0.05 * E, (mineY?.v ?? C[1]) - (mateY?.v ?? C[1] - 0.12 * E)),
    own = ownBlink(X, b, low, E, way);
  if (own)
    return u => {
      const k = low ? clamp(u.blink + 0.4 * u.squint, 0, 1) : shut(u);
      return { R: slerp(QI, own.R, k), p: mix(b.p, own.p, k) };
    };
  const front = p => dot(sub(p, C), F),
    ahead = b.pts.map(front).sort((a, b) => a - b),
    ys = b.pts.map(p => p[1]),
    // Ein flaches Lid (Roboter, Maske) klappt nicht um das Auge, es fährt wie ein Rollladen
    flat = ys.length > 0 && ahead[ahead.length >> 1] < 0.6 * (Math.max(...ys) - Math.min(...ys));
  if (flat) {
    const far = way / (mineY?.firm ?? 1);
    return u => ({ R: QI, p: add(b.p, mul(Y, low ? 0.05 * E * u.squint : -far * shut(u))) });
  }
  if (low) return u => turn(-(5 * u.blink + 9 * u.squint + 4 * u.cheek));
  const rise = p => (front(p) > 0 ? (Math.atan2(p[1] - C[1], front(p)) * 180) / Math.PI : NaN),
    mine = rim(b, rise, true) ?? { v: rise(b.p) || 15, firm: 1 },
    // Hängt der Lidrand nur zum Teil an diesem Knochen, muss er entsprechend weiter drehen
    gap = clamp((mine.v - ((mate && rim(mate, rise, false)?.v) ?? -16)) / clamp(mine.firm, 0.4, 1), 12, 85);
  // Das Oberlid geht mit dem Blick nach unten und oben mit
  return (u, e) => turn(gap * clamp(shut(u) - (0.55 * e[1]) / gap, -0.35, 1));
}
