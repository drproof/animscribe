// `poses`: eine Tabelle aus Schlüsselposen, dazu Schritte. Die Zeit dazwischen füllt das Tool: Hüfte vor Brust vor Hand, Ausholen, Gewicht
// auf den Standfuß, Schulterblätter, nachschwingende Handgelenke. An den Schlüsselzeiten stehen die angegebenen Werte.
// Eine Zeile meint, was `path` ausgibt: cm und Grad. Hände zählen ab der Schulter in Blickrichtung der Hüfte.
import { pureRows, worded } from './words.js';
import { apart as meshGap } from './expect.js';
import { figAngles, nearLimits } from './joints.js';
import {
  USE,
  phases,
  skinAt,
  handIds,
  kneeIds,
  kneeSize,
  bodySpot,
  partSpot,
  flatHand,
  flatFingers,
  restsOnHead,
} from './touch.js';
import {
  D,
  add,
  sub,
  mul,
  dot,
  cross,
  len,
  dist,
  norm,
  mix,
  lerp,
  clamp,
  slerp,
  qmul,
  qinv,
  qnorm,
  qrot,
  qaxis,
  qfromto,
  qframe,
  qang,
} from './math.js';

// Wohin der Ellbogen zeigt, wenn die Hand am eigenen Körper liegt: außen, hoch, vor
const POLE = [
  [/^(chest|belly|stomach|neck)$/, [0.35, -1, -0.1]],
  [/^(arm|shoulder|elbow)/, [0.6, -0.8, 0.2]],
  [/^(knee|leg)/, [0.9, 0.1, -0.6]],
];
// Beugt sich der Rumpf vor, hängt der Ellbogen trotzdem seitlich unten, statt hinter dem Rücken hochzustehen
const aside = (X, left, [x, y, z]) => {
  const lean = 1 - clamp(qrot(X, [0, 1, 0])[1], 0, 1);
  return add(qrot(X, [left * (x + 0.9 * lean), 0, z]), [0, y, 0]);
};
const t0t1 = (q, t) => t >= q.t0 && t <= q.t1;
const SWAY = { hips: 1, chest: 1, head: 1, 'hand.l': 1, 'hand.r': 1 },
  // Eine Hand am eigenen Körper stützt nichts
  ONBODY = /^(chest|belly|head|face|neck|hip|knee|arm|leg)\b/,
  LEG = by => dist(by['leg.l'].rest, by['knee.l'].rest) + dist(by['knee.l'].rest, by['foot.l'].rest),
  ARM = by => dist(by['arm.l'].rest, by['elbow.l'].rest) + dist(by['elbow.l'].rest, by['hand.l'].rest),
  Y = [0, 1, 0],
  ease = u => u * u * (3 - 2 * u),
  // Fährt ohne Ruck an und hält ohne Ruck: Ein Fuß, der mit `ease` losfuhr, hatte im ersten Bild schon seine volle Beschleunigung
  glide = u => u * u * u * (10 + u * (6 * u - 15)),
  // Der Weg eines Fußes nach oben und wieder herunter über einen Schritt von 0 bis 1: am höchsten bei 0,42. Er hebt sich ohne Ruck
  // und setzt zügig auf, damit er nicht dicht über dem Boden weiterfährt
  rise = u => Math.sin((Math.PI * 1.38 * u) / (1 + 0.38 * u)) ** (2 - 0.5 * u),
  bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)) ** 2),
  // turn + nach links, lean + nach vorn, tilt + zur linken Seite
  turned = ([turn, lean, tilt]) =>
    qmul(qmul(qaxis(Y, turn), qaxis([1, 0, 0], lean)), qaxis([0, 0, 1], -tilt)),
  angles = X => {
    const z = qrot(X, [0, 0, 1]),
      x = qrot(X, [1, 0, 0]),
      y = qrot(X, Y);
    return [Math.atan2(z[0], z[2]) / D, Math.asin(clamp(-z[1], -1, 1)) / D, -Math.atan2(x[1], y[1]) / D];
  },
  // Drehung als Achse mal Winkel, kurzer Weg
  spun = q => {
    const s = q[3] < 0 ? -1 : 1,
      v = [q[0] * s, q[1] * s, q[2] * s],
      l = len(v);
    return l < 1e-9 ? [0, 0, 0] : mul(v, (2 * Math.atan2(l, q[3] * s)) / D / l);
  },
  turnBy = v => (len(v) < 1e-9 ? [0, 0, 0, 1] : qaxis(norm(v), len(v)));

// So weit beugt sich der Rücken zwischen Becken und Brust, wenn eine Hand etwas erreichen soll, und so weit kippt danach das Becken mit
const BACK = 78,
  TIP = 35,
  // Diesen Teil der ersten Grade übernimmt das Becken, wenn es sich frei neigen kann
  SHARE = 0.7,
  // So weit neigt sich das Becken eines Knienden gegen die Senkrechte, weiter läge der Bauch im Oberschenkel
  KNELT = 30,
  // So tief drückt sich die Brust dabei höchstens in den vorderen Oberschenkel, in Körpergrößen von 1 m. `check` lässt dort 2,5 cm zu
  PRESS = 0.018,
  NECK = 90,
  // So viel der Neigung der Brust gleicht ein freier Arm aus. Ganz lotrecht hinge er wie ein Pendel ohne Schulter
  HANG = 0.85;
export const POSED = /^(at|face|hips|chest|head|hand\.[lr]|elbow\.[lr])$/;

// Dieselben Größen aus einer Haltung lesen: für den Steckbrief und als Anfang der Tabelle
export function poseValues(M, f) {
  const { by } = M,
    X = n => qmul(f.W[n.i], qinv(n.M)),
    P = n => f.p[n.i],
    chest = by.spine2 ?? by.spine1 ?? by.spine,
    out = { hips: [...mul(P(by.hips), 100), ...angles(X(by.hips))] },
    face = qinv(qaxis(Y, out.hips[3]));
  if (chest) out.chest = angles(X(chest));
  if (by.head) out.head = angles(X(by.head));
  for (const c of ['r', 'l'])
    if (by['hand.' + c]) out['hand.' + c] = mul(qrot(face, sub(P(by['hand.' + c]), P(by['arm.' + c]))), 100);
  // Ellbogenrichtung: nur bei gebeugtem Arm sichtbar, sonst zeigt sie, wohin er sich beugen würde
  for (const c of ['r', 'l'])
    if (by['hand.' + c]) {
      const [a, b, e] = ['arm.', 'elbow.', 'hand.'].map(k => P(by[k + c])),
        v = norm(sub(e, a)),
        side = sub(sub(b, a), mul(v, dot(sub(b, a), v))),
        sure = len(side) > 0.05 * dist(a, b),
        back = qrot(X(by['arm.' + c]), [0, 0, -1]);
      out['elbow.' + c] = qrot(face, norm(sure ? side : sub(back, mul(v, dot(back, v)))));
    }
  for (const c of ['r', 'l'])
    if (by['foot.' + c]) {
      const p = P(by['foot.' + c]);
      out['foot.' + c] = [100 * p[0], 100 * p[2], angles(X(by['foot.' + c]))[0]];
    }
  return out;
}

// Weiche Kurve durch alle Schlüssel, ohne über sie hinauszuschießen
function curve(K) {
  const n = K.length,
    h = K.slice(1).map((k, i) => k.t - K[i].t),
    d = K.slice(1).map((k, i) => k.v.map((v, c) => (v - K[i].v[c]) / h[i])),
    m = K.map((k, i) =>
      k.v.map((_, c) => {
        if (i === 0 || i === n - 1) return 0;
        const a = d[i - 1][c],
          b = d[i][c];
        if (a * b <= 0) return 0;
        const u = 2 * h[i] + h[i - 1],
          w = h[i] + 2 * h[i - 1];
        return (u + w) / (u / a + w / b);
      }),
    );
  return (t, warp) => {
    if (t <= K[0].t) return K[0].v;
    if (t >= K[n - 1].t) return K[n - 1].v;
    let i = 0;
    while (K[i + 1].t < t) i++;
    let u = (t - K[i].t) / h[i];
    if (warp) u = warp(u, K[i].t, K[i + 1].t);
    const a = 2 * u ** 3 - 3 * u * u + 1,
      b = u ** 3 - 2 * u * u + u,
      c = -2 * u ** 3 + 3 * u * u,
      e = u ** 3 - u * u;
    return K[i].v.map((v, k) => a * v + b * h[i] * m[i][k] + c * K[i + 1].v[k] + e * h[i] * m[i + 1][k]);
  };
}

// base: Haltung, in der alles bleibt, was die Tabelle nicht nennt. poseAt(name) liefert andere Haltungen mit Namen.
// under: Bilder einer fertigen Bewegung. Dann ändert die Tabelle nur sie: Jeder Wert ist der Unterschied zur Bewegung an dieser Stelle.
export function posedFrames(M, clip, poseAt, fail, tune = {}, over = null) {
  const { nodes, by, scale } = M,
    { rows, steps: given, ln } = clip.poses,
    fill = over ? 0 : clip.poses.fill,
    // `idle+0,22` ist dieselbe Haltung, 22 cm weiter vorn
    place = name => /^(.*?)(?:\+(-?[\d.]+),(-?[\d.]+))?$/.exec(name),
    // Beginnt die Tabelle nicht mit einer Haltung, steht die Figur am Anfang ruhig da
    named = rows[0].name ? [rows[0]] : [],
    base = over ? over.frames[0] : poseAt(named[0] && place(named[0].name)[1], named[0]?.ln ?? ln),
    rest = poseValues(M, base),
    keys = {},
    chest = by.spine2 ?? by.spine1 ?? by.spine,
    spine = ['spine', 'spine1', 'spine2'].map(k => by[k]).filter(Boolean),
    s = scale;
  const frameOf = t =>
      clamp(Math.round((t / clip.dur) * (over?.frames.length - 1)), 0, over?.frames.length - 1),
    seen = [],
    // Dieselben Größen aus der Bewegung selbst
    valuesAt = i => (seen[i] ??= poseValues(M, over.frames[i]));
  if (over) {
    const gap = (v, w, k) =>
      v.map((x, i) =>
        (k === 'hips' && i < 3) || /^(hand|elbow)/.test(k) ? x - w[i] : ((x - w[i] + 540) % 360) - 180,
      );
    for (const r of rows) {
      if (r.t > clip.dur + 0.01) fail(r.ln, `the motion is only ${+clip.dur.toFixed(2)}s long`);
      const now = valuesAt(frameOf(r.t)),
        want = r.words ? worded(M, now, r, { at: [0, 0], face: 0 }) : {};
      for (const [k, v] of Object.entries(r.v)) want[k] = [...v, ...(now[k] ?? []).slice(v.length)];
      for (const [k, v] of Object.entries(r.plus ?? {}))
        want[k] = (want[k] ?? now[k]).map((x, i) => x + (v[i] ?? 0));
      r.gap = Object.fromEntries(
        Object.entries(want)
          .filter(([k]) => now[k])
          .map(([k, v]) => [k, gap(v, now[k], k)]),
      );
      if (r.hold) r.gap = { ...rows[rows.indexOf(r) - 1]?.gap, ...r.gap };
    }
    // Was eine Zeile nicht nennt, ist dort wie in der Bewegung
    for (const k of new Set(rows.flatMap(r => Object.keys(r.gap)))) {
      if (rows.every(r => (r.gap[k] ?? []).every(v => Math.abs(v) < 0.01))) continue;
      const none = rest[k].map(() => 0);
      keys[k] = rows.map(r => ({ t: r.t, v: r.gap[k] ?? none }));
      if (rows[0].t > 0) keys[k].unshift({ t: 0, v: none });
      if (rows.at(-1).t < clip.dur - 1e-3) keys[k].push({ t: clip.dur, v: none });
    }
  }
  // Zeilen in Kurven umsetzen. Was in einer Angabe hinten fehlt, bleibt wie in der Ausgangshaltung
  const add1 = (k, t, v) => (keys[k] ??= []).push({ t, v });
  const state = { at: [0, 0], face: 0 },
    touch = phases(rows, clip.dur),
    kneels = touch.filter(q => /^knee/.test(q.limb)),
    props = touch.filter(q => /^hand/.test(q.limb)),
    // Lag eine Hand in der Bewegung darunter am Kopf, bleibt sie dort, auch wenn Kopf und Brust sich jetzt anders bewegen.
    // Wer für die Hand selbst Zahlen schreibt, meint es anders
    kept = over ? restsOnHead(M, over) : [],
    kneeR = {},
    kneeMore = {},
    THIGH = c => dist(by['leg.' + c].rest, by['knee.' + c].rest),
    SHIN = c => dist(by['knee.' + c].rest, by['foot.' + c].rest),
    // Beim Knien steht der Fuß auf den Zehen
    TOES = 72;
  // `head` heißt: dort am Kopf, wo sie schon lag. Ein genauer Ort wie `head.top` geht vor
  for (const q of props)
    if (q.to === 'head') q.keep = kept.find(k => k.side === q.side && k.a < q.b && k.b > q.a);
  for (const q of props)
    for (const k of kept) {
      // Ein genauer Ort am Kopf gilt so lange, wie die Bewegung darunter die Hand dort hält, nicht nur bis zur letzten Zeile
      if (q.keep || k.side !== q.side || !/^(head|face)/.test(q.to) || k.a > q.t1 || k.b < q.t0) continue;
      q.a = Math.max(Math.min(q.a, k.a), Math.min(q.a, q.t0 + 0.14));
      q.t0 = Math.max(0, Math.min(q.t0, q.a - 0.2));
      q.b = Math.min(Math.max(q.b, k.b), Math.max(q.b, q.t1));
      q.t1 = Math.min(clip.dur, Math.max(q.t1, q.b + 0.22));
    }
  for (const k of kept) {
    const own = [
        { t: 0, v: 0 },
        ...rows.map(r => ({
          t: r.t,
          v: ['hand.', 'elbow.'].some(n => r.gap[n + k.side]?.some(v => Math.abs(v) > 0.5)) ? 1 : 0,
        })),
        { t: clip.dur, v: 0 },
      ],
      free = t => {
        const i = Math.max(
            1,
            own.findIndex(q => q.t >= t),
          ),
          [a, b] = [own[i - 1], own[i]];
        return 1 - lerp(a.v, b.v, ease(clamp((t - a.t) / (b.t - a.t || 1), 0, 1)));
      },
      ramp = 0.18,
      // Wo eine Zeile dieser Hand selbst einen Platz gibt, hält der alte nicht mehr
      written = props.filter(x => x.side === k.side && !x.auto),
      q = {
        limb: k.limb,
        side: k.side,
        to: 'head',
        auto: true,
        keep: k,
        a: k.a,
        b: k.b,
        t0: Math.max(0, k.a - ramp),
        t1: Math.min(clip.dur, k.b + ramp),
        w: t =>
          free(t) *
          written.reduce((v, x) => v * (1 - x.w(t)), 1) *
          ease(clamp((t - k.a) / ramp + 1, 0, 1)) *
          ease(clamp((k.b - t) / ramp + 1, 0, 1)),
      };
    props.push(q);
    touch.push(q);
  }
  if (over && kneels.length)
    fail(
      kneels[0].ln,
      'a knee on the floor needs its own poses, not a motion below: take the motion line out',
    );
  for (const q of kneels) kneeR[q.side] ??= kneeSize(M, q.side);
  for (const r of over ? [] : rows) {
    const [, name, dx, dz] = r.name ? place(r.name) : [];
    let own = name && poseValues(M, named[0] && name === place(named[0].name)[1] ? base : poseAt(name, r.ln));
    if (dx) own.hips = own.hips.map((v, i) => v + (i === 0 ? +dx : i === 2 ? +dz : 0));
    if (dx) state.at = [+dx, +dz];
    if (r.hold) own = Object.fromEntries(Object.keys(keys).map(k => [k, keys[k].at(-1).v]));
    else own ??= worded(M, rest, r, state);
    r.place = { at: [...state.at], face: state.face };
    const now = Object.fromEntries(Object.entries(own).filter(([k, v]) => v && !/^foot/.test(k)));
    // Eigene Zahlen zählen ab dort, wohin `at` und `face` die Figur gebracht haben
    for (const [k, v] of Object.entries(r.v ?? {})) {
      if (k === 'at' || k === 'face') continue;
      const full = now[k] ?? rest[k] ?? [0, 0, 0];
      if (v.length > full.length) fail(r.ln, `${k} takes ${full.length} numbers`);
      const w = [...v];
      if (k === 'hips') {
        const [x, , z] = qrot(qaxis(Y, state.face), [v[0], 0, v[2] ?? 0]);
        w[0] = state.at[0] + x;
        if (v.length > 2) w[2] = state.at[1] + z;
        if (v.length > 3) w[3] += state.face;
      } else if (k === 'chest' || k === 'head') w[0] += state.face;
      now[k] = [...w, ...full.slice(v.length)];
    }
    for (const [k, v] of Object.entries(r.plus ?? {})) {
      const from = now[k] ?? keys[k]?.at(-1).v ?? rest[k];
      if (!from) fail(r.ln, `this figure has no ${k}`);
      // Vor und zur Seite meint immer die Figur, auch wenn sie sich gedreht hat
      const by = k === 'hips' ? qrot(qaxis(Y, state.face), [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0]) : v;
      now[k] = from.map((x, i) => x + (by[i] ?? v[i] ?? 0));
    }
    if (kneels.length && r.on && now.hips) kneelRow(r, now);
    for (const [k, v] of Object.entries(now)) add1(k, r.t, v);
  }
  // Knie am Boden: Die Hüfte steht so hoch, wie der Oberschenkel lang ist. Wer sie tiefer haben will, setzt sich nach hinten
  function kneelRow(r, now) {
    const L = kneels.filter(q => r.on[q.limb] && r.t >= q.a - 1e-6 && r.t <= q.b + 1e-6);
    if (!L.length) return;
    const v = now.hips,
      turn = v[3] - rest.hips[3],
      fwd = qrot(qaxis(Y, turn), [0, 0, 1]),
      joint = c => {
        const d = qrot(qinv(base.W[by.hips.i]), sub(base.p[by['leg.' + c].i], base.p[by.hips.i]));
        return qrot(qmul(turned(v.slice(3)), by.hips.M), d);
      },
      c = L[0].side,
      T = THIGH(c),
      top = kneeR[c] + 0.998 * T - joint(c)[1],
      // Reicht die Stützhand sonst nicht hinunter, setzt sich die Figur etwas tiefer
      lower = r.on['hand.l']?.to === 'floor' || r.on['hand.r']?.to === 'floor' ? (tune.lower ?? 0) : 0,
      drop =
        clamp(
          r.v?.hips?.[1] !== undefined ? top - v[1] / 100 : (rest.hips[1] - v[1]) / 100,
          // Die Hüfte steht etwas hinter den Knien, sonst fiele die Figur nach vorn
          (L.length > 1 ? 0.03 : 0.004) * T,
          0.72 * T,
        ) + lower,
      back = Math.sqrt(T * T - (T - drop) ** 2);
    now.hips = v.map((x, i) => (i === 1 ? 100 * (top - drop) : x));
    for (const q of L) {
      if (q.foot) continue;
      const o = joint(q.side),
        K = add([v[0] / 100 + o[0], kneeR[q.side], v[2] / 100 + o[2]], mul(fwd, back)),
        n = by['foot.' + q.side],
        lever = qrot(qaxis(Y, turn), ballOf(q.side)),
        up = qrot(qaxis(qrot(qaxis(Y, turn), [1, 0, 0]), TOES), lever),
        high = base.p[n.i][1] + lever[1] - up[1],
        E = sub(K, mul(fwd, Math.sqrt(Math.max(0.01 * SHIN(c) ** 2, SHIN(c) ** 2 - (high - kneeR[c]) ** 2)))),
        flat = sub(add(E, up), lever);
      q.foot = [100 * flat[0], 100 * flat[2], rest['foot.' + q.side][2] + turn];
    }
  }
  function ballOf(c) {
    const ball = by['toe.' + c],
      n = by['foot.' + c];
    return ball ? sub(base.p[ball.i], base.p[n.i]) : [0, -0.05 * s, 0.1 * s];
  }
  // Vor und nach dem Knien geht es aufrecht weiter: Hinknien und Aufstehen dauern nicht länger, nur weil die nächste Zeile weit weg ist
  for (const q of kneels)
    for (const [t, own, up] of [
      [q.t0, 1, 0],
      [q.t1, 0, 1],
    ])
      for (const k of kneels.some(o => o !== q && t >= o.t0 && t <= o.t1) ? [] : ['hips', 'chest', 'head']) {
        const K = keys[k],
          i = K?.findIndex(x => x.t > t) ?? -1;
        if (i < 1 || t - K[i - 1].t < 0.15 || K[i].t - t < 0.15) continue;
        const [a, b] = [K[i - 1], K[i]],
          u = (t - a.t) / (b.t - a.t),
          to = up ? b : a;
        if (own ? Math.abs(b.t - q.a) > 0.7 * (q.a - q.t0) : a.t < q.b - 0.7 * (q.t1 - q.b)) continue;
        K.splice(i, 0, {
          t,
          v: a.v.map((v, j) =>
            (k === 'hips' ? j === 0 || j === 2 || j === 3 : j === 0) ? v + u * (b.v[j] - v) : to.v[j],
          ),
        });
      }
  // Nur Spalten, in denen wirklich etwas steht. Eine Spalte, die später beginnt, hält bis dahin die Ausgangshaltung
  for (const k of over ? [] : Object.keys(keys)) {
    if (
      !rows.some(r => r.v?.[k] || r.plus?.[k]) &&
      keys[k].every(q => q.v.every((v, i) => Math.abs(v - rest[k][i]) < 0.01))
    )
      delete keys[k];
    else {
      keys[k].sort((a, b) => a.t - b.t);
      if (keys[k][0].t > 0 && rest[k]) keys[k].unshift({ t: 0, v: rest[k] });
    }
  }
  const C = Object.fromEntries(Object.entries(keys).map(([k, K]) => [k, curve(K)]));

  // Schnelle Abschnitte einer Hand sind Schläge, Stiche, Risse
  const defense = rows.filter(r => r.words?.some(w => ['cover', 'recoil'].includes(w.word)));
  const blows = [];
  for (const c of ['r', 'l']) {
    const K = keys['hand.' + c];
    if (!K || !fill) continue;
    for (let i = 0; i + 1 < K.length; i++) {
      const dt = K[i + 1].t - K[i].t,
        at = k => {
          // Weg der Hand im Raum: Schulter dreht mit Hüfte und Brust
          const turn = (C.chest?.(K[k].t) ?? rest.chest ?? [0])[0];
          return add(qrot(qaxis(Y, turn), [c === 'r' ? -15 * s : 15 * s, 0, 0]), K[k].v);
        },
        v = dist(at(i), at(i + 1)) / 100 / dt,
        before = i ? dist(at(i - 1), at(i)) / 100 / (K[i].t - K[i - 1].t) : 0;
      if (defense.some(r => Math.abs(r.t - K[i + 1].t) < 1e-5)) continue;
      if (dt < 0.35 && v > 2.4 * Math.sqrt(s) && v > 1.5 * before)
        blows.push({ c, a: K[i].t, b: K[i + 1].t });
    }
  }
  const hit = (a, b) => blows.find(q => Math.min(b, q.b) - Math.max(a, q.a) > 0.5 * (b - a)),
    // Von innen nach außen: Die Hüfte geht voran, die Hand kommt zuletzt und wird bis zum Treffer schneller
    lead = (k, channel) => (u, a, b) => {
      // Preserve keyed poses and tangents. Offset the phases only between keys.
      const style = clip.poses.style;
      // Wer müde vom Knie aufsteht, hebt den Kopf zuletzt
      if (style === 'weary' && channel === 'head' && fill && kneels.some(q => a >= q.b - 1e-6 && a < q.t1))
        return u - 0.19 * Math.min(1, fill) * 16 * (u * (1 - u)) ** 2;
      // Do not retime the release of a planted knee or a load-bearing hand.
      if (style && style !== 'natural' && touch.some(q => a >= q.b - 1e-6 && a < q.t1)) return u;
      if (fill && style && style !== 'natural' && !hit(a, b)) {
        const part =
          channel === 'head'
            ? 0
            : channel === 'hips'
              ? 1
              : channel === 'chest'
                ? 2
                : channel.endsWith('.l')
                  ? 3
                  : 4;
        const byStyle = {
          urgent: [0.12, 0.06, 0.02, 0.1, -0.04],
          weary: [-0.09, 0.1, 0.04, -0.05, -0.13],
          steady: [0.05, 0.08, 0.04, 0.01, -0.02],
        };
        return u + 16 * byStyle[style][part] * Math.min(1, fill) * (u * (1 - u)) ** 2;
      }
      const q = hit(a, b);
      if (q) return u + 16 * k * fill * (u * (1 - u)) ** 2;
      // Auch ohne Schlag bricht nichts gleichzeitig auf: Der Blick geht voran, dann die Hüfte, die Hände kommen zuletzt in Fahrt.
      // Angekommen wird zur Zeit der Zeile, und was aufliegt oder kniet, löst sich im eigenen Takt
      if (!fill || over || b - a < 0.2 || touch.some(q => a < q.t1 + 1e-6 && b > q.t0 - 1e-6)) return u;
      // Wer geht, dessen Hüfte gibt den Schritten den Takt und bleibt, wie sie ist
      const at = t => keys.hips?.find(k => Math.abs(k.t - t) < 1e-6)?.v,
        [A, B] = [at(a), at(b)],
        walks = A && B && Math.hypot(B[0] - A[0], B[2] - A[2]) > 10 * s;
      if (walks && channel === 'hips') return u;
      const first = { head: 0.07, hips: 0.05, chest: 0.015 }[channel] ?? (/^hand/.test(channel) ? -0.055 : 0);
      return u + 16 * first * Math.min(1.5, fill) * (u * (1 - u)) ** 2;
    },
    LEAD = { hips: 0.13, chest: 0.05, head: 0.08 };
  let gait = null;
  // Über ein paar Hundertstel gemittelt, damit sich auch die Beschleunigung nicht sprunghaft ändert
  const value = (k, t) => {
      if (over) {
        if (!C[k] && k !== 'hips') return null;
        const now = valuesAt(frameOf(t))[k],
          d = C[k]?.(t);
        return d ? now.map((v, i) => v + d[i]) : now;
      }
      if (!C[k] && !(gait && /^hand/.test(k) && rest[k])) return null;
      const g = Math.min(k === 'hand.r' || k === 'hand.l' ? 0.012 : 0.02, t / 2, (clip.dur - t) / 2);
      const now = t => (gait ? gait(k, C[k] ? raw(k, t) : rest[k], t) : raw(k, t));
      if (g < 1e-4) return now(t);
      const L = [-2, -1, 0, 1, 2].map(i => now(t + i * g));
      return L[2].map((_, j) => (L[0][j] + 3 * L[1][j] + 4 * L[2][j] + 3 * L[3][j] + L[4][j]) / 12);
    },
    raw = (k, t) => {
      let v = C[k](t, lead(LEAD[k] ?? -0.1, k));
      if (!fill) return v;
      // Give a defensive hand room to clear the face before settling overhead.
      if (k.startsWith('hand.') && clip.poses.style && clip.poses.style !== 'natural') {
        const d = defense.find(r => r.t >= t);
        if (d) {
          const a = rows[rows.indexOf(d) - 1]?.t;
          const sign = k.endsWith('.l') ? 1 : -1;
          if (a != null && t > a && d.t > a) {
            const arc = { urgent: 12, weary: 6, steady: 9 }[clip.poses.style] * s * bump(t, a, d.t);
            v = [v[0] + sign * arc, v[1], v[2] + arc * 0.6];
          }
        }
      }
      for (const q of blows) {
        const K = keys[k],
          [A, B] = [C[k](q.a), C[k](q.b)],
          go = sub3(B, A),
          own = k === 'hand.' + q.c;
        // Von hinten nach vorn schwingt die Hand im Bogen außen am Körper vorbei, nicht geradeaus durch die Hüfte
        if (own) {
          const arm = 100 * ARM(by),
            round =
              (tune.round ?? 0.2) * arm * Math.min(1, Math.hypot(...go) / arm) * bump(t, q.a, q.b) * fill;
          v = [v[0] + (q.c === 'l' ? 1 : -1) * round, v[1] + round, v[2]];
        }
        // Fehlt das Ausholen in der Tabelle, geht der Körper vorher kurz in die Gegenrichtung
        const prev = C[k](Math.max(0, q.a - 0.2)),
          back = sub3(A, prev),
          size = Math.hypot(...go) || 1,
          already = -back.reduce((x, w, i) => x + w * go[i], 0) / size / size;
        if (already < 0.15 && q.a > 0.12)
          v = v.map((w, i) => w - 0.13 * fill * go[i] * bump(t, Math.max(0, q.a - 0.24), q.a + 0.04));
        // Nach dem Treffer schwingen Brust, Kopf und freie Hand aus
        const next = K.find(x => x.t > q.b + 1e-6)?.t ?? clip.dur,
          room = Math.min(0.5, next - q.b);
        if (!own && k !== 'hips' && t > q.b && room > 0.1 && t < q.b + room) {
          const x = t - q.b;
          v = v.map(
            (w, i) =>
              w +
              0.09 *
                fill *
                go[i] *
                Math.exp(-x / 0.12) *
                Math.sin((2 * Math.PI * x) / 0.42) *
                (1 - ease(x / room)),
          );
        }
      }
      return v;
    };

  // Ohne eine einzige step-Zeile setzt das Tool die Schritte selbst: Die Füße folgen dem Weg der Hüfte
  const steps = !C.hips ? given : given.length ? [...given, ...autoSteps(given)] : autoSteps();
  // given: eigene Schritte. Dann kommt nur dazu, was ein kniendes Bein noch braucht
  function autoSteps(given) {
    const out = [],
      at = t => {
        const h = value('hips', t);
        return { x: h[0], z: h[2], turn: h[3] - rest.hips[3] };
      },
      // Platz jedes Fußes unter einer Hüfte, die so steht wie am Anfang
      home = (c, h, t = -1, wide = 1) => {
        const L = kneels.filter(q => t >= q.a - 1e-6 && t <= q.b + 1e-6),
          own = L.find(q => q.side === c);
        if (own) return own.foot;
        if (L.length) {
          // Der andere Fuß steht vorn auf. Passt er schon ungefähr, bleibt er stehen
          const f = qrot(qaxis(Y, h.turn), [0, 0, 1]),
            side = qrot(qaxis(Y, h.turn), [c === 'l' ? 1 : -1, 0, 0]),
            wide = Math.abs(rest['foot.' + c][0] - rest.hips[0]),
            d = [now[c][0] - h.x, 0, now[c][1] - h.z],
            T = 100 * THIGH(c),
            ahead = clamp(dot(d, f), 0.55 * T, 1.2 * T),
            aside = clamp(dot(d, side), 0.8 * wide, wide + 8 * s),
            to = add(mul(f, ahead), mul(side, aside));
          return [h.x + to[0], h.z + to[2], rest['foot.' + c][2] + h.turn];
        }
        const o = rest['foot.' + c],
          d = qrot(qaxis(Y, h.turn), [wide * (o[0] - rest.hips[0]), 0, o[1] - rest.hips[2]]);
        return [h.x + d[0], h.z + d[2], o[2] + h.turn];
      },
      leg = dist(by['leg.l'].rest, by['knee.l'].rest) + dist(by['knee.l'].rest, by['foot.l'].rest),
      stride = 55 * leg,
      // Wer schneller geht, macht längere Schritte, nicht nur mehr davon
      pace = p =>
        100 *
        leg *
        clamp(1.25 * Math.sqrt(p.way / 100 / Math.max(0.1, p.b - p.a) / Math.sqrt(9.81 * leg)), 0.55, 0.85),
      now = { l: rest['foot.l'], r: rest['foot.r'] },
      gone = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.12 * leg * Math.abs(b[2] - a[2]);
    let last = 'l';
    // Abschnitte, in denen die Hüfte unterwegs ist, von Zeile zu Zeile
    const marks = kneels.flatMap(q => [q.a, q.b, q.t1]).filter(t => t > 0),
      K = [
        ...keys.hips,
        ...marks
          .filter(t => !keys.hips.some(k => Math.abs(k.t - t) < 1e-3))
          .map(t => ({ t, v: raw('hips', t) })),
      ].sort((a, b) => a.t - b.t),
      down = t =>
        kneels
          .filter(q => t >= q.a - 1e-3 && t <= q.b + 1e-3)
          .map(q => q.side + q.a)
          .join(),
      parts = [];
    // Gezählt wird ab der Haltung, in der die Füße zuletzt gepasst haben. So bleiben auch zwei halbe Drehungen nicht ohne Schritt
    let open = 0;
    for (let i = 0; i + 1 < K.length; i++) {
      const [a, b] = [K[open], K[i + 1]],
        way = Math.hypot(b.v[0] - a.v[0], b.v[2] - a.v[2]);
      if (down(K[i].t) !== down(b.t)) {
        // Hinunter setzt erst der Fuß zurück, dann sinkt das Knie. Hinauf hebt erst das vordere Bein, dann kommt der Fuß nach
        const less = down(b.t).length < down(K[i].t).length,
          t0 = kneels.find(q => Math.abs(q.a - b.t) < 1e-3)?.t0 ?? K[i].t,
          long = b.t - Math.max(t0, K[i].t);
        parts.push({
          a: less ? b.t - (way > stride ? 0.8 : 0.62) * long : b.t - long,
          b: less ? b.t - 0.02 * long : b.t - (way > stride ? 0.2 : 0.36) * long,
          end: b.t,
          way,
          dir: [b.v[0] - a.v[0], b.v[2] - a.v[2]],
          kneel: true,
        });
        open = i + 1;
        continue;
      }
      if (given) continue;
      if (way < 12 * leg && Math.abs(b.v[3] - a.v[3]) < 50) continue;
      // Wer gerade ausholt, dreht sich auf den Füßen, die Schritte kommen erst mit dem Schlag
      const near = K[i],
        turnsOnly =
          Math.hypot(b.v[0] - near.v[0], b.v[2] - near.v[2]) < 14 * leg && Math.abs(b.v[3] - near.v[3]) < 60;
      if (K[i + 2] && turnsOnly && hit(b.t, K[i + 2].t)) continue;
      // Was davor stillstand, gehört nicht zum Weg
      let from = open;
      while (
        from < i &&
        Math.hypot(K[from + 1].v[0] - a.v[0], K[from + 1].v[2] - a.v[2]) < 4 * leg &&
        Math.abs(K[from + 1].v[3] - a.v[3]) < 12
      )
        from++;
      open = i + 1;
      const p = parts.at(-1),
        dir = [b.v[0] - a.v[0], b.v[2] - a.v[2]],
        t0 = K[from].t,
        blow = !!hit(K[i].t, b.t),
        same = p && !p.kneel && p.b === t0 && !blow && !p.blow && dir[0] * p.dir[0] + dir[1] * p.dir[1] > 0;
      if (same) Object.assign(p, { b: b.t, way: p.way + way });
      else parts.push({ a: blow ? K[i].t : t0, b: b.t, way, dir, blow });
    }
    for (const p of parts) {
      const end = at(p.end ?? p.b);
      // Wo eigene Schritte die Füße inzwischen hingestellt haben
      for (const c of given ? ['l', 'r'] : []) {
        const q = given.filter(q => q.foot === 'foot.' + c && q.to && q.b <= p.b + 1e-6).at(-1);
        if (q && !(now[c].t > q.b))
          now[c] = Object.assign([q.to[0], q.to[1], q.to[2] ?? now[c][2]], { t: q.b });
      }
      const need = c => gone(now[c], home(c, end, p.end)),
        final = p === parts.at(-1),
        spin = end.turn - at(p.a).turn,
        // Seitwärts geht der Fuß voran, zu dessen Seite es geht, und der andere rückt nur nach
        left = p.dir[0] * Math.cos(end.turn * D) - p.dir[1] * Math.sin(end.turn * D),
        ahead = p.dir[0] * Math.sin(end.turn * D) + p.dir[1] * Math.cos(end.turn * D),
        aside = !p.blow && !p.kneel && Math.abs(left) > 1.2 * Math.abs(ahead) && Math.abs(left) > 12 * leg,
        // Ein Ausfallschritt ist ein einziger, sonst geht jeder Fuß mit
        // Ein Schritt braucht seine Zeit. Ist sie knapp, werden es weniger und weitere Schritte, kein Trippeln
        room = Math.max(2, Math.floor((p.b - p.a) / (0.2 * Math.sqrt(s)) + 1e-6)),
        three = Math.abs(spin) > 100 && room <= 3,
        n = p.kneel
          ? Math.max(1, Math.ceil(p.way / (1.3 * stride)) + (Math.min(need('l'), need('r')) > 0.2 * stride))
          : p.blow || p.b - p.a < 0.3
            ? 1
            : aside
              ? Math.min(2 * Math.max(1, Math.ceil(p.way / (0.75 * stride))), 2 * Math.floor(room / 2))
              : Math.min(
                  // Beim Umdrehen gehen die Füße paarweise. Reicht die Zeit nur für drei Schritte, tritt der erste Fuß zur Seite heraus,
                  // der zweite dreht an seinen Platz und der erste schließt auf: Zwei Schritte allein gingen durcheinander hindurch
                  Math.abs(spin) > 35 ? (three ? 3 : 2 * Math.floor(room / 2)) : room,
                  Math.max(
                    2,
                    Math.ceil(p.way / pace(p)) + 1,
                    2 * Math.ceil(Math.abs(spin) / 80),
                    Math.round((p.b - p.a) / (0.62 * Math.sqrt(s))),
                  ),
                ),
        back = p.dir[1] * Math.cos(end.turn * D) + p.dir[0] * Math.sin(end.turn * D) < 0;
      // Der Fuß beginnt, der den weiteren Weg hat, sonst der andere als zuletzt
      let first =
        Math.abs(need('l') - need('r')) > 0.15 * stride
          ? need('l') > need('r')
            ? 'l'
            : 'r'
          : last === 'l'
            ? 'r'
            : 'l';
      // Beim Umdrehen geht der Fuß voran, zu dessen Seite es geht, sonst kreuzen sich die Beine
      if (Math.abs(spin) > 35 && !p.blow) first = spin > 0 ? 'l' : 'r';
      if (aside) first = left > 0 ? 'l' : 'r';
      // Ein Plan: wer beginnt, wie viele Schritte, wie breit unterwegs
      const plan = (c, n, wider) => {
          const long = (p.b - p.a) / n,
            keep = { ...now },
            L = [];
          let was = last;
          for (let k = 0; k < n; k++) {
            const a = p.a + k * long,
              b = a + long,
              rest = n - 1 - k,
              // Einen halben Schritt vor der Hüfte aufsetzen: Mitten im Stand geht sie über den Fuß. Einen ganzen Schritt voraus
              // reichte das Bein nicht und die Hüfte sackte bei jedem Schritt tief ab. Die letzten beiden Schritte schließen auf
              t = aside
                ? p.a + ((p.b - p.a) * 2 * Math.ceil((k + 1) / 2)) / n
                : p.blow || (rest < 2 && (final || n > 1))
                  ? p.b
                  : n === 3 && Math.abs(spin) > 100
                    ? p.a + (2 / 3) * (p.b - p.a)
                    : Math.min(p.b, b + 0.5 * long),
              // Wer sich am Ort umdreht, tritt unterwegs breiter, sonst steigt ein Fuß auf den anderen
              to =
                p.kneel && rest < 2
                  ? home(c, end, p.end)
                  : home(c, at(t), -1, rest >= 2 && !aside && p.way < 30 * leg ? wider : 1);
            if (p.blow) {
              const l = Math.hypot(...p.dir) || 1;
              to[0] += (0.3 * stride * p.dir[0]) / l;
              to[1] += (0.3 * stride * p.dir[1]) / l;
            }
            const busy = given?.some(q => q.foot === 'foot.' + c && q.a < b && q.b > a);
            if (busy) continue;
            if (
              gone(now[c], to) >
              (given || (p.kneel && !kneels.some(q => q.foot === to)) ? 0.2 : 0.06) * stride
            )
              L.push({
                foot: 'foot.' + c,
                a: a + (n > 1 ? 0.08 * long : 0),
                b: b - (n > 1 ? 0.08 * long : 0),
                to,
                back,
                ln,
                from: now[c],
                by: now[c === 'l' ? 'r' : 'l'],
              });
            now[c] = given ? Object.assign([...to], { t: b }) : to;
            was = c;
            c = c === 'l' ? 'r' : 'l';
          }
          const got = { ...now };
          Object.assign(now, keep);
          return { L, now: got, last: was };
        },
        // Wie tief ein Plan die Füße ineinander stellt oder aneinander vorbei durch den anderen führt, in cm
        sole = q => {
          const d = [Math.sin(q[2] * D), Math.cos(q[2] * D)];
          return [
            [q[0] - 6 * s * d[0], q[1] - 6 * s * d[1]],
            [q[0] + 17 * s * d[0], q[1] + 17 * s * d[1]],
          ];
        },
        gap = ([a, b], [c, d]) => {
          // Abstand zweier Strecken am Boden, an ein paar Punkten gemessen
          const P = (u, [x, y], [X, Y]) => [x + u * (X - x), y + u * (Y - y)],
            near = (o, [x, y], [X, Y]) => {
              const l = (X - x) ** 2 + (Y - y) ** 2,
                u = l ? clamp(((o[0] - x) * (X - x) + (o[1] - y) * (Y - y)) / l, 0, 1) : 0;
              return Math.hypot(o[0] - x - u * (X - x), o[1] - y - u * (Y - y));
            };
          return Math.min(
            ...[0, 0.25, 0.5, 0.75, 1].flatMap(u => [near(P(u, a, b), c, d), near(P(u, c, d), a, b)]),
          );
        },
        tight = 0.85 * Math.min(10 * s, gap(sole(rest['foot.l']), sole(rest['foot.r']))),
        cost = ({ L }) =>
          L.reduce(
            (sum, q) =>
              sum +
              Math.max(
                ...[0.25, 0.5, 0.75, 1].map(u =>
                  Math.max(0, tight - gap(sole(q.from.map((v, k) => v + u * (q.to[k] - v))), sole(q.by))),
                ),
              ),
            0,
          );
      let best = plan(first, n, Math.abs(spin) > 60 ? (three ? 2.4 : 1.9) : 1);
      // Stehen sich die Füße dabei im Weg, beginnt der andere Fuß, es gibt einen Schritt mehr oder der Stand wird breiter
      if (!given && !p.kneel && !p.blow && !aside && n > 1 && cost(best) > 1) {
        const other = first === 'l' ? 'r' : 'l',
          more = (p.b - p.a) / (n + 1) >= 0.16 * Math.sqrt(s) ? [n + 1] : [];
        for (const [c, m, w] of [
          [other, n, 1],
          [first, n, 1.9],
          [other, n, 1.9],
          ...more.flatMap(m => [
            [first, m, 1],
            [other, m, 1],
            [first, m, 1.9],
            [other, m, 1.9],
            [first, m, 2.4],
            [other, m, 2.4],
          ]),
        ]) {
          const q = plan(c, m, w);
          if (cost(q) < cost(best) - 0.5) best = q;
          if (cost(best) <= 1) break;
        }
      }
      for (const { from, by, ...q } of best.L) out.push(q);
      Object.assign(now, best.now);
      last = best.last;
    }
    // Ein gehetzter Schritt darf in die Ruhe danach hineinreichen
    const short = 0.26 * Math.sqrt(s);
    out.forEach((q, i) => {
      if (q.b - q.a < short && !hit(q.a, q.b))
        q.b = Math.max(
          q.b,
          Math.min(
            q.a + short,
            out[i + 1]?.a ?? clip.dur,
            out.slice(i + 1).find(x => x.foot === q.foot)?.a ?? clip.dur,
            clip.dur - 0.02,
          ),
        );
    });
    return out;
  }
  // Füße: stehen, bis ihr nächster Schritt beginnt
  const feet = Object.fromEntries(
    ['l', 'r'].map(c => {
      const n = by['foot.' + c];
      if (over)
        return [
          c,
          t => {
            const f = over.frames[frameOf(t)];
            return { p: f.p[n.i], W: f.W[n.i], pitch: 0, air: 0, turn: valuesAt(frameOf(t))['foot.' + c][2] };
          },
        ];
      const L = steps.filter(q => q.foot === 'foot.' + c).sort((a, b) => a.a - b.a),
        P0 = base.p[n.i],
        W0 = base.W[n.i],
        [x0, z0, y0] = rest['foot.' + c];
      for (let i = 1; i < L.length; i++)
        if (L[i].a < L[i - 1].b - 1e-6) fail(L[i].ln, `${n.name} is still in the step before`);
      return [
        c,
        t => {
          let at = [x0, z0, y0],
            lift = 0,
            pitch = 0,
            air = 0,
            heel = 0;
          for (const q of L) {
            if (t <= q.a) break;
            const to = q.to
                ? [q.to[0], q.to[1], q.to[2] ?? at[2]]
                : [x0 + (q.by?.[0] ?? 0), z0 + (q.by?.[1] ?? 0), y0],
              u = Math.min(1, (t - q.a) / (q.b - q.a)),
              far = Math.hypot(to[0] - at[0], to[1] - at[1]) / 100,
              // Erst löst sich die Ferse, dann schwingt der Fuß, kurz vor dem Aufsetzen wird er langsamer. Er fährt weich an und
              // hebt sich weich: Vorher sprang er im ersten Bild eines Schritts auf ein Zehntel seiner Höhe, und sein Weg nach vorn
              // begann und endete mit der vollen Beschleunigung
              go = glide(clamp((u - 0.05) / 0.89, 0, 1)),
              ahead = Math.sign(
                (to[0] - at[0]) * Math.sin(at[2] * D) + (to[1] - at[1]) * Math.cos(at[2] * D),
              );
            if (u < 1) {
              lift =
                ((q.up ??
                  // Wer müde ist, hebt die Füße kaum
                  (clip.poses.style === 'weary' ? 70 : 100) *
                    Math.min(0.03 * s + 0.12 * far + 0.0004 * s * Math.abs(to[2] - at[2]), 0.12 * s)) /
                  100) *
                rise(u);
              air = Math.sin(Math.PI * u);
              // Der Punkt, um den der Fuß rollt, wandert in der Luft vom Ballen zur Ferse (rückwärts umgekehrt). Vorher sprang er
              // hinüber, sobald sich die Neigung umkehrte, und das Fußgelenk verlor in einem Bild zwei Drittel seines Tempos
              heel = glide(clamp((u - 0.3) / 0.5, 0, 1));
              if (ahead < 0) heel = 1 - heel;
              // Ein sehr kurzer Schritt rollt weniger ab, sonst kippt der Fuß in einem Bild
              pitch =
                ahead *
                Math.min(1, far / (0.25 * s)) *
                clamp((q.b - q.a) / (0.32 * Math.sqrt(s)), 0.45, 1) *
                (24 * bump(u, 0, 0.7) - 14 * bump(u, 0.55, 1.1) * (1 - ease(clamp((u - 0.85) / 0.15, 0, 1))));
            }
            at = at.map((v, k) => v + (to[k] - v) * go);
            if (u < 1) break;
          }
          const turn = qaxis(Y, at[2] - y0),
            tilt = qaxis(qrot(qaxis(Y, at[2]), [1, 0, 0]), pitch),
            // Beim Abheben rollt der Fuß über den Ballen, beim Aufsetzen über die Ferse. Der Punkt am Boden bleibt dabei liegen
            lever = qrot(
              turn,
              mix(
                by['toe.' + c] ? sub(base.p[by['toe.' + c].i], P0) : qrot(qaxis(Y, y0), [0, -P0[1], 0.1 * s]),
                qrot(qaxis(Y, y0), [0, -P0[1], -0.03 * s]),
                heel,
              ),
            ),
            rolled = sub(lever, qrot(tilt, lever));
          return {
            p: [
              P0[0] + (at[0] - x0) / 100 + rolled[0],
              P0[1] + lift + rolled[1],
              P0[2] + (at[1] - z0) / 100 + rolled[2],
            ],
            W: qmul(turn, qmul(qaxis(qrot(qaxis(Y, y0), [1, 0, 0]), pitch), W0)),
            pitch,
            air,
            turn: at[2],
          };
        },
      ];
    }),
  );

  // Beim Gehen arbeitet der ganze Körper im Takt der Schritte: Becken gegen Schultern, Arme gegen Beine, auf und ab.
  // Steht das schon in der Tabelle, kommt entsprechend weniger dazu.
  if (fill && steps.length > 1) {
    const walks = [];
    for (const q of [...steps].sort((a, b) => a.a - b.a)) {
      if (blows.some(h => Math.min(q.b, h.b) - Math.max(q.a, h.a) > 0.3 * (q.b - q.a))) continue;
      const w = walks.at(-1);
      if (w && q.a - w.b < 0.35) Object.assign(w, { b: Math.max(w.b, q.b), n: w.n + 1 });
      else walks.push({ a: q.a, b: q.b, n: 1 });
    }
    const real = walks.filter(w => w.n > 1),
      leg = LEG(by),
      arm = ARM(by),
      // Bewegt die Tabelle eine Größe an dieser Stelle schon selbst hin und her? 1 = gar nicht, 0 = genug
      calm = (k, i, amp) => {
        if (!C[k]) return () => 1;
        const h = 0.4,
          at = t => raw(k, clamp(t, 0, clip.dur))[i],
          n = Math.ceil(clip.dur / 0.05),
          one = Array.from({ length: n + 1 }, (_, j) => {
            const t = j * 0.05;
            return clamp(1 - Math.abs(at(t) - (at(t - h) + at(t + h)) / 2) / amp, 0, 1);
          }),
          soft = one.map((_, j) => {
            const L = one.slice(Math.max(0, j - 5), j + 6);
            return L.reduce((a, b) => a + b, 0) / L.length;
          });
        return t => {
          const x = clamp(t / 0.05, 0, n - 1e-6),
            j = Math.floor(x);
          return soft[j] + (soft[j + 1] - soft[j]) * (x - j);
        };
      },
      w = {
        chest: calm('chest', 0, 9),
        hips: calm('hips', 3, 7),
        up: calm('hips', 1, 4 * leg),
        l: calm('hand.l', 2, 14 * arm),
        r: calm('hand.r', 2, 14 * arm),
        head: calm('head', 0, 6),
      };
    if (real.length)
      gait = (k, v, t) => {
        const q = real.find(q => t > q.a - 0.15 && t < q.b + 0.25);
        if (!q || !(k in SWAY)) return v;
        const on =
            ease(clamp((t - q.a + 0.15) / 0.35, 0, 1)) *
            ease(clamp((q.b + 0.25 - t) / 0.35, 0, 1)) *
            ease(clamp(t / 0.3, 0, 1)) *
            ease(clamp((clip.dur - t) / 0.3, 0, 1)) *
            fill,
          turn = (C.hips ? raw('hips', t) : rest.hips)[3],
          L = feet.l(t),
          R = feet.r(t),
          // Wie weit der linke Fuß vor dem rechten ist, in Beinlängen
          d = clamp(dot(sub(L.p, R.p), qrot(qaxis(Y, turn), [0, 0, 1])) / leg / 0.5, -1.2, 1.2),
          air = Math.max(L.air, R.air),
          side = L.air > R.air ? 1 : -1;
        if (k === 'chest')
          return [
            v[0] + 11 * d * on * w.chest(t),
            v[1] - 1.5 * air * on,
            v[2] - 2.5 * side * air * on * w.chest(t),
          ];
        if (k === 'hips')
          return [
            v[0],
            v[1] + 5 * leg * (air - 0.5) * on * w.up(t),
            v[2],
            v[3] - 6 * d * on * w.hips(t),
            v[4],
            v[5] + 3 * side * air * on * w.hips(t),
          ];
        if (k === 'head')
          return [
            v[0] + 5 * Math.sin((2 * Math.PI * (t - q.a)) / 1.9) * on * w.head(t),
            v[1] + 2.5 * (air - 0.5) * on,
            v[2],
          ];
        const c = k.at(-1),
          m = c === 'r' ? 1 : -1;
        return [v[0], v[1] + 5 * arm * d * m * on * w[c](t), v[2] + 17 * arm * d * m * on * w[c](t)];
      };
  }
  // Lagen zum Elternteil in der Ausgangshaltung
  const local = base =>
      nodes.map((n, i) => {
        const h = n.parent;
        return h < 0
          ? { q: base.W[i], d: base.p[i] }
          : { q: qmul(qinv(base.W[h]), base.W[i]), d: qrot(qinv(base.W[h]), sub(base.p[i], base.p[h])) };
      }),
    loc = local(base),
    own0 = loc,
    under = nodes.map((n, i) => {
      let k = i;
      while (k >= 0 && k !== by.hips.i) k = nodes[k].parent;
      return k >= 0;
    });
  // Zwei Knochen zum Ziel. Die Beugeebene geht durch pole.
  const limb = (c, L, O, target, pole) => {
      const [a, b, e] = L,
        r1 = sub(b.rest, a.rest),
        r2 = sub(e.rest, b.rest),
        L1 = len(r1),
        L2 = len(r2),
        to = sub(target, O),
        dd = clamp(len(to), Math.abs(L1 - L2) + 0.02 * L1, (L1 + L2) * 0.9985),
        t = norm(to),
        u = norm(sub(pole, mul(t, dot(pole, t)))),
        ca = clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1),
        el = add(mul(t, L1 * ca), mul(u, L1 * Math.sqrt(1 - ca * ca))),
        h = norm(cross(u, t)),
        hx = [b.sign[0], 0, 0];
      return [
        qframe(qrot(a.M, norm(r1)), hx, norm(el), h),
        qframe(qrot(b.M, norm(r2)), hx, norm(sub(mul(t, dd), el)), h),
      ];
    },
    armRule = (left, v) => [left * 0.45, -0.8 * v[2] - 0.2, 0.8 * v[1] - 0.2],
    LIMB = limbs(base, rest),
    limbs0 = LIMB;
  // Wie Arme und Beine in dieser Haltung gebeugt sind
  function limbs(base, rest) {
    const LIMB = {},
      X0 = n => qmul(base.W[n.i], qinv(n.M));
    for (const c of ['l', 'r'])
      for (const [kind, names] of [
        ['arm', ['arm', 'elbow', 'hand']],
        ['leg', ['leg', 'knee', 'foot']],
      ]) {
        const L = names.map(k => by[`${k}.${c}`]);
        if (L.some(n => !n)) continue;
        const left = c === 'l' ? 1 : -1,
          [A, B, E] = L.map(n => base.p[n.i]),
          root = kind === 'arm' ? X0(chest) : qaxis(Y, rest.hips[3]),
          v = norm(qrot(qinv(root), sub(E, A))),
          rule = kind === 'arm' ? armRule(left, v) : [0, 0, 1],
          flat = p => norm(sub(p, mul(v, dot(p, v)))),
          own = qrot(qinv(root), sub(B, A)),
          bent = len(sub(own, mul(v, dot(own, v)))) / dist(A, B),
          from = flat(rule),
          // In einer Bewegung darunter wechselt die Beugung von Bild zu Bild. Eine Schwelle ließ das fast gestreckte Knie dort in einem
          // Bild um 9° zur Seite springen: Bis es deutlich gebeugt ist, zählt deshalb mit, wohin der Oberschenkel nach vorn zeigt
          front = kind === 'leg' ? flat(qrot(qinv(root), qrot(X0(L[0]), [0, 0, 1]))) : from,
          to = over
            ? flat(mix(front, flat(own), ease(clamp((bent - 0.03) / 0.12, 0, 1))))
            : bent > 0.05
              ? flat(own)
              : from,
          swivel = Math.atan2(dot(cross(from, to), v), dot(from, to)) / D,
          X = limb(c, L, A, E, qrot(root, to));
        LIMB[kind + c] = {
          L,
          left,
          v,
          swivel,
          fix: [0, 1].map(k => qmul(qinv(X[k]), X0(L[k]))),
          end: qmul(qinv(X0(L[1])), base.W[L[2].i]),
          reach: dist(L[0].rest, L[1].rest) + dist(L[1].rest, L[2].rest),
        };
      }
    return LIMB;
  }

  const N = Math.max(2, Math.round(clip.dur * clip.fps)),
    times = Array.from({ length: N + 1 }, (_, i) => (i / N) * clip.dur),
    window = t => ease(clamp(t / 0.3, 0, 1)) * ease(clamp((clip.dur - t) / 0.3, 0, 1)),
    // Steht nur ein Fuß, geht das Gewicht vorher über ihn
    weight = t => {
      let d = [0, 0, 0];
      if (!fill) return d;
      for (const q of steps) {
        const w = bump(t, Math.max(0, q.a - 0.14), Math.min(clip.dur, q.b + 0.1)) * fill;
        if (!w) continue;
        const o = feet[q.foot === 'foot.l' ? 'r' : 'l'](t),
          h = value('hips', t) ?? rest.hips,
          side = qrot(qaxis(Y, h[3]), [1, 0, 0]),
          off = dot(sub(o.p, [h[0] / 100, 0, h[2] / 100]), side),
          far = Math.max(0, Math.abs(off) - 0.055 * s);
        // Bei einem schnellen Schritt bleibt das Gewicht eher zwischen den Füßen, für mehr ist keine Zeit
        d = add(
          d,
          mul(side, 0.45 * w * far * Math.sign(off) * clamp((q.b - q.a) / (0.4 * Math.sqrt(s)), 0.35, 1)),
        );
      }
      return d;
    };
  // Lebendige Füllung. Eine Tabelle nennt wenige Haltungen. Was dazwischen und beim Halten geschieht, folgt hier aus dem Körper selbst:
  // Er atmet, und nach Anstrengung schneller und tiefer. Im Stand wandert das Gewicht. Der Rumpf lehnt sich gegen Anfahren und Bremsen,
  // geht mit den Armen mit und hält gegen ihren Schwung. Nach schnellem Ankommen geben Hüfte, Brust und Kopf kurz nach.
  // Alles klein und über `fill`. An der ersten und letzten Haltung, an einer Haltung der Datei und wo eine Zeile die Brust selbst in Zahlen
  // nennt, bleibt es genau.
  const live = fill && !over && rest.chest ? alive() : null;
  function alive() {
    const n = times.length,
      dt = times[1],
      arm = 100 * ARM(by),
      soft = (L, sec) => {
        const r = Math.max(1, Math.round((2.5 * sec) / dt)),
          w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-0.5 * (((k - r) * dt) / sec) ** 2)),
          all = w.reduce((a, b) => a + b, 0);
        return L.map((_, i) => w.reduce((sum, x, k) => sum + x * L[clamp(i + k - r, 0, n - 1)], 0) / all);
      },
      H = times.map(t => value('hips', t) ?? rest.hips),
      chestAt = times.map(t => value('chest', t) ?? rest.chest),
      hands = {
        l: times.map(t => value('hand.l', t) ?? rest['hand.l']),
        r: times.map(t => value('hand.r', t) ?? rest['hand.r']),
      },
      speed = L =>
        L.map((v, i) =>
          i ? Math.hypot(v[0] - L[i - 1][0], v[1] - L[i - 1][1], v[2] - L[i - 1][2]) / dt / 100 : 0,
        ),
      vh = speed(H),
      vl = speed(hands.l),
      vr = speed(hands.r),
      knelt = times.map(t => Math.max(0, ...kneels.map(q => q.w(t)))),
      struck = soft(
        times.map(t => (blows.some(q => t > q.a - 0.25 && t < q.b + 0.3) ? 1 : 0)),
        0.05,
      ),
      // Haltungen der Datei werden genau getroffen, eigene Zahlen für die Brust auch
      pure = pureRows(rows),
      near = (L, wide) =>
        times.map(t => L.reduce((v, r) => v * ease(clamp((Math.abs(t - r.t) - 0.04) / wide, 0, 1)), 1)),
      free = near(
        rows.filter((r, i) => pure[i]),
        0.4,
      ),
      own = near(
        rows.filter(r => r.v?.chest || r.plus?.chest),
        0.2,
      ),
      // Zum Ende hin klingt es früh aus: Die letzten Zehntel stehen ruhig
      on = times.map(
        (t, i) => fill * ease(clamp(t / 0.3, 0, 1)) * ease(clamp((clip.dur - 0.1 - t) / 0.7, 0, 1)) * free[i],
      ),
      // Wer sich aufstützt, hält den Rumpf fest: Dort bleibt nur ein Viertel
      braced = times.map(
        t =>
          1 - 0.75 * Math.max(0, ...props.filter(q => !q.keep && !ONBODY.test(q.to ?? '')).map(q => q.w(t))),
      );
    // Atem: nach Anstrengung schneller und tiefer, klingt langsam ab
    let e = 0,
      phase = 0;
    const breath = times.map((_, i) => {
      const a = Math.min(1, vh[i] / (1.2 * s) + (vl[i] + vr[i]) / (6 * s));
      e += (a - e) * Math.min(1, dt / (a > e ? 0.7 : 2.5));
      phase += (2 * Math.PI * dt) / (3.4 - 1.4 * e);
      return (1 + 0.9 * e) * Math.sin(phase + 0.3 * Math.sin(phase));
    });
    // Im Stand wandert das Gewicht langsam von einem Bein aufs andere
    const seed = [...(clip.name ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7),
      still = soft(
        vh.map(v => (v < 0.04 * s ? 1 : 0)),
        0.3,
      ).map((v, i) => ease(clamp((v - 0.6) / 0.4, 0, 1)) * (1 - knelt[i])),
      sway = times.map(
        (t, i) =>
          (still[i] *
            (Math.sin((2 * Math.PI * t) / 5.7 + seed) +
              0.55 * Math.sin((2 * Math.PI * t) / 3.3 + 2.4 * seed))) /
          1.3,
      );
    // Gegen Anfahren und Bremsen lehnt sich der Körper, und zwar schon einen Augenblick vorher
    const px = soft(
        H.map(v => v[0]),
        0.07,
      ),
      pz = soft(
        H.map(v => v[2]),
        0.07,
      ),
      early = Math.round(0.06 / dt),
      accel = k => {
        const i = clamp(k + early, 1, n - 2),
          ax = (px[i + 1] - 2 * px[i] + px[i - 1]) / dt / dt / 100,
          az = (pz[i + 1] - 2 * pz[i] + pz[i - 1]) / dt / dt / 100,
          turn = H[i][3] * D;
        return [ax * Math.sin(turn) + az * Math.cos(turn), ax * Math.cos(turn) - az * Math.sin(turn)];
      },
      // Nur wo die Figur wirklich unterwegs ist und nichts aufliegt. Eine Haltung am Ort ist schon so gemeint, wie sie dasteht
      hk = keys.hips ?? [],
      going = soft(
        times.map((t, i) =>
          hk.some(
            (k, j) =>
              j &&
              t > hk[j - 1].t - 0.15 &&
              t < k.t + 0.25 &&
              Math.hypot(k.v[0] - hk[j - 1].v[0], k.v[2] - hk[j - 1].v[2]) > 25 * s,
          ) && !touch.some(q => t > q.t0 - 0.3 && t < q.t1 + 0.3)
            ? (1 - knelt[i]) * (1 - struck[i])
            : 0,
        ),
        0.08,
      ),
      lean = soft(
        times.map((_, i) => clamp((0.4 * Math.atan(accel(i)[0] / 9.81)) / D, -6, 6) * going[i]),
        0.07,
      ),
      tilt = soft(
        times.map((_, i) => clamp((0.4 * Math.atan(accel(i)[1] / 9.81)) / D, -5, 5) * going[i]),
        0.07,
      );
    // Mit den Armen: Langsam geht die Brust dem Griff nach, soweit die Tabelle das nicht schon tut. Schnell hält sie dagegen
    const u = (c, k) => hands[c].map(v => (v[k] - rest['hand.' + c][k]) / arm),
      [lx, ly, lz, rx, ry, rz] = [u('l', 0), u('l', 1), u('l', 2), u('r', 0), u('r', 1), u('r', 2)],
      want = [
        times.map((_, i) => 12 * (rz[i] - lz[i]) + 9 * (rx[i] + lx[i])),
        times.map(
          (_, i) => 7 * Math.max(0, (rz[i] + lz[i]) / 2 - 0.15) - 4 * Math.max(0, (ry[i] + ly[i]) / 2 - 1),
        ),
        times.map((_, i) => 2.5 * (ry[i] - ly[i])),
      ].map(L => soft(L, 0.05)),
      slow = want.map(L => soft(L, 0.16)),
      has = [
        times.map((_, i) => chestAt[i][0] - rest.chest[0] - (H[i][3] - rest.hips[3])),
        times.map((_, i) => chestAt[i][1] - rest.chest[1]),
        times.map((_, i) => chestAt[i][2] - rest.chest[2]),
      ],
      missing = (to, now) => (to * now < 0 ? 0 : Math.sign(to) * Math.max(0, Math.abs(to) - Math.abs(now))),
      arms = want.map((L, k) =>
        soft(
          L.map((v, i) => (0.6 * missing(slow[k][i], has[k][i]) - 0.9 * (v - slow[k][i])) * (1 - struck[i])),
          0.04,
        ),
      ),
      // Nichts bewegt sich allein. Ein weiter Blick nimmt Brust und Becken mit, die Brust später als den Kopf, das Becken zuletzt.
      // Ein gehobener Arm zieht das Gewicht auf das andere Bein, und wer sich ans Gesicht fasst, kommt der Hand entgegen
      after = (L, sec) => L.map((_, i) => L[clamp(i - Math.round(sec / dt), 0, n - 1)]),
      looked = soft(
        times.map((t, i) => {
          const v = value('head', t);
          return v ? clamp(v[0] - rest.head[0] - (H[i][3] - rest.hips[3]), -80, 80) : 0;
        }),
        0.12,
      ),
      lookChest = after(looked, 0.1).map((v, i) => 0.4 * missing(0.75 * v, has[0][i])),
      lookHips = after(looked, 0.18).map(v => 0.14 * v),
      quiet = times.map((_, i) => still[i] * (1 - struck[i])),
      // Eine Hand, die laut Zeile am Kopf liegt, ist gehoben, auch wenn ihre eigenen Zahlen davon nichts wissen
      onHead = c =>
        times.map(t =>
          Math.max(
            0,
            ...props.filter(q => q.side === c && /^(head|face)\b/.test(q.to ?? '')).map(q => q.w(t)),
          ),
        ),
      held = { l: onHead('l'), r: onHead('r') },
      onSkull = Object.fromEntries(
        ['l', 'r'].map(c => [
          c,
          times.map(t =>
            Math.max(0, ...props.filter(q => q.side === c && q.to === 'head.top').map(q => q.w(t))),
          ),
        ]),
      ),
      high = (y, c, i) => Math.max(clamp((y[i] - 0.25) / 0.9, 0, 1), held[c][i]),
      rise = soft(
        times.map((_, i) => high(ry, 'r', i) - high(ly, 'l', i)),
        0.14,
      ),
      atFace = c => {
        const o = by.head ? mul(sub(by.head.rest, by['arm.' + c].rest), 100) : [0, 0, 0];
        return soft(
          hands[c].map((v, i) => {
            const d = Math.hypot(v[0] - o[0], v[1] - o[1] - 8 * s, v[2] - o[2] - 8 * s) / arm;
            // Eine Hand über dem Schädel schützt oder hält etwas: Dorthin nickt der Kopf nicht
            return Math.max(clamp((0.6 - d) / 0.3, 0, 1), held[c][i]) * (1 - struck[i]) * (1 - onSkull[c][i]);
          }),
          0.09,
        );
      },
      meet = { l: atFace('l'), r: atFace('r') },
      met = times.map((_, i) => Math.max(meet.l[i], meet.r[i])),
      metSide = times.map((_, i) => meet.l[i] - meet.r[i]),
      // Wer sich schützt, zieht den Kopf weg statt zur Hand hin
      headOwn = near(
        rows.filter(r => r.v?.head || r.plus?.head || defense.includes(r)),
        0.3,
      ),
      // Gehen die Hände vor dem Körper zusammen, rundet sich der Rücken, gehen sie auseinander, öffnet sich die Brust
      close = soft(
        times.map((_, i) => clamp((rx[i] - lx[i]) / 2, -0.5, 0.5) * ease(clamp((rz[i] + lz[i]) / 0.5, 0, 1))),
        0.03,
      ),
      calmClose = soft(close, 0.4),
      // Reißt es beide Arme hoch, geht der Körper erst kurz in die Knie
      up = times.map((_, i) => (ry[i] + ly[i]) * arm),
      calmUp = soft(up, 0.16),
      dip = soft(
        up.map((v, i) => clamp(-0.02 * (v - calmUp[i]), -3 * s, 3 * s) * (1 - struck[i])),
        0.04,
      );
    // Nach schnellem Ankommen gibt der Körper kurz nach und kommt zurück
    const ring = (k, parts, ref, amount, long, late) => {
      const out = times.map(() => parts.map(() => 0)),
        K = keys[k] ?? [];
      for (let j = 1; j < K.length; j++) {
        const h = K[j].t - K[j - 1].t,
          next = K[j + 1],
          room = Math.min(0.9, (next?.t ?? clip.dur) - K[j].t);
        if (h < 1e-3 || room < 0.15 || blows.some(q => Math.abs(q.b - K[j].t) < 1e-3)) continue;
        parts.forEach((c, m) => {
          const d = K[j].v[c] - K[j - 1].v[c],
            after = next ? next.v[c] - K[j].v[c] : 0;
          // Geht es in derselben Richtung weiter, hält dort nichts an
          if (d * after > 0) return;
          const size = amount * d * clamp(Math.abs(d) / h / ref[m] - 0.25, 0, 1.4);
          if (Math.abs(size) < 1e-3) return;
          times.forEach((t, i) => {
            const x = t - K[j].t - late;
            if (x > 0 && x < room)
              out[i][m] +=
                size *
                ease(clamp(x / 0.09, 0, 1)) *
                Math.exp(-x / 0.15) *
                Math.sin((2 * Math.PI * x) / long) *
                (1 - ease(x / room));
          });
        });
      }
      return out;
    };
    const rc = ring('chest', [0, 1, 2], [90, 70, 50], 0.075, 0.46, 0),
      rh = ring('head', [0, 1, 2], [110, 90, 60], 0.085, 0.38, 0.03),
      ry0 = ring('hips', [1, 4], [45 * s, 50], 0.06, 0.5, 0);
    return {
      quiet: times.map((_, i) => quiet[i] * on[i]),
      breath: breath.map((b, i) => b * on[i]),
      hips: times.map((_, i) => {
        const w = on[i] * (1 - knelt[i]),
          turn = H[i][3] * D,
          side = s * (0.9 * sway[i] + quiet[i] * braced[i] * (5 * rise[i] + 0.3 * lookHips[i]));
        return [
          side * Math.cos(turn) * w,
          (dip[i] + ry0[i][0]) * w,
          -side * Math.sin(turn) * w,
          (0.5 * sway[i] + quiet[i] * braced[i] * lookHips[i]) * w,
          (0.6 * lean[i] + ry0[i][1]) * w,
          (0.6 * tilt[i] - 0.7 * sway[i] - 3 * quiet[i] * braced[i] * rise[i]) * w,
        ];
      }),
      chest: times.map((_, i) => [
        on[i] *
          braced[i] *
          own[i] *
          (arms[0][i] + rc[i][0] - 0.4 * sway[i] + (lookChest[i] + quiet[i] * lookHips[i]) * (1 - struck[i])),
        on[i] *
          braced[i] *
          own[i] *
          (-1.1 * breath[i] +
            lean[i] +
            arms[1][i] +
            rc[i][1] +
            6 * headOwn[i] * met[i] +
            11 * (close[i] - calmClose[i]) * (1 - struck[i])),
        on[i] *
          braced[i] *
          own[i] *
          (tilt[i] + arms[2][i] + rc[i][2] + 0.6 * sway[i] + 5.5 * rise[i] * (1 - struck[i])),
      ]),
      // Der Kopf hält den Blick, macht aber ein Drittel von dem mit, was der Rumpf tut
      head: times.map((_, i) => [
        on[i] * (rh[i][0] + 0.3 * sway[i] + 0.3 * arms[0][i] + 8 * headOwn[i] * metSide[i]),
        on[i] *
          (0.45 * breath[i] +
            0.3 * lean[i] +
            rh[i][1] +
            15 * headOwn[i] * met[i] +
            0.3 * arms[1][i] +
            4 * (close[i] - calmClose[i]) * (1 - struck[i])),
        on[i] * (0.3 * tilt[i] + rh[i][2] - 0.3 * sway[i] + 0.35 * arms[2][i] + 5 * headOwn[i] * metSide[i]),
      ]),
    };
  }
  const toed = { l: [], r: [] };
  // Beim weiten Schritt hebt sich zuerst die Ferse des hinteren Fußes, erst dann sinkt die Hüfte
  const roll = (f, c, deg) => {
    const lever = ballOf(c),
      yaw = qaxis(Y, f.turn - rest['foot.' + c][2]),
      q = qaxis(qrot(qaxis(Y, f.turn), [1, 0, 0]), deg),
      l = qrot(yaw, lever);
    return { ...f, p: add(f.p, sub(l, qrot(q, l))), W: qmul(q, f.W), pitch: f.pitch + deg };
  };
  // Reicht ein Bein nicht bis zu seinem Fuß, sinkt die Hüfte, weich über die Zeit
  const hipsAt = times.map((t, i) => {
      const v0 = value('hips', t) ?? rest.hips,
        v = live ? v0.map((x, k) => x + live.hips[i][k]) : v0,
        W = qmul(turned(v.slice(3)), by.hips.M);
      return { v, W, p: add(mul(v.slice(0, 3), 0.01), weight(t)) };
    }),
    // Der Fuß unter dem Knie rollt auf die Zehen, während er zurückgeht, und beim Aufstehen erst mit dem Schritt wieder ab
    tipToe = kneels.map(q => {
      const mine = steps.filter(x => x.foot === 'foot.' + q.side),
        down = mine.filter(x => x.b <= q.a + 0.02 && x.b > q.t0).at(-1),
        up = mine.find(x => x.a >= q.b - 0.02 && x.a < q.t1);
      return {
        c: q.side,
        a: down ? [down.a, down.b] : [q.t0, q.t0 + 0.75 * (q.a - q.t0)],
        b: up ? [Math.max(q.b, up.a - 0.1), up.b - 0.15 * (up.b - up.a)] : [q.b, q.b + 0.85 * (q.t1 - q.b)],
      };
    }),
    onToes = (c, t) =>
      Math.max(
        0,
        ...tipToe
          .filter(q => q.c === c)
          .map(
            ({ a, b }) =>
              ease(clamp((t - a[0]) / (a[1] - a[0] || 1e-6), 0, 1)) *
              (1 - ease(clamp((t - b[0]) / (b[1] - b[0] || 1e-6), 0, 1))),
          ),
      ),
    feetAt = times.map((t, i) => {
      const F = Object.fromEntries(
          ['l', 'r'].map(c => {
            const f = feet[c](t),
              raw = onToes(c, t),
              // During the airborne part of a kneel, let the toes follow the shin earlier.
              k = raw + 0.52 * raw * (1 - raw) * clamp(f.air, 0, 1);
            if (k > 1e-4) toed[c][i] = k;
            return [c, k > 1e-4 ? roll(f, c, TOES * k - Math.max(0, f.pitch) * k) : f];
          }),
        ),
        c = F.l.air > F.r.air ? 'l' : 'r',
        size = by['foot.' + c].hull ?? by['foot.' + c].samples;
      // Der schwingende Fuß geht am stehenden vorbei, nicht durch ihn hindurch
      if (!fill || !size?.length || !(F[c].air > 0.02)) return F;
      const X = size.map(q => q.p[0]),
        Z = size.map(q => q.p[2]),
        wide = Math.max(...X) - Math.min(...X) + 0.025 * s,
        long = 1.3 * (Math.max(...Z) - Math.min(...Z)),
        o = F[c === 'l' ? 'r' : 'l'],
        face = qaxis(Y, hipsAt[i].v[3]),
        side = qrot(face, [c === 'l' ? 1 : -1, 0, 0]),
        d = sub(F[c].p, o.p),
        past = Math.abs(dot(d, qrot(face, [0, 0, 1]))),
        lack = wide - dot(d, side);
      if (lack > 0)
        F[c] = {
          ...F[c],
          p: add(
            F[c].p,
            mul(
              side,
              Math.min(lack, wide) *
                ease(clamp(1.6 - (1.6 * past) / long, 0, 1)) *
                ease(Math.min(1, 1.6 * F[c].air)),
            ),
          ),
        };
      return F;
    }),
    spread = L => {
      const slot = Math.max(1, Math.round(0.13 / times[1])),
        near = L.map((_, i) => Math.max(...L.slice(Math.max(0, i - slot), i + slot + 1)));
      return near.map((_, i) => {
        const N = near.slice(Math.max(0, i - slot), i + slot + 1);
        return N.reduce((a, b) => a + b, 0) / N.length;
      });
    },
    lack = (i, c, f) => {
      const K = LIMB['leg' + c],
        A = add(hipsAt[i].p, qrot(hipsAt[i].W, loc[K.L[0].i].d));
      return dist(A, f.p) - 0.985 * K.reach;
    };
  for (const c of ['l', 'r']) {
    if (!fill) continue;
    const need = times.map((_, i) => {
        const f = feetAt[i][c],
          h = hipsAt[i],
          ahead = qrot(qaxis(Y, f.turn), [0, 0, 1]);
        if (f.air > 0.3 || lack(i, c, f) <= 0 || dot(sub(h.p, f.p), ahead) < 0) return 0;
        let lo = 0,
          hi = 48;
        if (lack(i, c, roll(f, c, hi)) > 0) return hi;
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          if (lack(i, c, roll(f, c, m)) > 0) lo = m;
          else hi = m;
        }
        return hi;
      }),
      up = spread(need);
    times.forEach((_, i) => {
      if (up[i] > 0.01)
        feetAt[i][c] = roll(feetAt[i][c], c, up[i] * (1 - feetAt[i][c].air) * (1 - onToes(c, times[i])));
    });
  }
  // Trägt im Stand nur ein Bein, löst sich am anderen die Ferse und das Knie gibt nach
  if (live && !kneels.length)
    for (const c of ['l', 'r']) {
      const L = times.map((t, i) => {
        const f = feetAt[i],
          o = c === 'l' ? 'r' : 'l',
          way = sub(f[o].p, f[c].p),
          wide = Math.hypot(way[0], way[2]) || 1,
          u = ((hipsAt[i].p[0] - f[c].p[0]) * way[0] + (hipsAt[i].p[2] - f[c].p[2]) * way[2]) / wide / wide,
          u0 =
            ((base.p[by.hips.i][0] - f[c].p[0]) * way[0] + (base.p[by.hips.i][2] - f[c].p[2]) * way[2]) /
            wide /
            wide;
        return (
          15 *
          ease(clamp((u - Math.max(0.5, Math.min(u0, 0.6)) - 0.08) / 0.22, 0, 1)) *
          live.quiet[i] *
          (1 - Math.min(1, 3 * (f[c].air + f[o].air))) *
          (1 - Math.max(0, ...props.filter(q => !q.body).map(q => q.w(t))))
        );
      });
      const up = spread(L);
      times.forEach((_, i) => {
        if (up[i] > 0.05 && feetAt[i][c].pitch < up[i])
          feetAt[i][c] = roll(feetAt[i][c], c, up[i] - feetAt[i][c].pitch);
      });
    }
  const drop = times.map((_, i) =>
      Math.max(
        0,
        ...['l', 'r'].map(c => {
          const K = LIMB['leg' + c],
            A = add(hipsAt[i].p, qrot(hipsAt[i].W, loc[K.L[0].i].d)),
            E = feetAt[i][c].p,
            flat = Math.hypot(A[0] - E[0], A[2] - E[2]),
            most = 0.985 * K.reach;
          return flat > most ? 0 : A[1] - E[1] - Math.sqrt(most * most - flat * flat);
        }),
      ),
    ),
    low = spread(drop),
    legPole = (i, c, A, own, K) => {
      const f = feetAt[i][c],
        half = qaxis(Y, (hipsAt[i].v[3] + f.turn - own['foot.' + c][2] + own.hips[3]) / 2),
        v = norm(qrot(qinv(half), sub(f.p, A)));
      return qrot(half, qrot(qaxis(v, K.swivel), [0, 0, 1]));
    },
    // Wie weit das Knie über dem Boden liegt, wenn die Hüfte um down tiefer steht
    kneeOver = (i, c, down) => {
      const K = LIMB['leg' + c],
        h = hipsAt[i],
        A = sub(add(h.p, qrot(h.W, loc[K.L[0].i].d)), [0, down, 0]),
        to = sub(feetAt[i][c].p, A),
        [L1, L2] = [THIGH(c), SHIN(c)],
        dd = clamp(len(to), Math.abs(L1 - L2) + 0.02 * L1, (L1 + L2) * 0.9985),
        t = norm(to),
        pole = legPole(i, c, A, rest, K),
        u = norm(sub(pole, mul(t, dot(pole, t)))),
        ca = clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1);
      return A[1] + t[1] * L1 * ca + u[1] * L1 * Math.sqrt(1 - ca * ca) - kneeR[c] - (kneeMore[c]?.[i] ?? 0);
    },
    // Hüfte von oben herab, bis das Knie zum ersten Mal aufkommt
    kneeDown = (i, c) => {
      const h = hipsAt[i],
        top = add(h.p, qrot(h.W, loc[LIMB['leg' + c].L[0].i].d))[1],
        T = THIGH(c),
        step = 0.01 * T;
      let down = top - kneeR[c] - 1.05 * T;
      for (let k = 0; k < 95; k++, down += step) {
        const now = kneeOver(i, c, down + step);
        if (now > 0) continue;
        const was = kneeOver(i, c, down);
        return was > now ? down + (step * Math.max(0, was)) / (was - now) : down;
      }
      return top - kneeR[c] - T;
    };
  for (const c of ['l', 'r']) if (!over) kneeR[c] ??= kneeSize(M, c);
  // Wie tief die Hüfte steht: Knie am Boden bestimmen sie genau, sonst sinkt kein Knie hinein
  let sunk = null;
  const settle = () => {
    if (over || !fill) return (sunk = low);
    const y = times.map((t, i) => {
        let d = low[i] + props.reduce((v, q) => v + (q.sink ?? 0) * q.w(t), 0);
        for (const q of kneels) {
          const w = q.w(t);
          // Unterwegs zählt die Höhe beim Aufkommen, dort allein ist sie eindeutig
          if (w > 1e-4) {
            const k = clamp(
              i,
              Math.ceil(q.a / times[1] - 1e-6),
              Math.max(0, Math.floor(q.b / times[1] + 1e-6)),
            );
            d += w * (kneeDown(k, q.side) + hipsAt[i].p[1] - hipsAt[k].p[1] - d);
          }
        }
        return d;
      }),
      lift = times.map((_, i) =>
        Math.max(
          0,
          ...['l', 'r'].map(c => {
            let up = 0;
            while (up < 0.4 * s && kneeOver(i, c, y[i] - up) < -0.002) up += 0.004 * s;
            return up;
          }),
        ),
      ),
      soft = lift.some(v => v > 0) ? spread(lift) : lift;
    sunk = y.map((v, i) => v - Math.max(soft[i], lift[i]));
  };
  settle();
  let push = null,
    loose = null;
  // Nur was an dem Gelenk hängt, bewegt sich mit ihm. `run(0)` rechnet alles
  const trees = [],
    tree = from => {
      if (trees[from]) return trees[from];
      const on = new Set([from]);
      for (let k = from + 1; k < nodes.length; k++) if (!from || on.has(nodes[k].parent)) on.add(k);
      return (trees[from] = [...on]);
    };
  const pose = (i, drag) => {
    const t = times[i],
      ref = over ? over.frames[frameOf(times[i])] : base,
      loc = over ? local(ref) : own0,
      LIMB = over ? limbs(ref, valuesAt(frameOf(times[i]))) : limbs0,
      q = loc.map(l => l.q),
      W = [],
      p = [],
      run = from => {
        for (const k of tree(from)) {
          const h = nodes[k].parent;
          if (h < 0 || !under[k]) {
            if (k === by.hips.i) continue;
            W[k] = ref.W[k];
            p[k] = ref.p[k];
          } else {
            W[k] = qmul(W[h], q[k]);
            p[k] = add(p[h], qrot(W[h], loc[k].d));
          }
        }
      },
      // Welt-Drehung auf eine Reihe Gelenke verteilen
      share = (L, goal, parts) => {
        const end = L.at(-1),
          d = spun(qmul(goal, qinv(W[end.i])));
        L.forEach((n, k) => {
          const now = qmul(turnBy(mul(d, parts[k])), W[n.i]);
          q[n.i] = qmul(qinv(W[n.parent]), now);
          run(n.i);
        });
      },
      hips = hipsAt[i],
      breath = live ? 0 : fill * window(t) * Math.sin((2 * Math.PI * t) / 3.3),
      also = (v, k) => (v && live ? v.map((x, j) => x + live[k][i][j]) : v);
    W[by.hips.i] = hips.W;
    p[by.hips.i] = sub(hips.p, [0, sunk[i], 0]);
    run(0);
    // Auch eine Brust ohne eigene Spalte lebt: dann von dort aus, wo sie mit der Hüfte gerade steht
    const c = also(
      value('chest', t) ?? (live && spine.length ? angles(qmul(W[chest.i], qinv(chest.M))) : null),
      'chest',
    );
    if (c && spine.length)
      share(
        spine,
        qmul(turned([c[0], c[1] - 0.6 * breath, c[2]]), chest.M),
        spine.map(() => 1 / spine.length),
      );
    // Die Beine stehen auf ihren Füßen. Das kommt zuletzt, nach Becken und Rumpf. Liegt aber eine Hand auf Knie oder Schenkel, müssen
    // die Beine schon vorher stehen: Sonst griff die Hand dorthin, wo der Schenkel ohne die Füße läge, im Knien 25 cm daneben
    const toes = {};
    const legs = () => {
      for (const c of ['l', 'r']) {
        const K = LIMB['leg' + c],
          f = feetAt[i][c],
          [a, b, e] = K.L,
          own = over ? valuesAt(frameOf(t)) : rest,
          R = limb(c, K.L, p[a.i], f.p, legPole(i, c, p[a.i], own, K)),
          toe = by['toe.' + c];
        [a, b].forEach((n, k) => {
          q[n.i] = qmul(qinv(W[n.parent]), qmul(qmul(R[k], K.fix[k]), n.M));
          run(n.i);
        });
        // Die Zehen rollen von ihrer geschriebenen Stellung aus ab, auch beim zweiten Mal
        if (toe) q[toe.i] = toes[c] ??= q[toe.i];
        q[e.i] = qmul(qinv(W[b.i]), f.W);
        run(e.i);
        if (toe && f.pitch > 0) {
          const ax = qrot(qaxis(Y, f.turn), [1, 0, 0]);
          q[toe.i] = qmul(qinv(W[e.i]), qmul(qaxis(ax, -Math.min(62, 0.85 * f.pitch)), W[toe.i]));
          run(toe.i);
        }
      }
    };
    // Wer sich aufstützt, beugt sich so weit vor, bis der Arm hinreicht
    const held = props.map(q => ({ q, w: q.w(t) })).filter(x => x.w > 1e-4),
      onLeg = held.some(x => /^(leg|knee)\./.test(x.q.body?.n?.name ?? ''));
    if (onLeg) legs();
    for (const { q, w } of held) {
      const K = LIMB['arm' + q.side];
      if (!K || !spine.length) continue;
      const goal = spotAt(q, W, p, i);
      let turn = [0, 0, 0, 1],
        tilt = [0, 0, 0, 1],
        sum = 0,
        tipped = 0;
      const W0 = W[chest.i],
        H0 = W[by.hips.i],
        knelt = Math.max(0, ...kneels.map(k => k.w(t))),
        go = k => {
          if (tipped) {
            W[by.hips.i] = qmul(slerp([0, 0, 0, 1], tilt, k), H0);
            run(0);
          }
          share(
            spine,
            qmul(slerp([0, 0, 0, 1], turn, k), W0),
            spine.map(() => 1 / spine.length),
          );
        };
      // Der Rücken eines Menschen kommt etwa 80° weit, aber niemand rollt ihn allein ein: Das Becken neigt sich von Anfang an mit vor,
      // wie beim Bücken, anfangs zu gut zwei Dritteln und immer weniger, je näher es seiner Grenze kommt. Vorher bog sich der Rücken allein
      // bis 78°, im Knien ohne Grenze: Wer sich dort aufstützte, saß aufrecht mit eingerolltem Rücken da.
      // Wer kniet, hat einen Oberschenkel vor dem Bauch: Das Becken neigt sich dort nur so weit, wie die Hüfte beugt, und weniger,
      // wenn die Brust sonst auf dem vorderen Bein läge (q.tip, unten an den fertigen Bildern gemessen).
      // Es neigt sich nur nach vorn, nicht zur Seite: Sonst kippte die ganze Figur über ihre Füße hinaus. Bringt das die Schulter kaum
      // zum Ziel, etwa bei einer Hand neben dem Körper, neigt es sich entsprechend weniger
      const most = q.body ? 20 : 80,
        up = qmul(H0, qinv(by.hips.M)),
        nod = qrot(up, [1, 0, 0]),
        arm = sub(p[K.L[0].i], p[by.hips.i]),
        gain = dot(cross(nod, arm), norm(sub(goal.wrist, p[K.L[0].i]))),
        // Die Grenzen sind weich: An einer harten Grenze änderte der Rumpf sein Tempo in einem Bild, sobald sie erreicht war
        plus = x => 0.5 * (x + Math.sqrt(x * x + 16)),
        full = q.body
          ? 0
          : (TIP -
              plus(
                TIP - plus(lerp(90, q.tip ?? KNELT, knelt) - Math.acos(clamp(qrot(up, Y)[1], -1, 1)) / D),
              )) *
            ease(clamp(gain / (0.5 * len(arm)), 0, 1)),
        // So weit ist das Becken geneigt, wenn Becken und Rücken zusammen x Grad beitragen. Ein Verlauf ohne Stufe: Eine Reihenfolge
        // (erst der Rücken, dann das Becken) ließ den Rumpf von Bild zu Bild zittern, sobald sich die Reihenfolge änderte
        tipAt = x => (full > 1e-6 ? full * (1 - Math.exp((-SHARE * x) / full)) : 0);
      for (let n = 0; n < 24 && sum < most - 1e-3; n++) {
        const A = p[K.L[0].i],
          o = p[spine[0].i],
          to = sub(goal.wrist, A),
          short = len(to) - 0.95 * K.reach;
        if (short <= 1e-3) break;
        const ax = cross(sub(A, o), to),
          deg = Math.min(20, most - sum, short / dist(A, o) / D),
          hip = tipAt(sum + deg) - tipped,
          back = Math.min(
            deg - hip,
            lerp(BACK, 180, knelt) -
              qang(qmul(W[by.hips.i], qinv(by.hips.M)), qmul(W[chest.i], qinv(chest.M))),
          );
        if (len(ax) < 1e-6 || (hip < 1e-4 && back < 1e-3)) break;
        sum += deg;
        tipped += hip;
        tilt = qaxis(nod, tipped);
        turn = qmul(qaxis(norm(ax), Math.max(0, back)), qmul(qaxis(nod, hip), turn));
        go(1);
      }
      if (sum) go(w);
    }
    // Ohne eigene Angabe schaut der Kopf eher geradeaus, als jede Drehung der Brust mitzumachen
    // Und das Kinn bleibt dabei auf dem Weg zur nächsten Zeile unten, bis zu 18°. Die Zeilen selbst stehen, wie sie geschrieben sind
    const rising = clip.poses.style === 'weary' && fill && kneels.find(q => t > q.b && t < q.b + 1.6),
      until = rising && Math.min(rising.b + 1.6, rows.find(r => r.t > rising.b + 1e-6)?.t ?? clip.dur),
      lag = rising && until - rising.b > 0.5 ? 18 * Math.min(1, fill) * bump(t, rising.b, until) : 0;
    const h = also(value('head', t), 'head'),
      neck = [by.neck, by.head].filter(Boolean),
      // Weiter als 90° gegen die Brust legt niemand den Kopf in den Nacken: Wer sich tief bückt, schaut mit nach unten.
      // Vorher blieb der Kopf in der Welt stehen, bei einer Brust, die zum Boden zeigt, 139° gegen sie geknickt
      craned = goal => {
        // Um die Querachse des Kopfs, wie er in Ruhe steht: Der Knochen eines fremden Skeletts hat eigene Achsen
        if (lag) goal = qmul(qmul(qmul(goal, qinv(by.head.M)), qaxis([1, 0, 0], lag)), by.head.M);
        const a = qang(W[by.head.i], goal);
        return a > NECK ? slerp(W[by.head.i], goal, NECK / a) : goal;
      };
    if (h) share(neck, craned(qmul(turned(h), by.head.M)), neck.length > 1 ? [0.4, 0.6] : [1]);
    else if (by.head && fill) {
      const straight = qmul(qaxis(Y, hips.v[3] - rest.hips[3]), base.W[by.head.i]);
      share(neck, craned(slerp(W[by.head.i], straight, 0.6 * fill)), neck.length > 1 ? [0.4, 0.6] : [1]);
      if (live)
        share(
          neck,
          qmul(turned(also(angles(qmul(W[by.head.i], qinv(by.head.M))), 'head')), by.head.M),
          neck.length > 1 ? [0.4, 0.6] : [1],
        );
    }
    const face = qaxis(Y, hips.v[3]);
    // Die Hand liegt flach auf. Die Drehung um die Längsachse macht der Unterarm
    function lay(L, w, side, K) {
      const [, b, e] = K.L,
        ax = norm(sub(p[e.i], p[b.i]));
      // Wo die Hand der Vorlage gilt, gelten auch ihre Finger
      const flat = Math.min(
        w,
        L.reduce((v, x) => v + (x.q.keep ? 0 : x.w), 0),
      );
      let part = 0,
        swing = [0, 0, 0, 1];
      for (const x of L) {
        const r = qmul(x.spot.W, qinv(W[e.i])),
          raw = (2 * Math.atan2(dot(r, ax), r[3])) / D,
          twist = raw - 360 * Math.round((raw - (x.q.turns?.[i] ?? 0)) / 360),
          bent = qmul(r, qaxis(ax, -raw)),
          H = W[e.i];
        if (!x.q.keep) (x.q.raw ??= [])[i] = raw;
        (x.q.lies ??= [])[i] = { twist, bent: qmul(qinv(H), qmul(bent, H)) };
        // Auf dem Weg zum Körper steht der Unterarm noch ganz anders. Dort gilt schon der Knick, den das Gelenk beim Ankommen hat,
        // sonst klappt es unterwegs hin und zurück
        const there =
          x.q.body && x.w < 0.999 && x.q.lies[Math.round((clamp(t, x.q.a, x.q.b) / clip.dur) * N)];
        part += x.w * (there ? there.twist : twist);
        swing = qmul(slerp([0, 0, 0, 1], there ? qmul(H, qmul(there.bent, qinv(H))) : bent, x.w), swing);
      }
      const goal = qmul(swing, qmul(qaxis(ax, part), W[e.i]));
      q[b.i] = qmul(qinv(W[b.parent]), qmul(qaxis(ax, clamp(0.75 * part, -80, 80)), W[b.i]));
      run(b.i);
      q[e.i] = qmul(qinv(W[b.i]), goal);
      for (const n of nodes)
        if (n.finger?.c === side) q[n.i] = slerp(q[n.i], fingers[side].get(n.i) ?? [0, 0, 0, 1], flat);
      run(e.i);
    }
    // Hat sich das Becken beim Aufstützen der anderen Hand geneigt, stehen die Beine neu
    if (onLeg) legs();
    for (const c of ['l', 'r']) {
      const K = LIMB['arm' + c],
        hand = value('hand.' + c, t);
      if (!K) continue;
      // Ein Arm, für den nichts geschrieben steht, hängt beim Vorbeugen nach unten. Vorher drehte er mit der Brust mit
      // und stand im Knien bis 41° hinter der Senkrechten steif nach hinten ab
      // Legt er sich im Clip irgendwo auf, bleibt sein Weg dorthin, wie er war: Hängend führte er durch die Tischkante
      if (!hand && !over && !props.some(q => q.side === c)) {
        const up = qrot(qmul(W[chest.i], qinv(chest.M)), Y),
          top = K.L[0];
        q[top.i] = qmul(qinv(W[top.parent]), qmul(slerp([0, 0, 0, 1], qfromto(up, Y), HANG), W[top.i]));
        run(top.i);
      }
      const [a, b, e] = K.L,
        // Von einem Kontakt zum nächsten gehen beide ineinander über
        L = held.filter(x => x.q.side === c).map(x => ({ ...x, spot: spotAt(x.q, W, p, i) })),
        full = L.reduce((v, x) => v + x.w, 0),
        on = Math.min(1, full),
        spot = L.length > 0;
      const lag = loose?.[c][i];
      if (!hand && !spot && lag && len(lag) > 1e-6) {
        // Ein Arm ohne eigene Zahlen: Der ganze Arm bleibt zurück, der Unterarm nach vorn noch etwas mehr
        const v = sub(p[e.i], p[a.i]),
          r = qfromto(norm(v), norm(add(v, lag))),
          more = Math.max(0, dot(norm(lag), qrot(face, [0, 0, 1])));
        q[a.i] = qmul(qinv(W[a.parent]), qmul(r, W[a.i]));
        run(a.i);
        q[b.i] = qmul(qinv(W[b.parent]), qmul(slerp([0, 0, 0, 1], r, 0.8 * more), W[b.i]));
        run(b.i);
      }
      if (hand || spot) {
        const free0 = add(push?.[c][i] ?? [0, 0, 0], loose?.[c][i] ?? [0, 0, 0]);
        let target = hand ? add(add(p[a.i], mul(qrot(face, hand), 0.01)), free0) : p[e.i];
        // Dicht an der Schulter vorbei weicht die Hand nach vorn aus, sonst klappt der Arm um
        const close = 0.3 * K.reach - dist(target, p[a.i]);
        if (fill && close > 0) target = add(target, mul(qrot(face, [0, 0, 1]), 1.2 * close));
        // Zum Kontakt kommt die Hand von außen, nicht durch Bein oder Rumpf
        if (spot) {
          const style = clip.poses.style;
          const arc = L.some(x => t > x.q.b)
            ? 0
            : style === 'urgent'
              ? 0.055
              : style === 'weary'
                ? 0.12
                : style === 'steady'
                  ? 0.08
                  : 0;
          const free = arc ? add(target, mul(qrot(face, [K.left, 0, 0.4]), arc * K.reach * 4 * on)) : target;
          target = mul(free, 1 - on);
          for (const { w, spot } of L) target = add(target, mul(spot.wrist, (w * on) / full));
          for (const { w, spot } of L)
            target = add(
              target,
              mul(spot.d, 1.2 * w * (1 - w) * Math.min(0.3 * K.reach, dist(free, spot.wrist))),
            );
          // An den Kopf geht es außen herum, nicht durch Schulter und Gesicht
          for (const { q, w } of L)
            if (/^head/.test(q.to) && !q.keep)
              target = add(target, mul(qrot(face, [K.left, 0, 0.6]), 1.1 * w * (1 - w) * 0.45 * K.reach));
          for (const x of L) if (x.q.roll?.[i]) target = add(target, mul(x.spot.d, x.q.roll[i]));
        }
        const clav = by['clav.' + c],
          Xc = () => qmul(W[chest.i], qinv(chest.M));
        // Das Schulterblatt geht mit, wohin der Arm greift
        if (clav && fill) {
          const v = norm(qrot(qinv(Xc()), sub(target, p[a.i]))),
            r = spun(qfromto(K.v, v)),
            d = [0.06 * r[0], 0.2 * r[1], 0.2 * r[2] + (live ? 1.3 * K.left * live.breath[i] * (1 - on) : 0)],
            most =
              Math.min(1, 16 / (len(d) || 1)) * ease(clamp(dist(target, p[a.i]) / (0.6 * K.reach), 0, 1));
          const now = qmul(qmul(Xc(), qmul(turnBy(mul(d, fill * most)), qinv(Xc()))), W[clav.i]);
          q[clav.i] = qmul(qinv(W[clav.parent]), now);
          run(clav.i);
        }
        const X = Xc(),
          v = norm(qrot(qinv(X), sub(target, p[a.i]))),
          away = Math.acos(clamp(dot(v, K.v), -1, 1)) / D,
          own = value('elbow.' + c, t),
          rule = armRule(K.left, v),
          usual = own
            ? qrot(face, own)
            : qrot(X, qrot(qaxis(v, K.swivel * Math.exp(-((away / 45) ** 2))), rule)),
          pole = L.reduce((v, x) => {
            // Aufgestützt zeigt der Ellbogen nach hinten außen, am Körper je nach Stelle
            const to = x.q.body && POLE.find(([k]) => k.test(x.q.to))?.[1];
            if (!x.q.body && !x.q.keep && !own && x.spot.d[1] > 0.7)
              return add(v, mul(sub(norm(qrot(face, [K.left * 0.5, 0.1, -1])), norm(usual)), x.w));
            return to && !own ? add(v, mul(sub(aside(X, K.left, to), norm(usual)), x.w)) : v;
          }, norm(usual)),
          swing = L.reduce((sum, x) => sum + x.w * (x.q.swing ?? 0), 0),
          R = limb(
            c,
            K.L,
            p[a.i],
            target,
            swing ? qrot(qaxis(norm(sub(target, p[a.i])), swing), pole) : pole,
          );
        [a, b].forEach((n, k) => {
          q[n.i] = qmul(qinv(W[n.parent]), qmul(qmul(R[k], K.fix[k]), n.M));
          run(n.i);
        });
      }
      if (drag) {
        const give = slerp(drag[c][i], [0, 0, 0, 1], on);
        q[e.i] = qmul(qinv(W[b.i]), qmul(give, W[e.i]));
        run(e.i);
        // Die Finger geben noch etwas mehr nach als die Hand
        if (live)
          for (const n of nodes)
            if (n.finger?.c === c && n.parent === e.i)
              q[n.i] = qmul(qinv(W[e.i]), qmul(slerp([0, 0, 0, 1], give, 0.6), W[n.i]));
        if (live) run(e.i);
      }
      if (spot) lay(L, on, c, K);
    }
    legs();
    return { W: W.map(qnorm), p };
  };
  // Wohin die Hand kommt: Boden und Teile stehen fest, Brust und Knie gehen mit dem Körper mit
  const flats = Object.fromEntries(props.map(q => [q.side, flatHand(M, q.side)]));
  const fingers = Object.fromEntries(props.map(q => [q.side, flatFingers(M, q.side)]));
  for (const q of props) placeHand(q);
  function placeHand(q) {
    if (q.keep) return;
    const F = flats[q.side],
      out = q.side === 'l' ? 1 : -1;
    q.up = F.up;
    q.far = undefined;
    q.path = null;
    if ((q.body = bodySpot(M, q.to, q.side, undefined, q.way?.[0].at))) {
      // Streicht sie darüber, folgt sie zwischen den Zeilen der Haut statt einer Geraden durch den Kopf
      const way = q.way ?? [];
      if (way.some(y => String(y.at) !== String(way[0].at)))
        q.path = way.flatMap((y, i) => {
          const z = way[i + 1],
            parts = z && String(z.at) !== String(y.at) ? 5 : 1;
          return Array.from({ length: z ? parts : 1 }, (_, k) => {
            const u = k / parts;
            return {
              t: z ? lerp(y.t, z.t, u) : y.t,
              up: 0,
              ...bodySpot(M, q.to, q.side, undefined, z ? mix(y.at, z.at, ease(u)) : y.at),
            };
          });
        });
      return;
    }
    const i = Math.round(clamp(q.a / clip.dur, 0, 1) * N),
      h = hipsAt[i],
      face = qaxis(Y, h.v[3] - (over ? 0 : rest.hips[3])),
      f = qrot(face, [0, 0, 1]),
      side = qrot(face, [out, 0, 0]),
      sh = by['arm.' + q.side],
      wide = Math.abs(sh.rest[0] - by.hips.rest[0]) + 0.1 * s;
    let S = [0, 0, 0],
      d = Y;
    if (q.to === 'floor') {
      const o = feetAt[i][q.side].p,
        // Auf der Seite des Knies stützt sie daneben, auf der anderen vor dem Körper
        beside = kneels.some(k => k.side === q.side && k.a <= q.b && k.b >= q.a),
        ahead = (beside ? 0.22 : 0.52) * LEG(by),
        d2 = sub(o, h.p),
        // Neben dem Fuß, nicht auf ihm
        near = Math.abs(dot(d2, f) - ahead) < 0.3 * s,
        x = near ? Math.max(wide, dot(d2, side) + 0.14 * s) : wide;
      S = q.at
        ? [q.at[0] / 100, 0, q.at[1] / 100]
        : add([h.p[0], 0, h.p[2]], add(mul(f, ahead), mul(side, x)));
    } else {
      const from = add([h.p[0], h.p[1] + sh.rest[1] - by.hips.rest[1], h.p[2]], mul(side, wide)),
        at = partSpot(M, q.to, from);
      if (!at) fail(q.ln, `${q.limb}=${q.to}: no such place. Use ${USE}`);
      ({ S, d } = at);
    }
    // Finger nach vorn und etwas nach außen, an einer Wand nach oben
    const o = Math.abs(d[1]) > 0.7 ? add(f, mul(side, 0.35)) : add(Y, mul(side, 0.15));
    q.fix = { S, d, o };
  }
  function spotAt(q, W, p, i) {
    if (q.keep) {
      const h = by.head.i,
        e = by['hand.' + q.side].i,
        t = clamp(times[i], q.keep.a, q.keep.b),
        f = over.frames[frameOf(t)],
        L = q.keep.out,
        k = Math.max(
          1,
          L.findIndex(x => x.t >= t),
        ),
        u = clamp((t - L[k - 1].t) / (L[k].t - L[k - 1].t || 1), 0, 1),
        X = qmul(W[h], qinv(f.W[h])),
        d = qrot(W[h], norm(mix(L[k - 1].way, L[k].way, u))),
        wrist = add(add(p[h], qrot(X, sub(f.p[e], f.p[h]))), qrot(W[h], mix(L[k - 1].up, L[k].up, u)));
      return { W: qmul(X, f.W[e]), d, S: wrist, wrist };
    }
    const F = flats[q.side],
      B = q.path ? along(q.path, times[i]) : q.body;
    let S, d, o;
    if (B?.round) {
      // Um den Arm greift sie von vorn außen, egal wie er gerade gedreht ist
      const ax = qrot(W[B.n.i], B.round.along),
        flat = v => norm(sub(v, mul(ax, dot(v, ax)))),
        away = qrot(W[by.hips.i], [q.side === 'l' ? -1 : 1, 0, 0]),
        front = qrot(W[by.hips.i], [0, 0, 1]);
      d = flat(add(front, mul(away, 0.6)));
      o = sub(away, mul(front, 0.4));
      S = add(add(p[B.n.i], qrot(W[B.n.i], B.round.mid)), mul(d, B.round.r));
    } else {
      S = B ? add(p[B.n.i], qrot(W[B.n.i], B.p)) : q.fix.S;
      d = B ? qrot(W[B.n.i], B.d) : q.fix.d;
      o = B ? qrot(W[B.n.i], B.o) : q.fix.o;
    }
    // Wohin die Finger zeigen, richtet sich auch nach dem Unterarm
    if (q.spin) o = qrot(qaxis(d, q.spin), o);
    const X = qframe(F.out, F.palm, norm(sub(o, mul(d, dot(o, d)))), mul(d, -1));
    return { W: X, d, S, wrist: sub(add(S, mul(d, q.up + (B?.up ?? 0))), qrot(X, mul(F.out, F.along))) };
  }
  function along(L, t) {
    let k = 1;
    while (k < L.length - 1 && L[k].t < t) k++;
    const [a, b] = [L[k - 1], L[k]],
      u = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
    return {
      ...a,
      p: mix(a.p, b.p, u),
      d: norm(mix(a.d, b.d, u)),
      o: norm(mix(a.o, b.o, u)),
      up: lerp(a.up, b.up, u),
    };
  }
  // Vom Aufliegen aus dreht der Unterarm in jedem Bild auf demselben Weg weiter, statt irgendwo andersherum
  const oneWay = () => {
    for (const q of props) {
      const m = Math.round(((q.a + q.b) / 2 / clip.dur) * N),
        T = (q.turns = []);
      if (q.raw?.[m] === undefined) continue;
      // Von der Ruhehaltung mit der Handfläche nach unten dreht ein Unterarm weit nach außen und kaum nach innen
      const easy = q.side === 'l' ? -50 : 50;
      T[m] = q.raw[m] - 360 * Math.round((q.raw[m] - easy) / 360);
      for (const d of [-1, 1])
        for (let i = m + d; q.raw[i] !== undefined; i += d)
          T[i] = q.raw[i] - 360 * Math.round((q.raw[i] - T[i - d]) / 360);
      q.raw = null;
    }
  };
  // Der Ellbogen dreht sich um die Linie von Schulter zu Hand dorthin, wo das Handgelenk am wenigsten geknickt und verdreht ist
  const easyElbow = q => {
    const K = LIMB['arm' + q.side],
      t = (q.a + q.b) / 2,
      i = Math.round((t / clip.dur) * N);
    if (!K || value('elbow.' + q.side, t)) return;
    const [a, b, e] = K.L,
      along = norm(sub(e.rest, b.rest)),
      easy = q.side === 'l' ? -50 : 50,
      eggs = nodes
        .filter(n => /^(head|neck|spine\d?|hips|leg\.[lr])$/.test(n.name))
        .map(egg)
        .filter(Boolean),
      cost = (swing, spin) => {
        q.swing = swing;
        q.spin = spin;
        q.turns = q.lies = null;
        const f = pose(i),
          raw = q.raw[i],
          T = raw - 360 * Math.round((raw - easy) / 360),
          bend = Math.acos(clamp(dot(qrot(f.W[e.i], along), qrot(f.W[b.i], along)), -1, 1)) / D,
          E = f.p[b.i],
          mid = mix(E, f.p[e.i], 0.4),
          into = eggs.reduce((v, g) => v + inside(g, f, E, 0.035 * s) + inside(g, f, mid, 0.03 * s), 0),
          bare = n => qmul(f.W[n.i], qinv(n.M)),
          shoulder = nearLimits(a, figAngles(a, qmul(qinv(bare(nodes[a.parent])), bare(a))))[2],
          up = Math.max(0, E[1] - f.p[a.i][1] + 0.12 * s) / (0.08 * s);
        return (
          (Math.max(0, bend - 30) / 25) ** 2 +
          (Math.max(0, Math.abs(T - easy) - 60) / 30) ** 2 +
          up ** 2 +
          (into / (0.015 * s)) ** 2 +
          (dist(f.p[e.i], spotAt(q, f.W, f.p, i).wrist) / (0.015 * s)) ** 2 +
          (Math.max(0, Math.abs(shoulder) - 70) / 15) ** 2 +
          (swing / 55) ** 2 +
          (spin / (q.body ? 60 : 25)) ** 2
        );
      };
    // Erst grob, dann fein um den besten Wert
    let best = [Infinity, 0, 0];
    for (const [step, turn] of [
      [32, 25],
      [12, 10],
    ]) {
      const [, a0, b0] = best;
      for (let k = -3; k <= 3; k++)
        for (let m = -2; m <= 2; m++) {
          const x = [a0 + step * k, b0 + turn * m],
            v = Math.abs(x[1]) > 60 ? Infinity : cost(...x);
          if (v < best[0]) best = [v, ...x];
        }
    }
    [, q.swing, q.spin] = best;
    q.raw = q.turns = q.lies = null;
  };
  if (props.length) {
    for (const q of props) if (!q.keep) easyElbow(q);
    times.forEach((_, i) => pose(i));
    oneWay();
  }
  let frames = times.map((_, i) => pose(i));
  const lowKnee = (c, f) => {
    let y = Math.min(...skinAt(M, kneeIds(M, c), f).map(v => v[1]));
    // Eine Figur ohne eigenes Netz misst `check` an ihren Kapseln
    if (!M.external || y === Infinity)
      for (const k of [by['leg.' + c], by['knee.' + c]])
        for (const v of k.samples ?? [])
          y = Math.min(y, add(f.p[k.i], qrot(f.W[k.i], v.p))[1] - v.r - 0.002 * s);
    return y;
  };
  // Abstand der Hand zur Haut darunter. Der Körper ist rund, eine Ebene durch die Mitte reicht dafür nicht
  const overSkin = (q, P, f, at) => {
    const B = skinAt(M, q.body.ids, f).filter(v => len(sub(v, at.S)) < 0.12 * s),
      side = v => sub(v, mul(at.d, dot(v, at.d)));
    let y = Infinity;
    for (const v of P)
      for (const b of B) {
        const o = sub(v, b);
        if (len(side(o)) < 0.012 * s) y = Math.min(y, dot(o, at.d));
      }
    return y === Infinity ? 0 : y - 0.002 * s;
  };
  // Drückt sich die Brust eines Knienden in den Oberschenkel des vorderen Beins? Gemessen an denselben Kugeln wie in `check`
  const onThigh = (f, t) => {
    const down = kneels.filter(k => t >= k.t0 && t <= k.t1).map(k => k.side);
    return ['l', 'r']
      .filter(c => down.length && !down.includes(c))
      .some(c => {
        const [A, B] = [f.p[by['leg.' + c].i], f.p[by['knee.' + c].i]],
          d = sub(B, A),
          R = by['leg.' + c].samples ?? [],
          [r0, r1] = [R[0]?.r ?? 0.08 * s, R.at(-1)?.r ?? 0.07 * s];
        return spine.slice(1).some(n =>
          (n.samples ?? []).some(v => {
            const o = add(f.p[n.i], qrot(f.W[n.i], v.p)),
              u = clamp(dot(sub(o, A), d) / dot(d, d), 0, 1);
            return v.r + lerp(r0, r1, u) - dist(o, add(A, mul(d, u))) > PRESS * s;
          }),
        );
      });
  };
  // An der sichtbaren Haut nachmessen: Knie und Handteller liegen auf, sie schweben nicht und stecken nicht darin
  for (let round = 0; round < 5 && touch.length; round++) {
    let off = 0;
    for (const q of touch) {
      if (q.keep) continue;
      const i = Math.round(((q.a + q.b) / 2 / clip.dur) * N),
        f = frames[i];
      if (/^knee/.test(q.limb)) {
        // Die Zehen stehen auf, statt im Boden zu stecken
        const T = skinAt(
            M,
            new Set([by['foot.' + q.side].i, by['toe.' + q.side]?.i ?? by['foot.' + q.side].i]),
            f,
          ),
          deep = T.length ? Math.min(...T.map(v => v[1])) + 0.002 * s : 0;
        toed[q.side].forEach((k, j) => {
          const F = feetAt[j][q.side];
          feetAt[j][q.side] = { ...F, p: sub(F.p, [0, deep * k, 0]) };
        });
        off = Math.max(off, Math.abs(deep));
        const y = lowKnee(q.side, f) - 0.001 * s,
          M1 = (kneeMore[q.side] ??= times.map(() => 0));
        kneeR[q.side] -= y;
        off = Math.max(off, Math.abs(y));
        // Beim Aufkommen und Abheben rollt das Knie ab, dort liegt eine andere Stelle auf
        const need = j => M1[j] - lowKnee(q.side, frames[j]) + 0.001 * s + y,
          edge = [q.a, q.b].map(t => Math.min(0, need(Math.round((t / clip.dur) * N)))),
          miss = times.map((t, j) =>
            t < q.t0 || t > q.t1
              ? 0
              : t >= q.a && t <= q.b
                ? need(j)
                : Math.max(q.w(t) * edge[t < q.a ? 0 : 1], need(j)),
          );
        times.forEach((_, j) => {
          const to = Math.max(...[-1, 0, 1].map(k => miss[j + k] ?? -1));
          if (t0t1(q, times[j])) {
            off = Math.max(off, Math.abs(to - M1[j]));
            M1[j] = to;
          }
        });
      } else {
        const at = spotAt(q, f.W, f.p, i),
          hand = f.p[by['hand.' + q.side].i];
        q.short = dist(hand, at.wrist);
        q.gap = sub(at.wrist, hand);
        // Liegt die Brust im Knien auf dem vorderen Oberschenkel, neigt sich das Becken beim Aufstützen weniger mit vor
        if (!q.body && (q.tip ?? KNELT) > 0 && times.some((x, j) => q.w(x) > 0.05 && onThigh(frames[j], x))) {
          q.tip = (q.tip ?? KNELT) > 12 ? 12 : 0;
          off = 1;
          continue;
        }
        if (q.body) {
          // Reicht der Arm nicht bis zum Knie, liegt die Hand weiter oben auf dem Schenkel
          const own = /^(arm|shoulder)/.test(q.to);
          if (own && q.short > 0.01 * s && (q.far ?? 0.5) < 0.85) {
            q.far = (q.far ?? 0.5) + 0.12;
            q.body = bodySpot(M, q.to, q.side, q.far);
            off = 1;
            continue;
          }
          if (/^knee/.test(q.to) && q.short > 0.01 * s && (q.far ?? 0.9) > 0.2) {
            q.far = Math.max(0.2, (q.far ?? 0.9) - Math.max(0.08, (0.9 * q.short) / THIGH(q.side)));
            q.body = bodySpot(M, q.to, q.side, q.far);
            off = 1;
            continue;
          }
        }
        const P = skinAt(M, handIds(M, q.side), f),
          y = !P.length
            ? 0
            : q.body
              ? /^head/.test(q.to)
                ? meshGap(M, q.limb, 'head')(f).d - 0.002 * s
                : overSkin(q, P, f, at)
              : Math.min(...P.map(v => dot(sub(v, at.S), at.d))) - 0.001 * s,
          lay = y - dot(sub(hand, at.wrist), at.d);
        q.up -= clamp(lay, -0.05, 0.05);
        // Unterwegs ist der Kopf woanders rund: Dort eigens nachmessen
        for (const k of q.path ?? []) {
          if (!P.length) break;
          const j = Math.round((k.t / clip.dur) * N),
            g = frames[j],
            there = spotAt(q, g.W, g.p, j),
            y1 = /^head/.test(q.to)
              ? meshGap(M, q.limb, 'head')(g).d - 0.002 * s
              : overSkin(q, skinAt(M, handIds(M, q.side), g), g, there),
            l = y1 - dot(sub(g.p[by['hand.' + q.side].i], there.wrist), there.d) - lay;
          k.up = clamp(k.up - 0.8 * l, -0.05, 0.05);
          off = Math.max(off, 0.5 * Math.abs(l));
        }
        // Beim Aufsetzen und Abheben zeigen die Finger noch nach unten. Dann bleibt die Hand so viel höher
        if (!q.body && q.fix.d[1] > 0.7) {
          const deep = times.map((x, j) => {
            if (!t0t1(q, x) || (x >= q.a && x <= q.b) || (q.to !== 'floor' && q.w(x) < 0.7)) return 0;
            const L = skinAt(M, handIds(M, q.side), frames[j]);
            return L.length
              ? Math.max(0, (q.roll?.[j] ?? 0) - Math.min(...L.map(v => dot(sub(v, at.S), at.d))))
              : 0;
          });
          const next = deep.map((_, j) => Math.max(...[-1, 0, 1].map(k => deep[j + k] ?? 0)));
          off = Math.max(off, ...next.map((v, j) => Math.abs(v - (q.roll?.[j] ?? 0))));
          q.roll = next;
        }
        off = Math.max(off, Math.abs(lay));
        if (
          q.short > 0.01 * s &&
          !over &&
          at.d[1] > 0.7 &&
          !q.body &&
          !kneels.some(k => k.a <= q.b && k.b >= q.a)
        ) {
          q.sink = Math.min(0.3 * s, (q.sink ?? 0) + 1.3 * q.short);
          off = 1;
        }
      }
    }
    if (off < 0.004 * s) break;
    settle();
    frames = times.map((_, i) => pose(i));
    oneWay();
  }
  // Ein Arm, der nur hängt, ist kein Stock an der Schulter: Dreht oder verlagert sich der Körper, kommt er später nach, beugt sich dabei
  // etwas und pendelt aus. Was eine Zeile der Hand vorgibt, bleibt
  if (live) {
    const dt = times[1],
      w = (2 * Math.PI * 1.25) / Math.sqrt(s),
      // Unterwegs schwingen die Arme schon zu den Schritten
      wide = steps.filter(q => dist(feet[q.foot.at(-1)](q.a).p, feet[q.foot.at(-1)](q.b).p) > 0.15 * s),
      // Der kleine Schritt, der das Gehen abschließt, gehört dazu
      ways = steps.filter(q => wide.some(x => q.a < x.b + 0.6 && q.b > x.a - 0.6)),
      walking = t =>
        Math.max(
          0,
          ...ways.map(q => ease(clamp((t - q.a) / 0.3 + 1, 0, 1)) * ease(clamp((q.b - t) / 0.3 + 1.5, 0, 1))),
        );
    loose = {};
    for (const c of ['l', 'r']) {
      const h = by['hand.' + c],
        a = by['arm.' + c],
        mine = rows.filter(r => r.v?.['hand.' + c] || r.plus?.['hand.' + c] || r.words?.length),
        at0 = rest['hand.' + c],
        G = frames.map(f => f.p[h.i]);
      let x = G[0],
        v = [0, 0, 0];
      loose[c] = G.map((goal, i) => {
        if (i)
          for (let k = 1; k <= 8; k++) {
            const now = mix(G[i - 1], goal, k / 8),
              vel = mul(sub(goal, G[i - 1]), 1 / dt);
            v = add(v, mul(add(mul(sub(now, x), w * w), mul(sub(mul(vel, 0.35), v), 2 * 0.4 * w)), dt / 8));
            x = add(x, mul(v, dt / 8));
          }
        const t = times[i],
          now = value('hand.' + c, t) ?? at0,
          // Hängt sie dort, wo sie von allein hängt?
          hangs = now && at0 ? ease(clamp(1.5 - Math.hypot(...sub3(now, at0)) / (9 * s), 0, 1)) : 0,
          own = mine.reduce((m, r) => m * ease(clamp((Math.abs(t - r.t) - 0.05) / 0.3, 0, 1)), 1),
          touching = Math.max(0, ...props.filter(q => q.side === c || !q.body).map(q => q.w(t))),
          d = sub(x, goal),
          far = Math.hypot(d[0], d[2]),
          k =
            far < 1e-6
              ? 0
              : ((0.13 * s * Math.tanh(far / (0.13 * s))) / far) *
                Math.min(1, fill) *
                hangs *
                own *
                (1 - walking(t)) *
                (1 - touching) *
                window(t) *
                ease(clamp((clip.dur - 0.12 - t) / 0.6, 0, 1)) *
                (blows.some(q => t > q.a - 0.2 && t < q.b + 0.3) ? 0 : 1),
          len1 = dist(frames[i].p[a.i], goal);
        return [k * d[0], (0.5 * (k * far) ** 2) / len1 + 0.22 * k * far, k * d[2]];
      });
    }
    frames = times.map((_, i) => pose(i));
  }
  // Käme eine Hand in Kopf, Rumpf oder Oberschenkel, hält sie Abstand. Weich über die Zeit, sonst zuckt sie davor zurück
  for (let round = 0; round < 3; round++) {
    const more = apart();
    if (!more) break;
    push = Object.fromEntries(
      ['l', 'r'].map(c => [c, more[c].map((v, i) => add(v, push?.[c][i] ?? [0, 0, 0]))]),
    );
    frames = times.map((_, i) => pose(i));
  }
  // Wie weit eine Hand dafür von ihrem geschriebenen Weg abweicht und um welches Teil sie herumgeht: `check` nennt es.
  // Sonst sähe man davon nur ihr Tempo
  const detour = ['l', 'r'].flatMap(c => {
    const far = (push?.[c] ?? []).map(v => len(v)),
      i = far.indexOf(Math.max(0, ...far)),
      h = by['hand.' + c],
      own = h && egg(h);
    if (i < 0 || !own || far[i] < 0.06 * s) return [];
    const A = sub(add(frames[i].p[h.i], qrot(frames[i].W[h.i], own.mid)), push[c][i]),
      r = [...own.e].sort((x, y) => x - y)[1],
      [part] = nodes
        .filter(n => /^(head|neck|spine\d?|hips|leg\.[lr])$/.test(n.name))
        .map(n => [n.name, egg(n)])
        .filter(q => q[1])
        .map(([name, g]) => [name, inside(g, frames[i], A, r)])
        .sort((x, y) => y[1] - x[1])[0],
      on = far.map((v, k) => (v > 0.03 * s ? times[k] : null)).filter(t => t !== null);
    return [{ side: c, far: far[i], t: times[i], a: on[0], b: on.at(-1), part }];
  });
  // Was eine Hand bis hier noch ruckt, wird über die Nachbarbilder geglättet. Schläge bleiben scharf, und was aufliegt, bleibt liegen
  for (let round = 0; fill && !over && round < 2; round++) {
    const dt = times[1],
      most = 50 * Math.sqrt(s),
      more = {};
    let any = false;
    for (const c of ['l', 'r']) {
      const h = by['hand.' + c],
        P = frames.map(f => f.p[h.i]),
        last = P.length - 1,
        w0 = P.map((p, i) => {
          if (!C['hand.' + c] || i < 2 || i > last - 2) return 0;
          const t = times[i],
            a = len(add(sub(P[i + 1], mul(p, 2)), P[i - 1])) / dt / dt;
          if (blows.some(q => t > q.a - 0.06 && t < q.b + 0.12)) return 0;
          return (
            clamp(a / most - 1, 0, 1) * (1 - Math.max(0, ...props.filter(q => q.side === c).map(q => q.w(t))))
          );
        }),
        w = w0.map((_, i) =>
          Math.max(...[-2, -1, 0, 1, 2].map(k => (w0[i + k] ?? 0) * (1 - Math.abs(k) / 3))),
        );
      if (Math.max(...w) > 0.05) any = true;
      more[c] = P.map((p, i) =>
        w[i]
          ? mul(
              sub(
                [0, 1, 2].map(
                  k => (P[i - 2][k] + 4 * P[i - 1][k] + 6 * p[k] + 4 * P[i + 1][k] + P[i + 2][k]) / 16,
                ),
                p,
              ),
              w[i],
            )
          : [0, 0, 0],
      );
    }
    if (!any) break;
    push = Object.fromEntries(
      ['l', 'r'].map(c => [c, more[c].map((v, i) => add(v, push?.[c][i] ?? [0, 0, 0]))]),
    );
    frames = times.map((_, i) => pose(i));
  }
  // Jedes Körperteil als Ellipsoid: Mitte und halbe Maße in seinen eigenen Achsen
  function egg(n) {
    const L = n.hull ?? n.samples ?? [];
    if (!L.length) return null;
    const lo = [0, 1, 2].map(k => Math.min(...L.map(q => q.p[k] - q.r))),
      hi = [0, 1, 2].map(k => Math.max(...L.map(q => q.p[k] + q.r)));
    return { n, mid: mul(add(lo, hi), 0.5), e: mul(sub(hi, lo), 0.5) };
  }
  function inside({ n, mid, e }, f, A, r) {
    const x = sub(qrot(qinv(f.W[n.i]), sub(A, f.p[n.i])), mid),
      g = x.map((v, k) => v / (e[k] + r) ** 2),
      k = Math.sqrt(x.reduce((v, q, m) => v + q * g[m], 0));
    return k >= 1 || k < 1e-3 ? 0 : ((1 - k) * k) / len(g);
  }
  function apart() {
    const dt = times[1],
      w = Math.max(1, Math.round(0.09 / dt)),
      parts = nodes.filter(n => /^(head|neck|spine\d?|hips|leg\.[lr])$/.test(n.name)),
      eggs = parts.map(egg).filter(Boolean);
    let any = false;
    const res = {};
    for (const c of ['l', 'r']) {
      const h = by['hand.' + c],
        own = h && C['hand.' + c] ? egg(h) : null,
        loose = times.map(t => 1 - Math.max(0, ...props.filter(q => q.side === c).map(q => q.w(t)))),
        r = own && [...own.e].sort((a, b) => a - b)[1],
        out = frames.map(f => {
          let worst = 0,
            way = [0, 0, 0];
          if (!own) return way;
          const A = add(f.p[h.i], qrot(f.W[h.i], own.mid));
          for (const { n, mid, e } of eggs) {
            const W = f.W[n.i],
              x = sub(qrot(qinv(W), sub(A, f.p[n.i])), mid),
              g = x.map((v, k) => v / (e[k] + r) ** 2),
              k = Math.sqrt(x.reduce((v, q, m) => v + q * g[m], 0));
            if (k >= 1 || k < 1e-3) continue;
            const deep = ((1 - k) * k) / len(g);
            if (deep > worst) {
              worst = deep;
              way = mul(qrot(W, norm(g)), deep);
            }
          }
          return way;
        });
      const size = out.map((v, i) => len(v) * loose[i]);
      if (Math.max(0, ...size) > 0.006 * s) any = true;
      // Hülle über die Nachbarbilder, dann gemittelt
      const around = (i, r) =>
          Array.from({ length: 2 * r + 1 }, (_, k) => clamp(i - r + k, 0, times.length - 1)),
        top = out.map((_, i) => {
          const L = around(i, w),
            most = Math.max(...L.map(k => size[k])),
            sum = L.reduce((v, k) => add(v, out[k]), [0, 0, 0]);
          return len(sum) > 1e-9 ? mul(norm(sum), most) : [0, 0, 0];
        });
      res[c] = top.map((_, i) => {
        const L = around(i, w);
        return mul(
          L.reduce((v, k) => add(v, top[k]), [0, 0, 0]),
          (window(times[i]) * loose[i]) / L.length,
        );
      });
    }
    return any ? res : null;
  }
  // Die Hand hängt lose am Unterarm: Sie bleibt beim Losgehen zurück und schwingt beim Halten nach
  if (fill) {
    const dt = times[1],
      w = 2 * Math.PI * 4.5,
      drag = {};
    for (const c of ['l', 'r']) {
      const n = by['hand.' + c],
        l = 0.12 * s,
        G = frames.map(f => f.p[n.i]),
        dir = frames.map(f => norm(sub(f.p[n.i], f.p[n.parent]))),
        X = G.map((g, i) => add(g, mul(dir[i], l)));
      let x = X[0],
        v = [0, 0, 0];
      drag[c] = X.map((goal, i) => {
        if (i)
          for (let k = 1; k <= 8; k++) {
            const h = dt / 8,
              now = mix(X[i - 1], goal, k / 8),
              vel = mul(sub(goal, X[i - 1]), 1 / dt);
            v = add(v, mul(add(mul(sub(now, x), w * w), mul(sub(vel, v), 2 * 0.55 * w)), h));
            x = add(x, mul(v, h));
          }
        const r = spun(qfromto(dir[i], norm(sub(x, G[i])))),
          a = len(r);
        return turnBy(
          a < 1e-6 ? [0, 0, 0] : mul(r, ((22 * Math.tanh((0.7 * fill * a) / 22)) / a) * window(times[i])),
        );
      });
    }
    frames = times.map((_, i) => pose(i, drag));
  }
  // Die Spalten kennen nur Hüfte, Brust, Kopf und Hände. Nennt eine Zeile eine andere Haltung der Datei, kommen dort alle übrigen Gelenke
  // dazu: Unterarm, Handgelenk, Finger. Die Beine bleiben bei den gesetzten Füßen.
  if (!over) exact();
  function exact() {
    const pure = pureRows(rows),
      bones = nodes.filter(
        n => (n.fig || n.finger) && under[n.i] && n !== by.hips && !/^(leg|knee|foot|toe)/.test(n.name),
      ),
      local = (f, n) => qmul(qinv(f.W[n.parent]), f.W[n.i]),
      bare = r => (r.name ? place(r.name)[1] : null);
    let was = null;
    const L = rows.map((r, i) => {
      if (!pure[i]) return (was = null);
      was = r.name ? poseAt(bare(r), r.ln) : was;
      const f = frames[Math.round((r.t / clip.dur) * N)],
        turn = bones.map(n => qmul(qinv(local(f, n)), local(was, n)));
      return {
        t: r.t,
        pose: was,
        turn,
        far: Math.max(...turn.map(q => 2 * Math.acos(clamp(Math.abs(q[3]), 0, 1)))),
      };
    });
    if (!L.some(q => q?.far > 0.3 * D)) return;
    // Zwischen zwei gleichen Haltungen bleibt es dabei, sonst blendet es zur Zeile davor und danach über
    const reach = (i, k) => {
      const next = rows[i + k];
      if (!next) return Infinity;
      const gap = Math.abs(next.t - rows[i].t);
      return L[i + k]?.pose === L[i].pose ? gap : Math.min(0.7, gap);
    };
    frames = frames.map((f, j) => {
      const on = L.flatMap((q, i) => {
        if (!q) return [];
        const d = times[j] - q.t,
          room = reach(i, d < 0 ? -1 : 1),
          w = d === 0 || room === Infinity ? 1 : 1 - ease(clamp(Math.abs(d) / Math.max(room, 1e-3), 0, 1));
        return w > 1e-4 ? [{ w, turn: q.turn }] : [];
      });
      if (!on.length) return f;
      const qs = nodes.map(n => (n.parent < 0 ? null : local(f, n)));
      for (const { w, turn } of on)
        bones.forEach((n, k) => (qs[n.i] = qmul(qs[n.i], slerp([0, 0, 0, 1], turn[k], w))));
      const W = [...f.W],
        p = [...f.p];
      for (const n of nodes) {
        if (n.parent < 0 || !under[n.i] || n === by.hips) continue;
        W[n.i] = qnorm(qmul(W[n.parent], qs[n.i]));
        p[n.i] = add(p[n.parent], qrot(W[n.parent], loc[n.i].d));
      }
      return { ...f, W, p };
    });
  }
  // Liegt der Handteller wirklich auf, oder berühren nur Daumen und Finger?
  for (const q of props) {
    if (q.body || q.keep) continue;
    const f = frames[Math.round(((q.a + q.b) / 2 / clip.dur) * N)],
      P = skinAt(M, new Set([by['hand.' + q.side].i]), f);
    q.palm = P.length ? Math.max(0, Math.min(...P.map(v => dot(sub(v, q.fix.S), q.fix.d)))) : 0;
  }
  // Kommt die Hand am genannten Ort auch wirklich an, und zwar die ganze Zeit?
  for (const q of props) {
    if (!q.body || q.keep) continue;
    const L = [];
    times.forEach((t, i) => {
      if (t < q.a || t > q.b || touch.some(x => x !== q && x.limb === q.limb && x.w(t) > 0.05)) return;
      L.push({
        t,
        d: dist(frames[i].p[by['hand.' + q.side].i], spotAt(q, frames[i].W, frames[i].p, i).wrist),
      });
    });
    q.miss = L.sort((a, b) => b.d - a.d)[Math.floor(0.15 * L.length)];
  }
  const handShort = Math.max(
    0,
    ...props
      .filter(q => q.to === 'floor' && kneels.some(k => k.a <= q.b && k.b >= q.a))
      .map(q => q.short ?? 0),
  );
  if (handShort > 0.008 * s && (tune.lower ?? 0) < 0.12 * s)
    return posedFrames(
      M,
      clip,
      poseAt,
      fail,
      { ...tune, lower: (tune.lower ?? 0) + 1.3 * handShort + 0.005 * s },
      over,
    );
  return { frames, times, blows, steps, tune, touch, detour };
}
const sub3 = (a, b) => a.map((v, i) => v - b[i]);
