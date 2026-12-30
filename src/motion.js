// Fertige Bewegungen aus der GLB der Figur abspielen: Spuren einmal lesen, danach jede Zeit in beliebiger Reihenfolge abfragen.
import { add, mul, clamp, sub, qmul, qinv, qrot, qnorm, slerp, mix, qang } from './math.js';
import { readAcc, mat4, mm, mrot } from './gltf.js';
import { sole, soleAt } from './contacts.js';
import { retarget, jointsOf, solesOf } from './retarget.js';

const SIZE = { translation: 3, rotation: 4, scale: 3 };

export const motionNames = external => (external.g.animations ?? []).map(a => a.name ?? '');

export function motionLength(external, name) {
  const clip = external.g.animations[find(external, name)];
  return Math.max(...clip.samplers.map(s => readAcc(external, s.input).at(-1)[0]));
}

// Bilder je Sekunde in der Datei: der kleinste Abstand zweier Schlüssel, denn überflüssige fehlen oft
export function motionRate(external, name) {
  let least = 1;
  for (const s of external.g.animations[find(external, name)].samplers) {
    const t = readAcc(external, s.input);
    for (let i = 1; i < t.length; i++)
      if (t[i][0] - t[i - 1][0] > 0.004) least = Math.min(least, t[i][0] - t[i - 1][0]);
  }
  return 1 / least;
}

// Eigene Spuren von Dingen, die an einem Knochen hängen (ein Dolch, der in der Hand gedreht wird), auf dieselbe Figur übertragen
export function hungTracks(from, to, name, times) {
  const clip = from.g.animations[find(from, name)],
    out = [];
  for (const h of to.hung) {
    const o = from.hung.find(k => k.name === h.name && k.bone === h.bone);
    if (!o) continue;
    const a = from.g.nodes[o.node],
      b = to.g.nodes[h.node],
      same = (x, y, d) => (x ?? d).every((v, k) => Math.abs(v - (y ?? d)[k]) < 1e-4);
    // Nur bei derselben Figur, sonst passen die Maße des Knochens nicht
    if (
      a.matrix ||
      b.matrix ||
      !same(a.translation, b.translation, [0, 0, 0]) ||
      !same(a.scale, b.scale, [1, 1, 1])
    )
      continue;
    const l = { node: h.node };
    for (const c of clip.channels) {
      if (c.target.node !== o.node || !/^(rotation|translation)$/.test(c.target.path)) continue;
      const s = clip.samplers[c.sampler];
      if ((s.interpolation ?? 'LINEAR') !== 'LINEAR') continue;
      const T = readAcc(from, s.input).flat(),
        V = readAcc(from, s.output),
        whole = Math.max(...clip.samplers.map(k => readAcc(from, k.input).at(-1)[0]));
      l[c.target.path[0]] = times.map(t => {
        const at = (t / (times.at(-1) || 1)) * whole;
        let k = 0;
        while (k < T.length - 2 && T[k + 1] < at) k++;
        if (T.length < 2) return V[0];
        const u = Math.max(0, Math.min(1, (at - T[k]) / (T[k + 1] - T[k] || 1)));
        return c.target.path === 'rotation' ? slerp(qnorm(V[k]), qnorm(V[k + 1]), u) : mix(V[k], V[k + 1], u);
      });
    }
    if (l.r || l.t) out.push(l);
  }
  return out;
}

// Welche Datei hat den Clip: erst die der Figur selbst, dann die Sammlungen aus `motions from`
export function motionSource(files, name) {
  const all = files.filter(f => f.g.animations?.length);
  if (!all.length) throw new Error('motion: the file has no animations; add `motions from FILE.glb`');
  const hit = all.find(f => motionNames(f).includes(name));
  if (hit) return hit;
  if (all.length === 1) find(all[0], name);
  const names = all.flatMap(motionNames),
    near = names.filter(n => n.toLowerCase().includes(name.toLowerCase()));
  throw new Error(`motion "${name}" not in the files, they have: ${(near.length ? near : names).join(' ')}`);
}

// Clip lesen und, wenn er zu einem anderen Skelett gehört, auf die Figur übertragen
export function motionFor(M, name) {
  const file = motionSource([M.external, ...(M.library ?? [])].filter(Boolean), name),
    source = readMotion(file, name, file !== M.external);
  if (file === M.external) return source;
  const own = M.external?.meshes ?? [
      { ...M.figureSkin, J: M.figureSkin.J.map(j => j.map(i => M.nodes[i].name)) },
    ],
    joints = jointsOf(M.nodes);
  M.soles ??= solesOf(own, joints);
  file.soles ??= solesOf(file.meshes, file.joints);
  return {
    ...source,
    at: retarget(file, { joints, soles: M.soles, virt: M.external?.virt }, source.at),
    moved: true,
  };
}

// Den Anfang einer Bewegung weglassen. Die Figur geht aus ihrer ersten Haltung weich hinein, shift setzt den Standfuß wieder auf seinen Platz.
export function startLater(at, cut, shift, fade = 0.4) {
  const a = at(0),
    b = at(cut),
    off = shift ?? [a.p.hips[0] - b.p.hips[0], 0, a.p.hips[2] - b.p.hips[2]];
  return (t, lift) => {
    const now = at(t + cut, lift),
      p = Object.fromEntries(Object.entries(now.p).map(([k, v]) => [k, add(v, off)])),
      u = clamp(t / fade, 0, 1),
      w = u * u * (3 - 2 * u);
    if (w >= 1) return { W: now.W, p };
    const old = at(0, lift);
    return {
      W: Object.fromEntries(Object.entries(now.W).map(([k, q]) => [k, slerp(old.W[k] ?? q, q, w)])),
      p: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, mix(old.p[k] ?? v, v, w)])),
    };
  };
}

// Endet der Clip in der Haltung, mit der er anfängt?
export function motionLoops(external, name) {
  const { at, dur } = readMotion(external, name),
    [a, b] = [at(0), at(dur)],
    size = external.joints.head[1];
  return Object.keys(a.p).every(
    n => Math.hypot(...sub(a.p[n], b.p[n])) < 0.02 * size && Math.abs(qang(a.W[n], b.W[n])) < 6,
  );
}

function find(external, name) {
  const names = motionNames(external),
    hits = names.flatMap((n, i) => (n === name ? [i] : []));
  if (hits.length > 1) throw new Error(`motion "${name}" is in the file ${hits.length} times, rename one`);
  if (hits.length) return hits[0];
  if (!names.length) throw new Error('motion: the file has no animations');
  const near = names.filter(n => n.toLowerCase().includes(name.toLowerCase()));
  throw new Error(`motion "${name}" not in the file, it has: ${(near.length ? near : names).join(' ')}`);
}

// Erzeugte und aufgenommene Bewegungen haben Fehler, bei denen ein Gelenk von einem Bild aufs nächste umschlägt (Hand um 170 Grad, Knie auf
// die andere Seite). Rund um so ein Bild dreht es sich jetzt gleichmäßig. Schnelle, aber echte Bewegungen bleiben, wie sie sind.
export function withoutFlips(times, Q) {
  const n = Q.length,
    step = (times.at(-1) - times[0]) / Math.max(1, n - 1);
  if (n < 6 || step > 0.05) return Q;
  const turn = Q.map((q, i) => (i ? Math.abs(qang(Q[i - 1], q)) : 0)),
    out = [...Q];
  for (let k = 1; k < n; k++) {
    const by = Math.round(0.067 / step);
    if (turn[k] * (0.0333 / step) < 42 || turn[k] < 1.6 * Math.max(turn[k - by] ?? 0, turn[k + by] ?? 0))
      continue;
    const r = Math.round((clamp(turn[k] / 25, 3, 6) * 0.0333) / step),
      a = Math.max(0, k - r),
      b = Math.min(n - 1, k + r - 1);
    for (let i = a + 1; i < b; i++) {
      const u = (i - a) / (b - a);
      out[i] = slerp(out[a], Q[b], u * u * (3 - 2 * u));
    }
  }
  return out;
}

// Krümmungen einer weichen Kurve (kubischer Spline) durch dicht liegende Werte, sonst null.
// Geht es zwischen zwei Aufnahmebildern geradeaus, knickt jeder Weg 30-mal je Sekunde. Das sieht unruhig aus, sobald das Ziel mehr Bilder hat.
function softCurve(times, V) {
  const n = V.length;
  if (n < 4) return null;
  for (let i = 1; i < n; i++) if (times[i] - times[i - 1] > 0.05 || times[i] <= times[i - 1]) return null;
  const c = Array(n).fill(0),
    d = V.map(v => v.map(() => 0));
  for (let i = 1; i < n - 1; i++) {
    const a = times[i] - times[i - 1],
      b = times[i + 1] - times[i],
      m = 2 * (a + b) - a * c[i - 1];
    c[i] = b / m;
    d[i] = V[i].map((v, k) => (6 * ((V[i + 1][k] - v) / b - (v - V[i - 1][k]) / a) - a * d[i - 1][k]) / m);
  }
  for (let i = n - 2; i > 0; i--) d[i] = d[i].map((v, k) => v - c[i] * d[i + 1][k]);
  return d;
}

// Drehungen so drehen, dass Nachbarn dasselbe Vorzeichen haben
const sameSide = Q => {
  const out = [];
  for (const q of Q) {
    const o = out.at(-1),
      s = o && q[0] * o[0] + q[1] * o[1] + q[2] * o[2] + q[3] * o[3] < 0 ? -1 : 1;
    out.push(qnorm(q).map(v => s * v));
  }
  return out;
};

// Liefert at(Quellzeit) -> { W, p } je Gelenkname im Raum von animscribe. W ist die Drehung gegenüber der Ruhepose.
export function readMotion(external, name, calm = false) {
  const { g, map, par, root } = external,
    clip = g.animations[find(external, name)],
    base = g.nodes.map(n => ({
      translation: n.translation ?? [0, 0, 0],
      rotation: n.rotation ?? [0, 0, 0, 1],
      scale: n.scale ?? [1, 1, 1],
      matrix: n.matrix,
    })),
    channels = new Map(),
    inputs = new Map();
  for (const { sampler, target } of clip.channels) {
    if (target.node === undefined) continue;
    // Gesichtsformen übernimmt face/clip.js
    if (target.path === 'weights') continue;
    if (!SIZE[target.path]) throw new Error(`motion "${name}": ${target.path} tracks are not supported`);
    const s = clip.samplers[sampler],
      mode = s.interpolation ?? 'LINEAR';
    if (mode !== 'LINEAR' && mode !== 'STEP')
      throw new Error(`motion "${name}": ${mode} interpolation is not supported, bake it to linear keys`);
    if (!inputs.has(s.input)) inputs.set(s.input, readAcc(external, s.input).flat());
    const times = inputs.get(s.input),
      raw = readAcc(external, s.output),
      turns = target.path === 'rotation',
      soft = calm && mode === 'LINEAR',
      values = soft && turns ? sameSide(withoutFlips(times, raw)) : raw,
      curve = soft && softCurve(times, values);
    if (!channels.has(target.node)) channels.set(target.node, []);
    channels.get(target.node).push({ path: target.path, times, values, curve, step: mode === 'STEP' });
  }
  const sample = ({ path, times, values, curve, step }, t) => {
    if (t <= times[0]) return values[0];
    if (t >= times.at(-1)) return values.at(-1);
    let lo = 0,
      hi = times.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (times[m] <= t) lo = m;
      else hi = m;
    }
    if (step) return values[lo];
    const u = (t - times[lo]) / (times[hi] - times[lo]);
    if (curve) {
      const h = (times[hi] - times[lo]) ** 2 / 6,
        w = 1 - u,
        v = values[lo].map(
          (a, k) =>
            w * a + u * values[hi][k] + h * ((w ** 3 - w) * curve[lo][k] + (u ** 3 - u) * curve[hi][k]),
        );
      return path === 'rotation' ? qnorm(v) : v;
    }
    return path === 'rotation'
      ? slerp(qnorm(values[lo]), qnorm(values[hi]), u)
      : mix(values[lo], values[hi], u);
  };
  const joints = Object.entries(map),
    restInv = Object.fromEntries(joints.map(([k, i]) => [k, qinv(mrot(external.W[i]))]));
  const at = t => {
    const world = [],
      worldAt = i => {
        if (world[i]) return world[i];
        let node = base[i];
        const tracks = channels.get(i);
        if (tracks) {
          node = { ...node, matrix: undefined };
          for (const c of tracks) node[c.path] = sample(c, t);
        }
        const local = mat4(node),
          up = par[i] < 0 ? root : worldAt(par[i]);
        return (world[i] = up ? mm(up, local) : local);
      },
      W = {},
      p = {};
    for (const [k, i] of joints) {
      const m = worldAt(i);
      W[k] = qnorm(qmul(mrot(m), restInv[k]));
      p[k] = m.slice(12, 15);
    }
    return { W, p };
  };
  // Lage der Teile, die neben dem Skelett in der Datei liegen
  const things = t =>
    [...(external.things ?? []), ...(external.hung ?? [])].map(o => {
      let m = null;
      for (let k = o.node; k >= 0; k = par[k]) {
        const tracks = channels.get(k),
          node = tracks ? { ...base[k], matrix: undefined } : base[k];
        for (const c of tracks ?? []) node[c.path] = sample(c, t);
        m = m ? mm(mat4(node), m) : mat4(node);
      }
      if (root) m = mm(root, m);
      const q = qnorm(mrot(m));
      return { q, p: add(m.slice(12, 15), qrot(q, o.mid)) };
    });
  return { name, dur: Math.max(...[...inputs.values()].map(a => a.at(-1))), at, things };
}

// Weltlage in Gelenkdrehung und Verschiebung umrechnen, wie fk in solve.js sie erwartet.
// Knochen, die es in der Datei nicht gibt, bleiben gegenüber ihrem Elternknochen in Ruhe.
export function motionPose(nodes, { W, p }) {
  const F = { W: [], X: [], p: [] };
  return nodes.map((n, i) => {
    if (!n.fig) return null;
    const h = n.parent,
      Wp = h < 0 ? [0, 0, 0, 1] : F.W[h],
      Xp = h < 0 ? [0, 0, 0, 1] : F.X[h],
      o = h < 0 ? n.rest : sub(n.rest, nodes[h].rest),
      from = h < 0 ? [0, 0, 0] : F.p[h];
    if (!W[n.name]) {
      F.X[i] = Xp;
      F.W[i] = qmul(Xp, n.M);
      F.p[i] = qrot(Wp, o).map((v, k) => v + from[k]);
      return { q: [0, 0, 0, 1], d: [0, 0, 0] };
    }
    F.W[i] = W[n.name];
    F.X[i] = qmul(F.W[i], qinv(n.M));
    if (!p[n.name]) {
      // Übertragene Bewegung: Knochen behalten ihre eigene Länge
      F.p[i] = qrot(Wp, o).map((v, k) => v + from[k]);
      return { q: qnorm(qmul(qinv(Xp), F.X[i])), d: [0, 0, 0] };
    }
    F.p[i] = p[n.name];
    const d = sub(qrot(qinv(Wp), sub(F.p[i], from)), o);
    return { q: qnorm(qmul(qinv(Xp), F.X[i])), d: Math.hypot(...d) < 1e-6 ? [0, 0, 0] : d };
  });
}

// Quellzeit zur Clipzeit: monotone Kurve durch die Stützpunkte. An den Enden läuft sie mit dem Tempo ihres Abschnitts weiter.
export function paceCurve(K) {
  const slope = i => (K[i + 1][1][0] - K[i][1][0]) / (K[i + 1][0] - K[i][0]),
    n = K.length,
    tangent = K.map((_, i) => {
      if (n === 1) return 0;
      if (i === 0) return slope(0);
      if (i === n - 1) return slope(n - 2);
      const a = slope(i - 1),
        b = slope(i),
        ha = K[i][0] - K[i - 1][0],
        hb = K[i + 1][0] - K[i][0];
      return a * b <= 0 ? 0 : (3 * (ha + hb)) / ((2 * hb + ha) / a + (hb + 2 * ha) / b);
    });
  return t => {
    let i = 0;
    while (i < n - 2 && K[i + 1][0] < t) i++;
    const h = K[i + 1][0] - K[i][0],
      u = Math.min(1, Math.max(0, (t - K[i][0]) / h)),
      u2 = u * u,
      u3 = u2 * u;
    return (
      K[i][1][0] * (2 * u3 - 3 * u2 + 1) +
      tangent[i] * h * (u3 - 2 * u2 + u) +
      K[i + 1][1][0] * (3 * u2 - 2 * u3) +
      tangent[i + 1] * h * (u3 - u2)
    );
  };
}

const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];

// Tempo aus den aufliegenden Füßen lesen. Dazu je Fuß die Verschiebung, mit der seine Sohle in der Standphase liegen bleibt.
// moved: wie weit der Körper zur Zeit t schon verschoben ist, damit er zum Hindernis passt. Ob ein Fuß steht, entscheidet die Aufnahme ohne das.
export function steadyFeet(M, frames, times, rate, moved = null) {
  const n = frames.length - 1,
    near = 0.01 * Math.min(1, M.scale),
    dt = i => times[i + 1] - times[i],
    loop = M.nodes.every(
      m => !m.fig || m.finger || Math.hypot(...sub(frames[0].p[m.i], frames[n].p[m.i])) < 0.02 * M.scale,
    ),
    feet = {};
  for (const c of 'lr') {
    const points = sole(M, 'foot', c),
      P = frames.map(f => soleAt(M.nodes, points, f)),
      low = P.map(p => Math.min(...p.map(q => q[1]))),
      floor = Math.min(...low),
      // Steht die Figur etwas über dem Boden, zählt ihr tiefster Punkt. Sinkt die Spitze ein, trägt nur sie.
      ground = i => Math.min(Math.max(0, floor), low[i]) + near,
      v = Array.from({ length: n }, (_, i) => {
        const L = P[i].flatMap((a, k) => {
          const b = P[i + 1][k];
          return a[1] < ground(i) && b[1] < ground(i + 1)
            ? [[(b[0] - a[0]) / dt(i), (b[2] - a[2]) / dt(i)]]
            : [];
        });
        return L.length < 2 ? null : [median(L.map(q => q[0])), median(L.map(q => q[1]))];
      });
    // Hebt die Sohle nur für einen Augenblick kaum ab, geht der Stand weiter
    const step = i => P[i].map((a, k) => sub(P[i + 1][k], a));
    for (let i = 1; i < n; i++) {
      if (v[i] || !v[i - 1]) continue;
      let j = i;
      while (j < n && !v[j]) j++;
      if (j === n) break;
      const part = Array.from({ length: j - i }, (_, k) => i + k),
        own = part.map(k => [median(step(k).map(q => q[0])), median(step(k).map(q => q[2]))]);
      if (
        times[j] - times[i] < 0.13 &&
        Math.max(...part.map(k => low[k])) < Math.max(0, floor) + 0.03 * M.scale &&
        own.reduce((d, q) => d + Math.hypot(...q), 0) < 0.05 * M.scale
      )
        part.forEach((k, m) => (v[k] = own[m].map(x => x / dt(k))));
      i = j;
    }
    feet[c] = { v, low, floor };
  }
  const all = Object.values(feet).flatMap(f =>
      f.v.flatMap((v, i) => (v && rate(i) > 0.05 ? [[v, rate(i)]] : [])),
    ),
    back = all.length ? [0, 1].map(k => -median(all.map(([v, r]) => v[k] / r))) : [0, 0],
    onGround = Math.min(feet.l.floor, feet.r.floor) > -0.08 * M.scale,
    walks = loop && onGround && Math.hypot(...back) > 0.2,
    way = [[0, 0, 0]];
  const belt = [],
    beltX = [];
  for (let i = 0; i <= n; i++) {
    const r = rate(Math.min(i, n - 1));
    beltX.push(walks ? back[0] * r : 0);
    belt.push(walks ? back[1] * r : 0);
    if (i < n) way.push([way[i][0] + beltX[i] * dt(i), 0, way[i][2] + belt[i] * dt(i)]);
  }
  // Ein Fuß, der flach über den Boden nach vorn schleift, steht nicht: er ist viel schneller als der andere, der ihn trägt,
  // und kommt dabei ein Stück voran. Solche Schritte bleiben Schritte und werden nur leicht angehoben.
  const drift = Array.from({ length: n }, (_, i) => {
      if (!moved) return [0, 0];
      const d = sub(moved(times[i + 1]), moved(times[i]));
      return [d[0] / dt(i), d[2] / dt(i)];
    }),
    slip = c =>
      feet[c].v.map((x, i) =>
        x ? Math.hypot(x[0] + beltX[i] - drift[i][0], x[1] + belt[i] - drift[i][1]) : null,
      ),
    pace = { l: slip('l'), r: slip('r') },
    drag = { l: [], r: [] };
  for (const [c, other] of ['lr', 'rl']) {
    const s = pace[c],
      size = M.scale;
    for (let i = 0; i < n; i++) {
      if (!(s[i] > 0.6 * size)) continue;
      let a = i,
        b = i;
      while (a > 0 && s[a - 1] > 0.15 * size) a--;
      while (b < n - 1 && s[b + 1] > 0.15 * size) b++;
      const part = Array.from({ length: b - a + 1 }, (_, k) => a + k),
        far = part.reduce((d, k) => d + s[k] * dt(k), 0),
        borne = part.filter(k => pace[other][k] !== null && pace[other][k] < 0.4 * s[k]).length;
      // Überholt er dabei die Hüfte, schwingt er, auch wenn gerade kein anderer Fuß trägt, etwa im Lauf
      const ahead = part.reduce((d, k) => {
        const [x, z] = feet[c].v[k],
          h = sub(frames[k + 1].p[M.by.hips.i], frames[k].p[M.by.hips.i]);
        return d + ((x - h[0] / dt(k)) * x + (z - h[2] / dt(k)) * z) / Math.hypot(x, z) / part.length;
      }, 0);
      const quick = moved && ahead > 0.6 * size;
      if (far > 0.12 * size && (quick || borne > 0.6 * part.length)) drag[c].push([a, b + 1]);
      i = b;
    }
    for (const [a, b] of drag[c]) for (let k = a; k < b; k++) feet[c].v[k] = null;
  }
  // Streift die Sohle den Boden am Ende eines Schritts noch schnell, steht der Fuß erst, wenn er langsam wird
  if (!walks)
    for (const c of 'lr') {
      const { v } = feet[c],
        fast = i => v[i] && Math.hypot(v[i][0] - drift[i][0], v[i][1] - drift[i][1]) > 0.7 * M.scale;
      for (let i = 0; i < n; i++) {
        if (!v[i]) continue;
        let a = i,
          b = i;
        while (b < n - 1 && v[b + 1]) b++;
        i = b;
        while (a <= b && a > 0 && fast(a)) v[a++] = null;
        while (b > a && b < n - 1 && fast(b)) v[b--] = null;
      }
    }
  // Ein Fuß, der unterwegs ist, streift nicht über den Boden. Auch solche Schritte werden leicht angehoben.
  // Ein Gang in der Schleife bleibt, wie er ist: Sein Takt bestimmt, wann Übergänge ansetzen.
  for (const c of walks ? '' : 'lr') {
    const { v, low } = feet[c];
    for (let i = 0; i < n; i++) {
      if (v[i]) continue;
      let b = i;
      while (b < n && !v[b]) b++;
      const grazes = Array.from({ length: b - i }, (_, k) => i + k).some(k => low[k] < 2 * near);
      if (grazes && !drag[c].some(([x, y]) => x < b && y > i)) drag[c].push([i, b]);
      i = b;
    }
  }
  const shift = Object.fromEntries(
    Object.entries(feet).map(([c, { v, low }]) => [
      c,
      footShift(v, low, belt, beltX, times, loop, drag[c], 0.03 * M.scale),
    ]),
  );
  return {
    feet: shift,
    onGround,
    walks,
    belt,
    beltX,
    way,
    // back gilt in der Zeit der Quelle. Läuft der Clip schneller oder langsamer, geht auch die Figur schneller oder langsamer.
    speed: walks ? (Math.hypot(way[n][0], way[n][2]) * Math.sign(back[1] || 1)) / (times[n] - times[0]) : 0,
  };
}

function footShift(v, low, belt, beltX, times, loop, drag, lift) {
  const n = v.length,
    o = Array(n + 1).fill(null),
    start = loop ? v.findIndex((x, i) => x && !v[(i + n - 1) % n]) : v.findIndex(Boolean);
  if (start < 0 && !v[0]) return () => [0, 0, 0];
  const first = Math.max(0, start),
    runs = [];
  for (let k = 0, run = null; k < n; k++) {
    const i = loop ? (first + k) % n : first + k;
    if (i >= n) break;
    if (!v[i]) {
      run = null;
      continue;
    }
    if (!run) runs.push((run = { from: first + k, at: [[0, 0]] }));
    const a = run.at.at(-1),
      dt = times[i + 1] - times[i];
    run.at.push([a[0] - (v[i][0] + beltX[i]) * dt, a[1] - (v[i][1] + belt[i]) * dt]);
  }
  for (const { from, at } of runs) {
    const mean = [0, 1].map(k => at.reduce((s, x) => s + x[k], 0) / at.length);
    at.forEach((x, j) => {
      const i = loop ? (from + j) % n : from + j;
      o[i] = [x[0] - mean[0], Math.max(0, -low[i]), x[1] - mean[1]];
    });
  }
  // Liegen zwei Standphasen dicht beieinander, weicht die Verschiebung schon an ihren Rändern aus, statt in einem Bild zu springen
  for (let r = 1; r < runs.length; r++) {
    const [A, B] = [runs[r - 1], runs[r]],
      a = A.from + A.at.length - 1,
      b = B.from;
    if (b > n || !o[a] || !o[b % n]) continue;
    const far = Math.hypot(o[b % n][0] - o[a][0], o[b % n][2] - o[a][2]),
      dt = times[1] - times[0],
      need = Math.ceil((far / 0.9 - (b - a) * dt) / dt / 2);
    for (let k = 0; k < Math.min(need, A.at.length >> 1); k++) o[a - k] = null;
    for (let k = 0; k < Math.min(need, B.at.length >> 1); k++) o[(b + k) % n] = null;
  }
  if (loop) o[n] = o[0];
  // In der Schwungphase weich von einer Standphase zur nächsten
  const held = o.map((x, i) => (x ? i : -1)).filter(i => i >= 0),
    full = o.map((x, i) => {
      if (x) return x;
      let a = held.filter(j => j < i).at(-1),
        b = held.find(j => j > i);
      if (loop) {
        a ??= held.at(-1) - n;
        b ??= held[0] + n;
      }
      const A = o[a === undefined ? b : (a + n) % n],
        B = o[b === undefined ? a : b % n],
        u = a === undefined || b === undefined ? 0 : (i - a) / (b - a),
        // Bleibt der Fuß lange in der Luft, etwa über einer Mauer, gilt dazwischen wieder die Aufnahme
        gone = a === undefined || b === undefined ? 0 : (b - a) * (times[1] - times[0]),
        ease = x => x * x * (3 - 2 * x),
        m =
          gone > 0.8
            ? add(
                mul(A, 1 - ease(clamp((u * gone) / 0.35, 0, 1))),
                mul(B, 1 - ease(clamp(((1 - u) * gone) / 0.35, 0, 1))),
              )
            : mix(A, B, ease(u));
      return [m[0], Math.max(m[1], -low[i]), m[2]];
    });
  // Angehoben wird über den ganzen Schritt und weich an beiden Enden, sonst knickt das fast gestreckte Knie in einem Bild ein
  for (let [a, b] of drag) {
    while (a > 0 && !v[a - 1] && low[a] < lift) a--;
    // Ist der Fuß schon hoch genug, braucht er keine Hilfe mehr
    while (b < n && !v[b] && low[b] < lift) b++;
    const top = lift * Math.min(1, (times[b] - times[a]) / 0.4);
    for (let i = a + 1; i < b; i++) {
      const up = top * Math.sin((Math.PI * (i - a)) / (b - a)) ** 2;
      full[i] = [full[i][0], Math.max(full[i][1], up - low[i]), full[i][2]];
    }
  }
  return t => {
    let i = 0;
    while (i < n - 1 && times[i + 1] < t) i++;
    return mix(full[i], full[i + 1], Math.min(1, Math.max(0, (t - times[i]) / (times[i + 1] - times[i]))));
  };
}

// Weiche Kurve, die nie unter den gemessenen Werten liegt: erst der höchste Wert der Umgebung, dann das Mittel darüber
export function liftCurve(values, dur, loop) {
  const n = values.length - 1,
    r = Math.max(1, Math.round((0.12 / dur) * n)),
    get = (a, i) => a[loop ? ((i % n) + n) % n : Math.min(n, Math.max(0, i))],
    around = (a, i) => Array.from({ length: 2 * r + 1 }, (_, k) => get(a, i - r + k)),
    top = values.map((_, i) => Math.max(...around(values, i))),
    soft = top.map((_, i) => around(top, i).reduce((s, v) => s + v, 0) / (2 * r + 1));
  return t => {
    const x = Math.min(1, Math.max(0, t / dur)) * n,
      i = Math.min(n - 1, Math.floor(x));
    return soft[i] + (soft[i + 1] - soft[i]) * (x - i);
  };
}
