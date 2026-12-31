// Handhaltungen in Worten: `fingers.r=point` in einer Zeile oder `fingers.r 0:open 1.2:fist` unter dem Clip.
// Ohne Angabe folgt die Hand dem, was der Körper tut, sonst liegt sie locker.
import { D, add, sub, mul, dot, norm, clamp, qaxis, qinv, qmul, qnorm, qrot, slerp } from './math.js';

// Beugung von Zeige-, Mittel-, Ring- und kleinem Finger (0 gerade, 1 Faust), Fächer in Grad, Daumen: Wurzel, Mitte, Endglied, Drehung unter die Hand
const H = (i, m, r, p, fan, thumb) => ({ curl: [i, m, r, p], fan, thumb });
export const SHAPES = {
  relaxed: H(0.2, 0.27, 0.33, 0.38, 2, [4, 10, 12, 12]),
  open: H(0.02, 0, 0.02, 0.04, 9, [-14, 0, 0, 0]),
  flat: H(0, 0, 0, 0, 1, [0, 2, 0, 0]),
  spread: H(0, 0, 0, 0, 16, [-24, -5, -5, 0]),
  fist: H(1, 1, 1, 1, 0, [22, 38, 42, 62]),
  point: H(0, 0.92, 0.97, 1, 0, [20, 36, 34, 58]),
  claw: H([0.02, 0.6, 0.75], [0, 0.6, 0.75], [0.02, 0.6, 0.75], [0.05, 0.6, 0.75], 11, [-12, 26, 34, 18]),
  pinch: H([0.62, 0.42, 0.3], 0.42, 0.36, 0.3, 4, [12, 16, 22, 52]),
  cup: H(0.34, 0.36, 0.38, 0.42, 1, [6, 14, 16, 30]),
  thumbsup: H(1, 1, 1, 1, 0, [-24, -5, -10, 0]),
  peace: H(0, 0, 0.95, 1, 11, [24, 38, 38, 66]),
};
const SAME = {
  rest: 'relaxed',
  loose: 'relaxed',
  locker: 'relaxed',
  offen: 'open',
  palm: 'flat',
  flach: 'flat',
  gespreizt: 'spread',
  faust: 'fist',
  closed: 'fist',
  pointing: 'point',
  zeigen: 'point',
  kralle: 'claw',
  claws: 'claw',
  grab: 'cup',
  thumbs: 'thumbsup',
  thumb: 'thumbsup',
  daumen: 'thumbsup',
  victory: 'peace',
  ok: 'pinch',
};
export const HANDS = Object.keys(SHAPES);

export function shapeOf(s, fail) {
  const q =
      /^([a-z]+)(?::(\d*\.?\d+))?$/i.exec(s) ?? fail(`fingers: ${HANDS.join(' ')}, with :K for how much`),
    word = q[1].toLowerCase(),
    name = SHAPES[word] ? word : SAME[word];
  if (!name) fail(`"${q[1]}" is no shape of the hand: ${HANDS.join(' ')}`);
  return { name, k: q[2] === undefined ? 1 : clamp(+q[2], 0, 1.2) };
}

const list = h => [...h.curl.flatMap(c => (Array.isArray(c) ? c : [0.92 * c, c, c])), h.fan, ...h.thumb],
  FLAT = Object.fromEntries(Object.entries(SHAPES).map(([k, h]) => [k, list(h)])),
  // :K geht von der lockeren Hand aus
  values = q => FLAT.relaxed.map((v, i) => v + (FLAT[q.name][i] - v) * q.k),
  ease = u => {
    const v = clamp(u, 0, 1);
    return v * v * (3 - 2 * v);
  };

// Zeile unter dem Clip: `fingers.r fist`, `fingers.lr 0:open .8:fist`
export function fingerLine(clip, t, ln, fail) {
  const side = /^fingers\.(l|r|lr)$/.exec(t[0])?.[1];
  if (!side) return false;
  if (!t[1]) fail(`use: fingers.r fist, or fingers.r 0:open .8:fist (${HANDS.join(' ')})`);
  for (const s of t.slice(1)) {
    const q = /^(\d*\.?\d+):(.+)$/.exec(s);
    for (const c of side)
      (clip.fingers ??= []).push({ c, t: q ? +q[1] : 0, ...shapeOf(q ? q[2] : s, fail), ln });
  }
  return true;
}
export const wantsShapes = clip => !!clip.fingers?.length || !!clip.poses?.rows.some(r => r.fingers);

// Was Worte der Tabelle für die Hände heißen: [handelnde Hand, andere Hand]
const WORDS = {
  point: ['point'],
  punch: ['fist', 'fist'],
  guard: ['fist:.8', 'fist:.8'],
  windup: ['fist:.7'],
  wave: ['open'],
  cheer: ['fist', 'fist'],
  cover: ['spread:.7', 'spread:.7'],
  recoil: ['spread:.8', 'spread:.8'],
  reach: ['cup:.8'],
  support: ['flat'],
  carry: ['cup', 'cup'],
};
// Und was eine geschriebene Stimmung aus der lockeren Hand macht
const MOOD = {
  angry: 'fist:.75',
  effort: 'fist:.8',
  scared: 'spread:.6',
  surprised: 'spread:.8',
  pain: 'claw:.5',
  asleep: 'relaxed',
  focused: 'fist:.25',
};

// Je Hand die Haltungen über die Zeit
function plan(M, clip, dur, c) {
  const rows = clip.poses?.rows ?? [],
    keys = (clip.fingers ?? []).filter(q => q.c === c).map(q => ({ ...q, own: true })),
    own = keys.length > 0 || rows.some(r => r.fingers?.[c]),
    fail = m => {
      throw new Error(m);
    },
    moodAt = t => {
      const L = [
          ...(clip.face?.moods ?? []),
          ...rows.flatMap(r => (r.face?.mood ? [{ t: r.t, word: r.face.mood }] : [])),
        ]
          .filter(q => q.t <= t + 1e-6)
          .sort((a, b) => a.t - b.t),
        q = L.at(-1);
      return q && MOOD[/^[a-z]+/i.exec(q.word)?.[0]];
    },
    // Wo die fertige Bewegung schon Finger bewegt, bleiben sie ohne Wort, wie sie sind
    calm = t => ({ t, ...(clip.motion ? { free: true } : {}), ...shapeOf(moodAt(t) ?? 'relaxed', fail) });
  // Liegt die Hand auf, hat die Tabelle die Finger schon angelegt und die Höhe der Hand damit ausgemessen. Eine andere Form danach
  // stellte den Daumen durch den Boden oder hob die Hand von der Brust. Auch bei geschriebenem `flat` bleibt der Daumen daneben
  const lies = r => {
    const on = r.on?.[`hand.${c}`];
    // Auch auf Knie und Schenkel: Die gewölbte Hand steckte dort mit den Fingern im Bein
    return !!on && (!M.by[on.to]?.fig || /^(knee|leg)/.test(on.to));
  };
  let last = null;
  for (const r of rows) {
    let q = r.fingers?.[c];
    if (q) q = { t: r.t, ...q, own: true, ...(q.name === 'flat' && lies(r) ? { lies: true } : {}) };
    else if (r.hold && last) q = { ...last, t: r.t };
    else {
      for (const w of r.words ?? []) {
        const say = WORDS[w.word]?.[w.side.includes(c) ? 0 : 1];
        if (say && w.k > 0.3) q = { t: r.t, ...shapeOf(say, fail) };
      }
      // Was aufliegt, liegt flach. Am eigenen Körper schmiegt die Hand sich an
      const on = r.on?.[`hand.${c}`];
      if (on)
        q = {
          t: r.t,
          ...shapeOf(/^(floor|support)$/.test(on.to) || !M.by[on.to]?.fig ? 'flat' : 'cup:.7', fail),
          ...(lies(r) ? { lies: true, free: true } : {}),
        };
      q ??= calm(r.t);
    }
    keys.push((last = q));
  }
  if (!rows.length) {
    if (clip.gait?.kind === 'strike') keys.push({ t: 0, ...shapeOf('fist:.9', fail) });
    for (const q of clip.face?.moods ?? []) if (!own) keys.push(calm(q.t));
  }
  keys.sort((a, b) => a.t - b.t);
  // Eigene Zeilen unter dem Clip gehen vor
  const L = clip.fingers?.some(q => q.c === c) ? keys.filter(q => q.own) : keys;
  if (!L.length || L[0].t > 1e-6) L.unshift(calm(0));
  if (clip.loop && L.length > 1 && L.at(-1).t < dur - 0.01) L.push({ ...L[0], t: dur });
  return { L, own };
}

// Läuft über die fertigen Bilder. Wer ein Ding greift, dessen Finger legt danach graspFingers an.
// grips: Spuren von `grip.r`, die gehen vor. walk: Die Bewegung selbst hat schon Finger (Gangarten, Ruhe).
export function shapeFingers(M, clip, frames, times, grips, walk) {
  const { nodes } = M,
    dur = times.at(-1),
    out = {};
  for (const c of 'lr') {
    const F = nodes.filter(n => n.finger?.c === c);
    const own1 = grips.filter(T => T.grip === c);
    if (!F.length || M.held.some(w => w.hand === c) || own1.some(T => !T.much)) continue;
    const { L, own } = plan(M, clip, dur, c);
    // Nichts gesagt und die Datei bewegt die Finger selbst
    if (
      L.every(q => q.free) ||
      (walk?.[c] !== undefined && L.length === 1 && L[0].name === 'relaxed' && !own)
    )
      continue;
    out[c] = { L, own };
    const V = L.map(values),
      // Hinein geht es rasch kurz vor der Zeile, wieder heraus gleich nach ihr
      at = t => {
        let k = 0;
        while (k < L.length - 1 && L[k + 1].t <= t) k++;
        const a = L[k],
          b = L[k + 1];
        if (!b) return { v: V[k], w: a.free ? 0 : 1, lies: a.lies ? 1 : 0 };
        const gap = b.t - a.t,
          calm = b.name === 'relaxed',
          len = Math.min(gap, calm ? 0.6 : 0.4) || 1e-6,
          u = ease(calm ? (t - a.t) / len : (t - b.t + len) / len);
        return {
          v: V[k].map((x, i) => x + (V[k + 1][i] - x) * u),
          w: (a.free ? 0 : 1 - u) + (b.free ? 0 : u),
          lies: (a.lies ? 1 - u : 0) + (b.lies ? u : 0),
        };
      },
      // Wie locker die Hand gerade ist: 1 ohne Vorhaben, 0 bei Faust, Zeigen, flacher Hand
      slack = t => {
        let k = 0;
        while (k < L.length - 1 && L[k + 1].t <= t) k++;
        const one = q => (q.name === 'relaxed' ? 1 : /^(cup|open)$/.test(q.name) ? 0.35 : 0),
          b = L[k + 1];
        return b ? one(L[k]) + (one(b) - one(L[k])) * ease((t - L[k].t) / (b.t - L[k].t || 1)) : one(L[k]);
      },
      hand = M.by['hand.' + c],
      ids = ['index', 'middle', 'ring', 'pinky', 'thumb'],
      parts = F.map(n => {
        const f = ids.indexOf(n.name.slice(0, -3)),
          j = +n.name.at(-3) - 1,
          kid = nodes.find(m => m.finger && m.parent === n.i),
          out = kid ? sub(kid.rest, n.rest) : mul(sub(n.rest, nodes[n.parent].rest), 0.85),
          // So liegt das Glied im Raum der Hand, für die Trägheit
          axis = qrot(qinv(n.M), n.finger.axis),
          tip = sub(F.filter(m => m.name.startsWith(ids[f])).at(-1).rest, hand.rest),
          push = [
            axis[1] * tip[2] - axis[2] * tip[1],
            axis[2] * tip[0] - axis[0] * tip[2],
            axis[0] * tip[1] - axis[1] * tip[0],
          ];
        return { n, f, j, push, out };
      }),
      // Lockere Finger hängen der Hand ein wenig nach
      pull = times.map((_, i) => {
        const wrap = clip.loop && dur > 0,
          p = j => {
            const m = times.length - 1,
              q = wrap ? ((j % m) + m) % m : clamp(j, 0, m);
            return add(frames[q].p[hand.i], qrot(frames[q].W[hand.i], mul(parts[0].out, 2)));
          },
          h = Math.max(1, Math.round(0.05 / (dur / (times.length - 1) || 1))),
          v = mul(sub(p(i), p(i - 2 * h)), 1 / (2 * h * (dur / (times.length - 1) || 1)));
        // Tempo der Hand gegenüber der Hüfte, damit Gehen allein nichts auslöst
        const hp = M.by.hips.i,
          g = j =>
            frames[
              wrap
                ? ((j % (times.length - 1)) + times.length - 1) % (times.length - 1)
                : clamp(j, 0, times.length - 1)
            ].p[hp],
          b = mul(sub(g(i), g(i - 2 * h)), 1 / (2 * h * (dur / (times.length - 1) || 1)));
        return qrot(qinv(frames[i].W[hand.i]), sub(v, b));
      });
    // Eine lockere Hand steht nie still. Kippt das Handgelenk nach hinten, ziehen die Sehnen die Finger zu, kippt es nach vorn, gehen sie auf.
    // Holt der Arm aus, öffnet sie sich, kommt er an, schließt sie sich wieder. Dazu bewegt sich jeder Finger ein wenig für sich
    const arm = nodes[hand.parent],
      lead = F.find(n => /^middle1/.test(n.name)) ?? F[0],
      dt = dur / (times.length - 1) || 1,
      wrap = i => {
        const m = times.length - 1;
        return clip.loop ? ((i % m) + m) % m : clamp(i, 0, m);
      },
      soft = (L, sec) => {
        const n = Math.max(1, Math.round((2 * sec) / dt)),
          w = Array.from({ length: 2 * n + 1 }, (_, k) => Math.exp(-0.5 * (((k - n) * dt) / sec) ** 2)),
          all = w.reduce((a, b) => a + b, 0);
        return L.map((_, i) => w.reduce((v, x, k) => v + x * L[wrap(i + k - n)], 0) / all);
      },
      wrist = soft(
        frames
          .map(f => {
            const X = k => qmul(f.W[k.i], qinv(k.M)),
              q = qmul(qinv(X(arm)), X(hand)),
              a = lead.finger.axis;
            return (2 * Math.atan2(q[0] * a[0] + q[1] * a[1] + q[2] * a[2], q[3])) / D;
          })
          .map(v => v - 360 * Math.round(v / 360)),
        0.05,
      ),
      reach = soft(
        pull.map(v => clamp(Math.hypot(...v) / 1.1, 0, 1)),
        0.09,
      ),
      seed = [...((clip.name ?? '') + c)].reduce((h, x) => (h * 31 + x.charCodeAt(0)) % 997, 7),
      hum = (t, d) =>
        [
          [2.9, 1],
          [1.7, 0.6],
          [1.1, 0.3],
        ].reduce((v, [T, a], k) => {
          // In einer Schleife geht jede Welle ganz auf
          const turns = clip.loop ? Math.max(1, Math.round(dur / T)) / dur : 1 / T;
          return v + a * Math.sin(2 * Math.PI * turns * t + seed * (k + 1) + d * (0.75 + 0.3 * k));
        }, 0) / 1.5,
      // Ein Blick auf Maschinen und auf Hände, die etwas vorhaben: Dort bleibt es still
      life = clip.life === 0 || clip.poses?.fill === 0 ? 0 : 1;
    // Kommt die Hand schräg am Boden an oder löst sie sich, geben die Finger nach oben nach, statt mit den Spitzen einzutauchen
    const rows = M.ground ? (clip.poses?.rows ?? []) : [],
      down = rows.flatMap((r, k) =>
        /^(floor|support)$/.test(r.on?.[`hand.${c}`]?.to ?? '')
          ? [[rows[k - 1]?.t ?? r.t, rows[k + 1]?.t ?? r.t]]
          : [],
      ),
      digits = [0, 1, 2, 3].map(d => parts.filter(q => q.f === d)).filter(L => L.length),
      yieldTo = (f, L) => {
        const root = L[0].n,
          from = f.p[root.i],
          ax = qrot(qmul(f.W[root.i], qinv(root.M)), root.finger.axis),
          low = deg => {
            const R = qaxis(ax, -deg);
            return Math.min(
              ...L.map(({ n, out }) => {
                const end = add(f.p[n.i], qrot(f.W[n.i], out));
                return from[1] + qrot(R, sub(end, from))[1] - (n.thick ?? 0.006 * M.scale);
              }),
            );
          };
        if (low(0) >= 0 || low(55) <= low(0)) return;
        let [lo, hi] = [0, 55];
        for (let k = 0; k < 10; k++) {
          const m = (lo + hi) / 2;
          if (low(m) < 0) lo = m;
          else hi = m;
        }
        const R = qaxis(ax, -hi);
        for (const { n } of L) {
          f.p[n.i] = add(from, qrot(R, sub(f.p[n.i], from)));
          f.W[n.i] = qnorm(qmul(R, f.W[n.i]));
        }
      };
    frames.forEach((f, i) => {
      const old = F.map(n => {
        const X = k => qmul(f.W[k], qinv(nodes[k].M));
        return qmul(qinv(X(n.parent)), X(n.i));
      });
      parts.forEach(({ n, f: d, j, push }, k) => {
        // Der kleine Finger geht voran, der Zeigefinger folgt; der Daumen kommt zuletzt
        const lag = [0.036, 0.024, 0.012, 0, 0.045][d],
          t = clip.loop && dur ? (times[i] - lag + dur) % dur : Math.max(0, times[i] - lag),
          { v, w: w0, lies } = at(t),
          R = n.finger,
          tight = d < 4 ? clamp(v[3 * d + 1], 0, 1) : clamp(v[16] / 60, 0, 1),
          drag =
            clamp((-2.2 * dot(pull[i], push)) / (Math.hypot(...push) || 1), -7, 7) *
              (1 - tight) *
              [1, 0.8, 0.6][j] || 0,
          // Nur so weit, wie die Hand wirklich locker ist
          idle = life * slack(t),
          u = clip.loop ? i : Math.max(0, i - Math.round(lag / dt)),
          alive =
            idle *
            (clamp(-0.3 * wrist[u], -9, 16) * [1, 0.9, 0.5][j] -
              11 * reach[u] * [0.8, 1, 0.7][j] +
              [5, 4.5, 4.5, 5.5, 3][d] * [0.8, 1, 0.6][j] * hum(t, d));
        let q,
          w = w0;
        if (d < 4) {
          // Ganz gerade ist kein lebender Finger, gebogen wird er erst durch die Grenze seiner Gelenke
          q = qaxis(R.axis, R.lo + (R.hi - R.lo) * v[3 * d + j] + drag + alive);
          if (R.fan) q = qmul(qaxis(R.fan, [1, 0.12, 0.7, 1.5][d] * v[12]), q);
        } else {
          q = qaxis(R.axis, v[13 + j] + 0.5 * drag + 0.6 * alive);
          if (R.roll) q = qmul(qaxis(R.roll, v[16]), q);
        }
        if (d === 4) w *= 1 - lies;
        w *= 1 - Math.max(0, ...own1.map(T => T.much(times[i])[0]));
        if (w < 1) q = slerp(old[k], q, w);
        const up = nodes[n.parent],
          X = qmul(f.W[up.i], qinv(up.M));
        f.W[n.i] = qnorm(qmul(qmul(X, q), n.M));
        f.p[n.i] = add(f.p[up.i], qrot(f.W[up.i], sub(n.rest, up.rest)));
      });
      if (down.some(([a, b]) => times[i] >= a && times[i] <= b)) for (const L of digits) yieldTo(f, L);
    });
  }
  return out;
}

// Zeile für `check`
export function fingerReport(M, clip, S) {
  const out = [],
    r2 = v => String(+v.toFixed(2)),
    has = M.nodes.some(n => n.finger);
  if (!has && wantsShapes(clip))
    out.push(
      'TIP HANDS this figure has no finger bones: `fingers` shows nothing, the arm alone has to tell it',
    );
  for (const c of 'lr') {
    const H = S.hands?.[c];
    if (
      S.hands &&
      !H &&
      has &&
      ((clip.fingers ?? []).some(q => q.c === c) || clip.poses?.rows.some(r => r.fingers?.[c]))
    )
      out.push(
        `TIP HANDS hand.${c} holds something, its fingers stay around it: \`fingers.${c}\` is not used`,
      );
    if (!H) continue;
    const L = H.L.filter((q, i) => i === 0 || q.name !== H.L[i - 1].name || q.k !== H.L[i - 1].k);
    if (L.length === 1 && L[0].name === 'relaxed') continue;
    out.push(
      `fingers.${c}: ${L.map(q => `${q.free && !q.lies ? 'as in the motion' : q.name}${q.k !== 1 ? ':' + r2(q.k) : ''}${q.t > 0 ? ` at ${r2(q.t)}` : ''}`).join(', ')}${H.own ? '' : ' (by itself)'}`,
    );
  }
  return out;
}

// Finger, deren Namen niemand kennt, an ihrer Lage erkennen: Ketten an der Hand, der Daumen steht ab, der Rest liegt der Reihe nach daneben.
// at(i) Ort, kids(i) Kinder, names. Ergebnis: { thumb1: Knoten, ... } ohne Seite
export function findFingers(hand, elbow, at, kids, names) {
  const skip = /nub|end\b|_end|\bik|ikt|scal|cover|twist|weapon|prop|socket|attach|helper|ctrl|control/i,
    paths = [],
    down = (i, L) => {
      const K = kids(i).filter(k => !skip.test(names[k]));
      if (!K.length) paths.push([...L, i]);
      for (const k of K) down(k, [...L, i]);
    };
  for (const k of kids(hand)) if (!skip.test(names[k])) down(k, []);
  const gap = (a, b) => Math.hypot(...sub(at(a), at(b))),
    arm = gap(elbow, hand),
    seen = new Set(),
    digits = [];
  for (let L of paths.sort((a, b) => b.length - a.length)) {
    L = L.filter(i => !/palm|metacarp|carpal/i.test(names[i]) || /thumb/i.test(names[i]));
    // Mittelhandknochen ohne Namen: das erste von vier Gliedern dicht am Handgelenk
    if (L.length > 3 && gap(hand, L[0]) < 0.4 * gap(hand, L[1])) L = L.slice(1);
    L = L.filter(i => !seen.has(i)).slice(0, 3);
    if (L.length < 2 || gap(hand, L[0]) > 0.9 * arm || gap(L[0], L[1]) < 0.02 * arm) continue;
    L.forEach(i => seen.add(i));
    digits.push(L);
  }
  if (digits.length < 3 || digits.length > 5) return {};
  const dir = L => norm(sub(at(L[1]), at(L[0]))),
    named = digits.find(L => /thumb|daumen|finger_?0/i.test(names[L[0]])),
    off = L => {
      const R = digits.filter(q => q !== L),
        m = norm(R.map(dir).reduce(add));
      return (
        Math.acos(clamp(dot(dir(L), m), -1, 1)) / D +
        40 * (1 - gap(hand, L[0]) / Math.max(...R.map(q => gap(hand, q[0]))))
      );
    },
    far = [...digits].sort((a, b) => off(b) - off(a))[0],
    thumb = named ?? (off(far) > 32 ? far : null),
    rest = digits.filter(L => L !== thumb);
  if (rest.length < 3 && !(rest.length === 2 && thumb)) return {};
  // Vom Daumen weg, ohne Daumen von vorn nach hinten: So hängen Hände in jeder Ruhehaltung
  const key = thumb ? L => gap(L[0], thumb[0]) : L => -at(L[0])[2];
  rest.sort((a, b) => key(a) - key(b));
  if (rest.length > 4) return {};
  const ids =
      rest.length === 4
        ? ['index', 'middle', 'ring', 'pinky']
        : rest.length === 3
          ? ['index', 'middle', 'pinky']
          : ['index', 'middle'],
    out = {};
  rest.forEach((L, k) => L.forEach((i, j) => (out[ids[k] + (j + 1)] = i)));
  thumb?.forEach((i, j) => (out['thumb' + (j + 1)] = i));
  return out;
}
