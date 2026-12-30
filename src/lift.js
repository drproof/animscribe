// Kisten und andere große Dinge mit beiden Händen heben, tragen und abstellen: `grab hands DING von-bis [to ORT]`.
import {
  add,
  sub,
  mul,
  mix,
  dot,
  cross,
  norm,
  dist,
  clamp,
  qaxis,
  qinv,
  qmul,
  qnorm,
  qrot,
  qfromto,
  D,
} from './math.js';
import { surface, things } from './hand.js';
import { palmFrame } from './weapon.js';

const ease = u => {
  const v = clamp(u, 0, 1);
  return v * v * v * (10 - 15 * v + 6 * v * v);
};
// Kurze Zeit zwischen Aufheben und Abstellen: erst schneller, dann richtet er sich nur noch teilweise auf (top < 1)
export function squeeze(up, down, time) {
  const room = Math.min(1, Math.max(0, time) / (up + down)),
    top = Math.min(1, room / 0.6);
  return { up: up * room, down: down * room, top };
}
export const level = v => norm([v[0], 0, v[2]]);

// Dauer von Beugen und Aufrichten, je tiefer desto länger
export const bow = k => ({ down: 0.45 + 0.55 * k, up: 0.5 + 0.6 * k });

// Der Körper geht so tief in die Knie, wie das Ding steht. Eigene Zeilen für die Hüfte oder ein fertiger Clip gehen vor.
export function liftBody(M, clip) {
  const { hips } = M.by,
    pairs = (clip.pairs ?? []).filter(h => M.by[h.part]);
  if (!pairs.length || !hips?.fig || clip.motion || clip.tracks.some(t => /^hips$/.test(t.node ?? '')))
    return;
  const s = M.scale,
    keys = [],
    // Höhe der Hände über dem Boden
    deep = y => clamp((0.86 * s - y) / (0.735 * s), 0, 1),
    dip = (a, b, y, end, joined) => {
      const k = deep(y),
        { down, up } = bow(k);
      if (k < 0.02) return;
      const L = [[a - 0.05 - down, 0], [a - 0.05, k], [b + 0.12, k], ...(end ? [] : [[b + 0.12 + up, 0]])];
      if (joined) L.shift();
      else if (L[0][0] < 0) {
        L.shift();
        if (L[0][0] <= 0.05) L[0][0] = 0;
        else L.unshift([0, 0]);
      }
      const last = keys.at(-1);
      // Zweimal kurz hintereinander: gar nicht erst ganz aufrichten
      if (last && !joined && L[0][0] <= last[0]) {
        keys.pop();
        L.shift();
      }
      keys.push(...L.filter(q => !keys.length || q[0] > keys.at(-1)[0]));
    };
  for (const h of [...pairs].sort((a, b) => a.t0 - b.t0)) {
    const n = M.by[h.part],
      mid = n.rest[1] + qrot(n.R, n.geo?.off ?? [0, 0, 0])[1];
    dip(h.t0, h.t0, mid, h.t0 > clip.dur - 0.3);
    if (!h.to) continue;
    const y = mid + h.to[1] - n.rest[1],
      [a, b] = [deep(mid), deep(y)],
      { up, top } = squeeze(bow(a).up, bow(b).down, h.t1 - h.t0 - 0.17);
    if (top < 1 || h.t0 + 0.12 + bow(a).up > h.t1 - 0.05 - bow(b).down) {
      // Kaum Zeit dazwischen: beide Beugen treffen sich in der Mitte
      if (keys.length > 1 && a >= 0.02) keys.pop();
      keys.push([h.t0 + 0.12 + up, Math.min(a, b) * (1 - top)]);
      dip(h.t1, h.t1, y, false, true);
    } else dip(h.t1, h.t1, y, false);
  }
  if (!keys.length) return;
  const ln = pairs[0].ln,
    track = (node, ch, v) =>
      clip.tracks.push({
        type: 'key',
        node,
        ch,
        plus: true,
        k: keys.map(([t, k]) => [t, [v * k]]),
        ease: 'smooth',
        ln,
      });
  const leg = hips.rest[1] / 0.96; // lange Beine gehen tiefer
  track('hips', 'y', -0.46 * leg);
  track('hips', 'z', -0.2 * leg);
  track('hips', 'flex', 26);
  for (const j of ['spine', 'spine1', 'spine2'].filter(j => M.by[j])) track(j, 'flex', 20);
  if (M.by.head) track('head', 'flex', -15);
  if (!clip.tracks.some(t => t.type === 'plant'))
    clip.tracks.push({ type: 'plant', of: ['foot.l', 'foot.r'], ln });
}

// Maße am Gegenstand: wo die Hände an seinen Seiten liegen, in seinen eigenen Achsen
export function liftFrame(M, h, F, low = 0.05) {
  const n = h.n,
    parts = things(M.nodes, n),
    gap = surface(parts, F),
    W = qmul(F.W[n.i], n.R),
    e = n.geo?.ext ?? [0.1, 0.1, 0.1],
    mid = add(F.p[n.i], qrot(F.W[n.i], qrot(n.R, n.geo?.off ?? [0, 0, 0]))),
    left = level(qrot(F.W[M.by.hips.i], [1, 0, 0]));
  // Die Seiten, die am ehesten links und rechts der Figur liegen
  let across = left;
  if (n.geo?.kind === 'box') {
    const L = [0, 1, 2]
      .map(i =>
        qrot(
          W,
          [0, 1, 2].map(k => (k === i ? 1 : 0)),
        ),
      )
      .filter(a => Math.abs(a[1]) < 0.7)
      .map(a => (dot(a, left) < 0 ? mul(a, -1) : a));
    across = L.reduce((a, b) => (dot(b, left) > dot(a, left) ? b : a));
  }
  const tall = Math.max(
      ...[0, 1, 2].map(i =>
        Math.abs(
          qrot(
            W,
            [0, 1, 2].map(k => (k === i ? e[i] : 0)),
          )[1],
        ),
      ),
    ),
    ahead = norm(cross(across, [0, 1, 0])),
    deep = [0, 1, 2].reduce(
      (s, i) =>
        s +
        Math.abs(
          dot(
            qrot(
              W,
              [0, 1, 2].map(k => (k === i ? e[i] : 0)),
            ),
            ahead,
          ),
        ),
      0,
    ),
    // Hängende Finger brauchen Platz bis zum Boden, also fassen sie ein flaches Ding weiter oben
    need = M.ground ? 0.85 * (handLong(M, M.by['hand.l']) - 0.06 * M.scale) : -9,
    sit = clamp((mid[1] - need) / tall, -0.7, low),
    from = add(mid, add([0, -sit * tall, 0], mul(ahead, -0.25 * deep))), // etwas näher am Körper als die Mitte
    inv = v => qrot(qinv(F.W[n.i]), v),
    grips = {};
  for (const c of 'lr') {
    const out = mul(across, c === 'l' ? 1 : -1);
    let d = 1.2 * Math.hypot(...e) + 0.05;
    for (let k = 0; k < 60; k++) {
      const g = gap(add(from, mul(out, d)));
      if (g < 5e-4 || d < 0) break;
      d -= Math.max(5e-4, 0.9 * g);
    }
    grips[c] = { at: inv(sub(add(from, mul(out, d)), F.p[n.i])), out: inv(out), wide: d };
  }
  return { mid: inv(sub(mid, F.p[n.i])), sit, tall, deep, grips, ahead: inv(ahead) };
}

// Länge der Hand bis zu den Fingerspitzen
export const handLong = (M, n) =>
  (n.long ??= Math.max(
    0.19 * M.scale,
    ...M.nodes
      .filter(f => f.finger?.c === n.name.at(-1) && /3\./.test(f.name))
      .map(f => dist(f.rest, n.rest) + 1.1 * dist(f.rest, M.nodes[f.parent].rest)),
  ));

// Handfläche an die Seite legen. fore = Richtung des Unterarms, die Finger folgen ihr auf der Fläche
export function sidePose(M, h, c, F, fore) {
  const n = h.n,
    H = M.by['hand.' + c],
    g = palmFrame(M.by, c, M.scale, 0, M.external),
    { at, out } = h.frame.grips[c],
    W = F.W[n.i],
    face = qrot(W, out),
    front = qrot(W, h.frame.ahead),
    flat = v => sub(v, mul(face, dot(v, face))),
    f = flat(fore),
    aim = norm(add(mul(norm(add(f, mul(front, 1e-3))), 0.75), mul(front, 0.45))),
    spot = add(F.p[n.i], qrot(W, at)),
    // Dicht über dem Boden zeigen die Finger flacher, so weit das Handgelenk mitgeht
    dip = clamp((0.12 * handLong(M, H) - spot[1]) / (handLong(M, H) - 0.06 * M.scale), -1, 0),
    flatter = Math.hypot(aim[0], aim[2]) || 1,
    k = Math.sqrt(1 - dip * dip) / flatter,
    raised = aim[1] < dip && flatter > 1e-3 ? [aim[0] * k, dip, aim[2] * k] : aim,
    arm = norm(add(f, mul(front, 1e-3))),
    far = Math.acos(clamp(dot(arm, raised), -1, 1)) / D,
    dir = far > 28 ? qrot(qaxis(norm(cross(arm, raised)), 28), arm) : raised,
    q1 = qfromto(g.palm, mul(face, -1)),
    a = qrot(q1, g.out),
    angle = Math.atan2(dot(cross(a, dir), face), dot(a, dir)) / D,
    w = qnorm(qmul(qaxis(face, angle), q1));
  return {
    W: w,
    X: qmul(w, qinv(H.M)),
    p: sub(spot, qrot(w, add(mul(g.out, 0.8 * g.along), mul(g.palm, g.skin)))),
    face,
  };
}

// Wohin der Gegenstand beim Tragen gehört: vor den Bauch, oder zwischen die Hände, wenn ein fertiger Clip sie dort führt
export function carryPoint(M, h, F, own) {
  const s = M.scale,
    H = M.by.hips.i,
    z = level(qrot(F.W[H], [0, 0, 1]));
  if (own) {
    const L = ['l', 'r'].map(c => {
      const g = palmFrame(M.by, c, s, 0, M.external),
        i = M.by['hand.' + c].i;
      return add(F.p[i], qrot(F.W[i], mul(g.out, 0.8 * g.along)));
    });
    return {
      p: mix(L[0], L[1], 0.5),
      z,
      wide: dist(L[0], L[1]),
      front: dot(sub(mix(L[0], L[1], 0.5), F.p[H]), z),
    };
  }
  return { p: add(F.p[H], add([0, 0.15 * s, 0], mul(z, 0.16 * s + h.frame.deep))), z };
}

// Mitte und Drehung des Gegenstands zur Zeit t, noch ohne Rücksicht auf die Knie
function path(M, h, F, t) {
  const A = carryPoint(M, h, F, h.own),
    turn = v => Math.atan2(v[0], v[2]) / D,
    W = qmul(qaxis([0, 1, 0], turn(A.z) - h.start.yaw), h.start.W),
    c0 = h.start.c,
    rise = ease((t - h.t0 - 0.05) / h.up),
    sink = h.to ? ease((t - h.t1 + h.down) / (h.down - 0.03)) : 0;
  let c = add(A.p, mul(sub(c0, h.start.A), (1 - rise * h.top) * (1 - sink)));
  if (h.to) {
    const end = add(h.to, qrot(W, h.frame.mid));
    if (h.endA) c = add(c, mul(sub(end, h.endA), sink));
    else if (sink > 0) c = mix(c, end, sink);
  }
  // Tiefer als am Anfang und am Ziel kommt sie nie, sonst taucht sie mit den Händen in den Boden
  c[1] = Math.max(c[1], h.to ? Math.min(c0[1], h.to[1] + h.frame.mid[1]) : c0[1]);
  return { c, W, z: A.z };
}

// Wie weit der Gegenstand nach vorn ausweichen muss, solange er auf Höhe der Knie ist
export function kneeGap(M, h, F, t) {
  const s = M.scale,
    { c, z } = path(M, h, F, t);
  return Math.max(
    0,
    ...['knee.l', 'knee.r'].map(k => {
      const p = F.p[M.by[k].i],
        low = clamp((p[1] + 0.1 * s - (c[1] - h.frame.tall)) / (0.1 * s), 0, 1);
      return low * low * (3 - 2 * low) * (dot(sub(p, c), z) + 0.075 * s + h.frame.deep);
    }),
  );
}

// Aus den einzelnen Abständen wird ein ruhiger Weg: früh genug nach vorn und erst über den Knien langsam zurück
export function calm(L, dt, wide = 0.22) {
  const r = Math.max(1, Math.round(wide / dt)),
    at = (A, i) => A[clamp(i, 0, A.length - 1)],
    around = [...Array(2 * r + 1).keys()].map(k => k - r),
    top = L.map((_, i) => Math.max(...around.map(k => at(L, i + k)))),
    // zwei halb so breite Mittel hintereinander bleiben überall über dem, was nötig ist
    half = Math.max(1, Math.floor(r / 2)),
    near = around.filter(k => Math.abs(k) <= half),
    even = A => A.map((_, i) => near.reduce((a, k) => a + at(A, i + k), 0) / near.length);
  return even(even(top));
}

// Lage des Gegenstands zur Zeit t zwischen Aufheben und Abstellen
export function liftPose(M, h, F, t) {
  const { c, W, z } = path(M, h, F, t),
    u = clamp((t - h.t0) * h.push.fps, 0, h.push.k.length - 1),
    i = Math.min(Math.floor(u), h.push.k.length - 2),
    gap = h.push.k[i] + (h.push.k[i + 1] - h.push.k[i]) * (u - i),
    part = ease((t - h.t0) / 0.4) * (h.to ? ease((h.t1 - t) / 0.4) : 1);
  return { W, p: sub(add(c, mul(z, gap * part)), qrot(W, h.frame.mid)) };
}
