// Das Gesicht über die Zeit: Stimmungen, Blick, Lidschlag, Sprechen. Rechnet nur mit Zeiten und der Lage des Kopfes, gilt also für jede Figur.
import { add, sub, dot, clamp, qrot, qinv } from '../math.js';
import { UNITS, SOUND, moodOf, sounds } from './units.js';

const D = 180 / Math.PI,
  soft = u => {
    const x = clamp(u, 0, 1);
    return x * x * (3 - 2 * x);
  },
  // Kleiner Zufall, der bei demselben Clip immer gleich bleibt
  dice = name => {
    let h = 2166136261;
    for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return () => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return h / 4294967296;
    };
  },
  MOUTH = new Set(['jaw', 'smile', 'frown', 'stretch', 'round', 'press', 'teeth']);
// So weit drehen Augen bequem: seitlich, nach oben, nach unten
export const REACH = { side: 32, up: 20, down: 28 };

// face: { moods: [{ t, word | m, auto }], eyes: [{ t0, t1, deg | at, shut, wide }], mouth: [[t, k]], say: [{ a, b, text }] }
// env: { name, dur, loop, times, head(i) -> { p, W }, spot, neck, fwd, left, kind, hits: [t] }
export function facePlay(face, env) {
  const { dur, loop, times, kind = 'organic' } = env,
    mech = kind === 'mech',
    fail = m => {
      throw new Error(m);
    },
    rnd = dice(env.name + 'face'),
    moods = (face.moods ?? [])
      .map(q => ({ ...q, ...(q.m ?? moodOf(q.word, fail)) }))
      .sort((a, b) => a.t - b.t);
  if (!moods.length || moods[0].t > 0)
    moods.unshift({ t: 0, ...(loop && moods.length ? { ...moods.at(-1), t: 0 } : moodOf('neutral', fail)) });

  // Wie viel von jeder Stimmung gerade zu sehen ist. late: Der Mund folgt den Augen etwas später
  const share = (t, late) => {
      let w = moods.map((_, i) => (i === 0 ? 1 : 0));
      moods.forEach((q, i) => {
        if (!i) return;
        const len = mech ? 0.12 : q.name === 'neutral' ? moods[i - 1].off : q.on,
          a = Math.max(moods[i - 1].t, q.t - len),
          u = soft((t - late - a) / Math.max(0.04, q.t - a || len));
        w = w.map((v, k) => (k < i ? v * (1 - u) : k === i ? u : 0));
      });
      return w;
    },
    // Ein Ausdruck lebt: kurz stärker beim Kommen, dann läuft er etwas aus und schwankt leicht
    alive = (q, t, c) => {
      if (mech || q.name === 'asleep') return 1;
      const s = t - q.t,
        quick = q.on < 0.2,
        sway = loop ? Math.sin((2 * Math.PI * t) / dur) : Math.sin(1.7 * t + (c === 'l' ? 0 : 1.1));
      return (
        1 +
        (q.t > 0 ? 0.12 * Math.exp(-((s / 0.18) ** 2)) - (quick ? 0.25 : 0.12) * soft((s - 0.35) / 1.4) : 0) +
        0.05 * sway +
        (c === 'l' ? 0.04 : -0.04)
      );
    };

  // A laugh opens the mouth in bursts, strong at first and calmer later
  const haha = (q, t) =>
    mech
      ? 1
      : 1 -
        (0.16 + 0.24 * Math.exp(-Math.max(0, t - q.t) / 0.9)) *
          (0.5 - 0.5 * Math.cos(2 * Math.PI * 4.3 * Math.max(0, t - q.t)));

  // Kopf: wohin er zeigt, [links, oben] in Grad
  const N = times.length,
    aim = v => {
      const x = dot(v, env.left),
        z = dot(v, env.fwd);
      return [Math.atan2(x, z) * D, Math.atan2(v[1], Math.hypot(x, z)) * D];
    },
    heads = times.map((_, i) => env.head(i)),
    yaw = [];
  const way = heads.map(h => aim(qrot(h.W, env.fwd)));
  way.forEach((a, i) => {
    let y = a[0];
    if (i) while (y - yaw[i - 1] > 180) y -= 360;
    if (i) while (y - yaw[i - 1] < -180) y += 360;
    yaw.push(y);
  });
  const dt = times[1] - times[0],
    idx = t => clamp(Math.round(t / dt), 0, N - 1),
    looks = (face.eyes ?? []).filter(q => q.deg || q.at),
    limit = e => [clamp(e[0], -REACH.side, REACH.side), clamp(e[1], -REACH.down, REACH.up)],
    // Blick im Raum des Kopfes auf ein Ziel
    toward = (q, i) => {
      if (q.deg) return q.deg;
      const h = heads[i],
        eye = add(h.p, qrot(h.W, sub(env.spot, env.neck)));
      return limit(aim(qrot(qinv(h.W), sub(q.at(i), eye))));
    };
  // Ohne Ziel: Die Augen halten einen Punkt fest und springen voraus, sobald der Kopf sich wegdreht. Dabei wird gern geblinzelt
  const gaze = [],
    jumps = [];
  let G = null,
    rest = 0,
    off = [0, 0];
  for (let i = 0; i < N; i++) {
    const t = times[i],
      now = looks.findLast(q => t >= q.t0 - 0.08 && t <= q.t1 + 1e-6);
    if (now) {
      const id = now;
      if (G !== id) jumps.push({ t, v: 14 });
      G = id;
      gaze.push(toward(now, i));
      continue;
    }
    if (mech) {
      G = null;
      gaze.push([0, 0]);
      continue;
    }
    const j = idx(t + 0.24),
      soon = [yaw[j], way[j][1]];
    if (!Array.isArray(G) || Math.abs(G[0] - yaw[i]) > 13 || Math.abs(G[1] - way[i][1]) > 13 || t > rest) {
      const was = G;
      // In Ruhe wandert der Blick ein wenig
      off = t > rest && Array.isArray(was) ? [(rnd() - 0.5) * 9, (rnd() - 0.6) * 5] : [0, 0];
      G = [soon[0] + off[0], soon[1] + off[1]];
      rest = t + 0.9 + 1.8 * rnd();
      if (Array.isArray(was)) jumps.push({ t, v: Math.hypot(G[0] - was[0], G[1] - was[1]) });
    }
    gaze.push(limit([G[0] - yaw[i], G[1] - way[i][1]]));
  }
  // Ein Blicksprung dauert etwa 50 ms
  const r = Math.max(1, Math.round(0.022 / dt)),
    even = gaze.map((_, i) => {
      const L = gaze.slice(Math.max(0, i - r), i + r + 1);
      return [0, 1].map(k => L.reduce((s, v) => s + v[k], 0) / L.length);
    });
  if (loop)
    even.forEach((e, i) => {
      const u = soft((times[i] - dur + 0.1) / 0.1);
      even[i] = e.map((v, k) => v * (1 - u) + even[0][k] * u);
    });

  // Lidschlag: im Ruhezustand alle 3 bis 4 s, bei Blicksprüngen gern, im Augenblick eines Treffers nicht
  const blinks = [],
    moodAt = t => moods.findLast(q => q.t <= t + 1e-6) ?? moods[0],
    clear = t =>
      t > 0.12 &&
      t < dur - (loop ? 0.3 : 0.2) &&
      !blinks.some(b => Math.abs(b - t) < 0.7) &&
      !(env.hits ?? []).some(h => t > h - 0.35 && t < h + 0.12);
  if (face.blink !== false) {
    for (const j of jumps) if (j.v > 16 && clear(j.t) && rnd() < 0.75) blinks.push(j.t);
    let t = 0.5 + 1.6 * rnd();
    while (t < dur) {
      const often = moodAt(t).lid ?? 1;
      if (often > 0 && clear(t)) blinks.push(t);
      t += (2 + 3 * rnd()) / Math.max(0.2, often);
    }
    blinks.sort((a, b) => a - b);
  }
  const lid = t => {
    let v = 0;
    for (const b of blinks) {
      const slow = moodAt(b).name === 'tired' ? 1.8 : 1,
        s = (t - b) / slow;
      v = Math.max(v, s < 0 ? 1 + s / 0.07 : s < 0.035 ? 1 : 1 - (s - 0.035) / 0.15);
    }
    return soft(v);
  };

  // Sprechen: Laut für Laut, weich ineinander, Pausen an Satzzeichen
  const speech = (face.say ?? []).map(q => {
      const L = sounds(q.text),
        all = L.reduce((s, x) => s + x.len, 0) || 1;
      let t = q.a;
      return {
        ...q,
        L: L.map((x, i) => {
          const d = ((q.b - q.a) * x.len) / all,
            o = { ...x, a: t, b: t + d, loud: 0.8 + 0.35 * rnd() + (i < 3 ? 0.1 : 0) };
          t += d;
          return o;
        }),
      };
    }),
    talk = t => {
      const q = speech.find(q => t >= q.a - 0.12 && t <= q.b + 0.15);
      if (!q) return null;
      const u = {};
      let sum = 0;
      for (const x of q.L) {
        // Jeder Laut wirkt ein Stück in seine Nachbarn hinein
        const m = (x.a + x.b) / 2,
          w = Math.exp(-(((t - m) / Math.max(0.032, 0.55 * (x.b - x.a))) ** 2));
        if (w < 1e-3) continue;
        sum += w;
        for (const [k, v] of Object.entries(SOUND[x.q] ?? {}))
          u[k] = (u[k] ?? 0) + w * v * (k === 'jaw' ? x.loud : 1);
      }
      const edge = soft((t - q.a + 0.12) / 0.12) * soft((q.b + 0.15 - t) / 0.15);
      for (const k of Object.keys(u)) u[k] = (u[k] / Math.max(0.35, sum)) * edge;
      return { u, k: edge };
    };
  const mouth = face.mouth ?? [],
    jawAt = t => {
      if (!mouth.length) return null;
      const i = mouth.findLastIndex(q => q[0] <= t);
      const a = mouth[Math.max(0, i)],
        b = i < 0 ? null : mouth[i + 1],
        u = b ? soft((t - a[0]) / Math.max(1e-3, b[0] - a[0])) : 0,
        on = q => (q && q[1] !== null ? 1 : 0),
        v = on(a) ? a[1] : (b?.[1] ?? 0);
      // k: how much the written number counts here, the rest belongs to the mood
      return {
        v: v + ((on(b) ? b[1] : v) - v) * u,
        k: on(a) + (on(b) - on(a)) * u,
      };
    },
    held = (face.eyes ?? []).filter(q => q.shut || q.wide),
    near = (q, t) => soft((t - q.t0 + 0.1) / 0.1) * soft((q.t1 + 0.14 - t) / 0.14);

  const at = i => {
    const t = times[i],
      e = even[i],
      out = { l: {}, r: {}, mood: {}, e };
    for (const c of 'lr') {
      const u = Object.fromEntries(UNITS.map(k => [k, 0])),
        // Die linke Seite ist einen Hauch früher, beide Hälften sind nie ganz gleich
        side = mech ? 0 : c === 'l' ? 0 : 0.02,
        up = share(t, side),
        low = share(t, mech ? 0 : side + 0.06);
      moods.forEach((q, n) => {
        if (up[n] < 1e-4 && low[n] < 1e-4) return;
        const k = q.k * alive(q, t, c);
        for (const [key, v] of Object.entries(q.units)) {
          const [name, only] = key.split('.');
          if (!only || only === c)
            u[name] +=
              v *
              k *
              (q.name === 'laugh' && name === 'jaw' ? haha(q, t) : 1) *
              (MOUTH.has(name) ? low : up)[n];
        }
        if (c === 'l') out.mood[q.name] = (out.mood[q.name] ?? 0) + q.k * up[n];
      });
      const say = talk(t),
        own = jawAt(t);
      if (say)
        for (const k of MOUTH) {
          // Beim Sprechen führt der Laut, die Stimmung bleibt im Mundwinkel
          const keep = /smile|frown/.test(k) ? 1 - 0.35 * say.k : 1 - 0.85 * say.k;
          u[k] = u[k] * keep + (say.u[k] ?? 0);
        }
      if (own) u.jaw += (own.v - u.jaw) * own.k;
      for (const q of held) {
        const w = near(q, t);
        if (q.shut) u.blink = Math.max(u.blink, w);
        else u.wide = Math.max(u.wide, w);
      }
      u.blink = Math.max(u.blink, lid(t - 1.5 * side));
      if (u.blink > 0.5) u.wide *= 2 - 2 * Math.min(1, u.blink);
      for (const k of UNITS) u[k] = clamp(u[k], 0, 1);
      out[c] = u;
    }
    return out;
  };
  return { at, moods, blinks, jumps, looks, speech, gaze: even };
}

// Kopf, Brust und Schultern gehen mit der Stimmung mit: [[Zeit, [Kopf vor, Brust vor, Schultern hoch]], ...]
export function moodBody(moods, fail) {
  const L = moods.map(q => ({ t: q.t, ...moodOf(q.word, fail) })).sort((a, b) => a.t - b.t),
    of = q => q.body.map(v => v * q.k),
    out = [];
  if (!L.length) return [];
  if (L[0].t > 0) out.push([0, [0, 0, 0]]);
  for (const q of L) {
    const last = out.at(-1),
      a = q.t - 1.5 * q.on;
    // Der Körper folgt dem Gesicht etwas später und langsamer
    if (last && a > last[0] + 0.05) out.push([a, last[1]]);
    out.push([q.t > 0 ? q.t + 0.08 : 0, of(q)]);
  }
  return out;
}
