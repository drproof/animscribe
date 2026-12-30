// Werfen mit beiden Händen: `grab hands DING [von-bis] throw to ORT | power M/S`.
// Der Plan legt Zeiten und Körper fest, bevor der Clip gerechnet wird, die Bahn misst danach am bewegten Körper.
import { add, sub, mul, mix, dot, norm, dist, clamp, lerp, qinv, qrot, D } from './math.js';
import { calm, level, liftFrame } from './lift.js';
import { worldAnchor } from './joints.js';

const G = 9.81,
  soft = u => {
    const v = clamp(u, 0, 1);
    return v * v * v * (10 - 15 * v + 6 * v * v);
  };

const hands = (M, F) => mix(F.p[M.by['hand.l'].i], F.p[M.by['hand.r'].i], 0.5);
const shoulders = (M, F) => mix(F.p[M.by['arm.l'].i], F.p[M.by['arm.r'].i], 0.5);
const facing = (M, F) => level(qrot(F.W[M.by.hips.i], [0, 0, 1]));

// Liest aus einer fertigen Bewegung, wann die Hände unten sind, ausholen und loslassen
export function readThrow(M, S) {
  const H = S.frames.map(f => hands(M, f)),
    n = H.length,
    f = S.frames,
    ahead = H.map((p, k) => dot(sub(p, f[k].p[M.by.hips.i]), facing(M, f[k]))),
    speed = H.map((p, k) => {
      const a = Math.max(0, k - 1),
        b = Math.min(n - 1, k + 1);
      return dot(sub(H[b], H[a]), facing(M, f[k])) / (S.times[b] - S.times[a]);
    });
  let low = 0;
  for (let k = 1; k < 0.7 * n; k++) if (H[k][1] < H[low][1] - 1e-4) low = k;
  // Ausholen und Loslassen liegen nach dem Aufheben, mit den Händen über der Hüfte
  let release = -1;
  for (let k = low + 3; k < n - 1; k++) {
    if (H[k][1] < 0.75 * shoulders(M, f[k])[1]) continue;
    if (release < 0 || speed[k] > speed[release]) release = k;
  }
  if (release < 0) release = Math.min(n - 1, low + Math.round(0.9 * (S.times.length / S.dur)));
  let back = release;
  for (let k = release; k > low; k--) if (ahead[k] < ahead[back]) back = k;
  let wind = release;
  while (wind > low + 1 && ahead[wind] > ahead[back] + 0.25 * (ahead[release] - ahead[back])) wind--;
  const top = Math.max(...H.slice(wind, release + 1).map(p => p[1])),
    base = H[low][1];
  let most = 0;
  const rise = H.map((p, k) => {
    if (k >= low) most = Math.max(most, clamp((p[1] - base) / (H[wind][1] - base || 1), 0, 1));
    return most;
  });
  return {
    low: S.times[low],
    wind: S.times[wind],
    release: S.times[release],
    speed: speed[release],
    high: top > f[wind].p[M.by.head.i][1],
    rise,
    fps: (n - 1) / S.dur,
  };
}

// Abwurf mit fester Steigung, sodass das Ding ohne Umweg am Ziel aufkommt
export function launch(from, to, high) {
  const d = Math.hypot(to[0] - from[0], to[2] - from[2]),
    y = to[1] - from[1],
    slope = Math.atan2(y, d) / D,
    angle = Math.min(80, Math.max(high ? 18 : 32, 27 + slope / 2 + Math.max(0, slope) / 2)),
    c = Math.cos(angle * D),
    v = Math.sqrt((G * d * d) / (2 * c * c * (d * Math.tan(angle * D) - y))),
    dir = d > 1e-6 ? [(to[0] - from[0]) / d, 0, (to[2] - from[2]) / d] : [0, 0, 1];
  return add(mul(dir, v * c), [0, v * Math.sin(angle * D), 0]);
}

const bodyFrame = M => ({
  p: M.nodes.map(n => n.rest),
  W: M.nodes.map(n => n.M ?? [0, 0, 0, 1]),
});

// Zeiten, Tempo und Haltung. raw = der fertige Clip ohne Zusätze, falls es einen gibt.
export function planThrow(M, clip, h, raw) {
  const s = M.scale,
    n = M.by[h.part],
    rest = bodyFrame(M),
    ln = h.ln,
    see = raw && readThrow(M, raw),
    // raw läuft schon im Tempo der Figur, pace zählt in der Zeit des Clips
    fast = raw?.clip.motion.tempo ?? 1,
    goal = h.aim && (h.aim.ref ? worldAnchor(M.by[h.aim.ref], rest, h.aim.anchor, h.aim.off) : h.aim.off),
    far = goal ? Math.hypot(goal[0] - n.rest[0], goal[2] - n.rest[2]) : 0,
    guess = h.power ?? Math.max(1.5, Math.sqrt((G * Math.max(0.3, far - 0.3 * s)) / 1.15)),
    stroke = clamp((0.85 * s) / guess, 0.14, 0.42);
  h.goal = goal;
  if (see) {
    const own = clip.pace;
    h.t0 ??= see.low;
    if (own && h.t1 === null)
      throw new Error('grab ... throw: with your own pace give the times, `grab hands PART from-to throw`');
    const rise = Math.max(0.35, see.wind - see.low);
    h.t1 ??= h.t0 + rise + stroke;
    if (!own) {
      const wind = h.t1 - Math.min(stroke, 0.4 * (h.t1 - h.t0)),
        left = raw.dur - see.release,
        after = Math.min(0.6, left / 2),
        end = clip.given ? clip.dur : h.t1 + 0.4 + Math.max(0, (left - after) / 1.15);
      if (!clip.given) clip.dur = Math.max(end, h.t1 + 0.8);
      if (clip.dur < h.t1 + 0.3)
        throw new Error(`grab ... throw: the clip needs about ${(h.t1 + 0.8).toFixed(1)}s`);
      const K = [
          [0, Math.max(0, see.low - 1.25 * h.t0)],
          [h.t0, see.low],
          [wind, see.wind],
          [h.t1, see.release],
        ],
        rest = clip.dur - h.t1;
      if (rest > 0.8) K.push([h.t1 + 0.4, see.release + after]);
      K.push([clip.dur, Math.min(raw.dur, K.at(-1)[1] + 1.15 * (clip.dur - K.at(-1)[0]))]);
      clip.pace = { k: K.map(([t, v]) => [t, [v * fast]]), ease: 'smooth', ln };
      h.tw = wind;
    } else h.tw = h.t1 - Math.min(stroke, 0.4 * (h.t1 - h.t0));
    h.see = see;
    h.fast = fast;
  } else h.tw = h.t1 - Math.min(stroke + 0.1, 0.4 * (h.t1 - h.t0));
  // Die Füße folgen dem Clip, sollen dabei aber nicht rutschen
  if (raw && clip.motion.steady !== true) clip.motion.steady = 'ground';
  h.high ||= !!see?.high;
  // Steht das Ziel seitlich, dreht sich der Oberkörper hin
  const z = [0, 0, 1],
    way = goal
      ? sub(
          goal,
          raw ? raw.frames[Math.round(h.see.release * h.see.fps)].p[M.by.hips.i] : rest.p[M.by.hips.i],
        )
      : z,
    front = raw ? facing(M, raw.frames[Math.round(h.see.release * h.see.fps)]) : z,
    turn = (Math.atan2(way[0], way[2]) - Math.atan2(front[0], front[2])) / D;
  h.turn = turn - 360 * Math.round(turn / 360);
  const twist = clamp(h.turn, -60, 60),
    { tw, t1 } = h,
    end = Math.min(clip.dur, t1 + 1.1),
    track = (node, ch, k) => {
      if (M.by[node])
        clip.tracks.push({
          type: 'key',
          node,
          ch,
          plus: true,
          k: k.filter(([t], i) => i === 0 || t > k[i - 1][0]).map(([t, v]) => [t, [v]]),
          ease: 'smooth',
          ln,
        });
    },
    up = Math.max(h.t0 + 0.1, tw - 0.6),
    force = clamp(guess / 5, 0.5, 1.2);
  track('spine', 'flex', [
    [up, 0],
    [tw, (h.high ? -14 : -5) * force],
    [t1, (h.high ? 12 : 8) * force],
    [t1 + 0.3, (h.high ? 17 : 13) * force],
    [end, 0],
  ]);
  track('hips', 'z', [
    [up, 0],
    [tw, -0.035 * s * force],
    [t1 + 0.05, 0.06 * s * force],
    [end, 0],
  ]);
  if (raw) {
    // Greift der Clip höher zu, als das Ding steht, geht die Figur weiter in die Knie statt nur den Rücken zu beugen
    const f = raw.frames[Math.round(h.see.low * h.see.fps)],
      high = hands(M, f)[1] - Math.max(0.1 * s, n.rest[1] + qrot(n.R, n.geo?.off ?? [0, 0, 0])[1]),
      deep = clamp(0.8 * high, 0, 0.55 * Math.max(0, f.p[M.by.hips.i][1] - 0.3 * s));
    if (deep > 0.02 * s) {
      track('hips', 'y', [
        [Math.max(0, h.t0 - 0.7), 0],
        [h.t0 - 0.05, -deep],
        [h.t0 + 0.1, -deep],
        [Math.min(tw, h.t0 + 0.8), 0],
      ]);
      if (!clip.tracks.some(t => t.type === 'plant'))
        clip.tracks.push({ type: 'plant', of: ['foot.l', 'foot.r'], ln });
    }
  } else {
    track('hips', 'y', [
      [up, 0],
      [tw, -0.07 * s * force],
      [t1, -0.005 * s],
      [end, 0],
    ]);
  }
  if (Math.abs(twist) > 2) {
    const side = share => [
      [up, 0],
      [tw, 0.5 * share * twist],
      [t1, share * twist],
      [t1 + 0.3, share * twist],
      [end, 0],
    ];
    track('hips', 'turn', side(0.35));
    track('spine', 'twist', side(0.65));
  }
  if (!clip.tracks.some(t => t.type === 'plant') && !raw)
    clip.tracks.push({ type: 'plant', of: ['foot.l', 'foot.r'], ln });
  clip.drops.push({ part: h.part, by: 'hand.r', t: h.t1, ln, thrown: h });
}

// Wie weit der Körper ohne Arme in einem Höhenband nach vorn reicht, gemessen entlang z
function front(M, F, z, low, high, at, wide) {
  const side = [z[2], 0, -z[0]];
  let far = -Infinity;
  for (const n of M.nodes) {
    if (!n.fig || !n.samples?.length || /^(arm|elbow|hand|clav)\.|\d\.[lr]$/.test(n.name)) continue;
    for (const q of n.samples) {
      const p = add(F.p[n.i], qrot(F.W[n.i], n.R ? qrot(n.R, q.p) : q.p));
      if (p[1] + q.r < low || p[1] - q.r > high || Math.abs(dot(sub(p, at), side)) > wide + q.r) continue;
      far = Math.max(far, dot(p, z) + q.r);
    }
  }
  return far;
}

// Bahn messen: Start am Boden, Ausholen, Loslassen mit Tempo, dann freier Flug
export function prepareThrow(M, h, at, dur) {
  const s = M.scale,
    f0 = at(h.t0),
    fw = at(h.tw),
    f1 = at(h.t1),
    arm = c =>
      dist(M.by['arm.' + c].rest, M.by['elbow.' + c].rest) +
      dist(M.by['elbow.' + c].rest, M.by['hand.' + c].rest);
  h.frame = liftFrame(M, h, f0);
  const { tall, deep } = h.frame,
    wide = Math.max(h.frame.grips.l.wide, h.frame.grips.r.wide),
    apart = 0.5 * dist(f0.p[M.by['arm.l'].i], f0.p[M.by['arm.r'].i]),
    limb = 0.93 * Math.min(arm('l'), arm('r')),
    reach = Math.sqrt(Math.max(0.04 * limb * limb, limb * limb - (wide + 0.03 * s - apart) ** 2)),
    crown = F => {
      const n = M.by.head;
      return Math.max(
        ...n.samples.map(q => add(F.p[n.i], qrot(F.W[n.i], n.R ? qrot(n.R, q.p) : q.p))[1] + q.r),
      );
    },
    shW = shoulders(M, fw),
    // Über dem Kopf fassen die Hände das Ding weit unten
    // aber nicht tiefer, als sie am Boden hinkommen
    grab = liftFrame(M, h, f0, 0.55).sit,
    lowGrip = -grab * tall,
    can = shW[1] + reach - lowGrip > crown(fw) + tall + 0.02 * s;
  h.refused = h.high && !can;
  h.over = h.high && can;
  if (h.over) h.frame = liftFrame(M, h, f0, grab);
  const dy = h.over ? lowGrip : -h.frame.sit * tall,
    dz = -0.25 * deep,
    c0 = add(f0.p[h.n.i], qrot(f0.W[h.n.i], h.frame.mid)),
    z0 = facing(M, f0),
    aim = h.goal && add(add(h.goal, h.lead ?? [0, 0, 0]), qrot(f0.W[h.n.i], h.frame.mid)),
    dir = aim ? level(sub(aim, f1.p[M.by.hips.i])) : facing(M, f1),
    clear = (F, z, y, p) => front(M, F, z, y - tall, y + tall, p, wide) + deep + 0.02 * s,
    put = (F, z, y, z1) => {
      const p = shoulders(M, F);
      return add([p[0], 0, p[2]], [z[0] * (z1 - dot(p, z)), y, z[2] * (z1 - dot(p, z))]);
    },
    zw = norm(add(z0, dir));
  let W, R;
  if (h.over) {
    const y = Math.min(crown(fw) + tall + 0.05 * s, shW[1] + reach - dy);
    W = put(fw, zw, y, dot(shW, zw) + 0.11 * s);
  } else {
    const y = shW[1] - 0.12 * s;
    W = put(fw, zw, y, clear(fw, zw, y, shW));
  }
  const sh = shoulders(M, f1),
    a = (h.over ? 52 : 14) * D,
    y = sh[1] + reach * Math.sin(a) - dy;
  R = put(f1, dir, y, Math.max(dot(sh, dir) + reach * Math.cos(a) - dz, h.over ? -9 : clear(f1, dir, y, sh)));
  const start = R =>
    aim
      ? launch(R, aim, h.over)
      : add(mul(dir, h.power * Math.cos((h.over ? 25 : 35) * D)), [
          0,
          h.power * Math.sin((h.over ? 25 : 35) * D),
          0,
        ]);
  const v = start(R);
  // Gleichmäßig beschleunigen: Ist der Weg kurz, beginnt der Stoß später, statt vorher zurückzuschwingen
  h.tw = Math.max(h.tw, h.t1 - Math.max(0.1, (2.3 * dist(W, R)) / Math.hypot(...v)));
  h.path = { c0, W, R, v, rot: f0.W[h.n.i], z0, zw };
  h.speed = Math.hypot(...v);
  h.limit = 8.5 * Math.sqrt(s / 1.03);
  // Beim Stoß am Gesicht vorbei
  for (let i = 0; i < 2; i++) {
    let most = 0;
    for (let k = 0; k <= 5; k++) {
      const t = lerp(h.tw, h.t1, k / 5),
        F = at(t),
        p = push(h, t);
      most = Math.max(
        most,
        front(M, F, dir, p[1] - tall, p[1] + tall, p, wide) + deep + 0.01 * s - dot(p, dir),
      );
    }
    if (h.over || most <= 0) break;
    h.path.W = add(h.path.W, mul(dir, most));
    h.path.R = add(h.path.R, mul(dir, 0.6 * most));
    h.path.v = start(h.path.R);
    h.speed = Math.hypot(...h.path.v);
  }
  // Platz vor Knien, Bauch und Gesicht auf dem Weg nach oben
  const count = Math.max(2, Math.ceil((h.tw - h.t0) * 30) + 1),
    fps = (count - 1) / (h.tw - h.t0),
    gap = Array.from({ length: count }, (_, k) => {
      const t = h.t0 + k / fps,
        F = at(t),
        p = lift(h, t);
      return Math.max(0, front(M, F, zw, p[1] - tall, p[1] + tall, p, wide) + deep + 0.02 * s - dot(p, zw));
    });
  // Beim Aufheben liegt es noch da, wo es stand
  h.push = { fps, k: calm(gap, 1 / fps, 0.18) };
}

// Weg vom Boden bis zum Ausholen, ohne das Ausweichen
function lift(h, t) {
  const { c0, W } = h.path,
    end = h.tw - Math.min(0.2, 0.2 * (h.tw - h.t0));
  let u = soft((t - h.t0 - 0.04) / (end - h.t0 - 0.04));
  if (h.see && h.pace) {
    const x = clamp((h.pace(t) / h.fast) * h.see.fps, 0, h.see.rise.length - 1),
      i = Math.min(Math.floor(x), h.see.rise.length - 2),
      own = h.see.rise[i] + (h.see.rise[i + 1] - h.see.rise[i]) * (x - i);
    u = Math.max(0, Math.min(soft((t - h.t0) / 0.25), 1) * (0.7 * own + 0.3 * u));
    u += (1 - u) * soft((t - h.t0) / (h.tw - h.t0) / 0.5 - 1);
  }
  return [0, 1, 2].map(k => c0[k] + (W[k] - c0[k]) * u);
}

// Der Stoß vom Ausholen bis zum Loslassen, am Ende genau mit dem Tempo des Wurfs
function push(h, t) {
  const { W, R, v } = h.path,
    T = h.t1 - h.tw,
    u = (t - h.tw) / T;
  return add(mix(W, R, u * u * (3 - 2 * u)), mul(v, u * u * (u - 1) * T));
}

const flight = (h, t) => {
  const { R, v } = h.path;
  return add(R, add(mul(v, t), [0, -0.5 * G * t * t, 0]));
};
export const speedAt = (h, t) => add(h.path.v, [0, -G * (t - h.t1), 0]);

// Lage des Gegenstands. hold = wohin die Hände gehören: Nach dem Loslassen schwingen sie nur noch aus.
export function throwPose(h, t, hold) {
  const { W, R, v, zw, rot } = h.path;
  let c;
  if (t >= h.t1) {
    const u = t - h.t1;
    c = hold
      ? add(
          [R[0], R[1] - 0.12 * h.size * soft(u / 0.35), R[2]],
          mul(v, Math.min(0.045, (0.09 * h.size) / h.speed) * (1 - Math.exp(-u / 0.045))),
        )
      : flight(h, u);
  } else {
    const x = clamp((t - h.t0) * h.push.fps, 0, h.push.k.length - 1),
      i = Math.min(Math.floor(x), h.push.k.length - 2),
      off = h.push.k[i] + (h.push.k[i + 1] - h.push.k[i]) * (x - i);
    if (t <= h.tw) c = add(lift(h, t), mul(zw, off * soft((t - h.t0) / 0.3)));
    else {
      const T = h.t1 - h.tw;
      c = add(push(h, t), mul(zw, off * (1 - soft((t - h.tw) / T))));
    }
  }
  return { W: rot, p: sub(c, qrot(rot, h.frame.mid)) };
}
