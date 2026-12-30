// Bewegungsgefuehl in Worten: feel nennt, was steif oder mechanisch wirkt, samt Korrektur; tell erzaehlt eine Bewegung in wenigen Zeilen, damit niemand Bilder ansehen muss.
import { gaitFeel } from './gaitfeel.js';
import { D, add, sub, mul, dot, len, dist, norm, clamp, qmul, qinv, qrot, qang } from './math.js';
import { roundCone } from './shapes.js';
import { settles } from './touch.js';

const r2 = v => String(+v.toFixed(2)),
  r1 = v => String(+v.toFixed(1)),
  base = n => n.split('.')[0],
  TRUNK = /^(hips|spine\d?|clav|neck\d?|head)$/;
// Messwerte je Gelenk: Drehung gegen das Elternteil, Tempo, Ausschlag
function measure(M, S) {
  const F = S.frames,
    T = S.times,
    N = F.length,
    H = M.beast ? M.scale : M.by.head ? 1.09 * M.by.head.rest[1] : 1,
    J = {};
  for (const n of M.nodes) {
    if (!n.fig || n.virtual) continue;
    const q = F.map(f => (n.parent < 0 ? f.W[n.i] : qmul(qinv(f.W[n.parent]), f.W[n.i]))),
      v = q.map((x, i) => (i ? qang(q[i - 1], x) / (T[i] - T[i - 1]) : 0));
    v[0] = S.loop ? v[N - 1] : (v[1] ?? 0);
    J[n.name] = {
      n,
      q,
      v,
      range: Math.max(...q.map(x => Math.max(qang(q[0], x), qang(q[N >> 1], x)))),
      top: Math.max(...v),
    };
  }
  const path = i => {
    const p = F.map(f => f.p[i]),
      v = p.map((x, k) => (k ? dist(p[k - 1], x) / (T[k] - T[k - 1]) : 0));
    v[0] = S.loop ? v[N - 1] : 0;
    return { p, v, top: Math.max(...v), far: v.reduce((a, x, k) => a + (k ? x * (T[k] - T[k - 1]) : 0), 0) };
  };
  return { F, T, N, H, J, path };
}
const span = (T, bad, min) => {
  let a = null,
    best = null;
  T.forEach((t, i) => {
    if (bad[i]) a ??= i;
    if ((!bad[i] || i === T.length - 1) && a !== null) {
      const b = bad[i] ? i : i - 1;
      if (T[b] - T[a] >= min && (!best || T[b] - T[a] > best[1] - best[0])) best = [T[a], T[b]];
      a = null;
    }
  });
  return best;
};
// Steht die Figur am Ende einer fertigen Bewegung, soll sie auch zur Ruhe kommen. Sucht das letzte Hin und Her des Oberkörpers auf stehenden Füßen.
function swayAtEnd(M, S) {
  const { hips, spine2, neck } = M.by,
    feet = [M.by['foot.l'], M.by['foot.r']],
    top = neck ?? spine2,
    F = S.frames,
    T = S.times,
    N = F.length - 1,
    size = M.scale;
  if (!hips || !top || feet.some(f => !f) || M.beast) return null;
  // So weit zurück, wie beide Füße stehen und die Hüfte auf ihrer Höhe bleibt
  let a = N;
  while (
    a > 0 &&
    T[N] - T[a - 1] < 2.5 &&
    feet.every(f => dist(F[a - 1].p[f.i], F[N].p[f.i]) < 0.04 * size) &&
    Math.abs(F[a - 1].p[hips.i][1] - F[N].p[hips.i][1]) < 0.07 * size
  )
    a--;
  if (T[N] - T[a] < 0.5) return null;
  const z = qrot(F[N].W[hips.i], [0, 0, 1]),
    m = Math.hypot(z[0], z[2]) || 1,
    ahead = [z[0] / m, 0, z[2] / m],
    rise = i => sub(F[i].p[top.i], F[i].p[hips.i]),
    lean = {
      flex: i => Math.atan2(dot(rise(i), ahead), rise(i)[1]) / D,
      side: i => Math.atan2(rise(i)[0] * ahead[2] - rise(i)[2] * ahead[0], rise(i)[1]) / D,
    };
  let best = null;
  for (const [axis, at] of Object.entries(lean)) {
    const x = Array.from({ length: N + 1 }, (_, i) => (i < a ? 0 : at(i)));
    // Wendepunkte mit mehr als 5 Grad Abstand
    const turns = [a];
    for (let i = a + 1, way = 0; i <= N; i++) {
      const last = turns.at(-1);
      if (way && (x[i] - x[last]) * way > 0) turns[turns.length - 1] = i;
      else if (Math.abs(x[i] - x[last]) > 5) {
        way = Math.sign(x[i] - x[last]);
        turns.push(i);
      }
    }
    for (let k = 1; k < turns.length; k++) {
      const j = turns[k],
        from = turns[k - 1],
        to = turns[k + 1] ?? N,
        back = Math.min(Math.abs(x[j] - x[from]), Math.abs(x[j] - x[to]));
      // Ein Nicken nach vorn ist eine Geste. Nach hinten, zur Seite oder mehrfach ist es Wanken.
      const odd = axis === 'side' || x[j] < Math.min(x[to] - 9, -4) || turns.length > 4;
      if (odd && back > 9 && back > (best?.by ?? 0))
        best = { by: back, axis, from, j, to, sign: Math.sign(x[to] - x[j]) };
    }
  }
  return best && { ...best, t: [best.from, best.j, best.to].map(i => T[i]) };
}
export function feel(M, S) {
  const tips = [],
    clip = S.clip,
    kind = clip.gait?.kind,
    word = clip.gait?.opt?.word;
  if (!M.beast && (kind === 'walk' || kind === 'run')) return S.clip.gait.opt.line ? [] : gaitFeel(M, S);
  if (kind === 'strafe' && S.gait?.measured) return []; // Gehen und Rennen von Zweibeinern haben eigene Messwerte
  const X = measure(M, S),
    { F, T, N, H, J } = X,
    down = S.gait?.falls || S.gait?.collapse || kind === 'hit' || kind === 'death',
    rest = S.gait?.seat || clip.gait?.opt?.stay || clip.gait?.opt?.sleep;
  if (Object.keys(J).length) {
    const lim = Object.entries(J).filter(([k]) => /^(arm|elbow|leg|knee)/.test(k)),
      big = lim.reduce((a, [k, j]) => (j.range > (a?.[1].range ?? 0) ? [k, j] : a), null),
      turn = (a, b) => {
        const A = M.by[a],
          B = M.by[b];
        if (!A || !B) return 99;
        const q = F.map(f => qmul(qinv(f.W[A.i]), f.W[B.i]));
        return Math.max(...q.map(x => Math.max(qang(q[0], x), qang(q[N >> 1], x))));
      };
    if (big && big[1].range > 30 && !rest) {
      const chest = turn('hips', 'spine2'),
        hip = Math.max(...F.map(f => qang(F[0].W[M.by.hips.i], f.W[M.by.hips.i])));
      if (chest < 2.5 && hip < 2.5) {
        // fertige Zeile zum Einsetzen: Brust geht mit und kommt etwas frueher
        const [k, j] = big,
          on = j.v.map((v, i) => (v > 0.1 * j.top ? i : -1)).filter(i => i >= 0),
          i0 = Math.max(0, on[0] - 2),
          ip = j.q.reduce((b, q, i) => (qang(j.q[0], q) > qang(j.q[0], j.q[b]) ? i : b), 0),
          side = k.at(-1) === 'l' ? -1 : 1,
          e = M.by[(/^(arm|elbow)/.test(k) ? 'hand.' : 'foot.') + k.at(-1)].i,
          d = sub(F[ip].p[e], F[i0].p[e]),
          fwd = Math.abs(d[2]) >= Math.abs(d[0]),
          a = Math.round(clamp(j.range * 0.1, 5, 11)) * (fwd ? side * Math.sign(d[2] || 1) : side),
          back = qang(j.q[0], j.q[N - 1]) < 5;
        tips.push(
          `STIFF trunk turns ${r1(chest)}° while ${k} turns ${Math.round(j.range)}°: \`+spine1.${fwd ? 'turn' : 'side'} ${r2(Math.max(0, T[i0] - 0.03))}:0 ${r2(Math.max(T[i0] + 0.05, T[Math.max(i0, ip)] - 0.05))}:${a}${back ? ` ${r2(T[on.at(-1)])}:0` : ''}\` and the same half as strong on spine2`,
        );
      }
      const hd = Math.max(...F.map(f => qang(F[0].W[M.by.head.i], f.W[M.by.head.i])));
      if (hd < 1.5 && T[N - 1] > 0.5)
        tips.push(
          `STIFF head never turns: let it look where the hand goes, a little earlier: \`+head.turn\` or \`+head.flex\` 8-15°`,
        );
      const h = X.path(M.by.hips.i),
        ends = ['hand.l', 'hand.r']
          .filter(k => M.by[k])
          .map(k => [k, X.path(M.by[k].i)])
          .sort((a, b) => b[1].far - a[1].far),
        hr = Math.max(...h.p.map(p => dist(p, h.p[0])));
      if (!M.beast && ends[0] && ends[0][1].far > 0.8 * H && ends[0][1].top > 2 * H && hr < 0.012 * H)
        tips.push(
          `PLANTED hips move only ${r1(hr * 100)}cm while ${ends[0][0]} travels ${r1(ends[0][1].far)}m: carry the weight along, ${r2(0.03 * H)}-${r2(0.06 * H)}m of +hips.z or .x and a turn of hips.twist`,
        );
    }
    const tail = Object.keys(J).filter(k => /^tail\d/.test(k));
    if (M.beast && tail.length > 1 && !down && !rest) {
      const a = turn('hips', tail.at(-1));
      if (a < 3 && T[N - 1] > 0.6)
        tips.push(`STIFF tail turns ${r1(a)}°: +tail2.side 0:-6 .5:6 1:-6 in shares of the clip`);
    }
    if (
      !M.beast &&
      J['arm.l'] &&
      J['arm.r'] &&
      Math.min(J['arm.l'].range, J['arm.r'].range) > 25 &&
      !S.gait &&
      !clip.holds.length &&
      !clip.tracks.some(t => t.type === 'ik')
    ) {
      const mir = q => [q[0], -q[1], -q[2], q[3]],
        d = F.map((_, i) =>
          Math.max(...['arm', 'elbow'].map(k => qang(mir(J[k + '.l'].q[i]), J[k + '.r'].q[i]))),
        );
      if (Math.max(...d) < 1.5)
        tips.push(
          `TWIN both arms mirror each other exactly: start one .04-.08s later and give it 5-10% less`,
        );
    }
    for (const c of 'lr') {
      const L = ['arm.', 'elbow.', 'hand.'].map(k => J[k + c]).filter(j => j?.range > 14);
      if (L.length < 3 || M.beast || clip.chain) continue; // in einer Szene gibt es dafür keine Zeile zum Ändern
      const pk = L.map(j => j.v.indexOf(j.top)),
        stop = L.map(j => {
          let i = N - 1;
          while (i > 0 && j.v[i] < 0.08 * j.top) i--;
          return i;
        });
      if (
        Math.max(...pk) - Math.min(...pk) <= 1 &&
        Math.max(...stop) - Math.min(...stop) <= 1 &&
        stop[0] < N - 2
      )
        tips.push(
          `UNISON arm, elbow and hand.${c} start and stop together at ${r2(T[stop[0]])}: end elbow .04 and hand .08s later, or add \`natural 1\``,
        );
    }
    // Ruhe, Ausholen, Abbremsen
    const live = T.map((_, i) =>
        Math.max(...Object.values(J).map(j => (/^(eye|jaw)/.test(j.n.name) ? 0 : j.v[i]))),
      ),
      ho = X.path(M.by.hips.i).v,
      froz = span(
        T,
        live.map((v, i) => v < 1.2 && ho[i] < 0.004 * H),
        0.45,
      );
    if (froz && !down && !rest && kind !== 'idle')
      tips.push(
        `FROZEN nothing moves t=${r2(froz[0])}-${r2(froz[1])}: ${clip.gait ? 'shorten the clip' : 'add `natural 1` or let chest and head drift 1-2°'}`,
      );
    if (!down && !S.gait)
      for (const k of ['hand.l', 'hand.r', 'foot.l', 'foot.r', 'head']) {
        if (!M.by[k]) continue;
        const P = X.path(M.by[k].i),
          i1 = P.v.indexOf(P.top);
        if (P.top < 2.2 * H || S.gait?.jump || (/^hand/.test(k) && settles(M, S, k, T[i1]))) continue;
        let i0 = i1;
        while (i0 > 0 && P.v[i0] > 0.25 * P.top) i0--;
        const from = P.p[i0],
          go = norm(sub(P.p[i1], from));
        let j0 = i0;
        while (j0 > 0 && T[i0] - T[j0] < 0.7) j0--;
        const back = Math.max(0, ...P.p.slice(j0, i0 + 1).map(p => dot(sub(p, from), go))),
          L = dist(P.p[Math.min(N - 1, i1 + (i1 - i0))], from);
        if (back < 0.06 * L && T[i0] < 0.3 * T[N - 1] + 0.1 && !S.loop)
          tips.push(
            `NO WINDUP ${k} goes from rest to ${r1(P.top)}m/s at ${r2(T[i1])}: pull it back ${r1(Math.max(0.05, 0.2 * L))}m the other way for .15-.25s first`,
          );
        const i2 = P.v.findIndex((v, i) => i > i1 && v < 0.1 * P.top);
        if (i2 > 0 && T[i2] - T[i1] < 0.07 && !/^foot/.test(k))
          tips.push(
            `DEAD STOP ${k} from ${r1(P.top)}m/s to still within ${r2(T[i2] - T[i1])}s at ${r2(T[i2])}: right if it hits or sticks in something, else let it run on ${r1(0.1 * L + 0.02)}m and settle over .2s`,
          );
      }
    for (const [k, j] of lim) {
      if (j.range < 25 || S.gait) continue;
      const on = j.v.filter(v => v > 0.12 * j.top),
        m = on.reduce((a, v) => a + v, 0) / (on.length || 1);
      if (on.length > 0.2 * N && on.length > 6 && m > 0.93 * j.top)
        tips.push(`LINEAR ${k} turns at constant speed: use smooth keys (drop lin) so it eases in and out`);
    }
  }
  for (const c of M.softs) {
    // Tentakel und Schlaeuche: lebt der Arm auch dort, wo er gerade nichts tut?
    const kids = c.nodes,
      L = c.L,
      bend = F.map(f => kids.slice(1).map((n, k) => qmul(qinv(f.W[kids[k].i]), f.W[n.i]))),
      v = bend.map((b, i) =>
        i ? b.reduce((a, q, k) => a + qang(bend[i - 1][k], q), 0) / (T[i] - T[i - 1]) : 1e9,
      );
    v[0] = v[1];
    if (c.soft < 0.2 || T[N - 1] < 1.5) continue;
    const lame = v.map((_, i) => {
        let a = i,
          b = i;
        while (a > 0 && T[i] - T[a] < 0.25) a--;
        while (b < N - 1 && T[b] - T[i] < 0.25) b++;
        let s = 0;
        for (let k = a; k <= b; k++) s += v[k];
        return s / (b - a + 1);
      }),
      grip = clip.tracks.filter(t => t.type === 'wrap' && t.node === c.name),
      g0 = Math.min(...grip.map(t => t.live?.a ?? t.t0)),
      g1 = Math.max(...grip.map(t => t.t1)),
      z = span(
        T,
        lame.map((q, i) => (grip.length ? q < 150 && T[i] >= g0 && T[i] <= g1 : q < 40)),
        0.5,
      ); // was greift und hebt, darf nie erstarren (Vergleich 5)
    if (z)
      tips.push(
        `STIFF ${c.name} holds one curve t=${r2(z[0])}-${r2(z[1])}: add \`wave ${c.name} amp 14 rate ${Math.max(1, Math.round(T[N - 1] / 2.5))}\` and \`side\` with another rate${clip.tracks.some(t => t.hook && !t.live) ? ', or give `grab` 5s or more and no `snake 0`' : ''}`,
      );
  }
  const sway = clip.motion && !S.loop && !down && !rest && swayAtEnd(M, S);
  if (sway) {
    const [t0, t1, t2] = sway.t.map(r2);
    tips.push(
      `SWAY body rocks ${Math.round(sway.by)}° ${sway.axis === 'side' ? 'sideways' : sway.sign > 0 ? 'back' : 'forward'} and returns t=${t0}-${t2} on planted feet: hold it with \`+spine.${sway.axis} ${t0}:0 ${t1}:${Math.round(0.7 * sway.by * sway.sign * (sway.axis === 'side' ? -1 : 1))} ${t2}:0\`, or end earlier with \`pace\``,
    );
  }
  const rank = ['SWAY', 'NO WINDUP', 'STIFF', 'PLANTED', 'FROZEN', 'DEAD STOP', 'UNISON', 'TWIN', 'LINEAR'],
    at = t => rank.findIndex(k => t.startsWith(k));
  return tips.sort((a, b) => at(a) - at(b)).slice(0, 4);
}

// ---- Erzaehlen
const dir = v => {
  const [x, y, z] = v,
    m = Math.hypot(x, y, z) || 1,
    w = [];
  if (Math.abs(z) > 0.4 * m) w.push(z > 0 ? 'forward' : 'back');
  if (Math.abs(x) > 0.4 * m) w.push(x > 0 ? 'left' : 'right');
  if (Math.abs(y) > 0.4 * m) w.push(y > 0 ? 'up' : 'down');
  return w.join('-');
};
export function tell(M, S, max = 7) {
  const X = measure(M, S),
    { F, T, N, H, J } = X,
    fig = !!M.by.hips?.fig,
    ends = fig
      ? ['hand.l', 'hand.r', 'foot.l', 'foot.r', 'head'].filter(k => M.by[k]).map(k => [k, M.by[k].i])
      : [],
    soft = M.softs.map(c => [c.name + '.tip', M.by[c.name + '.tip'].i]),
    free = M.nodes
      .filter(n => n.joint === 'free' && n.parent < 0 && F.some(f => dist(f.p[n.i], F[0].p[n.i]) > 0.01))
      .map(n => [n.name, n.i]),
    mech = M.nodes.filter(
      n =>
        !n.fig &&
        !n.soft &&
        /^(hinge|slide|ball)$/.test(n.joint) &&
        F.some(f => qang(f.W[n.i], F[0].W[n.i]) > 1 || dist(f.p[n.i], F[0].p[n.i]) > 0.005),
    );
  // Augenblicke: Anfang, Ende, Umkehrpunkte der Huefte und hoechste Tempi, je mindestens 8 % auseinander
  const lead = [...ends, ...soft, ...free]
      .map(([k, i]) => [k, X.path(i)])
      .sort((a, b) => b[1].top - a[1].top),
    cand = [
      [0, 9],
      [N - 1, 9],
    ],
    L = S.loop ? N - 1 : N,
    wrapd = i => (i + L) % L;
  const peaks = (a, w, sign = 1) => {
    const lo = Math.min(...a),
      hi = Math.max(...a);
    if (hi - lo < 1e-6) return;
    for (let i = 1; i < N - 1; i++) {
      const r = Math.max(1, Math.round(0.05 * N));
      let ok = true;
      for (let d = 1; d <= r && ok; d++)
        if (
          sign * a[Math.max(0, i - d)] > sign * a[i] ||
          (sign * a[Math.min(N - 1, i + d)] >= sign * a[i] && d === 1)
        )
          ok = false;
      if (ok) cand.push([i, (w * Math.abs(a[i] - (sign > 0 ? lo : hi))) / (hi - lo)]);
    }
  };
  lead.slice(0, 2).forEach(([, p], q) => {
    peaks(p.v, 3 - q);
    peaks(p.v, 1.6 - 0.6 * q, -1);
  });
  if (fig) {
    const y = F.map(f => f.p[M.by.hips.i][1]);
    if (Math.max(...y) - Math.min(...y) > 0.03 * H) {
      peaks(y, 2.4);
      peaks(y, 2.4, -1);
    }
  }
  free.slice(0, 1).forEach(([, i]) => {
    const y = F.map(f => f.p[i][1]);
    peaks(y, 2, 1);
  });
  for (const n of mech.slice(0, 6)) {
    const a = F.map(f => qang(f.W[n.i], F[0].W[n.i]) + 100 * dist(f.p[n.i], F[0].p[n.i]));
    peaks(a, 1.2);
  }
  const pick = [];
  for (const c of cand.sort((a, b) => b[1] - a[1]))
    if (pick.length < max && pick.every(p => Math.abs(p - c[0]) >= 0.07 * N)) pick.push(c[0]);
  pick.sort((a, b) => a - b);
  const body = M.nodes.filter(n => n.samples?.length),
    sdf = n => n.sdf ?? (p => Math.min(...n.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb)))),
    gap = (f, a, b) => {
      const A = qmul(f.W[a.i], a.R),
        B = qmul(f.W[b.i], b.R);
      let m = 9;
      for (const [x, y, qx, qy] of [
        [a, b, A, B],
        [b, a, B, A],
      ]) {
        const s = sdf(y);
        for (const q of x.samples)
          m = Math.min(m, s(qrot(qinv(qy), sub(add(f.p[x.i], qrot(qx, q.p)), f.p[y.i]))) - q.r);
      }
      return m;
    };
  const g0 = M.by.hips?.rest,
    mark = !fig
      ? null
      : M.beast
        ? null
        : (y, f) => {
            const Y = k => f.p[M.by[k].i][1];
            return y > Y('head') + 0.11 * H
              ? 'overhead'
              : y > Y('head') - 0.03 * H
                ? 'at head'
                : y > Y('spine2') - 0.02 * H
                  ? 'at chest'
                  : y > Y('hips') + 0.03 * H
                    ? 'at waist'
                    : y > Y('hips') - 0.12 * H
                      ? 'at hips'
                      : y > 0.12 * H
                        ? 'at knees'
                        : 'at floor';
          };
  let last = {};
  const rows = pick.map(i => {
    const f = F[i],
      out = [],
      say = (k, v) => {
        if (v !== last[k]) {
          if (v || last[k]) out.push(v || `${k} neutral`);
          last[k] = v;
        }
      };
    if (fig) {
      const W = f.W[M.by.hips.i],
        h = f.p[M.by.hips.i],
        fwd = qrot(W, [0, 0, 1]),
        v = sub(f.p[M.by.neck.i], h),
        v0 = sub(M.by.neck.rest, g0),
        dy = (h[1] - g0[1]) * 100,
        dz = (h[2] - g0[2]) * 100,
        dx = (h[0] - g0[0]) * 100,
        big = Math.max(2, 2 * H);
      say(
        'hips',
        [
          Math.abs(dy) > big && `${Math.round(dy)}cm`,
          Math.abs(dz) > big && `${dz > 0 ? 'forward' : 'back'} ${Math.round(Math.abs(dz))}`,
          Math.abs(dx) > big && `${dx > 0 ? 'left' : 'right'} ${Math.round(Math.abs(dx))}`,
        ]
          .filter(Boolean)
          .map((s, q) => (q ? s : 'hips ' + s))
          .join(' '),
      );
      const pit = (Math.atan2(v[2], v[1]) - Math.atan2(v0[2], v0[1])) / D,
        rol = Math.atan2(v[0], v[1]) / D,
        tw = (q => Math.atan2(-q[2], q[0]) / D)(qrot(f.W[M.by.spine2.i], [1, 0, 0])),
        p5 = a => Math.round(a / 5) * 5;
      if (M.beast) {
        const c = p5((Math.atan2(v[1], v[2]) - Math.atan2(v0[1], v0[2])) / D);
        say('chest', c ? `chest ${c > 0 ? 'up' : 'down'} ${Math.abs(c)}°` : '');
      } else
        say(
          'trunk',
          [
            p5(pit) && `leans ${pit > 0 ? 'forward' : 'back'} ${Math.abs(p5(pit))}°`,
            p5(rol) && `${rol > 0 ? 'left' : 'right'} ${Math.abs(p5(rol))}°`,
            p5(tw) && `chest turned ${tw > 0 ? 'left' : 'right'} ${Math.abs(p5(tw))}°`,
          ]
            .filter(Boolean)
            .join(' '),
        );
      const e = qrot(f.W[M.by.head.i], [0, 0, 1]),
        pi = p5(Math.asin(clamp(e[1], -1, 1)) / D),
        ya = p5(Math.atan2(e[0], e[2]) / D);
      say(
        'head',
        [
          Math.abs(pi) > 5 && `${pi > 0 ? 'up' : 'down'} ${Math.abs(pi)}°`,
          Math.abs(ya) > 5 && `${ya > 0 ? 'left' : 'right'} ${Math.abs(ya)}°`,
        ]
          .filter(Boolean)
          .map((s, q) => (q ? s : 'looks ' + s))
          .join(' '),
      );
      if (M.beast?.wings || M.by['wing.l']) {
        const a = M.by['fin2b.l'] ?? M.by['wing1.l'],
          s = dist(f.p[a.i], f.p[M.by[a.name.replace('.l', '.r')].i]) / H;
        say('wings', s > 2 ? 'wings wide' : s > 1.1 ? 'wings half open' : '');
      }
      if (J.jaw) {
        const a = Math.round(qang(J.jaw.q[i], J.jaw.q[0]) / 10) * 10;
        say('jaw', a > 5 ? `jaw open ${a}°` : '');
      }
      const tail = Object.keys(J)
        .filter(k => /^tail\d/.test(k))
        .at(-1);
      if (tail) {
        const d = sub(f.p[M.by[tail].i], h),
          d0 = sub(M.by[tail].rest, g0),
          s = p5(Math.atan2(d[0], -d[2]) / D),
          u = p5(
            (Math.atan2(d[1], Math.hypot(d[0], d[2])) - Math.atan2(d0[1], Math.hypot(d0[0], d0[2]))) / D,
          );
        say(
          'tail',
          [
            s && `${s > 0 ? 'left' : 'right'} ${Math.abs(s)}°`,
            Math.abs(u) > 5 && `${u > 0 ? 'up' : 'down'} ${Math.abs(u)}°`,
          ]
            .filter(Boolean)
            .map((x, q) => (q ? x : 'tail ' + x))
            .join(' '),
        );
      }
      for (const k of M.beast ? [] : ['hand.l', 'hand.r']) {
        const p = f.p[M.by[k].i],
          d = sub(p, h),
          z = d[0] * fwd[0] + d[2] * fwd[2],
          x = d[0] * fwd[2] - d[2] * fwd[0],
          o = k[5] === 'l' ? x : -x;
        say(
          k,
          `${k} ${mark(p[1], f)}${z > 0.16 * H ? ' in front' : z < -0.08 * H ? ' behind' : ''}${o > 0.28 * H ? ' out wide' : o < -0.02 * H ? ' across' : ''}`,
        );
      }
      const up = (M.beast ? ['paw.l', 'paw.r', 'toe.l', 'toe.r'] : ['foot.l', 'foot.r'])
          .filter(k => M.by[k])
          .map(k => [k, (f.p[M.by[k].i][1] - M.by[k].rest[1]) * 100])
          .filter(q => q[1] > 1.5 * H + 0.5),
        all = M.beast ? 4 : 2;
      say(
        'feet',
        up.length === all
          ? `in the air, lowest foot ${Math.round(Math.min(...up.map(q => q[1])))}cm`
          : up.length
            ? `lifted ${up.map(([k, y]) => `${k} ${Math.round(y)}cm`).join(' ')}`
            : '',
      );
    }
    for (const [k, p] of soft) {
      const q = f.p[p],
        c = M.softs.find(c => c.name + '.tip' === k),
        near = body
          .filter(b => b.soft !== c.name)
          .map(b => [
            b.name,
            Math.min(...c.nodes.map(s => (dist(f.p[s.i], f.p[b.i]) > (b.R_ ?? 1) + 0.6 ? 9 : gap(f, s, b)))),
          ])
          .filter(q => q[1] < 0.012 && nodeRoot(M, c) !== q[0])
          .map(q => q[0]);
      say(k, `${k} ${q.map(r2).join()}${near.length ? ' touches ' + near.slice(0, 3).join(' ') : ''}`);
    }
    for (const [k, p] of free) {
      const n = M.nodes[p],
        q = f.p[p],
        near = body
          .filter(b => b.i !== p && root(M, b) !== p && dist(f.p[b.i], q) < 1.5)
          .map(b => [b.name, gap(f, n, b)])
          .filter(q => q[1] < 0.008)
          .sort((a, b) => /^hand/.test(b[0]) - /^hand/.test(a[0]) || a[1] - b[1])
          .slice(0, 3)
          .map(q => q[0]),
        low = Math.min(...(n.samples ?? []).map(s => add(q, qrot(qmul(f.W[p], n.R), s.p))[1] - s.r));
      say(
        k,
        `${k} ${q.map(r2).join()}${near.length ? ' touches ' + near.join(' ') : low > 0.01 ? ' in the air' : ' on the ground'}`,
      );
    }
    const M1 = mech
      .map(n => [n.name, f.S[n.i]?.v])
      .filter(q => q[1] !== undefined)
      .slice(0, 10)
      .map(([k, v]) => `${k} ${r2(v)}`)
      .join(' ');
    if (M1) say('parts', M1);
    const top = lead
      .filter(([, p]) => p.v[i] > 0.85 * lead[0][1].top && p.v[i] > 0.4 * H)
      .slice(0, 1)
      .map(
        ([k, p]) =>
          `${k} fast ${r1(p.v[i])}m/s ${dir(sub(p.p[Math.min(N - 1, i + 1)], p.p[Math.max(0, i - 1)]))}`,
      );
    return `  ${r2(T[i])} ${[...top, ...out].join('; ') || 'same as before'}`.replace(
      /hand\.l ([^;]+); hand\.r \1(?=;|$)/,
      'both hands $1',
    );
  });
  return `${S.name} ${r2(S.dur)}s${S.loop ? ' loop' : ''} (each line only what changed)\n${rows.join('\n')}`;
}
const root = (M, n) => {
    while (n.joint === 'fixed' && n.parent >= 0) n = M.nodes[n.parent];
    return n.i;
  },
  nodeRoot = (M, c) => M.nodes[c.nodes[0].parent]?.name;
