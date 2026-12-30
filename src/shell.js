// Umfang des Körpers aus dem sichtbaren Netz: je Rumpfstück, Kopf und Oberschenkel in Scheiben entlang der Achse, in jeder Scheibe
// der Abstand der Haut rundum. Kapseln mit Menschenmaßen übersehen Rüstungen, dicke Bäuche und große Köpfe.
import { add, sub, mul, dot, cross, norm, clamp, lerp } from './math.js';

const AROUND = 14,
  PART = /^(hips|spine\d?|neck1?|head|leg\.[lr])$/;

export function shells(nodes, by, ext, scale) {
  const step = 0.025 * scale,
    parts = new Map();
  const put = (n, p) => {
    if (!parts.has(n)) parts.set(n, []);
    parts.get(n).push(sub(p, n.rest));
  };
  for (const m of ext.meshes) {
    const own = m.J.map((r, i) => r[m.W[i].reduce((b, w, k) => (w > m.W[i][b] ? k : b), 0)]);
    // Große Dreiecke dichter abtasten, sonst hat eine Rüstung aus wenigen Punkten Löcher
    for (const [i, j, k] of m.idx) {
      const name = own[i] === own[j] || own[i] === own[k] ? own[i] : own[j],
        n = by[name];
      if (!n?.segs || !PART.test(n.name)) continue;
      const [a, b, c] = [m.pos[i], m.pos[j], m.pos[k]],
        ab = sub(b, a),
        ac = sub(c, a),
        L = Math.max(Math.hypot(...ab), Math.hypot(...ac), Math.hypot(...sub(c, b))),
        N = clamp(Math.ceil(L / step), 1, 12);
      for (let u = 0; u <= N; u++)
        for (let v = 0; u + v <= N; v++) put(n, add(a, add(mul(ab, u / N), mul(ac, v / N))));
    }
  }
  // Unterarm und Hand: wenige, gut verteilte Punkte der Haut statt einer dünnen Kapsel, Handschuhe sind oft doppelt so dick.
  // Finger zählen zur Hand, gehen aber mit ihrem eigenen Gelenk mit.
  const skin = n =>
      ext.meshes
        .filter(m => !m.on)
        .flatMap(m =>
          m.pos.filter((_, i) => by[m.J[i][m.W[i].reduce((b, w, k) => (w > m.W[i][b] ? k : b), 0)]] === n),
        ),
    few = (n, count) => spread(skin(n), count).map(p => ({ n, p: sub(p, n.rest), r: 0 }));
  for (const c of 'lr') {
    const [elbow, hand] = [by['elbow.' + c], by['hand.' + c]],
      own = elbow ? few(elbow, 28) : [],
      all = hand ? [...few(hand, 20), ...nodes.filter(k => k.finger?.c === c).flatMap(k => few(k, 3))] : [];
    if (own.length >= 8) elbow.hide = own;
    if (all.length >= 8) hand.hide = all;
  }
  for (const [n, P] of parts) {
    if (P.length < 60) continue;
    const knee = /^leg/.test(n.name) && by[n.name.replace('leg', 'knee')],
      up = knee ? norm(sub(knee.rest, n.rest)) : [0, 1, 0],
      e1 = norm(cross(up, Math.abs(up[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])),
      e2 = cross(up, e1),
      Q = P.map(p => [dot(p, up), dot(p, e1), dot(p, e2)]),
      along = Q.map(q => q[0]).sort((a, b) => a - b),
      lo = along[0],
      hi = along.at(-1);
    if (hi - lo < 0.01 * scale) continue;
    const S = clamp(Math.round((hi - lo) / (0.045 * scale)), 1, 16),
      at = q => clamp(Math.floor(((q[0] - lo) / (hi - lo)) * S), 0, S - 1),
      rows = Array.from({ length: S }, () => []);
    for (const q of Q) rows[at(q)].push(q);
    const mid = v => {
        const s = v.sort((a, b) => a - b),
          [a, b] = [s[Math.floor(0.1 * (s.length - 1))], s[Math.ceil(0.9 * (s.length - 1))]];
        return (a + b) / 2;
      },
      all = [mid(Q.map(q => q[1])), mid(Q.map(q => q[2]))];
    const ring = rows.map(L => {
      const c = L.length > 8 ? [mid(L.map(q => q[1])), mid(L.map(q => q[2]))] : all,
        cells = Array.from({ length: AROUND }, () => []);
      for (const q of L) {
        const x = q[1] - c[0],
          y = q[2] - c[1],
          a = (Math.atan2(y, x) / (2 * Math.PI) + 1) * AROUND;
        cells[Math.floor(a) % AROUND].push(Math.hypot(x, y));
      }
      // Hinter einer Lücke hängt etwas lose am Körper, etwa ein Umhang: der zählt nicht als Bauch
      const r = cells.map(v => {
        if (!v.length) return null;
        v.sort((a, b) => a - b);
        let k = 1;
        while (k < v.length && v[k] - v[k - 1] < 0.05 * scale) k++;
        return v[Math.floor(0.85 * (k - 1))];
      });
      const known = r.flatMap((v, i) => (v === null ? [] : [i]));
      if (known.length < 3) return null;
      return {
        c,
        r: r.map((v, i) => {
          if (v !== null) return v;
          let b = 1,
            f = 1;
          while (r[(i - b + AROUND) % AROUND] === null) b++;
          while (r[(i + f) % AROUND] === null) f++;
          return lerp(r[(i - b + AROUND) % AROUND], r[(i + f) % AROUND], b / (b + f));
        }),
      };
    });
    const good = ring.flatMap((x, i) => (x ? [i] : []));
    if (!good.length) continue;
    const R = ring.map(
      (x, i) => x ?? ring[good.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))],
    );
    const radius = (row, a) => {
      const u = a - 0.5,
        i = Math.floor(u);
      return lerp(row.r[(i + AROUND) % AROUND], row.r[(i + 1 + AROUND) % AROUND], u - i);
    };
    n.shell = p => {
      const s = dot(p, up),
        w = clamp(((s - lo) / (hi - lo)) * S - 0.5, 0, S - 1),
        i = Math.floor(w),
        k = Math.min(S - 1, i + 1),
        u = w - i,
        x = dot(p, e1) - lerp(R[i].c[0], R[k].c[0], u),
        y = dot(p, e2) - lerp(R[i].c[1], R[k].c[1], u),
        a = ((Math.atan2(y, x) / (2 * Math.PI) + 1) * AROUND) % AROUND,
        d = Math.hypot(x, y) - lerp(radius(R[i], a), radius(R[k], a), u),
        off = Math.max(lo - s, s - hi);
      return off > 0 ? Math.hypot(Math.max(0, d), off) : d;
    };
    n.reach = Math.max(...P.map(p => Math.hypot(...p)));
  }
}

// Punkte, die möglichst weit auseinander liegen
function spread(P, count) {
  const far = P.map(() => Infinity),
    out = [];
  if (!P.length) return out;
  let i = 0;
  while (out.length < Math.min(count, P.length)) {
    out.push(P[i]);
    let next = 0;
    P.forEach((p, k) => {
      far[k] = Math.min(far[k], Math.hypot(...sub(p, P[i])));
      if (far[k] > far[next]) next = k;
    });
    if (far[next] < 1e-6) break;
    i = next;
  }
  return out;
}
