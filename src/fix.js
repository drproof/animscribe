// Eine fertige GLB ausbessern, ohne dass der Agent etwas tun muss: rutschende Füße, Arme im Körper, Sprünge und Zittern.
// Jeder Schritt bleibt nur, wenn die Prüfung danach weniger findet als vorher. Alles Übrige geht als Text zurück.
import { check, badness } from './check.js';
import { calmFrames } from './calm.js';
import { freeArms } from './elbows.js';
import { loadBare } from './bare.js';
import { appendAnims } from './gltf.js';
import { solveClip } from './solve.js';
import { lowest } from './expect.js';
import {
  add,
  clamp,
  cross,
  dist,
  dot,
  len,
  mix,
  mul,
  norm,
  qaxis,
  qfromto,
  qmul,
  qnorm,
  qrot,
  slerp,
  sub,
} from './math.js';

const ease = u => u * u * (3 - 2 * u);

// Zwei Fassungen derselben Bewegung mischen, Bild für Bild mit eigenem Anteil
const blend = (A, B, share) => ({
  ...A,
  frames: A.frames.map((f, i) => {
    const w = share(A.times[i], i);
    if (w <= 0) return f;
    if (w >= 1) return B.frames[i];
    return {
      ...f,
      W: f.W.map((q, k) => slerp(q, B.frames[i].W[k], w)),
      p: f.p.map((p, k) => mix(p, B.frames[i].p[k], w)),
    };
  }),
});

// Wie schnell die schnellere Hand ist. Um einen Schlag herum wird nichts geglättet, sonst verliert er seine Wucht
function strikes(M, S) {
  const L = ['hand.l', 'hand.r', 'foot.l', 'foot.r'].map(k => M.by[k]).filter(Boolean),
    dt = S.times[1] - S.times[0],
    root = M.by.hips.i,
    v = S.frames.map((f, i) => {
      const g = S.frames[Math.min(i + 1, S.frames.length - 1)],
        e = S.frames[Math.max(0, i - 1)],
        body = dist(g.p[root], e.p[root]);
      return Math.max(...L.map(n => dist(g.p[n.i], e.p[n.i]) - body)) / (2 * dt) / Math.sqrt(M.scale);
    }),
    r = Math.round(0.12 / dt);
  return v.map((_, i) =>
    ease(clamp((Math.max(...v.slice(Math.max(0, i - r), i + r + 1)) - 2.5) / 1.5, 0, 1)),
  );
}

// Fußspitze oder Fuß im Boden: erst die Zehen anheben, wenn das nicht reicht, den ganzen Fuß. Weich über die Zeit.
function onFloor(M, S) {
  const { by, nodes, scale } = M,
    dt = S.times[1] - S.times[0],
    r = Math.max(1, Math.round(0.07 / dt)),
    // Hülle über die Nachbarbilder, danach gemittelt: nie weniger als nötig, nie sprunghaft
    soft = L => {
      const top = L.map((_, i) => Math.max(...L.slice(Math.max(0, i - r), i + r + 1)));
      return top.map((_, i) => {
        const q = top.slice(Math.max(0, i - r), i + r + 1);
        return q.reduce((a, b) => a + b, 0) / q.length;
      });
    },
    // Tiefster Punkt der Haut, gemessen gegen die Ruhehaltung
    low = (f, P) => (P ? P.y(f) - P.rest : 1),
    skin = name => {
      const n = by[name],
        body = n && (n.hull ?? n.samples),
        y =
          n &&
          (lowest(M, name) ??
            (body?.length && (f => Math.min(...body.map(q => f.p[n.i][1] + qrot(f.W[n.i], q.p)[1] - q.r)))));
      return y ? { y, rest: Math.min(0, y(S.restPose)) } : null;
    },
    out = S.frames.map(f => ({ ...f, W: [...f.W], p: [...f.p] })),
    kids = n => nodes.filter(k => k.parent === n.i);
  let any = false;
  const turn = (f, n, q, at) => {
    f.W[n.i] = qnorm(qmul(q, f.W[n.i]));
    f.p[n.i] = add(at, qrot(q, sub(f.p[n.i], at)));
    for (const k of kids(n)) turn(f, k, q, at);
  };
  for (const c of 'lr') {
    const [a, b, e, toe] = ['leg.', 'knee.', 'foot.', 'toe.'].map(k => by[k + c]),
      tips = skin('toe.' + c),
      flat = skin('foot.' + c);
    if (!a || !b || !e || !flat) continue;
    if (toe && tips) {
      const need = out.map(f => {
        if (low(f, tips) > -0.004 * scale) return 0;
        const axis = qrot(f.W[toe.i], [1, 0, 0]);
        for (let deg = 4; deg <= 36; deg += 4) {
          const g = { W: [...f.W], p: [...f.p] };
          turn(g, toe, qaxis(axis, -deg), f.p[toe.i]);
          if (low(g, tips) > -0.004 * scale) return deg;
        }
        return 0;
      });
      if (need.some(v => v)) {
        any = true;
        const L = soft(need);
        out.forEach(
          (f, i) => L[i] > 0.05 && turn(f, toe, qaxis(qrot(f.W[toe.i], [1, 0, 0]), -L[i]), f.p[toe.i]),
        );
      }
    }
    const deep = out.map(f => Math.max(0, -Math.min(low(f, flat), low(f, tips)) - 0.004 * scale)),
      most = Math.max(...deep);
    // Weiter als eine Handbreit im Boden ist kein Ausrutscher, sondern so gemeint oder eine Sache für den Agenten
    if (most < 0.002 || most > 0.1 * scale) continue;
    any = true;
    soft(deep).forEach((up, i) => {
      if (up < 1e-4) return;
      const f = out[i],
        A = f.p[a.i],
        L1 = dist(A, f.p[b.i]),
        L2 = dist(f.p[b.i], f.p[e.i]),
        keep = f.W[e.i],
        to = sub(add(f.p[e.i], [0, up, 0]), A),
        far = clamp(len(to), Math.abs(L1 - L2) * 1.02, 0.9995 * (L1 + L2)),
        dir = norm(to),
        front = cross(dir, norm(add(qrot(f.W[a.i], [1, 0, 0]), qrot(f.W[b.i], [1, 0, 0])))),
        side = norm(sub(front, mul(dir, dot(front, dir)))),
        k = clamp((L1 * L1 + far * far - L2 * L2) / (2 * L1 * far), -1, 1),
        knee = add(A, add(mul(dir, L1 * k), mul(side, L1 * Math.sqrt(1 - k * k))));
      turn(f, a, qfromto(norm(sub(f.p[b.i], A)), norm(sub(knee, A))), A);
      turn(
        f,
        b,
        qfromto(norm(sub(f.p[e.i], f.p[b.i])), norm(sub(add(A, mul(dir, far)), f.p[b.i]))),
        f.p[b.i],
      );
      const back = qmul(keep, [-f.W[e.i][0], -f.W[e.i][1], -f.W[e.i][2], f.W[e.i][3]]);
      turn(f, e, back, f.p[e.i]);
    });
  }
  return any ? { ...S, frames: out } : S;
}

const TIMES = /(?:at|t=)\s?([\d.]+)/;

export function fixClips(file, clips = [], opts = {}) {
  const M = loadBare(file, { ...opts, clips }),
    rate = Math.min(60, Math.max(30, ...M.clips.map(c => c.fps ?? 30))),
    done = [];
  for (const clip of M.clips) {
    const base = { ...clip, fps: opts.fps ?? Math.max(rate, 60) },
      first = solveClip(M, base),
      judge = S => {
        const r = check(M, S);
        return { S, r, bad: badness(r.problems) };
      };
    let now = judge(first);
    const start = now,
      did = [],
      attempt = (name, make, free = false) => {
        const S = make(now.S);
        if (!S || S === now.S) return;
        const next = judge(S);
        // Glätten darf auch ohne neuen Fund bleiben, alles andere muss etwas bessern
        if (next.bad < now.bad - 1e-6 || (free && next.bad <= now.bad + 1e-6)) {
          now = next;
          if (!did.includes(name)) did.push(name);
        }
      },
      free = M.nodes.some(n => !n.fig && n.parent < 0 && !n.hung && n.free);
    if (now.r.problems.some(p => /FLOOR (foot|toe)/.test(p))) attempt('floor', S => onFloor(M, S));
    if (now.r.problems.some(p => /SLIDE|FLOOR|FLOATS/.test(p)))
      attempt('feet', () => {
        const S = solveClip(M, { ...base, motion: { ...base.motion, steady: true } });
        return did.includes('floor') ? onFloor(M, S) : S;
      });
    const armed = () => !free && now.r.problems.some(p => /HIT .*(clav|arm|elbow|hand)/.test(p));
    if (armed()) attempt('arms', S => freeArms(M, S));
    if (armed())
      attempt('arms', () => {
        const S = solveClip(M, {
          ...base,
          motion: { ...base.motion, foreign: true, ...(did.includes('feet') && { steady: true }) },
        });
        return did.includes('floor') ? onFloor(M, S) : S;
      });
    // Sprünge: nur um die Stelle herum kräftig glätten
    for (const sigma of [0.04, 0.08]) {
      const at = now.r.problems
        .filter(p => /^\s*(JUMP|JERK)/.test(p))
        .map(p => +TIMES.exec(p)?.[1])
        .filter(Number.isFinite);
      if (at.length)
        attempt('jumps', S =>
          blend(S, calmFrames(M, S, sigma), t =>
            Math.max(...at.map(a => ease(clamp((0.32 - Math.abs(t - a)) / 0.16, 0, 1)))),
          ),
        );
    }
    const hits = strikes(M, now.S);
    // Das erste und das letzte Bild bleiben genau so, damit der Clip im Spiel weiter an seine Nachbarn passt
    const inner = t => ease(clamp(Math.min(t, clip.dur - t) / 0.12, 0, 1));
    attempt('jolts', S => blend(S, calmFrames(M, S, 0.02), (t, i) => (1 - hits[i]) * inner(t)), true);
    // Wie weit ist die Figur jetzt von der alten Fassung weg?
    let far = { v: 0 };
    for (const n of M.nodes)
      if (n.fig && !n.finger)
        now.S.frames.forEach((f, i) => {
          const v = dist(f.p[n.i], first.frames[i].p[n.i]);
          if (v > far.v) far = { v, name: n.name, t: now.S.times[i] };
        });
    done.push({ clip, before: start.r, after: now.r, did, far, S: { ...now.S, full: true } });
  }
  return {
    M,
    done,
    glb: appendAnims(
      M.external,
      M,
      done.map(d => d.S),
      true,
      true,
      true,
    ),
  };
}

const SAID = {
  floor: 'toes and soles lifted out of the floor',
  feet: 'feet hold still and stay on the floor',
  arms: 'arms moved out of the body',
  jumps: 'jumps spread over more frames',
  jolts: 'tiny jolts smoothed, hits left sharp',
};
// Was gemacht wurde, und nur das, was der Agent selbst entscheiden muss
export function fixReport({ done }) {
  return done.map(d => {
    const kind = L =>
        L.map(
          p =>
            p
              .trim()
              .replace(/ t=[^ ]+ /, ' ')
              .split(/ deepest| in one| \d/)[0],
        ),
      left = new Set(kind(d.after.problems)),
      gone = [...new Set(kind(d.before.problems))].filter(k => !left.has(k));
    return [
      `${d.clip.name}: ${d.before.problems.length} issue${d.before.problems.length === 1 ? '' : 's'} before, ${d.after.problems.length} left`,
      ...(d.did.length ? [`  done: ${d.did.map(k => SAID[k]).join('; ')}`] : []),
      ...(gone.length ? [`  gone: ${gone.join(', ')}`] : []),
      ...(d.far.v > 0.005
        ? [
            `  nothing moved further than ${(100 * d.far.v).toFixed(0)}cm (${d.far.name} at ${+d.far.t.toFixed(2)})`,
          ]
        : []),
      ...(d.after.problems.length
        ? ['  yours to decide:', ...d.after.problems.map(p => `    ${p.trim()}`)]
        : []),
    ].join('\n');
  });
}
