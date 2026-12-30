// Was eine Datei für das Gesicht mitbringt: Gesichtsknochen und Gesichtsformen (Morph Targets) finden und den Einheiten aus units.js zuordnen.
// Gilt für Menschen, Tiere, Monster und Roboter gleich: Es zählen Name und Lage gegenüber den Augen, nicht das Skelett.
import { add, sub, mul, dot, cross, norm, mix, clamp, qaxis, qmul, qrot } from '../math.js';
import { readAcc, minv, mrot, mat4, mm } from '../gltf.js';
import { lidMove } from './lids.js';

const QI = [0, 0, 0, 1],
  at = m => [m[12], m[13], m[14]],
  mv = (m, v) => [0, 1, 2].map(k => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]),
  lin = (m, v) => [0, 1, 2].map(k => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2]),
  mean = L => mul(L.reduce(add, [0, 0, 0]), 1 / L.length);

// `Facial_Blends.eyeBlinkLeft` -> { text: 'eye blink', side: 'l' }
function words(name) {
  let s = name
      .replace(/^.*[.:](?=[A-Za-z]{3})/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .replace(/[_.\-:|]+/g, ' ')
      .replace(/(\D)(\d)/g, '$1 $2')
      .toLowerCase()
      .trim(),
    side = '';
  s = s.replace(/\b(left|right|l|r|links|rechts|esq|dir)\b/g, (_, w) => {
    side ||= /^(l|esq)/.test(w) ? 'l' : 'r';
    return ' ';
  });
  // `LEye`, `RInnerEyebrow`
  s = s.replace(
    /\b([lr])(?=(eye|mouth|cheek|inner|outer|upper|lower|brow|lid|lip|corner|middle)\w*)/g,
    (_, w) => {
      side ||= w;
      return ' ';
    },
  );
  return { text: s.replace(/\s+/g, ' ').trim(), side };
}

// Formen: Muster -> Einheit. Die erste Zeile, die passt, gilt. rank: kleiner ist genauer
const SHAPE = [
  [/look (in|out|up|down)|eyes? (up|down|in|out)$/, 'gaze'],
  [/blink|wink|eyes? ?clos|clos\w* eye|lids? (clos|down)|augen? zu|fecha|pisca|cligne|parpade/, 'blink'],
  [/squint(?!.*cheek)|(?<!cheek )squint/, 'squint'],
  [/eyes? ?(wide|open|big)|lids? up|upper lid raise/, 'wide'],
  [/cheek (squint|rais|up)/, 'cheek'],
  [/brows? ?(inner|in) ?(up|rais)|inner brow|brows? (sad|worr)/, 'browIn'],
  [/(brows?|braue|sobranc\w*|cejas?|sourcils?)\b.*(down|lower|frown|angry|fron|runter|furrow)|franze|furrow/, 'browDown'],
  [/(brows?|braue|sobranc\w*|cejas?|sourcils?)/, 'browUp'],
  [/jaw ?(open|drop|down)|(mouth|mund|boca|bouche|lips?) ?(open|auf|abert\w*|abiert\w*|ouvert\w*)|open mouth|^(boca|mouth|mund|bouche|jaw)$/, 'jaw'],
  [/smile|sorris\w*|sonris\w*|sourire|lächel\w*|corners? up|grin/, 'smile'],
  [/frown|corners? down|mouth sad/, 'frown'],
  [/stretch|mouth wide|visem\w* (ee|e|i|ih)\b|^(ee|ih|i|e)$/, 'stretch'],
  [/pucker|funnel|kiss|mouth (narrow|round|o|u)\b|visem\w* (ou|u|oh|o)\b|^(ou|oh|u|o)$/, 'round'],
  [/mouth (press|clos)|lips? (press|clos|tight)|visem\w* pp/, 'press'],
  [/nose (sneer|wrinkl\w*)|sneer|snarl/, 'sneer'],
  [/upper (up|lip (up|rais))|(show|bare) teeth/, 'teeth'],
  [/visem\w* aa?\b|^(aa|ah|a)$/, 'jaw2'],
]; // prettier-ignore
// Formen, die gleich eine ganze Stimmung zeigen
const WHOLE = [
  [/^(angry|anger|mad|wütend|raiva|fcl all angry)$/, 'angry'],
  [/^(sad|sorrow|traurig|triste|fcl all sorrow)$/, 'sad'],
  [/^(happy|joy|fun|froh|feliz|alegre|fcl all (joy|fun))$/, 'happy'],
  [/^(surprised?|shock(ed)?|überrascht|fcl all surprised)$/, 'surprised'],
  [/^(fear|scared|afraid|angst|medo)$/, 'scared'],
  [/^(disgust(ed)?|ekel)$/, 'disgusted'],
  [/^(relaxed|calm)$/, 'relaxed'],
  [/^(pain|hurt|schmerz|dor)$/, 'pain'],
];
const BONE =
    /jaw|mouth|\blip|lips?\b|chin|\beyes?|eyelid|\blid|brow|cheek|nose\b|kiefer|mund|auge|braue|boca|olho|sobranc/,
  // Was so heißt und kein Gesicht ist
  NOT = /_?(end|nub|target|ctrl|control|ik|aim|top end)$|holder|socket|pole|slider|wear|glass|patch|visor/i;

// X: { g, bin, W (Welt je Knoten in Ruhe), par }, head: Knoten, unter dem das Gesicht hängt (oder undefined), fwd: Blickrichtung
export function faceRig(X, { head, fwd = [0, 0, 1], size = 1 } = {}) {
  const { g, W, par } = X,
    nodes = g.nodes ?? [],
    Y = [0, 1, 0],
    F = norm(sub(fwd, mul(Y, dot(fwd, Y)))),
    L = cross(Y, F),
    see = p => [dot(p, L), p[1], dot(p, F)],
    under = i => {
      if (head === undefined) return true;
      for (let k = par[i]; k >= 0; k = par[k]) if (k === head) return true;
      return false;
    };
  // Knochen
  const skinned = new Set((g.skins ?? []).flatMap(s => s.joints)),
    bones = nodes
      .map((n, i) => ({
        i,
        name: n.name ?? '',
        ...words((n.name ?? '').replace(/^(Bip\d+|mixamorig|soma|def|org|mch)[ _:.-]+/i, '')),
      }))
      .filter(
        q =>
          BONE.test(q.text) &&
          !NOT.test(q.name) &&
          (skinned.size ? skinned.has(q.i) : nodes[q.i].mesh !== undefined || nodes[q.i].children?.length) &&
          under(q.i),
      );
  // Haut je Gesichtsknochen
  const skins = hides(X, new Set(bones.map(q => q.i)));
  for (const b of bones) {
    b.p = at(W[b.i]);
    b.pts = skins.get(b.i)?.P ?? [];
    b.wts = skins.get(b.i)?.w ?? [];
    const own = b.pts.filter((_, k) => b.wts[k] > 0.5);
    b.mid = b.pts.length ? mean(own.length ? own : b.pts) : b.p;
    const [x] = see(sub(b.mid, head === undefined ? b.mid : at(W[head])));
    b.x = x;
  }
  const shapes = shapesOf(X, see),
    ball = bones.filter(q =>
      /^(eyes?|auge\w*|olho\w*)( ?ball)?( \d+)?( (joint|bone|jnt|bnd|def))?$/.test(q.text),
    ),
    head0 =
      head === undefined
        ? mean([...bones.map(b => b.mid), ...(bones.length ? [] : [[0, 0, 0]])])
        : at(W[head]);
  // Augenmitten: Augäpfel, sonst Lider, sonst Formen fürs Blinzeln
  const eye = {},
    lids = bones.filter(q => /lid|blink/.test(q.text));
  for (const c of 'lr') {
    const own = q => (q.side || (q.x > 0 ? 'l' : 'r')) === c,
      B = ball.filter(q => own(q) && !/^eyes/.test(q.text)),
      D = lids.filter(own);
    if (B.length) eye[c] = B[0].p;
    else if (D.length) eye[c] = add(mean(D.map(q => q.mid)), mul(F, -0.02 * size));
  }
  const apart = eye.l && eye.r ? Math.abs(dot(sub(eye.l, eye.r), L)) : 0,
    span = head === undefined || !bones.length ? 0 : 2 * Math.max(...bones.map(b => Math.abs(b.x))),
    // Maß des Gesichts: Abstand der Augen
    E = apart > 0.005 * size ? apart : span > 0.01 * size ? span : 0.037 * size;
  const out = [],
    add1 = (b, unit, f) => out.push({ node: b.i, name: b.name, unit, side: sideOf(b), p: b.p, own: f }),
    sideOf = b => b.side || (Math.abs(b.x) < 0.12 * E ? '' : b.x > 0 ? 'l' : 'r'),
    dir = (b, x, y, z) => add(add(mul(L, (b.x < 0 ? -1 : 1) * x * E), mul(Y, y * E)), mul(F, z * E)),
    turnAt = (C, axis, a, p) => ({ R: qaxis(axis, a), p: add(C, qrot(qaxis(axis, a), sub(p, C))) }),
    shift = (b, v) => ({ R: QI, p: add(b.p, v) }),
    jaw = bones.find(q => /jaw|kiefer/.test(q.text)) ?? bones.find(q => /^(mouth|mund|boca)$/.test(q.text)),
    underJaw = i => {
      for (let k = par[i]; k >= 0; k = par[k]) if (k === jaw?.i) return true;
      return false;
    },
    // Der Kiefer dreht um sein Gelenk. Nach unten auf: um +L dreht vorne nach unten
    WIDE = 26,
    // Ein Kiefer ohne eigenes Gelenk hinten (Maul aus einem Stück) klappt nicht, er fährt nach unten
    hinge = jaw && (!jaw.pts.length || dot(sub(tipOf(jaw, F), jaw.p), F) > 0.5 * E),
    open = (p, k) => (hinge ? turnAt(jaw.p, L, WIDE * k, p) : { R: QI, p: add(p, mul(Y, -0.22 * E * k)) });
  if (jaw) add1(jaw, 'jaw', u => open(jaw.p, u.jaw));
  for (const b of ball) {
    const one = /^eyes/.test(b.text) || !sideOf(b),
      off = b.pts.length ? Math.hypot(...sub(b.mid, b.p)) : 0;
    // Ein Auge dreht sich um seine Mitte. Sind beide ein flaches Stück, wandern sie nur ein wenig
    if (one || off > 0.6 * E)
      add1(b, 'gaze', (u, e) => shift(b, add(mul(L, 0.0022 * E * e[0]), mul(Y, 0.0022 * E * e[1]))));
    else add1(b, 'gaze', (u, e) => ({ R: qmul(qaxis(Y, e[0]), qaxis(L, -e[1])), p: b.p }));
  }
  for (const b of lids) {
    const c = sideOf(b) || 'l',
      C = eye[c] ?? b.p,
      low =
        /bottom|lower|\bd\b|down|\blow|unter/.test(b.text) ||
        (!/top|upper|\bu\b|\bup\b|ober/.test(b.text) && b.mid[1] < C[1] - 0.05 * E),
      mate = lids.find(q => q !== b && (sideOf(q) || 'l') === c && q.mid[1] < b.mid[1]);
    add1(b, 'lid', lidMove(X, b, { mate, low, C, E, L, F }));
  }
  const brows = bones.filter(q => /brow|braue|sobranc/.test(q.text));
  for (const b of brows) {
    const mate = brows.filter(q => q !== b && sideOf(q) === sideOf(b)),
      in1 =
        /inner|\bin\b|\b0?1\b/.test(b.text) ||
        (mate.length > 0 && mate.every(q => Math.abs(q.x) > Math.abs(b.x))),
      mid = !sideOf(b),
      only = !mate.length && !mid;
    add1(b, 'brow', u =>
      shift(
        b,
        mid
          ? dir(b, 0, 0.05 * u.browUp + 0.05 * u.browIn - 0.11 * u.browDown, 0.01 * u.browDown)
          : in1 || only
            ? dir(
                b,
                -0.035 * u.browDown - 0.03 * u.browIn,
                0.13 * u.browUp + (only ? 0.08 : 0.14) * u.browIn - 0.13 * u.browDown,
                0,
              )
            : dir(b, 0, 0.15 * u.browUp - 0.02 * u.browIn - 0.035 * u.browDown, 0),
      ),
    );
  }
  for (const b of bones) {
    if (b === jaw || ball.includes(b) || lids.includes(b) || brows.includes(b)) continue;
    const mouth = /mouth|lip|mund|boca|corner|smile/.test(b.text),
      low = mouth && (underJaw(b.i) || /bottom|lower|under|\blow/.test(b.text)),
      corner =
        (mouth && /corner|smile/.test(b.text)) ||
        (mouth && !low && !/upper|top|ober/.test(b.text) && sideOf(b));
    // Unterlippe ohne Anschluss an den Kiefer fährt mit ihm, der Mundwinkel zur Hälfte
    const ride = (u, k) => (jaw && !underJaw(b.i) ? sub(open(b.p, k * u.jaw).p, b.p) : [0, 0, 0]);
    if (corner)
      add1(b, 'mouth', u =>
        shift(
          b,
          add(
            ride(u, 0.45),
            dir(
              b,
              0.1 * u.smile + 0.12 * u.stretch - 0.15 * u.round + 0.02 * u.frown,
              0.13 * u.smile - 0.12 * u.frown - 0.02 * u.stretch,
              -0.05 * u.smile - 0.04 * u.stretch + 0.05 * u.round,
            ),
          ),
        ),
      );
    else if (low)
      add1(b, 'mouth', u =>
        shift(
          b,
          add(
            ride(u, 1),
            dir(
              b,
              sideOf(b) ? 0.03 * u.stretch - 0.05 * u.round : 0,
              0.035 * u.press - 0.05 * u.teeth,
              0.05 * u.round - 0.02 * u.press,
            ),
          ),
        ),
      );
    else if (mouth)
      add1(b, 'mouth', u =>
        shift(
          b,
          dir(
            b,
            sideOf(b) ? 0.03 * u.stretch - 0.05 * u.round + 0.02 * u.smile : 0,
            0.07 * u.teeth + 0.05 * u.sneer + 0.02 * u.smile - 0.02 * u.press,
            0.05 * u.round - 0.02 * u.press,
          ),
        ),
      );
    else if (/cheek/.test(b.text))
      add1(b, 'cheek', u =>
        shift(b, dir(b, 0.01 * u.cheek, 0.07 * u.cheek + 0.03 * u.smile, 0.03 * u.cheek)),
      );
    else if (/nose/.test(b.text)) add1(b, 'nose', u => shift(b, dir(b, 0, 0.03 * u.sneer, 0)));
  }
  // Ein Knochen, der Vorfahren im Gesicht hat, wird mit ihnen bewegt
  out.sort((a, b) => depth(par, a.node) - depth(par, b.node));
  const has = new Set([
    ...out.flatMap(
      b =>
        ({
          jaw: ['jaw'],
          gaze: ['gaze'],
          lid: ['blink', 'squint', 'wide'],
          brow: ['browUp', 'browIn', 'browDown'],
          cheek: ['cheek'],
          nose: ['sneer'],
          mouth: ['smile', 'frown', 'stretch', 'round', 'teeth', 'press'],
        })[b.unit],
    ),
    ...shapes.list.map(s => s.unit),
  ]);
  if (has.has('mouth') && !jaw) has.delete('jaw');
  return {
    bones: out,
    shapes: shapes.list,
    whole: shapes.whole,
    has,
    E,
    eyes: [eye.l, eye.r].filter(Boolean),
    spot: eye.l && eye.r ? mix(eye.l, eye.r, 0.5) : add(head0, add(mul(Y, 0.05 * size), mul(F, 0.05 * size))),
    fwd: F,
    left: L,
    any: out.length + shapes.list.length + shapes.whole.length > 0,
  };
}
const depth = (par, i) => (par[i] < 0 ? 0 : 1 + depth(par, par[i])),
  tipOf = (b, F) => b.pts.reduce((a, p) => (dot(p, F) > dot(a, F) ? p : a), b.pts[0]);

// Punkte der Haut in Ruhe, die spürbar an einem dieser Knochen hängen, samt Anteil
function hides(X, want) {
  const out = new Map();
  if (!want.size) return out;
  const { g, W, par } = X,
    keep = (j, p, w) => {
      if (!out.has(j)) out.set(j, { P: [], w: [] });
      out.get(j).P.push(p);
      out.get(j).w.push(w);
    };
  g.nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    for (const p of g.meshes[n.mesh].primitives)
      try {
        const P = readAcc(X, p.attributes.POSITION);
        if (n.skin !== undefined && p.attributes.JOINTS_0 !== undefined) {
          const S = g.skins[n.skin],
            ib = readAcc(X, S.inverseBindMatrices),
            K = readAcc(X, p.attributes.JOINTS_0),
            V = readAcc(X, p.attributes.WEIGHTS_0);
          P.forEach((v, k) =>
            V[k].forEach((w, c) => {
              const j = S.joints[K[k][c]];
              if (w > 0.15 && want.has(j)) keep(j, mv(mm(W[j], ib[K[k][c]]), v), w);
            }),
          );
        } else {
          let j = i;
          while (j >= 0 && !want.has(j)) j = par[j];
          if (j >= 0) for (const v of P) keep(j, mv(W[i], v), 1);
        }
      } catch {
        // gepacktes Netz: dann ohne seine Haut
      }
  });
  return out;
}

// Formen der Netze mit ihrer Einheit
function shapesOf(X, see) {
  const { g, W } = X,
    all = [],
    whole = [];
  g.nodes.forEach((n, i) => {
    const m = g.meshes?.[n.mesh],
      names = m?.extras?.targetNames ?? [];
    names.forEach((name, k) => {
      const { text, side } = words(name),
        row = SHAPE.findIndex(([re]) => re.test(text)),
        total = WHOLE.find(([re]) => re.test(text));
      if (total) whole.push({ node: i, k, name, mood: total[1] });
      if (total || row < 0) return;
      let unit = SHAPE[row][1],
        dir;
      if (unit === 'gaze') dir = /(up|down|in|out)$/.exec(text)?.[1];
      // Eine Braue ohne Richtung im Namen: Es zählt, wohin sich die Punkte bewegen
      if (unit === 'browUp' && !/up|rais|hoch/.test(text)) {
        const d = moveOf(X, m, k, W[i]);
        if (d && see(d)[1] < 0) unit = 'browDown';
      }
      all.push({ node: i, k, name, unit, side, dir });
    });
  });
  // `aa` öffnet den Mund nur, wo es keine Form für den Kiefer gibt
  const jaw = all.some(q => q.unit === 'jaw'),
    list = [];
  for (const q of all) {
    if (q.unit === 'jaw2') {
      if (jaw) continue;
      q.unit = 'jaw';
    }
    // Von mehreren gleichwertigen je Netz und Seite gilt die erste
    if (
      list.some(
        o => o.node === q.node && o.unit === q.unit && o.dir === q.dir && (o.side === q.side || !o.side),
      )
    )
      continue;
    list.push(q);
  }
  return { list, whole };
}
function moveOf(X, m, k, w) {
  const s = [0, 0, 0];
  try {
    for (const p of m.primitives)
      for (const v of readAcc(X, p.targets[k].POSITION)) for (let c = 0; c < 3; c++) s[c] += v[c];
  } catch {
    return null;
  }
  return lin(w, s);
}

// Fehlt eine Einheit, übernimmt eine verwandte einen Teil
const INSTEAD = {
  browIn: [['browUp', 0.7]],
  browUp: [['browIn', 0.8]],
  squint: [['blink', 0.35]],
  stretch: [['smile', 0.25]],
  teeth: [['jaw', 0.12]],
  sneer: [['browDown', 0.25]],
  cheek: [['squint', 0.3]],
  round: [['jaw', 0.1]],
};
export function fit(R, u) {
  const o = { ...u };
  for (const [k, L] of Object.entries(INSTEAD))
    if (o[k] && !R.has.has(k))
      for (const [q, s] of L) if (R.has.has(q)) o[q] = Math.min(1, (o[q] ?? 0) + s * o[k]);
  return o;
}

// Gerechnete Lage des Gesichts in Ruhe des Kopfes. u: { l: Einheiten, r: Einheiten, mood: {name: k} }, e: Blick [links, oben] in Grad
export function pose(R, X, u, e = [0, 0]) {
  const mid = Object.fromEntries(Object.keys(u.l).map(k => [k, (u.l[k] + u.r[k]) / 2])),
    of = c => (c === 'l' ? u.l : c === 'r' ? u.r : mid),
    D = new Map();
  for (const b of R.bones) D.set(b.node, b.own(of(b.side), e));
  const w = new Map();
  for (const s of [...R.shapes, ...R.whole]) {
    let v = 0;
    if (s.mood) v = u.mood?.[s.mood] ?? 0;
    else if (s.unit === 'gaze') {
      // Nach innen und außen hängt vom Auge ab
      const x = s.side === 'r' ? -e[0] : e[0];
      v = { up: e[1] / 25, down: -e[1] / 25, out: x / 32, in: -x / 32 }[s.dir] ?? 0;
    } else v = of(s.side)[s.unit] ?? 0;
    if (!w.has(s.node)) w.set(s.node, new Map());
    w.get(s.node).set(s.k, clamp(v, 0, 1));
  }
  return { bones: D, weights: w };
}

// Spuren für die Datei: poses = Ergebnis von pose() je Bild
export function faceTracks(R, X, poses) {
  const { g, W, par } = X,
    out = [];
  for (const b of R.bones) {
    const P = par[b.node],
      WP = P < 0 ? X.root : W[P],
      inv = WP ? minv(WP) : null,
      n = g.nodes[b.node],
      own = n.matrix ? mrot(mm(inv ?? mat4({}), W[b.node])) : (n.rotation ?? QI),
      // Drehung im Raum des Elternknochens, über die ganzen Matrizen, denn manche Knochen sind gespiegelt
      inside = R => (WP ? mrot(mm(mm(inv, mat4({ rotation: R })), WP)) : R),
      k = inv ? Math.hypot(inv[0], inv[1], inv[2]) / Math.sqrt(3) : 1,
      T = poses.map(q => {
        const p = q.bones.get(b.node).p;
        return inv ? mv(inv, p) : p;
      });
    out.push({
      node: b.node,
      r: poses.map(q => qmul(inside(q.bones.get(b.node).R), own)),
      ...(T.some(
        t =>
          Math.hypot(...sub(t, T[0])) > 1e-6 * k ||
          Math.hypot(...sub(t, inv ? mv(inv, b.p) : b.p)) > 1e-6 * k,
      ) && { t: T, tol: 5e-5 * k }),
    });
  }
  for (const node of poses[0].weights.keys()) {
    const m = g.meshes[g.nodes[node].mesh],
      n = m.primitives[0].targets?.length ?? 0,
      rest = g.nodes[node].weights ?? m.weights ?? Array(n).fill(0),
      own = new Set(poses[0].weights.get(node).keys());
    out.push({ node, w: poses.map(q => rest.map((v, k) => (own.has(k) ? q.weights.get(node).get(k) : v))) });
  }
  return out;
}

// Vorschau: verschiebt die Punkte eines Netzes in Ruhe. mesh.src sagt, woher es stammt
export function facedMesh(R, X, mesh) {
  if (!mesh.src) return null;
  const { g, W, par } = X,
    { node, prim } = mesh.src,
    ids = new Set(R.bones.map(b => b.node)),
    up = i => {
      while (i >= 0 && !ids.has(i)) i = par[i];
      return i;
    },
    chain = i => {
      const L = [];
      for (let k = up(i); k >= 0; k = up(par[k])) L.push(k);
      return L.reverse();
    },
    S = g.nodes[node].skin === undefined ? null : g.skins[g.nodes[node].skin],
    hit = [],
    deltas = new Map();
  try {
    let turn = () => W[node];
    if (S && prim.attributes.JOINTS_0 !== undefined) {
      const K = readAcc(X, prim.attributes.JOINTS_0),
        V = readAcc(X, prim.attributes.WEIGHTS_0),
        ib = readAcc(X, S.inverseBindMatrices),
        A = S.joints.map(chain),
        M = S.joints.map((j, k) => mm(W[j], ib[k]));
      K.forEach((r, i) => {
        const L = r.map((j, c) => [A[j], V[i][c]]).filter(q => q[0].length && q[1] > 0);
        if (L.length) hit.push([i, L]);
      });
      turn = i => M[K[i][V[i].indexOf(Math.max(...V[i]))]];
    } else {
      const A = chain(node);
      if (A.length) mesh.pos.forEach((_, i) => hit.push([i, [[A, 1]]]));
    }
    for (const s of [...R.shapes, ...R.whole])
      if (s.node === node && prim.targets?.[s.k]?.POSITION !== undefined) {
        const L = [];
        readAcc(X, prim.targets[s.k].POSITION).forEach((v, i) => {
          if (Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) > 1e-7) L.push([i, lin(turn(i), v)]);
        });
        deltas.set(s.k, L);
      }
  } catch {
    return null;
  }
  if (!hit.length && !deltas.size) return null;
  const rest = new Map(R.bones.map(b => [b.node, b.p])),
    still = mesh.pos;
  return q => {
    const pos = [...still],
      go = (L, p) => {
        // Erst der Knochen selbst, dann seine Vorfahren
        for (let k = L.length - 1; k >= 0; k--) {
          const d = q.bones.get(L[k]);
          if (!d) continue;
          p = add(d.p, qrot(d.R, sub(p, rest.get(L[k]))));
        }
        return p;
      };
    for (const [k, L] of deltas) {
      const v = q.weights.get(node)?.get(k) ?? 0;
      if (v) for (const [i, d] of L) pos[i] = add(pos[i], mul(d, v));
    }
    for (const [i, L] of hit) {
      const p = pos[i];
      let s = p;
      for (const [A, w] of L) s = add(s, mul(sub(go(A, p), p), w));
      pos[i] = s;
    }
    return pos;
  };
}
