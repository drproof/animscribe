// Kurven und Drehungen. Kurve: der gerade Gang wird um den Kreismittelpunkt gebogen, aufgesetzte Fuesse bleiben dadurch genau stehen, innen wird der Schritt kuerzer, aussen laenger.
// Neigung, Vorauslaufen von Kopf, Brust und Huefte, Tempo: Messwerte aus 100STYLE (CC BY 4.0, siehe NOTICE). + heisst nach links.
import { add, sub, qmul, qrot, qaxis, clamp, lerp } from './math.js';
const D = Math.PI / 180,
  sm = (a, b, x) => {
    const t = clamp((x - a) / (b - a || 1e-9), 0, 1);
    return t * t * (3 - 2 * t);
  };
export const yawQ = a => qaxis([0, 1, 0], a);
// Weg auf dem Kreisbogen nach t Sekunden: Ort und Blickrichtung
export const arc = (vx, vz, w, t) => {
  const a = w * D * t;
  if (Math.abs(a) < 1e-6) return { p: [vx * t, 0, vz * t], a: 0 };
  const S = Math.sin(a) / (w * D),
    C = (1 - Math.cos(a)) / (w * D);
  return { p: [vx * S + vz * C, 0, vz * S - vx * C], a: w * t };
};
export const slower = (kind, w) => {
  w = Math.abs(w);
  return /run|trot|canter|gallop/.test(kind) ? 1 - 0.3 * sm(50, 125, w) : 1 - 0.28 * sm(15, 75, w);
}; // enge Kurven geht man langsamer

export function curve(G, w, kind, rest, beast, info = {}, bank = 1) {
  if (!w) return G;
  const v = G.speed,
    W = Math.abs(w),
    sg = Math.sign(w),
    run = kind === 'run',
    lr = rest['leg.l'][1] / 0.915,
    max = beast ? 90 : run ? 150 : 100;
  if (!(Math.abs(v) > 0.05))
    throw new Error(
      'turn DEG/S needs a gait that moves forward or back; use `turn left|right DEG` on the spot',
    );
  if (W > max) throw new Error(`turn ${-max}..${max} degrees per second for ${kind}`);
  const k = (w * D) / v,
    R = 1 / k,
    H = rest.hips[1],
    lean =
      ((bank *
        (beast
          ? 0.38
          : run
            ? 0.4
            : 0.7) /* Vergleich 14: gewaehlt im Rennen die halbe gemessene Neigung */ *
        Math.atan((Math.abs(v) * W * D) / 9.81)) /
        D) *
      sg;
  const zh = beast ? rest.hips[2] : 0,
    zs = beast ? rest['arm.l'][2] : 0,
    L = zs - zh,
    most = info.hoof ? 3.5 : kind === 'walk' ? (info.flat ? 10 : 11) : info.flat ? 8 : 20,
    bend = beast ? clamp((k * L) / D, -most, most) : 0,
    kb = beast ? (bend * D) / (L || 1) : k; // so weit biegt sich der Rumpf mit
  const wrap = (x, z, q) =>
    Math.abs(q) < 1e-6
      ? [x, z]
      : [(1 - Math.cos(q * z)) / q + x * Math.cos(q * z), Math.sin(q * z) / q - x * Math.sin(q * z)];
  const foot = (f, a, b) => {
    const o = sub(rest[b], rest[a]),
      q = qmul(f.yaw, qaxis([1, 0, 0], -f.pitch)),
      ball0 = add(f.p, qrot(q, o)),
      ball = beast
        ? ball0
        : add(ball0, [
            Math.sign(rest[a][0]) * 0.02 * lr * clamp((ball0[1] - rest[b][1]) / (0.12 * lr), 0, 1),
            0,
            0,
          ]),
      zb = beast ? rest[b][2] : 0,
      d = k * (ball[2] - zb),
      B = wrap(ball[0], zb, kb),
      up = clamp((ball0[1] - rest[b][1]) / (0.05 * H), 0, 1),
      t = qmul(
        yawQ((d + kb * zb) / D),
        qaxis([0, 0, 1], -lean * lerp(beast ? 0.35 : 0, beast ? 1 : 0.6, up)),
      ),
      c = qrot(yawQ(d / D), [B[0] - R, 0, B[1]]);
    return {
      ...f,
      p: add([R + c[0], ball[1], c[2]], qrot(t, sub(f.p, ball0))),
      yaw: qmul(t, f.yaw),
      ...(f.pole && { pole: qrot(t, f.pole) }),
    };
  };
  const e = r => sg * r,
    head = e(run ? 26 * (1 - Math.exp(-W / 45)) : 20 * (1 - Math.exp(-W / 22))),
    chest = e(Math.min(20, 0.16 * W + 1)),
    hip = e(0.115 * W);
  const bent = g => {
    const A = { ...g.angles },
      turn = (n, i, x) => {
        if (rest[n]) {
          A[n] = [...(A[n] ?? [0, 0, 0])];
          A[n][i] += x;
        }
      },
      out = { ...g, angles: A };
    out.feet = Object.fromEntries(
      Object.entries(g.feet).map(([c, f]) => [c, foot(f, 'foot.' + c, 'toe.' + c)]),
    );
    if (g.hands && beast)
      out.hands = Object.fromEntries(
        Object.entries(g.hands).map(([c, f]) => [c, foot(f, 'hand.' + c, 'paw.' + c)]),
      );
    const spine = ['spine', 'spine1', 'spine2'].filter(n => rest[n]);
    turn('hips', 1, -lean); // Rolle: Oberkoerper in die Kurve
    if (beast) {
      const [x, z] = wrap(0, zh, kb);
      out.hipX = g.hipX + x + Math.tan(lean * D) * H * 0.8;
      out.hipZ = (g.hipZ ?? 0) + z - zh;
      turn('hips', 2, (kb * zh) / D);
      for (const n of spine) turn(n, 2, bend / spine.length);
      const necks = ['neck', 'neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'head'].filter(n => rest[n]),
        look = clamp(sg * Math.min(24, 8 + 0.35 * W), -24, 24);
      for (const n of necks) {
        turn(n, 2, look / necks.length);
      }
      turn('head', 1, lean * 0.6);
      const tail = Object.keys(rest).filter(n => /^tail\d?$/.test(n));
      for (const n of tail)
        turn(n, 2, (-clamp(bend * 0.8, -16, 16) / tail.length) * (tail.length > 4 ? 1.6 : 1));
    } else {
      out.hipX = g.hipX + Math.tan(lean * D) * H * 0.75;
      turn('hips', 2, hip);
      for (const n of spine) {
        turn(n, 2, (chest - hip) / spine.length);
        turn(n, 1, (lean * 0.15) / spine.length);
      }
      turn('neck', 2, (head - chest) * 0.45);
      turn('head', 2, (head - chest) * 0.55);
      turn('neck', 1, lean * 0.25);
      turn('head', 1, lean * 0.35); // Kopf bleibt aufrechter
      const o = sg > 0 ? 'r' : 'l';
      turn('arm.' + o, 1, Math.min(8, 0.06 * W * (run ? 1.2 : 0.8)));
    } // der aeussere Arm schwingt etwas weiter aus
    return out;
  };
  return {
    ...G,
    spin: w,
    radius: Math.abs(R),
    pose: (u, i) => bent(G.pose(u, i)),
    ...(G.fit && { fit: u => bent(G.fit(u)) }),
  };
}

// Schritte auf der Stelle: Koerper dreht gleichmaessig, jeder Fuss steht, bis er dran ist, und setzt dem Koerper voraus auf
// Drehpunkt hinter der Mitte: so weit wandert die Figur dabei
export const swing = (z, a) => sub([0, 0, z], qrot(yawQ(a), [0, 0, z]));
// Vierbeiner treten um: jeder Fuss steht im Raum fest und wird dorthin gesetzt, wo Becken oder Brust in der Mitte seiner naechsten Standzeit sind
export function trail(order, { t0 = 0.04, t1 = 0.97, over = 0.6, early = {} }, place, end) {
  const L = {},
    d = (t1 - t0) / (order.length + over);
  order.forEach((f, i) => (L[f] ??= []).push({ a: t0 + i * d, b: t0 + (i + 1 + over) * d }));
  for (const [f, S] of Object.entries(L)) {
    let from = place(f, 0);
    S.forEach((q, i) => {
      q.from = from;
      q.to = from = S[i + 1] ? place(f, lerp(q.b, S[i + 1].a, early[f] ?? 0.5)) : end(f);
    });
  }
  return (f, u) => {
    let w = L[f][0].from,
      h = 0,
      q = 0;
    for (const s of L[f]) {
      if (u >= s.b) w = s.to;
      else if (u > s.a) {
        q = (u - s.a) / (s.b - s.a);
        const k = sm(0.06, 0.94, q);
        w = { p: s.from.p.map((v, i) => lerp(v, s.to.p[i], k)), a: lerp(s.from.a, s.to.a, k) };
        h = Math.sin(Math.PI * q);
      }
    }
    return { ...w, h, q };
  };
}
export function around(
  deg,
  T,
  order,
  { t0 = 0.06, t1 = 0.96, over = 0, most = 40, apart = {}, spin = [0.05, 0.95] } = {},
) {
  const x = u => {
      const a = clamp((u - spin[0]) / (spin[1] - spin[0]), 0, 1),
        r = 0.32;
      /* anfahren, gleichmaessig drehen, auslaufen */ const g = q =>
        q < r ? (q * q) / (2 * r) : q > 1 - r ? 1 - r - (1 - q) ** 2 / (2 * r) : q - r / 2;
      return g(a) / (1 - r);
    },
    theta = u => deg * x(u),
    n = order.length,
    d = (t1 - t0) / (n + over),
    L = {};
  order.forEach((f, i) => (L[f] ??= []).push({ a: t0 + i * d, b: t0 + (i + 1 + over) * d })); // over: so weit ueberlappen sich die Schritte
  for (const [f, S] of Object.entries(L)) {
    let p = 0;
    S.forEach((q, i) => {
      q.from = p;
      const m = S[i + 1];
      q.to = p = m ? theta((q.b + m.a) / 2) : deg;
    });
  }
  for (const [f, [lead, gap]] of Object.entries(apart))
    L[f].forEach((q, i) => {
      if (i) q.from = L[f][i - 1].to;
      if (L[f][i + 1]) q.to = Math.sign(deg) * Math.min(Math.abs(q.to), Math.abs(L[lead][i].to) + gap);
    }); // der nachgezogene Fuss tritt dem fuehrenden nicht in den Weg
  return {
    theta,
    foot: (f, u) => {
      let p = 0,
        h = 0,
        q = 0,
        w = 0;
      const S = L[f] ?? [];
      for (const s of S) {
        const m = s === S.at(-1) ? 0 : 1;
        if (u >= s.b) {
          p = s.to;
          w = m;
        } else if (u > s.a) {
          q = (u - s.a) / (s.b - s.a);
          p = lerp(s.from, s.to, sm(0.08, 0.92, q));
          h = Math.sin(Math.PI * clamp(q, 0, 1));
          w = lerp(w, m, sm(0.08, 0.92, q));
        }
      }
      const a = p - theta(u),
        x = Math.abs(a) - most;
      return { a: x > 0 ? Math.sign(a) * (most + 0.3 * x) : a, raw: a, h, q, w };
    } /* w: Zwischenschritte stehen breiter, damit sich die Fuesse nicht treffen; ueber most Grad gibt der Fuss auf dem Ballen nach */,
    steps: n,
    dur: d * (1 + over) * T,
  };
}
