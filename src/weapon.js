// Waffen: Griff in der Hand, Nachlauf der Masse und Treffer im Ziel.
import {
  add,
  sub,
  mul,
  dot,
  cross,
  norm,
  len,
  dist,
  clamp,
  lerp,
  mix,
  QI,
  qmul,
  qinv,
  qnorm,
  qrot,
  qaxis,
  qbasis,
  qfromto,
  slerp,
  solveLin,
  D,
} from './math.js';
import { roundCone } from './shapes.js';
import { closeFingers } from './hand.js';

// Dicke Finger stoßen manchmal schon offen an den Griff. So hält keine Hand, also schließen sie sich trotzdem.
function clench(by, side, angles) {
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const J = [1, 2].map(i => by[f + i + '.' + side]).filter(n => n && n.name in angles),
      shut = J.map(n => (angles[n.name] - n.finger.lo) / (n.finger.hi - n.finger.lo));
    if (!J.length || shut.reduce((a, v) => a + v, 0) / J.length > 0.3) continue;
    for (const n of J) angles[n.name] = n.finger.lo + 0.75 * (n.finger.hi - n.finger.lo);
  }
  return angles;
}

const sm = (a, b, x) => {
  const u = clamp((x - a) / (b - a || 1e-9), 0, 1);
  return u * u * (3 - 2 * u);
};
const treeOf = (nodes, n) => {
  const ids = new Set([n.i]);
  for (const k of nodes)
    if (k.parentName && ids.has(nodes.find(p => p.name === k.parentName)?.i)) ids.add(k.i);
  return nodes.filter(k => ids.has(k.i));
};
// Stützpunkte eines Teils in der Ruhelage, relativ zu seinem Drehpunkt
const points = n => (n.samples ?? []).map(s => ({ n, p: qrot(n.R, s.p), r: s.r }));
const volume = m =>
  Math.abs(
    m.idx.reduce((sum, t) => {
      const [a, b, c] = t.map(i => m.pos[i]);
      return sum + dot(a, cross(b, c)) / 6;
    }, 0),
  );

// Rechtwinkliges Handmaß in der Ruhelage: Fingerrichtung, Daumenseite, Richtung aus der Handfläche heraus
export function palmFrame(by, side, scale, r, external) {
  const hand = by['hand.' + side],
    left = side === 'l' ? 1 : -1,
    rest = v => qrot(qinv(hand.M), v),
    M = by['middle1.' + side],
    A = by['index1.' + side],
    Z = by['pinky1.' + side] ?? by['ring1.' + side];
  if (!M || !A || !Z)
    return {
      hand,
      out: rest([0, -1, 0]),
      up: rest([0, 0, 1]),
      palm: rest([-left, 0, 0]),
      along: 0.085 * scale,
      skin: 0.013 * scale,
    };
  const out = norm(sub(M.rest, hand.rest)),
    across = sub(A.rest, Z.rest),
    up = norm(sub(across, mul(out, dot(across, out)))),
    palm = mul(norm(cross(out, up)), left),
    // Der Griff liegt vor den Knöcheln in der Handfläche, dann reichen die Finger herum
    along = dist(M.rest, hand.rest) - 0.6 * (r + 0.009 * scale),
    at = add(hand.rest, mul(out, along)),
    near = dist(A.rest, Z.rest) * 0.6;
  // Dicke der Handfläche am Netz messen
  const h = [];
  for (const m of external?.meshes ?? [])
    m.pos.forEach((p, i) => {
      if (!m.J[i].some((j, k) => j === 'hand.' + side && m.W[i][k] > 0.4)) return;
      const d = sub(p, at);
      if (Math.abs(dot(d, up)) < near && Math.abs(dot(d, out)) < near) h.push(dot(d, palm));
    });
  h.sort((a, b) => a - b);
  return { hand, out, up, palm, along, skin: h.length > 5 ? h[Math.floor(h.length * 0.7)] : 0.012 * scale };
}

// Abstand zur Oberfläche eines runden Griffs
const around = (at, axis, r) => p => {
  const d = sub(p, at);
  return len(sub(d, mul(axis, dot(d, axis)))) - r;
};

// Eine Waffe, die schon als Knoten in der Figur-Datei an der Hand hängt: Achse, Griff und Kopf werden am Netz gemessen
export function weaponInFile(model, by, w, fail) {
  const { external, mats, ok, scale: s } = model,
    { g, W, par, map } = external,
    at = g.nodes.findIndex(n => n.name === w.part),
    hand = by['hand.' + w.hand];
  if (at < 0) fail(w.ln, `weapon: "${w.part}" is neither a part above nor a node in the file`);
  let up = at;
  while (up >= 0 && up !== map['hand.' + w.hand]) up = par[up];
  if (up < 0) fail(w.ln, `weapon: "${w.part}" does not hang on hand.${w.hand} in the file`);
  if (w.grip !== undefined || w.tilt !== undefined || w.roll !== undefined)
    fail(w.ln, 'weapon: it sits in the hand as the file has it, only hit and mass can be set');
  const meshes = external.held[w.part] ?? [],
    pts = meshes.flatMap(m => m.pos);
  if (pts.length < 4) fail(w.ln, `weapon: "${w.part}" has no readable mesh in the file`);
  // Längsachse: Hauptrichtung der Punktwolke, von der Hand weg
  const mid = mul(
    pts.reduce((a, p) => add(a, p), [0, 0, 0]),
    1 / pts.length,
  );
  let axis = norm(sub(mid, hand.rest));
  for (let k = 0; k < 40; k++)
    axis = norm(
      pts.reduce(
        (a, p) => {
          const d = sub(p, mid);
          return add(a, mul(d, dot(d, axis)));
        },
        [0, 0, 0],
      ),
    );
  if (dot(sub(mid, hand.rest), axis) < 0) axis = mul(axis, -1);
  const along = pts.map(p => dot(sub(p, mid), axis)),
    y0 = Math.min(...along),
    y1 = Math.max(...along),
    f = palmFrame(by, w.hand, s, 0.015 * s, external),
    palm = add(add(hand.rest, mul(f.out, f.along)), mul(f.palm, f.skin)),
    grip = clamp(dot(sub(palm, mid), axis), y0, y1),
    hold = add(mid, mul(axis, grip)),
    reach = y1 - grip;
  // Umriss in Scheiben: daraus Trefferstelle, Griffdicke und Kollisionskörper
  const n = 14,
    slices = Array.from({ length: n }, () => []);
  pts.forEach((p, i) => {
    const d = sub(p, mid),
      wide = len(sub(d, mul(axis, along[i]))),
      k = Math.min(n - 1, Math.floor(((along[i] - y0) / (y1 - y0)) * n));
    slices[k].push(wide);
  });
  const known = slices.map(L => (L.length ? Math.max(...L) : null)),
    wide = known.map((v, i) => {
      if (v !== null) return v;
      const a = known.slice(0, i).findLastIndex(x => x !== null),
        b = known.findIndex((x, j) => j > i && x !== null);
      return lerp(known[a], known[b], (i - a) / (b - a));
    }),
    size = y1 - y0,
    y = i => y0 + ((i + 0.5) / n) * size,
    segs = wide.slice(1).map((r, i) => ({
      a: sub(add(mid, mul(axis, y(i))), hold),
      b: sub(add(mid, mul(axis, y(i + 1))), hold),
      ra: wide[i],
      rb: r,
    })),
    front = wide.flatMap((r, i) => (y(i) > grip + 0.4 * reach ? [{ r, y: y(i) - grip }] : [])),
    top = Math.max(...front.map(q => q.r)),
    typical = [...wide].sort((a, b) => a - b)[Math.floor(n * 0.4)],
    head = front.filter(q => q.r > 0.8 * top),
    mass =
      w.mass ??
      clamp(
        meshes.reduce((v, m) => v + volume(m) * (m.metal > 0.4 ? 4000 : 650), 0),
        0.2,
        12,
      );
  let strikeAt = top > 1.35 * typical ? head.reduce((a, q) => a + q.y, 0) / head.length : 0.72 * reach;
  if (typeof w.hit === 'number') strikeAt = w.hit;
  else if (w.hit) {
    const i = g.nodes.findIndex(q => q.name === w.hit);
    if (i < 0) fail(w.ln, `weapon: hit needs metres or a node of the file, "${w.hit}" is not there`);
    strikeAt = dot(sub(W[i].slice(12, 15), hold), axis);
  }
  const samples = segs.flatMap(q => [0, 0.5].map(k => ({ p: mix(q.a, q.b, k), r: lerp(q.ra, q.rb, k) }))),
    pos = [],
    idx = [];
  for (const m of meshes) {
    idx.push(...m.idx.map(t => t.map(i => i + pos.length)));
    pos.push(...m.pos.map(p => sub(p, hold)));
  }
  const color =
      '#' +
      meshes[0].col
        .map(v =>
          Math.round(clamp(v, 0, 1) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join(''),
    root = {
      name: w.part,
      out: w.part,
      inFile: true,
      parentName: hand.name,
      rest: hold,
      R: QI,
      M: QI,
      joint: 'fixed',
      geo: { kind: 'file', mesh: { pos, idx }, off: [0, 0, 0], ext: [size, size, size], dims: [] },
      mat: `${w.part} in file`,
      ln: w.ln,
      segs,
      samples,
      sdf: p => Math.min(...segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb))),
    };
  for (const b of [
    hand.name,
    ...Object.values(by)
      .filter(q => q.finger?.c === w.hand)
      .map(q => q.name),
  ])
    ok.push([root.name, b]);
  const r = wide[clamp(Math.floor(((grip - y0) / size) * n), 0, n - 1)];
  return {
    ...w,
    root,
    look: mats[root.mat] ?? { color, rough: 0.8 },
    tree: [root],
    r,
    at: sub(hold, hand.rest),
    axis,
    frame: f,
    mass,
    size,
    reach,
    strikeAt,
    fingers: clench(by, w.hand, closeFingers(by, w.hand, around(hold, axis, r), external)),
  };
}

// Waffe steht im Modell aufrecht (Spitze +y, Schneide +z) und wird hier in die Hand gesetzt.
export function seatWeapon(model, nodes, by, w, fail) {
  const root = by[w.part];
  if (!root) fail(w.ln, `weapon: part "${w.part}" does not exist`);
  if (root.parentName)
    fail(w.ln, `weapon: "${w.part}" already hangs on ${root.parentName}, remove "< ${root.parentName}"`);
  if (root.joint !== 'fixed') fail(w.ln, `weapon: "${w.part}" must have no joint`);
  if (!by['hand.' + w.hand]) fail(w.ln, `weapon: hand.${w.hand} does not exist`);
  const tree = treeOf(nodes, root);
  for (const n of tree)
    if (n.soft || n.ram) fail(w.ln, `weapon: ${n.name} can only be a rigid part, hinge or ball`);
  const pts = tree.flatMap(n =>
      points(n).map(s => ({ y: n.rest[1] + s.p[1], x: n.rest[0] + s.p[0], z: n.rest[2] + s.p[2], r: s.r })),
    ),
    ends = L => [Math.min(...L.map(q => q.y - q.r)), Math.max(...L.map(q => q.y + q.r))],
    [y0, y1] = ends(pts),
    own = ends(points(root).map(s => ({ y: root.rest[1] + s.p[1], r: s.r }))),
    size = y1 - y0,
    s = model.scale,
    // Ein eigener Griff wird in der Mitte gefasst, eine Keule aus einem Stück nahe am Ende
    h =
      w.grip ??
      (tree.length > 1 && own[1] - own[0] < 0.6 * size
        ? (own[0] + own[1]) / 2 - y0
        : Math.min(0.1 * s, 0.4 * size));
  if (!(h >= 0 && h < size)) fail(w.ln, `weapon: grip 0..${size.toFixed(2)} (metres above its lower end)`);
  const c = root.geo.off,
    mid = add(root.rest, qrot(root.R, c)),
    hold = [mid[0], y0 + h, mid[2]];
  // Griffdicke dort, wo die Hand liegt
  const inside = p => root.sdf(qrot(qinv(root.R), sub(p, root.rest)));
  let r = 0;
  for (const d of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]) {
    let x = 0;
    while (x < 0.15 * s && inside(add(hold, mul(d, x))) < 0) x += 0.002;
    r += x / 4;
  }
  if (r > 0.06 * s)
    fail(
      w.ln,
      `weapon: the grip is ${(r * 200).toFixed(0)}cm thick there, too much for this hand; thinner handle or other grip height`,
    );
  r = Math.max(r, 0.006 * s);
  const f = palmFrame(by, w.hand, s, r, model.external),
    tilt = (w.tilt ?? 20) * D,
    axis = add(mul(f.up, Math.cos(tilt)), mul(f.out, Math.sin(tilt))),
    edge = sub(mul(f.out, Math.cos(tilt)), mul(f.up, Math.sin(tilt))),
    Q = qnorm(qmul(qbasis(cross(axis, edge), axis, edge), qaxis([0, 1, 0], w.roll ?? 0))),
    at = add(add(f.hand.rest, mul(f.out, f.along)), mul(f.palm, f.skin + r));
  for (const n of tree) {
    n.rest = add(at, qrot(Q, sub(n.rest, hold)));
    n.R = qnorm(qmul(Q, n.R));
    if (n.axis) n.axis = qrot(Q, n.axis);
  }
  root.parentName = f.hand.name;
  const names = [f.hand.name, ...nodes.filter(n => n.finger?.c === w.hand).map(n => n.name)];
  for (const a of tree) {
    for (const b of names) model.ok.push([a.name, b]);
    for (const b of tree) if (a.i < b.i) model.ok.push([a.name, b.name]);
  }
  // Trefferstelle: der breite Kopf im vorderen Teil, sonst das vordere Drittel der Klinge
  const bins = Array.from({ length: 24 }, () => 0),
    along = q => (q.y - y0 - h) / (size - h);
  for (const q of pts) {
    const u = along(q),
      wide = Math.hypot(q.x - hold[0], q.z - hold[2]) + q.r;
    if (u >= 0)
      for (let k = 0; k < 24; k++) if (Math.abs((k + 0.5) / 24 - u) < 0.06) bins[k] = Math.max(bins[k], wide);
  }
  const far = bins.slice(10),
    top = Math.max(...far),
    typical =
      [...bins].filter(Boolean).sort((a, b) => a - b)[Math.floor(bins.filter(Boolean).length * 0.4)] ?? top,
    head = far.flatMap((v, k) => (v > 0.8 * top ? [(k + 10.5) / 24] : [])),
    u = top > 1.35 * typical ? head.reduce((a, b) => a + b, 0) / head.length : 0.72,
    metal = n => (model.mats[n.mat]?.metal ?? 0) > 0.4,
    mass =
      w.mass ??
      clamp(
        tree.reduce((v, n) => v + (n.geo?.mesh ? volume(n.geo.mesh) * (metal(n) ? 4000 : 650) : 0), 0),
        0.2,
        12,
      );
  return {
    ...w,
    root,
    tree,
    r,
    at: sub(at, f.hand.rest),
    axis,
    frame: f,
    mass,
    size,
    reach: size - h,
    strikeAt: w.hit ?? u * (size - h),
    fingers: clench(by, w.hand, closeFingers(by, w.hand, around(at, axis, r), model.external)),
  };
}

// Wie schwer sich die Waffe für diese Figur anfühlt: 0 = übliches Schwert, 1 = doppelt so schwer
export const heaviness = (w, scale) => clamp(Math.log2(w.mass / (1.2 * scale ** 2.5)), -1, 2.5);

// Prallen und Liegenbleiben: der Schlag läuft kurz auf der eigenen Bahn zurück, damit nichts ins Ziel eindringt
export const rebound = (t, hard) =>
  (hard ? 0.5 * t * Math.exp(-t / 0.1) : 0.25 * t * Math.exp(-t / 0.05)) + 0.0012 * (1 - Math.exp(-t / 0.03));

// Was ein Schlag braucht, ob erzeugt oder aus einem fertigen Clip: Trefferstelle, Ziel, Abstand und Auswertung.
// gait.impact ist die Zeit des Treffers.
export function strikeTools({ M, opt, ln, by, nodes, get, err, at, gait, info = {} }) {
  const side = opt.hand ?? 'r',
    hand = by['hand.' + side],
    weapon = M.held.find(w => w.hand === side),
    thrust = opt.word === 'thrust',
    // Ein Stich ohne Ziel geht gerade nach vorn auf Brusthöhe
    air = !opt.at && thrust && weapon && [0, 0.92, 0].map((k, i) => k * by['arm.' + side].rest[i]),
    place = air
      ? {
          off: add(air, [
            0,
            0,
            dist(by['arm.' + side].rest, by['elbow.' + side].rest) * 2 + weapon.reach + 0.12 * M.scale,
          ]),
        }
      : opt.at;
  const part = place && place.ref ? get(place.ref, ln) : null;
  if (part?.fig) err(ln, 'strike at: use a part or x,y,z, not a joint of the figure itself');
  const target = part && treeOf(nodes, part).filter(n => n.i === part.i || n.joint === 'fixed'),
    mode = opt.through ? 'through' : opt.bounce ? 'bounce' : opt.stop || part ? 'stop' : 'through';
  // Was trifft: die Waffe jenseits der Hand oder die Faust
  const axis = weapon?.axis ?? qrot(qinv(hand.M), [0, -1, 0]),
    tip = weapon
      ? add(weapon.at, mul(axis, thrust ? weapon.reach : weapon.strikeAt))
      : mul(axis, 0.1 * M.scale),
    hits = weapon
      ? weapon.tree
          .flatMap(points)
          .filter(q => dot(sub(add(q.n.rest, q.p), add(hand.rest, weapon.at)), axis) > 0.12 * M.scale)
      : points(hand);
  if (!hits.length) for (const q of points(weapon.root)) hits.push(q);
  // Auch Stiel und Hand dürfen nicht im Ziel stecken
  if (weapon) hits.push(...points(hand));
  // In einer Szene steht die Figur nicht im Ursprung, das Ziel dagegen fest im Raum
  const scene = opt.scene ?? { p: [0, 0, 0], a: 0 },
    Y = qaxis([0, 1, 0], scene.a),
    out = p => add(scene.p, qrot(Y, p)),
    spot = f => out(add(f.p[hand.i], qrot(f.W[hand.i], tip))),
    // Abstand zum Ziel: negativ heißt eingedrungen
    gap = (f, own = hits) => {
      let best = { d: 1e9 };
      for (const q of own) {
        const p = out(add(f.p[q.n.i], qrot(f.W[q.n.i], q.p)));
        for (const n of target) {
          const d = n.sdf(qrot(qinv(qmul(f.W[n.i], n.R)), sub(p, f.p[n.i]))) - q.r;
          if (d < best.d) best = { d, p, n, q };
        }
      }
      return best;
    };
  // Zielpunkt im Teil: was der Schlag ohne Hilfe am ehesten trifft, nicht die äußerste Kante
  function goal(p, f) {
    if (!part) return place.off;
    if (place.anchor) return M.locate(place, ln);
    if (len(place.off) > 0) return add(f.p[part.i], qrot(f.W[part.i], place.off));
    const lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (const n of target)
      for (const s of n.samples) {
        const q = add(f.p[n.i], qrot(f.W[n.i], qrot(n.R, s.p)));
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], q[k] - s.r);
          hi[k] = Math.max(hi[k], q[k] + s.r);
        }
      }
    return p.map((v, k) => clamp(v, lerp(lo[k], hi[k], 0.25), lerp(lo[k], hi[k], 0.75)));
  }
  // Beim Stich zeigt die Klinge vom Schultergelenk zum Ziel
  const TURN = air ? 0.25 : place?.anchor === 'top' ? 0.15 : 0.06,
    dir = f => qrot(Y, qrot(f.W[hand.i], axis)),
    aimAt = (f, c) => mul(sub(norm(sub(c, out(f.p[by['arm.' + side].i]))), dir(f)), TURN);
  function off() {
    // Wohin die Trefferstelle im Augenblick des Treffers noch muss
    const th = gait().impact,
      before = spot(at(th - 0.012)),
      f = at(th),
      p = spot(f),
      c = goal(p, f),
      v = norm(thrust ? sub(c, out(f.p[by['arm.' + side].i])) : sub(p, before)),
      d = sub(c, p);
    const bent = thrust && weapon ? { turn: aimAt(f, c) } : {};
    if (!part) return { d, p, c, v, ...bent };
    const g = gap(f),
      across = sub(d, mul(v, dot(d, v))),
      e = 0.004,
      n = [0, 1, 2].map(k => {
        const q = [...g.p];
        q[k] += e;
        const x = z => g.n.sdf(qrot(qinv(qmul(f.W[g.n.i], g.n.R)), sub(z, f.p[g.n.i])));
        return (x(q) - x(g.p)) / e;
      }),
      run = g.d / Math.max(0.35, -dot(v, norm(n)));
    // Von oben auf eine Fläche: Der Kopf landet vor dem Stiel, die Waffe zeigt also nicht nach oben
    const w = dir(f);
    if (weapon && !thrust && place.anchor === 'top')
      bent.turn = w[1] > -0.06 ? mul(sub(norm([w[0], -0.06, w[2]]), w), TURN) : [0, 0, 0];
    return { d: add(across, mul(v, run)), across, run, p, c, v, g: g.d, ...bent };
  }
  return {
    side,
    hand,
    weapon,
    thrust,
    place,
    part,
    target,
    mode,
    axis,
    tip,
    hits,
    scene,
    Y,
    out,
    spot,
    gap,
    goal,
    off,
    dir,
    TURN,
    air,
    // Auswertung an den fertigen Bildern
    report(frames, times) {
      const i = times.reduce(
          (a, t, k) => (Math.abs(t - gait().impact) < Math.abs(times[a] - gait().impact) ? k : a),
          0,
        ),
        V = times.map((t, k) =>
          k ? len(sub(spot(frames[k]), spot(frames[k - 1]))) / (t - times[k - 1]) : 0,
        ),
        way = qrot(qinv(Y), norm(sub(spot(frames[i]), spot(frames[i - 1])))),
        res = {
          t: times[i],
          speed: V[i],
          way,
          weapon,
          mode: opt.at ? mode : null,
          stand: info.stand,
          peak: Math.max(...V.slice(0, i + 2)),
        };
      const p = spot(frames[i]);
      res.p = p;
      if (!opt.at) return res;
      const c = goal(p, frames[i]);
      Object.assign(res, { name: part?.name ?? place.off.join(','), part, target, p, c });
      if (part) {
        const g = gap(frames[i]);
        res.gap = g.d;
        // Trifft statt des Kopfs der Stiel oder die Hand, steht das Ziel zu nah
        if (weapon) {
          const u = dot(sub(add(g.q.n.rest, g.q.p), add(hand.rest, tip)), axis);
          if (g.d < 0.02 && u < -0.3 * weapon.reach) res.short = -u;
          res.shaft = g.q.n === hand ? 'the hand' : 'its shaft';
        }
      } else {
        const f = frames[i],
          inside = n => n.sdf(qrot(qinv(qmul(Y, qmul(f.W[n.i], n.R))), sub(c, out(f.p[n.i]))));
        res.gap = Math.max(
          0,
          weapon ? Math.min(...weapon.tree.filter(n => n.sdf).map(inside)) : dist(p, c) - 0.04 * M.scale,
        );
      }
      const d = qrot(qinv(Y), sub(c, p));
      res.need = d;
      return res;
    },
  };
}

export function makeStrike({ M, clip, by, nodes, build, start, frame, get, err }) {
  const opt = clip.gait.opt,
    at = t => frame(t, false),
    info = { stand: 0 },
    tools = strikeTools({ M, opt, ln: clip.gait.ln, by, nodes, get, err, at, gait: () => gait, info }),
    { side, hand, weapon, thrust, place, part, mode, axis, hits, scene, Y, out, spot, gap, off, dir, TURN } =
      tools;
  const steps = opt.step,
    feet = ['foot.l', 'foot.r', 'toe.l', 'toe.r'].flatMap(n => points(by[n]));
  let gait;
  function lag() {
    // Die Masse hängt an einer Feder hinter der Hand her: erst zurück, im Treffer nach vorn
    if (!weapon) return;
    gait.lag = null;
    const h = 1 / 120,
      n = Math.ceil(clip.dur / h),
      l = 0.6 * weapon.reach,
      w = 2 * Math.PI * 5 * 2 ** (-0.45 * heaviness(weapon, M.scale)),
      z = 0.75,
      frames = Array.from({ length: n + 1 }, (_, i) => {
        const f = at(Math.min(clip.dur, i * h)),
          g = add(f.p[hand.i], qrot(f.W[hand.i], weapon.at));
        return {
          g,
          x: add(g, qrot(f.W[hand.i], mul(axis, l))),
          up: qmul(f.W[hand.parent], qinv(by['elbow.' + side].M)),
          d: qrot(f.W[hand.i], axis),
        };
      });
    let x = frames[0].x,
      v = [0, 0, 0];
    const Q = frames.map((f, i) => {
      if (i) {
        const a = frames[i - 1],
          v0 = mul(sub(f.x, a.x), 1 / h);
        for (let k = 1; k <= 4; k++) {
          const acc = add(mul(sub(mix(a.x, f.x, k / 4), x), w * w), mul(sub(v0, v), 2 * z * w));
          v = add(v, mul(acc, h / 4));
          x = add(x, mul(v, h / 4));
        }
      }
      const q = qinv(f.up);
      return qfromto(qrot(q, f.d), qrot(q, norm(sub(x, f.g))));
    });
    const own = t => {
        const u = clamp(t / h, 0, n),
          i = Math.min(n - 1, Math.floor(u));
        return slerp(Q[i], Q[i + 1], u - i);
      },
      th = gait.impact,
      stops = place && mode !== 'through';
    gait.lag = t =>
      stops && t > th
        ? slerp(QI, own(th - rebound(t - th, mode === 'bounce')), 1 - sm(th + 0.1, th + 0.4, t))
        : slerp(QI, own(t), 1 - sm(clip.dur - 0.25, clip.dur, t));
  }
  // Gelenke des Schlags so weit wie nötig verstellen, die leichtesten zuerst
  // Tief liegende Ziele: der Rumpf beugt sich weiter vor und das Handgelenk führt die Waffe nach unten
  const spotAt = part ? tools.goal([0, 0, 0], at(0)) : place?.off,
    down = spotAt && !thrust ? sm(0.62, 0.35, spotAt[1] / by['arm.' + side].rest[1]) : 0,
    L = side,
    KEYS = [
      ['a' + L, 0, 24],
      ['a' + L, 1, 18],
      ['a' + L, 2, 14],
      ['e' + L, 0, 24],
      ['w' + L, 0, thrust ? 24 : 8 + 10 * down],
      ['w' + L, 1, 6],
      ['c' + L, 0, 6],
      ['torso', 0, 10 + 14 * down],
      ['torso', 1, 7],
      ['torso', 2, 12],
      ['hz', null, 0.07],
      ['hy', null, 0.05 + 0.08 * down],
    ];
  // Am Teil zählt vor allem die Oberfläche, wo genau darauf ist zweitrangig
  const loose = part && !place.anchor && !len(place.off);
  function solve(slack, from, most = 1.9) {
    let x = from ?? KEYS.map(() => 0),
      best = null;
    const put = v => (gait.fix.v = KEYS.map(([k, j], i) => [k, j, v[i]]));
    put(x);
    const grade = o =>
      (loose ? Math.abs(o.run) + 0.3 * len(o.across) : len(o.d)) + 0.3 * len(o.turn ?? [0, 0, 0]);
    for (let round = 0; round < 9; round++) {
      const o = off(),
        cost = grade(o);
      if (!best || cost < best.cost) best = { cost, x: [...x], o };
      if (cost < 0.0015) break;
      const th = gait.impact,
        f0 = at(th),
        e1 = norm(cross(o.v, Math.abs(o.v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
        E = [o.v, e1, cross(o.v, e1)],
        axes = d => E.map(e => dot(d, e)),
        soft = [2e-5, ...(slack ? [0.012, 0.012] : [2e-5, 2e-5]), 4e-4, 4e-4, 4e-4],
        state = f => [...axes(spot(f)), ...(o.turn ? mul(dir(f), TURN) : [])],
        s0 = state(f0),
        J = KEYS.map(([, , w], i) => {
          const y = [...x];
          y[i] += w * 0.05;
          put(y);
          return state(at(th)).map((v, k) => (v - s0[k]) / 0.05); // je Gewichtseinheit
        });
      const want = [...axes(o.d), ...(o.turn ?? [])],
        r = want.map((v, k) => v + J.reduce((s, c, i) => s + (c[k] * x[i]) / KEYS[i][2], 0)),
        A = r.map((_, a) => r.map((_, b) => J.reduce((s, c) => s + c[a] * c[b], a === b ? soft[a] : 0))),
        y = solveLin(A, r);
      if (!y) break;
      x = x.map((v, i) =>
        lerp(
          v,
          clamp(
            J[i].reduce((s, c, k) => s + c * y[k], 0),
            -most,
            most,
          ) * KEYS[i][2],
          round > 3 ? 0.6 : 0.9,
        ),
      );
      put(x);
    }
    put(best.x);
    return best;
  }
  const limbs = ['elbow.' + side, 'hand.' + side].flatMap(n => points(by[n])),
    legs = ['leg.', 'knee.'].flatMap(n => ['l', 'r'].map(c => by[n + c])).filter(n => n?.sdf || n?.segs);
  function tight(f) {
    const g = gap(f),
      u = dot(sub(add(g.q.n.rest, g.q.p), add(hand.rest, tools.tip)), axis);
    return (g.d < 0.02 ? Math.max(0, -u - 0.3 * weapon.reach) : 0) + Math.max(0, limbsIn(f) - 0.01);
  }
  function limbsIn(f) {
    let deep = 0;
    for (const q of [...limbs, ...hits])
      for (const n of legs) {
        const p = qrot(qinv(qmul(f.W[n.i], n.R)), sub(add(f.p[q.n.i], qrot(f.W[q.n.i], q.p)), f.p[n.i]));
        deep = Math.max(
          deep,
          q.r - (n.sdf ? n.sdf(p) : Math.min(...n.segs.map(k => roundCone(p, k.a, k.b, k.ra, k.rb)))),
        );
      }
    return deep;
  }
  const attempt = step => {
    gait = build({
      ...(step !== undefined && { step }),
      grid: clip.fps,
      armed: !!weapon,
      heavy: weapon ? heaviness(weapon, M.scale) : 0,
      mode: place ? mode : null,
    });
    start(gait);
    lag();
    if (!place) return { miss: 0, gait, step };
    // Bequemer Abstand: so weit reicht der Schlag ohne Nachhelfen
    info.stand ||= Math.hypot(...[0, 2].map(k => spot(at(gait.impact))[k] - scene.p[k]));
    solve();
    lag();
    let b = solve();
    if (loose && b.cost > 0.004) {
      const c = solve(true, b.x);
      if (c.cost < b.cost) b = c;
    }
    if (b.cost > 0.01) {
      // Hohe und tiefe Ziele: weiter verstellen als üblich
      const c = solve(loose, b.x, 3);
      if (c.cost < b.cost) b = c;
    }
    const off1 = o => (part ? Math.abs(o.run) + 0.2 * len(o.across) : len(o.d)),
      worth = c => {
        gait.fix.v = KEYS.map(([k, j], i) => [k, j, c.x[i]]);
        return off1(c.o) + (weapon && part && !thrust ? tight(at(gait.impact)) : 0);
      };
    if (down > 0.2 && worth(b) > 0.02) {
      // Tiefe Ziele noch einmal aus der Beuge heraus versuchen
      for (const u of [0.8, 1.6]) {
        const c = solve(
          loose,
          KEYS.map(([k, j, w]) => ((k === 'torso' && j === 0) || k === 'hy' ? (k === 'hy' ? -u : u) * w : 0)),
          3,
        );
        if (worth(c) < worth(b)) b = c;
      }
    }
    gait.fix.v = KEYS.map(([k, j], i) => [k, j, b.x[i]]);
    // Landet der Stiel oder liegt der Arm am Bein, steht die Figur zu nah
    const f1 = at(gait.impact),
      near = part && weapon && !thrust ? tight(f1) : 0,
      foot = part ? Math.max(0, -gap(f1, feet).d) : 0;
    return {
      foot,
      near,
      miss: foot + near + off1(b.o),
      gait,
      step,
      b,
    };
  };
  // Zeitpunkt, zu dem die durchgezogene Waffe den Boden berührt
  const lands = () => {
    if (!weapon || !M.ground || (opt.at && mode !== 'through')) return 0;
    for (let t = gait.impact + 1 / 60; t < Math.min(clip.dur - 0.25, gait.impact + 0.4); t += 1 / 60) {
      const f = at(t);
      if (hits.some(q => q.n !== hand && out(add(f.p[q.n.i], qrot(f.W[q.n.i], q.p)))[1] - q.r < 0.015))
        return t - 1 / 60;
    }
    return 0;
  };
  let done = attempt(steps);
  if (place && done.miss > 0.02) {
    // Reicht der Körper nicht, ändert sich die Länge des Ausfallschritts
    const base = steps ?? 1;
    for (const k of done.foot < 0.01 && done.near < 0.01 && qrot(qinv(Y), done.b.o.d)[2] > 0
      ? [1.35, 1.7, 0.5]
      : [0.6, 0.3, 0.1, -0.4]) {
      const r = attempt(base * k);
      if (r.miss < done.miss - 0.005) done = r;
      if (done.miss < 0.02) break;
    }
    start(done.gait);
  }
  // Weit außer Reichweite: schlagen wie ohne Ziel, statt sich zu verrenken
  const lost = part && done.miss > 0.4 * M.scale;
  if (lost) {
    done.gait = build({
      grid: clip.fps,
      armed: !!weapon,
      heavy: weapon ? heaviness(weapon, M.scale) : 0,
      mode: 'through',
    });
    start(done.gait);
    gait = done.gait;
    lag();
  }
  gait = done.gait;
  const floor = lands();
  if (floor) {
    const { fix, lag: swing } = gait,
      { step } = done;
    gait = build({
      ...(step !== undefined && { step }),
      floor,
      grid: clip.fps,
      armed: true,
      heavy: heaviness(weapon, M.scale),
      mode: place && !lost ? mode : null,
    });
    gait.fix.v = fix.v;
    gait.lag = t => slerp(QI, swing(Math.min(t, floor)), 1 - sm(floor + 0.1, floor + 0.4, t));
    start(gait);
  }
  return {
    gait,
    report(frames, times) {
      const res = tools.report(frames, times);
      // Trifft zwar, aber nur mit dem Arm im eigenen Bein
      if (part && weapon && !thrust && !lost && !res.short) {
        const d = limbsIn(at(gait.impact));
        if (d > 0.03 * M.scale) res.crowded = d;
      }
      return res;
    },
  };
}
