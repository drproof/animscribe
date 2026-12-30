import { add, sub, mul, qrot } from './math.js';
// Sohlenpunkte aus der sichtbaren Haut mit ihren Gewichten: gemessen wird, was man sieht
export function sole(M, e, c) {
  const real = n => (M.external?.virt.includes(n) ? { toe: 'foot.', paw: 'hand.' }[n.slice(0, -2)] + c : n),
    ids = e === 'foot' ? [M.by['foot.' + c].i, M.by['toe.' + c].i] : [M.by[real(e + '.' + c)].i],
    src = M.external
      ? M.external.meshes.map(m => ({ ...m, J: m.J.map(r => r.map(k => M.by[k].i)) }))
      : [M.figureSkin],
    r = [];
  for (const m of src)
    m.pos.forEach((p, i) => {
      const k = [];
      let w = 0;
      m.J[i].forEach((j, q) => {
        if (m.W[i][q] > 0) {
          k.push([j, m.W[i][q]]);
          if (ids.includes(j)) w += m.W[i][q];
        }
      });
      if (w > 0.9) r.push({ p, k });
    });
  const y = Math.min(...r.map(v => v.p[1]));
  return r.filter(v => v.p[1] < y + 0.02 * M.scale);
}

export const soleAt = (nodes, points, f) =>
  points.map(v =>
    v.k.reduce((a, [j, w]) => add(a, mul(add(f.p[j], qrot(f.W[j], sub(v.p, nodes[j].rest))), w)), [0, 0, 0]),
  );

// Nur Punkte, die in beiden Bildern aufliegen. Bei Clips auf der Stelle
// die Bewegung des Bodens einschließlich der Kurvendrehung einrechnen.
function contactSpeeds(before, after, height, clip, i, dt, side, forward) {
  const mean = (track, fallback) => (track ? (track[i] + track[i + 1]) / 2 : fallback);
  const omega = (mean(clip.beltR, clip.spin || 0) * Math.PI) / 180;
  const dx = mean(clip.beltX, side) * dt;
  const dz = mean(clip.belt, forward) * dt;
  const speeds = [];
  before.forEach((a, k) => {
    const b = after[k];
    if (a[1] < height && b[1] < height) {
      speeds.push(
        Math.hypot(
          b[0] - a[0] + dx + ((omega * (a[2] + b[2])) / 2) * dt,
          b[2] - a[2] + dz - ((omega * (a[0] + b[0])) / 2) * dt,
        ) / dt,
      );
    }
  });
  return speeds;
}

// Geschwindigkeiten in m/s, Zeit in Sekunden. Ein Messwert pro Fuß und Frame-Paar.
export function measureContacts(M, S) {
  const { nodes } = M,
    { clip, times } = S;
  const feet = M.beast
      ? [
          ['toe', 'l'],
          ['toe', 'r'],
          ['paw', 'l'],
          ['paw', 'r'],
        ]
      : [
          ['foot', 'l'],
          ['foot', 'r'],
        ],
    EPS = M.beast ? 0.006 * M.scale : 0.01 * Math.min(1, M.scale);
  const forwardSpeed = S.belt
      ? Math.max(...S.belt.map(Math.abs))
      : S.gait && !clip.gait.opt.travel
        ? S.gait.speed
        : 0,
    sideSpeed = S.belt ? 0 : S.gait && !clip.gait.opt.travel ? (S.gait.side ?? 0) : 0,
    grounded = Object.fromEntries(feet.map(e => [e.join('.'), []]));
  let sum = 0,
    samples = 0,
    peakSpeed = 0,
    peakTime,
    skidDuration = 0,
    skidFrameTime,
    skidFoot;
  for (const [e, sd] of feet) {
    const c = e + '.' + sd,
      V = sole(M, e, sd),
      at = f => soleAt(nodes, V, f);
    let A = at(S.frames[0]),
      run = 0;
    for (let i = 0; i < S.frames.length; i++) {
      grounded[c].push(A.some(p => p[1] < EPS));
      if (i + 1 === S.frames.length) break;
      const B = at(S.frames[i + 1]),
        dt = times[i + 1] - times[i];
      const speeds = contactSpeeds(A, B, EPS, S, i, dt, sideSpeed, forwardSpeed);
      A = B;
      if (M.beast?.hoof && S.gait?.seat) {
        const u = M.by[(e === 'toe' ? 'foot.' : 'hand.') + sd].i,
          w = M.by[c].i,
          P = S.frames[i].p;
        if (P[u][1] - P[w][1] < 0.75 * Math.hypot(...sub(P[u], P[w]))) {
          run = 0;
          continue;
        }
      } // eingeschlagenes Bein: der Huf traegt nicht, er darf nachziehen
      if (speeds.length < 2) {
        run = 0;
        continue;
      }
      // Wie in 0.23 bei gerader Anzahl den oberen der beiden mittleren Werte nehmen.
      const m = speeds.sort((x, y) => x - y)[speeds.length >> 1];
      sum += m;
      samples++;
      if (m > peakSpeed) {
        peakSpeed = m;
        peakTime = times[i];
      }
      run = m > 0.25 ? run + dt : 0;
      if (run > skidDuration) {
        skidDuration = run;
        skidFrameTime = times[i];
        skidFoot = c;
      }
    }
  }
  const meanSpeed = samples ? sum / samples : 0,
    pace = S.pace ?? S.gait?.ride?.v ?? forwardSpeed,
    speedLimit = M.beast
      ? 0.05 + 0.06 * pace
      : S.belt || S.gait?.ride
        ? 0.1 + 0.02 * pace
        : 0.1 * (clip.motion?.sized ? Math.max(1, clip.motion.tempo) : 1);
  return {
    feet,
    grounded,
    meanSpeed,
    speedLimit,
    skidDuration,
    skidFrameTime,
    skidFoot,
    peakSpeed,
    peakTime,
    samples,
  };
}
