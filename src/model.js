// Aus der Beschreibung das Modell in Ruhelage aufbauen.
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
  mix,
  lerp,
  QI,
  qmul,
  qinv,
  qrot,
  qaxis,
  qeuler,
  qbasis,
  qfromto,
  D,
} from './math.js';
import { makeShape, skinMesh, roundCone } from './shapes.js';
import { shells } from './shell.js';
import { JOINTS, humanoidNodes, bodyPrims, facePrims } from './figure.js';
import { beastJoints, beastNodes, beastPrims, beastCols, eyeMesh } from './beast.js';
import { wingMeshes, wingAs } from './wing.js';
import { buildSoft, softMesh } from './soft.js';
import { RigError, ANCH } from './parse.js';
import { gearFit, restAnchor, figAngles } from './joints.js';
import { seatWeapon, weaponInFile } from './weapon.js';
import { fingerJoints, handMesh, palmPrims, wantsFingers } from './hand.js';

const err = (ln, s) => {
  throw new RigError(`line ${ln}: ${s}`);
};
const COL = { skin: '#d9a07c', top: '#2f6f9f', pants: '#37414f', shoe: '#e8e4da', hair: '#3a2a22' };
export const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

export function build(m, external) {
  // external: aus GLB gelesenes Skelett (siehe gltf.js)
  m.softs = [];
  const tents = [];
  let skinFigure;
  const nodes = [],
    by = {},
    push = n => {
      n.i = nodes.length;
      nodes.push(n);
      by[n.name] = n;
    };
  if (m.figure?.beast && external) {
    // Vierbeiner aus fremder Datei
    const J = external.joints,
      H = J['arm.l'][1] / 0.65,
      end = J.tail1 && Object.keys(J).filter(k => /^tail\d$/.test(k)).length,
      last = end && J['tail' + end],
      // Ein Stummelschwanz mit einem einzigen Knochen braucht ebenfalls eine Spitze
      T2 = end ? add(last, end > 1 ? sub(last, J['tail' + (end - 1)]) : mul(sub(last, J.hips), 0.6)) : null;
    for (const n of beastNodes({ ...J, ...(T2 && { ['tail' + (end + 1)]: T2 }) }, 'dog')) push(n);
    for (const n of nodes) n.virtual = external.virt.includes(n.name);
    m.scale = H;
    m.beast = { loose: 0.45, tailTip: T2, hoof: false, lift: 0.8, tip: external.tips, foreign: true };
    if (J['wing.l']) m.beast = { ...m.beast, wings: 1, wingAs: wingAs(external) };
    const r = {
      hips: 0.11,
      spine: 0.11,
      spine1: 0.12,
      spine2: 0.12,
      neck: 0.08,
      neck1: 0.07,
      head: 0.07,
      arm: 0.055,
      elbow: 0.035,
      hand: 0.03,
      paw: 0.03,
      leg: 0.07,
      knee: 0.045,
      foot: 0.03,
      toe: 0.03,
    };
    for (const n of nodes) {
      const kid = nodes.find(
          k => k.parentName === n.name && (!/^(arm|leg|clav)/.test(k.name) || /^clav/.test(n.name)),
        ),
        b =
          n.name in external.tips
            ? external.tips[n.name]
            : (kid?.rest ??
              (n.name === 'head' ? add(n.rest, [0, 0, 0.15 * H]) : /^tail/.test(n.name) ? T2 : n.rest)),
        q = (r[n.name.split('.')[0]] ?? 0.03) * H;
      n.segs = [{ a: [0, 0, 0], b: sub(b ?? n.rest, n.rest), ra: q, rb: q * 0.8 }];
      if (/^(paw|toe)/.test(n.name)) {
        const y = Math.max(0.008 * H, Math.min(n.rest[1], (b ?? n.rest)[1]) - Math.max(0, external.floor));
        n.segs[0].ra = n.segs[0].rb = Math.min(q, y);
      }
    }
    fitBody(nodes, by, external);
  } else if (m.figure?.beast) {
    const { J, H, o, wings } = beastJoints(m.figure),
      cols = Object.fromEntries(Object.entries(beastCols(m.figure)).map(([k, v]) => [k, rgb(v)]));
    for (const n of beastNodes(J, m.figure.beast)) push(n);
    m.scale = H;
    m.beast = {
      loose: m.figure.beast === 'horse' ? 0.7 : m.figure.beast === 'cat' ? 0.35 : 0.45,
      tailTip: J['tail' + Object.keys(J).filter(k => /^tail\d$/.test(k)).length],
      wings,
      hoof: m.figure.beast === 'horse',
      flat: m.figure.beast === 'bear',
      cat: m.figure.beast === 'cat',
      tip: Object.fromEntries(
        [...'lr'].flatMap(c =>
          ['paw', 'toe'].map((n, i) => [
            n + '.' + c,
            add(
              J[['ptip.', 'ttip.'][i] + c],
              m.figure.beast === 'dragon' ? [0, -0.016 * H, 0.058 * H] : [0, 0, 0],
            ),
          ]),
        ),
      ),
    };
    const all = beastPrims(J, H, o, m.figure.beast, cols),
      pr = all.filter(q => !q.loft);
    for (const l of all.filter(q => q.loft)) {
      const share = l.share;
      l.share = p => share(p).map(([n, w]) => [by[n].i, w]);
    }
    for (const q of beastPrims(J, H, o, m.figure.beast, cols, true)) {
      const n = by[q.node];
      (n.segs ??= []).push({ a: sub(q.a, n.rest), b: sub(q.b, n.rest), ra: q.ra, rb: q.rb });
    }
    for (const q of pr) q.node = by[q.node].i;
    const jaw = by.jaw?.i,
      ears = all.filter(q => q.ear),
      body = all.filter(q => q.node !== jaw && !q.ear);
    if (ears.length)
      m.skins.push({
        name: 'Ears',
        mesh: skinMesh(ears, { cell: 0.008 * H * (m.figure.head ?? 1), k: 0, tau: 0.01 * H }),
        colored: true,
      });
    m.figureSkin = skinMesh(body, {
      cell: 0.0155 * H,
      k: 0.03 * H,
      tau: 0.027 * H,
      soft: all.some(q => q.loft) ? 0.012 * H : 0,
    });
    for (const p of m.figureSkin.pos) if (p[1] < 0) p[1] = 0;
    const F = m.figure.head ?? 1,
      mj = pr.filter(q => q.node === jaw);
    if (mj.length)
      m.skins.push({
        name: 'Mouth',
        mesh: skinMesh(mj, { cell: 0.0085 * H * Math.min(1, F), k: 0.02 * H, tau: 0.01 * H }),
        colored: true,
      });
    m.skins.push({ name: 'Eyes', mesh: eyeMesh(J, by, H, m.figure, o, cols.fur), colored: true });
    if (wings) {
      m.mats.membrane ??= { color: beastCols(m.figure).wing ?? beastCols(m.figure).belly, rough: 0.7 };
      const f = J['wing.l'],
        b = J.spine2,
        g = J['leg.l'],
        w = m.figure.beast === 'dragon' ? 0.1 : 0.085;
      m.skins.push(
        ...wingMeshes(J, by, H, wings, cols, s => [
          f[0] + (w * H * 1.25 - f[0]) * s,
          lerp(f[1], g[1] + 0.02 * H, s ** 0.8),
          lerp(f[2], g[2] + 0.1 * H, s),
        ]),
      );
    }
  } else if (m.figure) {
    let J, s;
    if (external) {
      J = external.joints;
      const top = Math.max(...Object.values(J).map(p => p[1]));
      s = (J['leg.l'][1] / 0.915 + top / 1.54) / 2;
    } else {
      s = (m.figure.h ?? 1.75) / 1.75;
      J = Object.fromEntries(JOINTS.map(j => [j.name, mul(j.pos, s)]));
    }
    const fingers = !external && wantsFingers(m);
    if (fingers) Object.assign(J, fingerJoints(J, s));
    for (const n of humanoidNodes(J, s, m.figure.names, !!external)) push(n);
    m.scale = s;
    if (!J['toe.l']) throw new RigError('figure: toe bones missing');
    skinFigure = held => {
      const c = Object.fromEntries(
        Object.entries(COL).map(([k, v]) => [k, rgb(/^#[0-9a-f]{6}$/i.test(m.figure[k]) ? m.figure[k] : v)]),
      );
      const pr = bodyPrims(J, s, c, held, fingers),
        body = pr.length;
      if (fingers) for (const e of 'lr') pr.push(...palmPrims(J, s, e, c.skin));
      for (const q of pr) {
        const n = by[q.node];
        (n.segs ??= []).push({ a: sub(q.a, n.rest), b: sub(q.b, n.rest), ra: q.ra, rb: q.rb });
        q.node = n.i;
      }
      if (external) {
        fitBody(nodes, by, external);
        shells(nodes, by, external, Math.min(1, m.scale ?? 1));
      }
      if (!external) {
        m.figureSkin = skinMesh(pr.slice(0, body), { cell: 0.0165 * s, k: 0.03 * s, tau: 0.014 * s });
        for (const p of m.figureSkin.pos) if (p[1] < 0) p[1] = 0;
        bindSoles(m.figureSkin, by, s);
      }
      if (!external) {
        m.skins.push(
          {
            name: 'Face',
            mesh: skinMesh(
              facePrims(J, s, c).map(q => ({ ...q, node: by.head.i })),
              { cell: 0.0045 * s, k: 0.004 * s, tau: 0.003 * s },
            ),
            colored: true,
          },
          { name: 'Eyes', mesh: eyeMesh(J, by, s, m.figure, null, c.skin), colored: true },
        );
        if (fingers)
          for (const e of 'lr')
            m.skins.push({
              name: 'Hand' + e.toUpperCase(),
              mesh: handMesh(J, by, s, e, c.skin),
              colored: true,
            });
      }
    };
    // Mit Waffe wartet die Haut, bis die Griffdicke feststeht
    if (!m.weapons?.length) skinFigure();
  }
  const locate = (pl, ln) => {
    if (!pl) return [0, 0, 0];
    if (!pl.ref) return pl.off;
    const r = by[pl.ref];
    if (!r) err(ln, `"${pl.ref}" not defined above`);
    return add(restAnchor(r, pl.anchor), pl.off);
  };
  const todo = [...m.parts];
  for (let guard = 0; todo.length; ) {
    // Reihenfolge: Elternteil und Bezug zuerst
    const p = todo.shift();
    if (
      (p.parent && !by[p.parent] && todo.some(q => q.name === p.parent)) ||
      [p.at?.ref, p.to?.ref, p.via?.ref, p.meshes, p.ram?.[1], p.ram?.[3]].some(
        r => r && !by[r] && todo.some(q => q.name === r),
      )
    ) {
      todo.push(p);
      if (++guard > 1e4) err(p.ln, `circular reference at "${p.name}"`);
      continue;
    }
    if (by[p.name]) err(p.ln, `"${p.name}" is already a figure joint`);
    if (p.parent && !by[p.parent]) err(p.ln, `parent "${p.parent}" does not exist`);
    if (p.mat && !m.mats[p.mat]) err(p.ln, `mat "${p.mat}" does not exist`);
    if (p.tent) {
      const a = locate(p.at, p.ln),
        b = locate(p.to, p.ln);
      if (dist(a, b) < 4 * p.r[1]) err(p.ln, `tentacle ${p.name}: ends too close`);
      tents.push([p, buildSoft(p, a, b, p.via && locate(p.via, p.ln), push, m, p.parent ?? null)]);
      continue;
    }
    if (p.ram) {
      // Zylinder: Rohr am ersten, Stange am zweiten Teil, beide zeigen in jedem Bild aufeinander
      const [r, a, pa, b, pb] = p.ram,
        L = dist(pa, pb);
      if (!by[a] || !by[b]) err(p.ln, `ram ${p.name}: "${by[a] ? b : a}" does not exist`);
      if (L < 4 * r) err(p.ln, `ram ${p.name}: ends too close`);
      if (p.mat && !m.mats[p.mat]) err(p.ln, `mat "${p.mat}" does not exist`);
      const l = 0.64 * L,
        u = norm(sub(pb, pa));
      [
        [p.name, a, pa, u, r, p.mat],
        [p.name + '.rod', b, pb, mul(u, -1), r * 0.55, m.mats.steel ? 'steel' : p.mat],
      ].forEach(([name, par, at, d, rad, mat], k) => {
        const g = makeShape('cyl', [rad, l], 'y', [0, l / 2, 0]);
        push({
          name,
          out: name,
          parentName: par,
          rest: at,
          R: qfromto([0, 1, 0], d),
          M: QI,
          joint: 'ram',
          geo: g,
          mat,
          ln: p.ln,
          sdf: g.sdf,
          samples: g.samples,
          segs: g.segs,
          ram: { k, l, base: p.name },
        });
      });
      m.ok.push(
        [p.name, p.name + '.rod'],
        [p.name, a],
        [p.name + '.rod', b],
        [p.name + '.rod', a],
        [p.name, b],
      );
      continue;
    }
    let RB = null;
    if (p.to) {
      // Stange: Laenge und Lage aus den Endpunkten, d zeigt nach Z (bei Z-Stangen nach X)
      const a = locate(p.at, p.ln),
        d = sub(locate(p.to, p.ln), a),
        L = len(d);
      if (L < 1e-5) err(p.ln, `bar ${p.name}: both ends at the same point`);
      const [w, dp = w] = p.bar;
      p.dims = [w, L + w, dp];
      p.pivot = [0, -L / 2, 0];
      p.barLen = L;
      const y = norm(d),
        z0 = Math.abs(y[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1],
        z = norm(sub(z0, mul(y, dot(z0, y))));
      RB = qbasis(cross(y, z), y, z);
      if (p.rot) err(p.ln, 'bar takes no rot, its ends define it');
    }
    const ext = makeShape(p.shape, p.dims, p.axis, [0, 0, 0]).ext,
      pv = p.pivot,
      off = !pv ? [0, 0, 0] : typeof pv === 'string' ? ANCH[pv].map((v, i) => -v * ext[i]) : mul(pv, -1);
    const g = makeShape(p.shape, p.dims, p.axis, off),
      rest = locate(p.at, p.ln);
    let R = RB ?? (p.rot ? qeuler(p.rot) : QI);
    if (p.to) g.end = [0, p.barLen, 0];
    push({
      name: p.name,
      out: p.name,
      parentName: p.parent ?? null,
      rest,
      R,
      M: QI,
      joint: p.joint ?? 'fixed',
      axis: p.jaxis && (p.jaxis === 'along' ? qrot(R, [0, 1, 0]) : p.to ? p.jaxis : qrot(R, p.jaxis)),
      lim: p.lim,
      geo: g,
      mat: p.mat,
      ln: p.ln,
      sdf: g.sdf,
      samples: g.samples,
      segs: g.segs,
    });
    if (p.meshes) {
      // Zahnrad: in die Luecke des Partners drehen
      const n = nodes.at(-1),
        a = by[p.meshes] ?? err(p.ln, `meshes: "${p.meshes}" does not exist`);
      if (a.geo?.kind !== 'gear') err(p.ln, `meshes: "${p.meshes}" is not a gear`);
      const f = { W: nodes.map(() => QI), p: nodes.map(q => q.rest) },
        q = gearFit(a, n, f);
      n.R = R = qmul(qaxis(q.ax, (-q.e * 360) / n.geo.dims[2]), R);
      n.meshes = a;
    }
  }
  m.held = (m.weapons ?? []).map(w => {
    if (by[w.part] || !external) return seatWeapon({ ...m, external }, nodes, by, w, err);
    const held = weaponInFile({ ...m, external }, by, w, err);
    push(held.root);
    m.mats[held.root.mat] = held.look;
    return held;
  });
  // Die Spitze ist ein eigener Punkt, damit man sie führen und messen kann
  for (const w of m.held)
    if (!by[`${w.part}.tip`])
      push({
        name: `${w.part}.tip`,
        out: `${w.part}.tip`,
        inFile: true,
        parentName: `hand.${w.hand}`,
        rest: add(by[`hand.${w.hand}`].rest, add(w.at, mul(w.axis, w.reach))),
        R: QI,
        M: QI,
        joint: 'fixed',
        shape: 'point',
        blade: w,
      });
  if (m.held.length) skinFigure(Object.fromEntries(m.held.map(w => [w.hand, w.r])));
  for (const n of nodes) {
    n.parent = n.parentName ? by[n.parentName].i : -1;
    if (n.fig) {
      n.samples = (n.segs || []).flatMap(q => {
        const k = Math.max(1, Math.ceil(dist(q.a, q.b) / 0.02));
        return Array.from({ length: k + 1 }, (_, i) => ({
          p: mix(q.a, q.b, i / k),
          r: lerp(q.ra, q.rb, i / k),
        }));
      });
    }
  }
  for (const n of nodes)
    if (n.X0) {
      const a = (n.a0 = figAngles(n, qmul(qinv(nodes[n.parent].X0 ?? QI), n.X0)));
      n.lim = n.lim.map(([lo, hi], k) => [Math.min(lo, a[k] - 0.5), Math.max(hi, a[k] + 0.5)]);
    }
  if (external && by['spine1'] && by['arm.l'] && !m.beast) {
    // breiter Rumpf: Arme so weit abspreizen, dass sie frei haengen
    const A = by['arm.l'].rest,
      w = Math.max(...['spine', 'spine1', 'hips'].flatMap(n => by[n].segs.map(q => Math.abs(q.a[0]) + q.ra))),
      r = Math.max(...by['elbow.l'].segs.map(q => q.ra)),
      L = dist(A, by['elbow.l'].rest);
    m.out = clamp(Math.atan2(w + r * 0.8 - Math.abs(A[0]), L) / D - 5, 0, 22);
  }
  for (const [p, { C, P }] of tents) {
    C.nodes = C.ids.map(k => by[k]);
    C.floor = m.ground && P.every((p, k) => p[1] >= C.r(k / C.n) * 0.98 || !k);
    C.x0 = C.nodes.map(n => n.R);
    const [a, b] = softMesh(C, P, by, p.suckers);
    m.skins.push({ name: p.name, mat: p.mat, mesh: a });
    if (b) m.skins.push({ name: p.name + '.suckers', mat: 'sucker', mesh: b });
  }
  for (const s of m.skins) {
    if (s.mesh) continue;
    if (s.mat && !m.mats[s.mat]) err(s.ln, `mat "${s.mat}" does not exist`);
    const pr = [];
    for (const nm of s.of) {
      const n = by[nm] ?? err(s.ln, `"${nm}" does not exist`);
      if (!n.segs) err(s.ln, `skin works with ball, cap, cone; "${nm}" is ${n.geo?.kind}`);
      n.skinned = true;
      for (const q of n.segs)
        pr.push({
          node: n.i,
          a: add(n.rest, qrot(n.R, q.a)),
          b: add(n.rest, qrot(n.R, q.b)),
          ra: q.ra,
          rb: q.rb,
          col: [1, 1, 1],
        });
    }
    const r = Math.min(...pr.map(q => Math.max(q.ra, q.rb)));
    s.mesh = skinMesh(pr, { cell: s.cell ?? r / 3, k: s.blend ?? r * 0.6, tau: r * 0.35 });
  }
  return { ...m, nodes, by, external, locate };
}
// Vor dem Ballen bleibt die Sohle beim Abrollen am Zehengelenk.
// Zum Spann hin wieder weich in die ursprünglichen Hautgewichte übergehen.
function bindSoles(mesh, by, scale) {
  mesh.pos.forEach(([x, y, z], i) => {
    const side = x > 0 ? 'l' : 'r';
    const toe = by['toe.' + side];
    if (y >= toe.rest[1]) return;
    const footSlot = mesh.J[i].indexOf(by['foot.' + side].i);
    const toeSlot = mesh.J[i].indexOf(toe.i);
    if (footSlot < 0 || toeSlot < 0) return;
    const w = mesh.W[i];
    const blend = clamp((z - toe.rest[2]) / (0.04 * scale) + 1, 0, 1);
    const sole = blend * blend * (3 - 2 * blend);
    const total = w[footSlot] + w[toeSlot];
    const toeWeight = lerp(sole * total, w[toeSlot], (y / toe.rest[1]) ** 2);
    w[toeSlot] = clamp(toeWeight, 0, Math.min(1, total));
    w[footSlot] = Math.min(1, total - w[toeSlot]);
  });
}

// Pruefkoerper fremder Figuren an deren Netz anpassen: je Gelenk Radien um den mittleren Abstand verschieben
// Ein großer runder Kopf aus gekreuzten Kapseln: so dick wie seine schmalste Seite, so lang wie die beiden anderen
function bigHead(L) {
  const at = [0, 1, 2].map(k => {
      const v = L.map(p => p[k]).sort((a, b) => a - b),
        [a, b] = [0.12, 0.88].map(u => v[Math.floor(u * (v.length - 1))]);
      return { mid: (a + b) / 2, half: (b - a) / 2 };
    }),
    c = at.map(q => q.mid),
    r = Math.max(0.05, Math.min(...at.map(q => q.half))),
    long = at.map(q => Math.max(0, q.half - r)),
    ways = [0, 1, 2].filter(k => long[k] > 0.01).map(k => [0, 1, 2].map(j => (j === k ? long[k] : 0)));
  if (ways.length === 2)
    for (const e of [1, -1]) ways.push([0, 1, 2].map(j => 0.7 * (ways[0][j] + e * ways[1][j])));
  return (ways.length ? ways : [[0, 0.001, 0]]).map(v => ({ a: sub(c, v), b: add(c, v), ra: r, rb: r }));
}
function fitBody(nodes, by, ext) {
  if (by['toe.l'] && !by['paw.l'])
    for (const c of 'lr')
      if (ext.virt?.includes('toe.' + c))
        by['toe.' + c].toeLen = ext.tips['toe.' + c][2] - by['toe.' + c].rest[2];
      else {
        let z = 0;
        for (const m of ext.meshes)
          m.pos.forEach((p, i) => {
            if (m.J[i].some((j, k) => j === 'toe.' + c && m.W[i][k] > 0.6)) z = Math.max(z, p[2]);
          });
        by['toe.' + c].toeLen = z - by['toe.' + c].rest[2];
      }
  if (by['toe.l'] && !by['paw.l'])
    for (const c of 'lr') {
      const P = ext.meshes.flatMap(m =>
          m.pos.filter((p, i) => m.J[i].some((j, k) => j === 'foot.' + c && m.W[i][k] > 0.6)),
        ),
        y = Math.min(...P.map(p => p[1]));
      if (P.length > 8)
        by['foot.' + c].heel = Math.min(
          ...P.filter(p => p[1] < y + 0.6 * Math.max(0.02, by['foot.' + c].rest[1] - y)).map(p => p[2]),
        );
    } // echte Ferse aus dem Netz
  // Stuetzpunkte der echten Haut je Knochen: damit liegt und steht eine fremde Figur wirklich auf dem Boden
  const pts = new Map(),
    dirs = Array.from({ length: 80 }, (_, i) => {
      const y = 1 - (2 * i + 1) / 80,
        r = Math.sqrt(1 - y * y),
        a = i * 2.39996;
      return [r * Math.cos(a), y, r * Math.sin(a)];
    });
  for (const m of ext.meshes)
    m.pos.forEach((p, i) => {
      let k = 0;
      m.W[i].forEach((w, j) => {
        if (w > m.W[i][k]) k = j;
      });
      const n = by[m.J[i][k]];
      if (n && m.W[i][k] > 0.5) {
        if (!pts.has(n)) pts.set(n, []);
        pts.get(n).push(sub(p, n.rest));
      }
    });
  for (const [n, L] of pts)
    if (/^(hips|spine|head)/.test(n.name) && L.length > 8)
      n.hull = [
        ...new Set(
          dirs.map(
            d =>
              L.reduce(
                (a, p) => {
                  const v = dot(p, d);
                  return v > a[0] ? [v, p] : a;
                },
                [-1e9, null],
              )[1],
          ),
        ),
      ].map(p => ({ p, r: 0 }));
  // Comicfiguren haben oft einen Kopf, der viel größer ist als bei Menschen. Dann zählt sein sichtbarer Umfang ohne Hörner und Haarspitzen.
  const head = by.head && pts.get(by.head);
  if (head?.length >= 40) {
    const off = head
      .map(p => Math.min(...by.head.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb))))
      .sort((a, b) => a - b);
    if (off[off.length >> 1] > 0.06) by.head.segs = bigHead(head);
  }
  const d = new Map();
  for (const m of ext.meshes)
    m.pos.forEach((p, i) => {
      let k = 0;
      m.W[i].forEach((w, j) => {
        if (w > m.W[i][k]) k = j;
      });
      const n = by[m.J[i][k]];
      if (!n?.segs || m.W[i][k] < 0.6) return;
      if (!d.has(n)) d.set(n, []);
      d.get(n).push(Math.min(...n.segs.map(q => roundCone(sub(p, n.rest), q.a, q.b, q.ra, q.rb))));
    });
  for (const [n, a] of d) {
    if (a.length < 20 || /^(foot|toe|hand|paw)/.test(n.name)) continue;
    a.sort((x, y) => x - y);
    const s = clamp(a[a.length >> 1], -0.06, 0.06);
    for (const q of n.segs) {
      q.ra = Math.max(0.01, q.ra + s);
      q.rb = Math.max(0.01, q.rb + s);
    }
  }
}
