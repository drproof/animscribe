// `strike` auf einer fertigen Bewegung: Der Clip gibt Ausholen und Haltung vor. Hier kommen Tempo, Treffer und Anhalten dazu.
import { add, sub, mul, dot, len, dist, clamp, lerp, qrot, qmul, qinv, slerp, mix, norm, D } from './math.js';
import { roundCone } from './shapes.js';
import { calm } from './lift.js';
import { rebound, strikeTools, heaviness } from './weapon.js';

const sm = (a, b, x) => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

// Weg der Trefferstelle im unveränderten Clip und die Stellen, auf die es ankommt
export function readBlow(M, S, side, goal) {
  const hand = M.by['hand.' + side],
    weapon = M.held.find(w => w.hand === side),
    tip = weapon ? add(weapon.at, mul(weapon.axis, weapon.strikeAt)) : qrot([0, 0, 0, 1], [0, 0, 0]),
    P = S.frames.map(f => add(f.p[hand.i], qrot(f.W[hand.i], tip))),
    T = S.times,
    n = P.length,
    raw = P.map((p, k) => {
      const a = Math.max(0, k - 1),
        b = Math.min(n - 1, k + 1);
      return dist(P[a], P[b]) / (T[b] - T[a]);
    }),
    v = raw.map((_, k) => (raw[Math.max(0, k - 1)] + raw[k] + raw[Math.min(n - 1, k + 1)]) / 3),
    most = Math.max(...v),
    hips = k => S.frames[k].p[M.by.hips.i],
    pivot = hips(0),
    flat = p => Math.hypot(p[0] - pivot[0], p[2] - pivot[2]),
    // Abstand zum Ziel in Reichweite und Höhe. Zur Seite dreht sich die Figur.
    off = k => Math.hypot(flat(P[k]) - flat(goal), P[k][1] - goal[1]),
    // Gesucht ist der Schwung, der auf das Ziel zugeht, nicht das Ausholen davor. Ohne Ziel zählt nach vorn und unten.
    toward = k => {
      const a = Math.max(0, k - 2),
        b = Math.min(n - 1, k + 2),
        d = sub(P[b], P[a]),
        l = len(d) || 1;
      if (!goal) return (0.8 * d[2] - 0.6 * d[1]) / l;
      const u = [flat(goal) - flat(P[k]), goal[1] - P[k][1]],
        m = Math.hypot(...u) || 1;
      return m < 0.1 * M.scale ? 1 : ((flat(P[b]) - flat(P[a])) * u[0] + d[1] * u[1]) / m / l;
    },
    // So weit müsste sich die Figur zum Ziel drehen
    turn = k => {
      if (!goal) return 0;
      const a =
        (Math.atan2(goal[0] - pivot[0], goal[2] - pivot[2]) -
          Math.atan2(P[k][0] - pivot[0], P[k][2] - pivot[2])) /
        D;
      return a - 360 * Math.round(a / 360);
    },
    // Ein Schlag holt weit aus: so viel näher kommt die Waffe dem Ziel in der letzten Zeit
    near = Math.round(0.8 / (T[1] - T[0])),
    gain = k => {
      const from = Math.max(0, k - near),
        way = goal
          ? Math.max(...P.slice(from, k + 1).map((_, j) => off(from + j))) - off(k)
          : Math.max(...P.slice(from, k + 1).map(p => dist(p, P[k])));
      return clamp(way / (0.8 * M.scale), 0.05, 1);
    },
    score = v.map((x, k) =>
      x > 0.4 * most
        ? x *
          (0.35 + Math.max(0, toward(k))) *
          gain(k) *
          clamp((T[k] / 0.75) ** 2, 0.03, 1) *
          clamp(1.3 - Math.abs(turn(k)) / 70, 0.1, 1)
        : 0,
    ),
    fast = score.reduce((a, x, k) => (x > score[a] ? k : a), 0),
    top = v[fast];
  // Der Treffer liegt am Ende des Schwungs: Entweder kommt die Waffe dem Ziel am nächsten, oder sie wird langsamer
  let end = fast;
  while (end < n - 2 && v[end + 1] > 0.5 * top && T[end] - T[fast] < 0.4) end++;
  let hit = end;
  if (goal) {
    const cost = k => off(k) + 0.6 * M.scale * (1 - v[k] / top);
    for (let k = Math.max(1, fast - Math.round(0.12 / (T[1] - T[0]))); k <= end; k++)
      if (cost(k) < cost(hit)) hit = k;
  }
  let wind = Math.max(0, fast - 1);
  while (wind > 0 && v[wind] > 0.25 * top && T[fast] - T[wind] < 0.9) wind--;
  // Ab wann die Waffe das Ziel hinter sich hat und nicht noch einmal hindurchgeht
  let clear = n - 1;
  while (clear > hit + 2 && dist(P[clear - 1], P[hit]) > 0.3 * M.scale) clear--;
  let back = hit;
  while (back > wind && dist(P[back], P[hit]) < 0.35 * M.scale) back--;
  return {
    wind: T[wind],
    hit: T[hit],
    clear: T[clear],
    // So weit zurück auf dem eigenen Weg ist die Waffe vom Ziel weg
    back: T[hit] - T[back],
    speed: v[hit],
    top,
    dur: S.dur,
    turn: turn(hit),
    spot: P[hit],
  };
}

const low = (M, a) => {
  const n = a.ref && !a.anchor && !a.off?.some(Boolean) && M.by[a.ref];
  return n && !n.fig && n.samples?.length
    ? Math.max(...n.samples.map(q => n.rest[1] + qrot(n.R, q.p)[1] + q.r)) < 0.5 * M.scale
    : false;
};

// Zeiten festlegen. raw = der fertige Clip mit Waffe, ohne Zusätze
export function planBlow(M, clip, raw, locate) {
  const b = clip.blow,
    { opt } = b,
    s = M.scale,
    q = raw.clip.motion.tempo ?? 1,
    // Niedrige Dinge trifft man oben, nicht an der Seite
    goal = opt.at && locate(low(M, opt.at) ? Object.assign(opt.at, { anchor: 'top' }) : opt.at),
    // Ohne Angabe schlägt die Hand mit der Waffe, sonst die Faust, die schneller und näher ans Ziel kommt
    side = (opt.hand ??=
      M.held[0]?.hand ??
      ['r', 'l']
        .map(c => ({ c, b: readBlow(M, raw, c, goal) }))
        .map(({ c, b }) => ({ c, v: b.speed / s - (goal ? 6 * (dist(b.spot, goal) / s) : 0) }))
        .reduce((a, b) => (b.v > a.v + 0.3 ? b : a)).c),
    weapon = M.held.find(w => w.hand === side),
    see = readBlow(M, raw, side, goal),
    heavy = weapon ? heaviness(weapon, s) : 0,
    // So schnell schlägt ein Körper dieser Größe von selbst
    want = (opt.power ?? 1) * (weapon ? 8.5 - 0.8 * heavy : 5.5) * Math.sqrt(s / 1.03),
    fast = clip.pace ? 1 : clamp(want / see.speed, 1, Math.max(1, Math.min(2.8, (1.4 * want) / see.top))),
    mode = opt.through ? 'through' : opt.bounce ? 'bounce' : opt.stop || opt.at ? 'stop' : 'through',
    swing = (see.hit - see.wind) / fast,
    // Vor dem Schlag kommt das Ausholen in seinem eigenen Tempo
    impact = Math.max(1, Math.round((opt.impact ?? see.wind + swing) * clip.fps)) / clip.fps,
    wind = Math.max(0.02, impact - swing);
  // Die Figur dreht sich von Anfang an zum Ziel, höchstens so weit, dass es noch dieselbe Szene ist
  if (Math.abs(see.turn) > 2) clip.motion.yaw = clamp(see.turn, -50, 50);
  // Wohin das Ziel müsste, damit der Clip es ohne Zutun trifft
  if (goal) b.own = sub(see.spot, goal);
  b.mode = mode;
  b.see = see;
  b.fast = fast;
  if (clip.pace) {
    // Eigene Zeiten gehen vor. Gesucht wird nur, wann darin der Treffer liegt.
    const K = clip.pace.k,
      at = K.findIndex(([, [v]]) => v >= see.hit * q);
    if (at < 1)
      throw new Error(`strike: your pace ends before the hit at ${see.hit.toFixed(2)}s of the motion`);
    b.impact = null;
    b.source = see.hit;
  } else {
    b.impact = impact;
    b.source = see.hit;
    const stops = mode !== 'through',
      hold = stops ? (mode === 'bounce' ? 0.1 : 0.16) : 0,
      fade = 0.45;
    if (stops) b.skip = { hold, fade, draw: 0.3, back: see.back, clear: Math.max(see.clear, see.hit + 0.1) };
    const left = stops ? see.dur - b.skip.clear + hold : see.dur - see.hit;
    // Der Treffer liegt genau auf einem Bild, bei schnellen Waffen sind es sonst mehrere Zentimeter
    if (!clip.given) clip.dur = Math.max(impact + left, impact + hold + fade + 0.3);
    clip.dur = Math.ceil(clip.dur * clip.fps - 1e-6) / clip.fps;
    if (clip.dur < impact + 0.2)
      throw new Error(
        `strike: the hit is at ${impact.toFixed(2)}s, make the clip longer or give \`impact T\``,
      );
    const K = [
      [0, clamp(see.wind - 1.25 * wind, 0, see.wind)],
      [wind, see.wind],
      [impact, see.hit],
    ];
    // Der Schwung wird bis zum Treffer schneller
    // Auch im Treffer hat sie noch Tempo, danach übernimmt blowPose oder der Clip
    if (clip.dur - impact > 0.3 && see.dur > see.hit + 0.1) K.push([impact + 0.1 / fast, see.hit + 0.1]);
    if (swing > 0.12) K.splice(2, 0, [wind + 0.55 * swing, lerp(see.wind, see.hit, 0.42)]);
    K.push([clip.dur, Math.max(K.at(-1)[1], Math.min(see.dur, see.hit + Math.max(0.02, clip.dur - impact)))]);
    if (K[1][0] < 0.05) K.splice(1, 1);
    clip.pace = { k: K.map(([t, v]) => [t, [v * q]]), ease: 'smooth', ln: b.ln };
  }
  // Ab hier zählt die Zeit des Clips. raw lief schon im Tempo der Figur.
  b.source *= q;
  b.tempo = q;
  if (b.skip) for (const k of ['back', 'clear']) b.skip[k] *= q;
  if (!clip.motion.steady || clip.motion.steady === 'walks') clip.motion.steady = 'ground';
  if (!clip.tracks.some(t => t.type === 'plant'))
    clip.tracks.push({ type: 'plant', of: ['foot.l', 'foot.r'], ln: b.ln });
}

// Zeitlauf nach dem Treffer: kurz stehen und zurückfedern, dann weich weiter zu der Stelle, an der die Waffe wieder frei ist
export function blowPose(b, dur, time, pose) {
  if (!b?.skip) return pose;
  const { hold, fade, clear, draw, back } = b.skip,
    { impact, source } = b,
    from = hold + 0.7 * draw,
    // Erst federt die Waffe zurück, dann nimmt sie der Arm auf ihrem eigenen Weg vom Ziel
    away = t => {
      const u = sm(impact + hold, impact + hold + draw, t),
        spring =
          b.tempo *
          Math.min(0.5 * (b.see.hit - b.see.wind), b.fast * rebound(t - impact, b.mode === 'bounce'));
      return source - spring * (1 - u) - back * u;
    },
    rest = t => Math.min(dur, clear + b.tempo * (t - impact - from));
  return t => {
    if (t <= impact) return pose(time(t));
    const u = sm(impact + from, impact + from + fade, t);
    if (u <= 0) return pose(away(t));
    if (u >= 1) return pose(rest(t));
    const A = pose(away(t)),
      B = pose(rest(t));
    return A.map((a, i) => a && { ...a, q: slerp(a.q, B[i].q, u), d: mix(a.d, B[i].d, u) });
  };
}

// Den Körper im Augenblick des Treffers so weit verstellen, dass die Waffe das Ziel trifft
export function makeBlow({ M, clip, by, nodes, frame, get, err, setCh }) {
  const b = clip.blow,
    { opt, ln } = b,
    side = opt.hand ?? 'r',
    s = M.scale,
    gait = { impact: b.impact },
    at = t => frame(t, false),
    tools = strikeTools({ M, opt, ln, by, nodes, get, err, at, gait: () => gait, info: { stand: 0 } }),
    { place, part } = tools;
  if (b.impact === null) {
    // Eigenes pace: den Treffer in Clipzeit suchen
    let lo = 0,
      hi = clip.dur;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (b.time(m) < b.source) lo = m;
      else hi = m;
    }
    b.impact = gait.impact = hi;
  }
  const th = gait.impact,
    before = Math.min(th, Math.max(0.3, (b.see.hit - b.see.wind) / b.fast)),
    hold = b.skip ? b.skip.hold + 0.7 * b.skip.draw : 0.02,
    after = b.skip ? b.skip.fade : 0.35,
    weight = t => (t <= th ? sm(th - before, th, t) : 1 - sm(th + hold, th + hold + after, t)),
    J = [
      ['arm.' + side, 'flex', 26],
      ['arm.' + side, 'abd', 20],
      ['arm.' + side, 'twist', 16],
      ['elbow.' + side, 'flex', 24],
      ['hand.' + side, 'flex', 8],
      ['clav.' + side, 'flex', 5],
      ['spine', 'flex', 10],
      ['spine', 'side', 7],
      ['spine', 'twist', 12],
      ['hips', 'turn', 10],
      ['hips', 'flex', 7],
      ['hips', 'x', 0.07 * s],
      ['hips', 'y', 0.05 * s],
      ['hips', 'z', 0.08 * s],
    ].filter(([n]) => by[n]);
  b.fix = J.map(() => 0);
  b.apply = t => {
    const w = weight(t);
    // Nach dem Treffer hebt sich die Waffe vom Ziel, statt quer hindurchzugehen
    if (b.skip && t > th + hold) {
      const u = clamp((t - th - hold) / after, 0, 1);
      if (u < 1) setCh(by['arm.' + side], 'flex', [8 * Math.sin(Math.PI * u) ** 2], true, ln);
    }
    if (w > 0) J.forEach(([n, ch], i) => b.fix[i] && setCh(by[n], ch, [b.fix[i] * w], true, ln));
  };
  if (place) {
    const loose = part && !place.anchor && !len(place.off),
      grade = o => (loose ? Math.abs(o.run) + 0.3 * len(o.across) : len(o.d));
    // Der Ellbogen lässt sich nur bis zum gestreckten Arm öffnen
    const p0 = at(th).p,
      [A0, B0, C0] = ['arm.', 'elbow.', 'hand.'].map(n => p0[by[n + side].i]),
      open = Math.acos(clamp(dot(norm(sub(B0, A0)), norm(sub(C0, B0))), -1, 1)) / D,
      least = J.map(([n]) => (n === 'elbow.' + side ? -Math.max(0, open - 3) : -Infinity)),
      utmost = J.map(([n]) => (n === 'elbow.' + side ? Math.max(0, 145 - open) : Infinity));
    const solve = most => {
      let best = null,
        x = [...b.fix];
      for (let round = 0; round < 10; round++) {
        b.fix = [...x];
        const o = tools.off(),
          cost = grade(o);
        if (!best || cost < best.cost) best = { cost, x: [...x] };
        if (cost < 0.002) break;
        const p0 = tools.spot(at(th)),
          want = loose ? add(mul(o.v, o.run), mul(o.across, 0.9)) : o.d,
          G = J.map(([, , w], i) => {
            b.fix = [...x];
            // Am Anschlag müssen die übrigen Gelenke den Rest übernehmen
            if (round > 1 && x[i] <= least[i]) return [0, 0, 0];
            b.fix[i] += 0.05 * w;
            return mul(sub(tools.spot(at(th)), p0), 1 / 0.05);
          }),
          // Gedämpfte kleinste Quadrate: r = want + G·x/w, y = Gᵀ(GGᵀ+λ)⁻¹r
          r = G.reduce((a, g, i) => add(a, mul(g, x[i] / J[i][2])), want),
          A = [0, 1, 2].map(p => [0, 1, 2].map(q => G.reduce((a, g) => a + g[p] * g[q], p === q ? 1e-5 : 0))),
          y = solve3(A, r);
        if (!y) break;
        x = x.map((v, i) =>
          clamp(
            G[i].some(Boolean)
              ? lerp(v, clamp(dot(G[i], y), -most, most) * J[i][2], round > 4 ? 0.6 : 0.9)
              : v,
            least[i],
            utmost[i],
          ),
        );
      }
      b.fix = best.x;
      return best.cost;
    };
    if (solve(1.4) > 0.01 && solve(2.4) > 0.01) solve(3.2);
    // Weit daneben: lieber sauber vorbei schlagen als sich verrenken
    const o = tools.off();
    b.lost = grade(o) > 0.35 * s;
    if (b.lost) {
      b.fix = J.map(() => 0);
      b.skip = null;
    }
  }
  return tools;
}

// Eine Waffe, die der Clip nicht kennt, führt der Arm an Boden und Körper vorbei. Liefert Winkel für Arm und Ellbogen über die Zeit.
// `late`: noch einmal, wenn der Schlag schon auf sein Ziel gerichtet ist. Dann geht es nur um den Weg vom Ziel zurück.
export function guardWeapon({ M, clip, by, nodes, frame, setCh, late = false }) {
  const L = [],
    known = late ? (clip.guard ?? []) : [];
  for (const w of M.held) {
    const c = w.hand,
      own = new RegExp(`^(hand|elbow|clav|arm)\\.${c}$|^eye|\\d\\.[lr]$`),
      pts = w.tree
        .flatMap(n => (n.samples ?? []).map(q => ({ n, p: qrot(n.R, q.p), r: q.r })))
        .filter(q => dot(sub(add(q.n.rest, q.p), add(by['hand.' + c].rest, w.at)), w.axis) > 0.1 * M.scale),
      body = nodes
        .filter(n => n.fig && n.samples?.length && (n.sdf || n.segs) && !own.test(n.name))
        .map(n => ({
          n,
          f: n.sdf ?? (p => Math.min(...n.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb)))),
          far: Math.max(...n.samples.map(q => len(q.p) + q.r)),
        }));
    if (!pts.length) continue;
    // Auch durch das Ziel darf die Waffe nur im Treffer gehen, nicht schon beim Ausholen oder danach
    const goal = clip.blow?.opt.at?.ref && by[clip.blow.opt.at.ref],
      aim = goal && !goal.fig && !goal.free && goal.sdf ? goal : null;
    // Wie tief die Waffe im Boden steckt und wie tief im Körper
    const deep = t => {
      const f = frame(t, false);
      let floor = 0,
        hit = 0,
        mark = 0;
      for (const q of pts) {
        const p = add(f.p[q.n.i], qrot(f.W[q.n.i], q.p));
        if (M.ground) floor = Math.max(floor, q.r - p[1]);
        if (aim)
          mark = Math.max(
            mark,
            q.r - aim.sdf(qrot(qinv(qmul(f.W[aim.i], aim.R)), sub(p, f.p[aim.i]))) - 0.008 * M.scale,
          );
        for (const b of body) {
          const a = f.p[b.n.i];
          if (dist(p, a) > b.far + q.r) continue;
          hit = Math.max(hit, q.r - b.f(qrot(qinv(qmul(f.W[b.n.i], b.n.R)), sub(p, a))));
        }
      }
      return { floor, hit, mark };
    };
    const n = Math.max(2, Math.round(clip.dur * 30)),
      at = k => (k / n) * clip.dur,
      zero = () => Array(n + 1).fill(0),
      g = { c, L: [] };
    L.push(g);
    const pick = (a, t) => {
      const u = clamp((t / clip.dur) * n, 0, n),
        i = Math.min(n - 1, Math.floor(u));
      return a[i] + (a[i + 1] - a[i]) * (u - i);
    };
    g.apply = t => {
      for (const q of g.L) {
        const v = q.now ?? pick(q.k, t);
        if (Math.abs(v) > 0.01) setCh(by[q.part + '.' + c], q.ch, [v], true, clip.ln);
      }
    };
    clip.guard = late ? [...known, ...L] : L;
    const steps = [6, 12, 18, 24, 32, 40, 50],
      // Kleinster Winkel, bei dem die Waffe frei ist, je Bild
      run = (q, bad, first) => {
        let left = 0;
        g.L.push(q);
        const k = first.map((d0, k) => {
          if (d0 < 0.004) return 0;
          let best = 0,
            low = d0;
          for (const v of steps) {
            q.now = q.sign * v;
            const d = deep(at(k))[bad];
            if (d < low - 0.002) {
              low = d;
              best = q.now;
            }
            if (d < 0.004) break;
          }
          left += low;
          return best;
        });
        q.now = undefined;
        g.L.pop();
        return { ...q, k, left: left + 1e-4 * k.reduce((a, v) => a + Math.abs(v), 0) };
      },
      after = k => at(k) - clip.blow.impact,
      clear = (bad, tries) => {
        const first = zero().map((_, k) =>
          // Im Schlag selbst zählt der Treffer
          clip.blow &&
          (late
            ? after(k) < 0.03 || after(k) > 0.8
            : bad === 'mark'
              ? after(k) > -0.12 && after(k) < 0.45
              : Math.abs(after(k)) < 0.25)
            ? 0
            : deep(at(k))[bad],
        );
        if (!(Math.max(...first) > 0.004)) return;
        let best = null;
        for (const [part, ch, sign] of tries) {
          const o = run({ part, ch, sign, k: zero() }, bad, first);
          if (!best || o.left < best.left) best = o;
          if (o.left < 0.01) break;
        }
        if (!best.k.some(Boolean)) return;
        const way = Math.abs(Math.max(...best.k)) > 0 ? 1 : -1;
        g.L.push({
          ...best,
          k: calm(
            best.k.map(v => v * way),
            1 / 30,
            0.2,
          ).map((v, k) => v * way * (late ? clamp(after(k) / 0.1, 0, 1) : 1)),
        });
      };
    if (!late)
      clear('hit', [
        ['arm', 'abd', 1],
        ['hand', 'side', 1],
        ['hand', 'side', -1],
        ['hand', 'flex', 1],
        ['hand', 'flex', -1],
      ]);
    if (aim)
      clear('mark', [
        ['elbow', 'flex', 1],
        ['hand', 'side', 1],
        ['hand', 'side', -1],
        ['arm', 'abd', 1],
        ['arm', 'flex', -1],
      ]);
    if (!late)
      clear('floor', [
        ['elbow', 'flex', 1],
        ['hand', 'side', 1],
        ['arm', 'abd', 1],
      ]);
  }
  clip.guard = [...known, ...L.filter(g => g.L.length)];
}

function solve3(A, r) {
  const det = (a, b, c) =>
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]),
    D = det(...A);
  if (Math.abs(D) < 1e-15) return null;
  return [0, 1, 2].map(k => {
    const B = A.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)));
    return det(...B) / D;
  });
}
