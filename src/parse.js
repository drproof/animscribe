// Zeilenformat -> Modell. Fehler nennen Zeile und Abhilfe.
import { faceLines, faceWord } from './face/clip.js';
import { fingerLine, shapeOf } from './fingers.js';
import { POSED } from './poses.js';
import { SLIDES, slides } from './touch.js';
import { WORDS } from './words.js';
import { parseExpect } from './expect.js';
import { SHAPES } from './shapes.js';
import { ACTS } from './acts.js';
import { BEASTS, BEAST_OPT, BEAST_GAITS, BEAST_GAIT_OPT, BEAST_GEN, WOLF } from './beast.js';
import { MARCH } from './march.js';
import { JOINTS, NAMINGS, GAIT_DEFAULT, GENERATORS } from './figure.js';
import { STYLE } from './style_data.js';

export class RigError extends Error {}
export const ANCH = {
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  left: [1, 0, 0],
  right: [-1, 0, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  center: [0, 0, 0],
  end: [0, 0, 0],
};
// Fertige Werkstoffe; eine eigene mat-Zeile gleichen Namens geht vor
export const MATS = {
  steel: { color: '#aab2bb', metal: 0.7, rough: 0.35 },
  iron: { color: '#39424e', rough: 0.6 },
  brass: { color: '#c9a24a', metal: 0.7, rough: 0.35 },
  copper: { color: '#b8693f', metal: 0.7, rough: 0.35 },
  red: { color: '#c8402f', rough: 0.5 },
  yellow: { color: '#e8a512', rough: 0.5 },
  green: { color: '#3f8a55', rough: 0.6 },
  blue: { color: '#2f6f9f', rough: 0.5 },
  white: { color: '#e8e4da', rough: 0.6 },
  black: { color: '#2b2d30', rough: 0.8 },
  wood: { color: '#b98a55', rough: 0.8 },
  glass: { color: '#9fc6d6', rough: 0.1 },
};
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const isNum = s => /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s ?? '');
const CH = { flex: 0, abd: 1, side: 1, twist: 2, turn: 2, x: 0, y: 1, z: 2, curl: 3, tip: 4, coil: 5 };

export const newClip = (name, ln) => ({
  name,
  dur: null,
  ln,
  fps: 30,
  tracks: [],
  holds: [],
  grips: [],
  pairs: [],
  drops: [],
  pins: [],
  loose: [],
  loop: false,
});
const WORD = /^([a-z]+)(?:\.([lr]))?(?::([\d.]+))?$/;
export function parse(src) {
  const m = {
    name: 'rig',
    mats: {},
    parts: [],
    weapons: [],
    figure: null,
    skins: [],
    clips: [],
    ok: [],
    ground: true,
  };
  let clip = null,
    ln = 0;
  const fail = s => {
    throw new RigError(`line ${ln}: ${s}`);
  };
  const vec = (s, n = 3) => {
    const v = (s ?? '').split(',');
    if (v.length !== n || !v.every(isNum))
      fail(`expected ${n} numbers "a,b${n > 2 ? ',c' : ''}", got "${s ?? ''}"`);
    return v.map(Number);
  };
  const place = s => {
    // x,y,z | name[.anker][+x,y,z]
    if (s?.[0] === '@') return { ...place(s.slice(1)), live: true };
    if (/^[-+.\d]/.test(s ?? '')) return { off: vec(s) };
    const q = /^([^+]+?)(?:\+(.+))?$/.exec(s ?? '');
    if (!q) fail(`missing position`);
    const i = q[1].lastIndexOf('.'),
      a = i > 0 && ANCH[q[1].slice(i + 1)] ? q[1].slice(i + 1) : null;
    return { ref: a ? q[1].slice(0, i) : q[1], anchor: a, off: q[2] ? vec(q[2]) : [0, 0, 0] };
  };
  const range = s => {
    const q = /^(-?[\d.]+)\.\.(-?[\d.]+)$/.exec(s ?? '');
    return q && isNum(q[1]) && isNum(q[2]) ? [+q[1], +q[2]] : null;
  };
  const keys = (tok, val) => {
    const k = [];
    let ease = 'smooth';
    for (const t of tok) {
      if (t === 'lin' || t === 'step' || t === 'smooth') {
        ease = t;
        continue;
      }
      const q = /^([\d.]+)(?:-([\d.]+))?:(.+)$/.exec(t);
      if (!q) fail(`bad key "${t}", use time:value or from-to:value`);
      const v = val(q[3]);
      k.push([+q[1], v]);
      if (q[2]) k.push([+q[2], v]);
    }
    if (!k.length) fail('no keys');
    for (let i = 1; i < k.length; i++) if (k[i][0] < k[i - 1][0]) fail('key times must ascend');
    return { k, ease };
  };
  const opts = (tok, spec) => {
    const o = {};
    if (isNum(tok[0]) && 'speed' in spec) tok = ['speed', ...tok];
    for (let i = 0; i < tok.length;) {
      const n = tok[i++];
      if (!(n in spec)) fail(`unknown "${n}", allowed: ${Object.keys(spec).join(' ')}`);
      o[n] = spec[n] === true ? true : spec[n](tok[i++]);
      if (n === 'style' && isNum(tok[i])) o.mood = num(tok[i++]);
    }
    return o;
  };
  const num = s => (isNum(s) ? +s : fail(`number expected, got "${s ?? ''}"`)),
    str = s => s ?? fail('missing value');
  const upper = s => {
    const value = num(s);
    if (value < 0 || value > 1) fail('upper 0..1');
    return value;
  };

  for (const raw of src.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    ln++;
    const line = raw.replace(/(^|\s)#(?![0-9a-fA-F]{6}\b).*$/, '').trim();
    if (!line) continue;
    const t = line.split(/\s+/),
      c = t[0];
    if (c === 'name') m.name = t.slice(1).join(' ');
    else if (c === 'ground') m.ground = t[1] !== 'off';
    else if (c === 'mat') {
      if (!/^#[0-9a-f]{6}$/i.test(t[2])) fail('use: mat name #rrggbb [metal 0..1] [rough 0..1]');
      m.mats[t[1]] = { color: t[2], ...opts(t.slice(3), { metal: num, rough: num }) };
    } else if (c === 'figure') {
      m.figure = opts(t.slice(1), {
        h: num,
        names: str,
        from: str,
        skin: str,
        top: str,
        pants: str,
        shoe: str,
        hair: str,
        fingers: num,
      });
      if (m.figure.names && !NAMINGS.includes(m.figure.names)) fail(`names: ${NAMINGS.join(' ')}`);
    } else if (c === 'beast') {
      if (m.figure) fail('only one figure or beast');
      if (t[1] !== 'from' && t[1] !== 'wolf' && !BEASTS.includes(t[1]))
        fail(`beast ${BEASTS.join('|')}|wolf or beast from FILE.glb`);
      const s = { fur: str, belly: str, dark: str, wing: str };
      for (const k in BEAST_OPT) s[k] = num;
      m.figure =
        t[1] === 'from'
          ? { beast: 'from', from: str(t[2]) }
          : { beast: t[1] === 'wolf' ? 'dog' : t[1], ...(t[1] === 'wolf' && WOLF), ...opts(t.slice(2), s) };
      for (const k in BEAST_OPT)
        if (m.figure[k] !== undefined && !(m.figure[k] > 0) && k !== 'wings') fail(`${k} must be > 0`);
      for (const k of ['fur', 'belly', 'dark', 'wing'])
        if (m.figure[k] && !/^#[0-9a-f]{6}$/i.test(m.figure[k])) fail(`${k} #rrggbb`);
    } else if (c === 'bone') {
      if (!m.figure?.from) fail('bone lines need "figure from" or "beast from" above');
      if (!t[2]) fail('use: bone JOINT NAME');
      (m.bones ??= {})[t[1]] = t.slice(2).join(' ');
    } else if (c === 'motions') {
      if (!m.figure || m.figure.beast) fail('motions needs a "figure" line above');
      if (t[1] !== 'from' || !t[2]) fail('use: motions from FILE.glb [all | NAME NAME ...]');
      (m.motions ??= []).push({ from: str(t[2]), take: t.slice(3), ln });
    } else if (c === 'tentacle') {
      const r = (t[2] ?? '').split(',').map(Number),
        p = { name: t[1], ln, tent: true, r: r.length === 1 ? [r[0], r[0] * 0.3] : r };
      if (r.length > 2 || !r.every(v => v > 0))
        fail(
          'use: tentacle NAME rBase[,rTip] from POS [via POS] to POS [< PARENT] [seg 12] [soft .5] [suckers] [mat M]',
        );
      if (m.parts.some(q => q.name === p.name)) fail(`name "${p.name}" duplicate`);
      for (let i = 3; i < t.length;) {
        const w = t[i++];
        if (w === 'from') p.at = place(t[i++]);
        else if (w === 'to') p.to = place(t[i++]);
        else if (w === 'via') p.via = place(t[i++]);
        else if (w === '<') p.parent = str(t[i++]);
        else if (w === 'seg' || w === 'soft') p[w] = num(t[i++]);
        else if (w === 'suckers') p.suckers = true;
        else if (w === 'mat') p.mat = str(t[i++]);
        else fail(`unknown "${w}" in tentacle`);
      }
      if (!p.at || !p.to) fail('tentacle needs from POS and to POS');
      if (p.seg !== undefined && !(p.seg >= 3 && p.seg <= 40 && p.seg % 1 === 0)) fail('seg 3..40');
      if (p.soft !== undefined && !(p.soft >= 0 && p.soft <= 2)) fail('soft 0..2');
      m.parts.push(p);
    } else if (c === 'ram') {
      if (t.length < 7) fail('use: ram NAME r PART x,y,z PART x,y,z [mat M]');
      const p = {
        name: t[1],
        ram: [num(t[2]), t[3], vec(t[4]), t[5], vec(t[6])],
        ln,
        ...opts(t.slice(7), { mat: str }),
      };
      if (m.parts.some(q => q.name === p.name)) fail(`name "${p.name}" duplicate`);
      m.parts.push(p);
      m.usesSteel = true;
    } else if (c === 'part' || c === 'bar') {
      // bar: Stange von Punkt zu Punkt, Drehpunkt am ersten
      const bar = c === 'bar',
        p = { name: t[1], shape: bar ? 'box' : t[2], ln };
      if (!SHAPES[p.shape]) fail(`unknown shape "${p.shape}", allowed: ${Object.keys(SHAPES).join(' ')}`);
      if (m.parts.some(q => q.name === p.name) || !p.name) fail(`name "${p.name}" missing or duplicate`);
      let i = 3;
      const n = SHAPES[p.shape].n;
      if (bar) {
        const w = vec(t[2], (t[2] ?? '').split(',').length > 1 ? 2 : 1);
        p.bar = w;
        i = 2 + 1;
      }
      p.dims = bar ? p.bar : n ? vec(t[i++], n) : [];
      if (p.dims.some(v => v <= 0)) fail('dimensions must be > 0');
      while (i < t.length) {
        const w = t[i++];
        if (bar && w === 'from') {
          p.at = place(t[i++]);
          if (t[i++] !== 'to') fail('use: bar NAME w[,d] from POS to POS');
          p.to = place(t[i++]);
          continue;
        }
        if (w === 'meshes') {
          if (p.shape !== 'gear') fail('meshes is for gears');
          p.meshes = str(t[i++]);
          continue;
        }
        if (w === '<') p.parent = str(t[i++]);
        else if (w === 'at') p.at = place(t[i++]);
        else if (w === 'pivot') {
          const v = t[i++];
          p.pivot = ANCH[v] ? v : vec(v);
        } else if (w === 'rot') p.rot = vec(t[i++]);
        else if (w === 'axis') p.axis = AX[t[i]] ? t[i++] : fail('axis x|y|z');
        else if (w === 'mat') p.mat = str(t[i++]);
        else if (w === 'hinge' || w === 'slide') {
          p.joint = w;
          p.jaxis =
            bar && t[i] === 'along'
              ? (i++, 'along')
              : AX[t[i]]
                ? [...AX[t[i++]]]
                : fail(`${w} needs axis x|y|z`);
          const r = range(t[i]);
          if (r) {
            p.lim = [r];
            i++;
          }
        } else if (w === 'ball') {
          p.joint = 'ball';
          if (isNum(t[i])) {
            const a = +t[i++];
            p.lim = [
              [-a, a],
              [-a, a],
              [-a, a],
            ];
          }
        } else if (w === 'free') p.joint = 'free';
        else
          fail(
            `unknown "${w}" in part${MATS[w] || m.mats[w] ? `, colour and material need "mat ${w}"` : ''}`,
          );
      }
      if (bar && !p.to) fail('use: bar NAME w[,d] from POS to POS');
      if (p.meshes && !p.joint && !p.parent) {
        p.joint = 'hinge';
        p.jaxis = [...AX[p.axis ?? 'y']];
      }
      m.parts.push(p);
    } else if (c === 'weapon') {
      if (!m.figure || m.figure.beast) fail('weapon needs a "figure" line above');
      const h = /^(?:hand\.)?([lr])$/.exec(t[2] ?? '');
      if (!h)
        fail(
          'use: weapon PART hand.r|hand.l [grip METRES] [hit METRES] [mass KG] [tilt 20] [roll 0] (model it upright: tip +y, edge +z; or PART = a node already in the character file)',
        );
      if (m.weapons.some(w => w.hand === h[1])) fail(`hand.${h[1]} already holds a weapon`);
      const w = {
        ...opts(t.slice(3), { grip: num, hit: v => (isNum(v) ? +v : v), mass: num, tilt: num, roll: num }),
        part: t[1],
        hand: h[1],
        ln,
      };
      if (w.mass !== undefined && !(w.mass > 0 && w.mass <= 40)) fail('mass 0..40 kg');
      if (Math.abs(w.tilt ?? 0) > 60) fail('tilt -60..60');
      m.weapons.push(w);
    } else if (c === 'mirror') {
      // alle .l-Teile nach .r spiegeln
      for (const p of m.parts.filter(p => p.name.endsWith('.l'))) {
        const f = s => (s?.endsWith('.l') ? s.slice(0, -2) + '.r' : s),
          nx = v => [-v[0], v[1], v[2]],
          sw = a => ({ left: 'right', right: 'left' })[a] ?? a,
          r = { ...p, name: f(p.name), parent: f(p.parent) };
        if (m.parts.some(q => q.name === r.name)) continue;
        if (p.ram) {
          r.ram = [p.ram[0], f(p.ram[1]), nx(p.ram[2]), f(p.ram[3]), nx(p.ram[4])];
          m.parts.push(r);
          continue;
        }
        if (p.via) r.via = { ref: f(p.via.ref), anchor: sw(p.via.anchor), off: nx(p.via.off) };
        if (p.at) r.at = { ref: f(p.at.ref), anchor: sw(p.at.anchor), off: nx(p.at.off) };
        if (p.to) r.to = { ref: f(p.to.ref), anchor: sw(p.to.anchor), off: nx(p.to.off) };
        if (p.meshes) r.meshes = f(p.meshes);
        if (p.rot) r.rot = [p.rot[0], -p.rot[1], -p.rot[2]];
        if (Array.isArray(p.pivot)) r.pivot = nx(p.pivot);
        else r.pivot = sw(p.pivot);
        if (p.jaxis === 'along') r.jaxis = 'along';
        else if (p.jaxis)
          r.jaxis = p.joint === 'slide' ? nx(p.jaxis) : [p.jaxis[0], -p.jaxis[1] || 0, -p.jaxis[2] || 0];
        m.parts.push(r);
      }
      for (const k of m.skins.filter(
        k => k.name.endsWith('.l') && k.of && !m.skins.some(q => q.name === k.name.slice(0, -1) + 'r'),
      ))
        m.skins.push({ ...k, name: k.name.slice(0, -1) + 'r', of: k.of.map(n => n.replace(/\.l$/, '.r')) });
    } else if (c === 'skin') {
      const i = t.indexOf('of');
      if (i < 0) fail('use: skin name [mat m] [blend .03] [cell .02] of part part ...');
      m.skins.push({
        name: t[1],
        ...opts(t.slice(2, i), { mat: str, blend: num, cell: num }),
        of: t.slice(i + 1),
        ln,
      });
    } else if (c === 'clip') {
      clip = {
        ...newClip(t[1], ln),
        autoDuration: (t[2] ?? 'auto') === 'auto',
        dur: (t[2] ?? 'auto') === 'auto' ? null : num(t[2]),
        fps: m.figure?.beast && isNum(t[2]) && num(t[2]) < 0.8 ? 60 : 30,
        ...opts(t.slice(3), { loop: true, fps: num }),
      };
      clip.fpsGiven = t.includes('fps');
      if (clip.dur !== null && !(clip.dur > 0 && clip.dur <= 120)) fail('duration must be 0..120 s');
      if (!(clip.fps >= 1 && clip.fps <= 120)) fail('fps 1..120');
      m.clips.push(clip);
    } else if (c === 'stance') {
      if (!m.figure || m.figure.beast) fail('stance needs a "figure" line above');
      m.stance = { hunch: 0, low: 0, guard: 0, ...opts(t.slice(1), { hunch: num, low: num, guard: num }) };
      if (
        Math.abs(m.stance.hunch) > 45 ||
        m.stance.low < 0 ||
        m.stance.low > 0.4 ||
        m.stance.guard < 0 ||
        m.stance.guard > 1
      )
        fail('stance hunch -45..45, low 0...4, guard 0..1');
    } else if (c === 'ok')
      for (const a of both(t[1] ?? '')) for (const b of both(t[2] ?? '')) m.ok.push([a, b]);
    else {
      if (!clip) fail(`unknown "${c}", or it belongs after a clip line`);
      if (c === 'turn' && isNum(t[2])) t.splice(2, 0, 'deg');
      if (m.figure?.beast && (c === 'gait' || BEAST_GEN[c])) {
        const g = {},
          O = c === 'gait' ? BEAST_GAIT_OPT : BEAST_GEN[c];
        if (c === 'gait' && !BEAST_GAITS.includes(t[1])) fail(`gait ${BEAST_GAITS.join('|')} for a beast`);
        for (const k in O) g[k] = O[k] === true ? true : num;
        if (c === 'gait') {
          g.travel = true;
          g.cycles = num;
          if (!['fly', 'hover'].includes(t[1])) g.turn = g.bank = num;
        }
        clip.gait = { kind: c === 'gait' ? t[1] : c, opt: opts(t.slice(c === 'gait' ? 2 : 1), g) };
      } else if (m.figure?.beast && (c === 'jump' || ACTS[c]))
        fail(`${c} is for the human figure; key the joints for a beast`);
      else if (c === 'gait') {
        if (!['walk', 'run', 'sneak', 'strafe'].includes(t[1])) fail('gait walk|run|sneak|strafe');
        const side = t[1] === 'strafe';
        if (side && !['left', 'right'].includes(t[2])) fail('gait strafe left|right');
        if (!m.figure) fail('gait needs a "figure" line');
        const g = {};
        for (const k in GAIT_DEFAULT) g[k] = num;
        if (t[1] === 'walk' || t[1] === 'run') {
          g.back = true;
          g.upper = upper;
        }
        if (t[1] === 'walk')
          g.style = v =>
            STYLE[v] || v === 'limp.l' || v === 'limp.r'
              ? v
              : fail(`style ${Object.keys(STYLE).join('|')}, limp.l or limp.r for the sore leg`);
        if (!side) g.turn = g.bank = num;
        clip.gait = {
          kind: t[1],
          opt: {
            ...opts(t.slice(side ? 3 : 2), { ...g, travel: true, cycles: num }),
            ...(side && { word: t[2] }),
          },
        };
      } else if (c === 'idle' || c === 'jump') {
        if (!m.figure) fail(`${c} needs a "figure" line`);
        const g = {};
        for (const k in GENERATORS[c]) g[k] = num;
        if (c === 'idle') g.upper = upper;
        clip.gait = { kind: c, opt: opts(t.slice(1), g) };
      } else if (ACTS[c]) {
        if (!m.figure) fail(`${c} needs a "figure" line`);
        // `strike fist.l at Bag` sagt dasselbe wie `strike hand l at Bag`
        const fist = c === 'strike' && t.findIndex(x => /^(fist|hand|palm)\.[lr]$/.test(x));
        if (fist > 0) t.splice(fist, 1, 'hand', t[fist].at(-1));
        const A = ACTS[c],
          w = A.words.includes(t[1]) ? t[1] : null,
          g = {};
        for (const k in A.opt) g[k] = num;
        if (A.hand) g.hand = v => (v === 'l' || v === 'r' ? v : fail('hand l|r'));
        if (A.at) Object.assign(g, { at: place, impact: num, through: true, stop: true, bounce: true });
        if (A.words.length && t[1] && !w && !(t[1] in g)) fail(`${c} ${A.words.join('|')}`);
        clip.gait = { kind: c, ln, opt: { ...opts(t.slice(w ? 2 : 1), g), ...(w && { word: w }) } };
        const { at, through, stop, bounce } = clip.gait.opt;
        if (c === 'strike' && (at || clip.gait.opt.impact || m.weapons.length) && !clip.fpsGiven)
          clip.fps = 60; // der Treffer dauert nur einen Augenblick
        if ((through || stop || bounce) && !at) fail('through, stop and bounce need "at PART" or "at x,y,z"');
        if (!!through + !!stop + !!bounce > 1) fail('use one of through, stop, bounce');
      } else if (c === 'chain') {
        const use = 'use: chain CLIP [SECONDS] CLIP [SECONDS] ... CLIP [brake 1] [fit]';
        clip.chain = { L: [], ln, blend: 1, brake: 1 };
        if (t.includes('fit') && !m.clips.some(q => q.name === 'fit')) {
          clip.chain.fit = true;
          t.splice(t.indexOf('fit'), 1);
        }
        const bl = t.indexOf('blend');
        if (bl > 0) {
          clip.chain.blend = +t[bl + 1];
          if (!(clip.chain.blend >= 0.4 && clip.chain.blend <= 3))
            fail('chain ... blend .4..3 (1 = natural, .6 = snappy)');
          t.splice(bl, 2);
        }
        const br = m.clips.some(q => q.name === 'brake') ? -1 : t.indexOf('brake');
        if (br > 0) {
          clip.chain.brake = +t[br + 1];
          if (!(clip.chain.brake >= 0 && clip.chain.brake <= 1.5))
            fail('chain ... brake 0..1.5 (1 = slows down over the last two steps, 0 = stops at once)');
          t.splice(br, 2);
        }
        for (let i = 1; i < t.length; i++) {
          const x = t[i],
            E = clip.chain.L.at(-1),
            pos = y => (/^-?[\d.]+,-?[\d.]+$/.test(y ?? '') ? y.split(',').map(Number) : null);
          if (E && x === 'to') {
            E.to = [];
            const part = !pos(t[i + 1]) && t[++i];
            if (part) E.to.push(part);
            else while (pos(t[i + 1])) E.to.push(pos(t[++i]));
            if (!E.to.length || part === undefined) fail('use: ... Walk to X,Z [X,Z ...] or Walk to PART');
            continue;
          }
          if (E && x === 'face') {
            const y = t[++i];
            if (y === undefined) fail('face DEGREES|PART (0 = +z, 90 = +x)');
            E.face = /^-?[\d.]+$/.test(y) ? +y : y;
            continue;
          }
          if (E?.to && x === 'gap') {
            E.gap = num(t[++i]);
            continue;
          }
          const v = /^[\d.]+$/.test(x) && clip.chain.L.length && clip.chain.L.at(-1).s === null;
          if (v) clip.chain.L.at(-1).s = +x;
          else clip.chain.L.push({ n: x, s: null });
        }
        if (clip.chain.L.length < 2) fail(use);
        if (clip.loop) fail('a chain plays once, remove loop');
      } else if (c === 'bridge') {
        const q = t.slice(1).map(x => /^([^@]+)(?:@([\d.]+))?$/.exec(x));
        if (q.length !== 2 || !q.every(Boolean)) fail('use: bridge FROMCLIP[@time] TOCLIP[@time]');
        if (clip.loop) fail('a bridge plays once, remove loop');
        clip.bridge = {
          a: q[0][1],
          b: q[1][1],
          tA: q[0][2] === undefined ? null : +q[0][2],
          tB: q[1][2] === undefined ? null : +q[1][2],
          ln,
        };
      } else if (c === 'poses') {
        // Tabelle aus Schlüsselposen: Kopfzeile mit den Spalten, darunter je Zeile Zeit und Werte
        if (!m.figure || m.figure.beast) fail('poses needs a two-legged "figure" line above');
        if (clip.poses) fail('one poses table per clip');
        const f = t.indexOf('fill'),
          fill = f > 0 ? num(t[f + 1]) : 1;
        if (f > 0) t.splice(f, 2);
        if (!(fill >= 0 && fill <= 2)) fail('fill 0..2 (0 = only what the table says)');
        const styleAt = t.indexOf('style');
        const style = styleAt < 0 ? 'natural' : t.splice(styleAt, 2)[1];
        if (!['natural', 'urgent', 'weary', 'steady'].includes(style))
          fail('poses style natural|urgent|weary|steady');
        clip.poses = { style, cols: t.slice(1), rows: [], steps: [], fill, ln };
        if (!clip.fpsGiven) clip.fps = 60;
      } else if (clip.poses && isNum(c)) {
        const row = { t: +c, ln, v: {} },
          nums = (k, s) => {
            const v = s.split(',').map(x => (isNum(x) ? +x : fail(`${k}: numbers like 3,33,0, got "${s}"`)));
            if (POSED.test(k)) row.v[k] = v;
            else (row.more ??= []).push([k, v]);
          };
        const previous = clip.poses.rows.at(-1);
        // Zwei Zeilen zur selben Zeit: Vorher lief das bis in den Löser und endete dort mit einem Fehler ohne Zeile
        if (previous && row.t === previous.t)
          fail(
            `duplicate pose time ${row.t}s (line ${previous.ln}): merge the two rows or give the second a later time`,
          );
        if (row.t < 0 || row.t < (previous?.t ?? 0)) fail('times must ascend');
        let col = 0;
        for (const x of t.slice(1)) {
          const q = /^([a-z][\w.]*)(\+?)=(.+)$/.exec(x);
          if (/^(mood|eyes|mouth)$/.test(q?.[1] ?? '') && !q[2]) {
            faceWord(row, q[1], q[3], { fail, place, num });
            continue;
          }
          const digits = /^fingers\.(l|r|lr)$/.exec(q?.[1] ?? '');
          if (digits && !q[2]) {
            for (const c of digits[1]) (row.fingers ??= {})[c] = shapeOf(q[3], fail);
            continue;
          }
          // `hand.r+=0,10,5` kommt zu dem dazu, was Worte, Haltung oder Bewegung an der Stelle ergeben
          const on = /^(hand|knee|support|kneel)\.(l|r|lr)$/.exec(q?.[1] ?? '');
          if (on && !q[2] && /^[A-Za-z]/.test(q[3])) {
            // Kontakt statt Zahlen: hand.l=floor, knee.r=floor, hand.r=chest, support.l=Table
            const limb = { support: 'hand', kneel: 'knee' }[on[1]] ?? on[1],
              [, to, at] = /^([^:]+)(?::(.+))?$/.exec(q[3]),
              xz = at?.split(',').map(x => (isNum(x) ? +x : fail(`${q[1]}: use ${to}:X,Z in cm`)));
            if (xz && (!(to === 'floor' || slides(to)) || xz.length !== 2))
              fail(
                `${q[1]}: a place in cm goes with floor:X,Z or on the body with ${SLIDES.join(' ')}:X,Y (X to the figure's left, Y up)`,
              );
            if (limb === 'knee' && to !== 'floor') fail(`${q[1]}=floor is the only place for a knee`);
            for (const c of on[2]) {
              (row.on ??= {})[`${limb}.${c}`] = { to, at: xz };
            }
            if (on[1] !== limb) (row.words ??= []).push({ word: on[1], side: on[2][0], k: 1 });
          } else if (q?.[2]) {
            if (!POSED.test(q[1]) || /^(at|face)$/.test(q[1]))
              fail(`${q[1]}+= works for hips chest head hand.r hand.l`);
            (row.plus ??= {})[q[1]] = q[3]
              .split(',')
              .map(x => (isNum(x) ? +x : fail(`${q[1]}+=: numbers like 0,10,5`)));
          } else if (q) nums(q[1], q[3]);
          else if (x === 'hold') row.hold = true;
          else if (x === 'same') row.same = true;
          else if (WORD.test(x) && (row.name || WORD.exec(x)[1] in WORDS)) {
            const [, word, side, k] = WORD.exec(x);
            if (!(word in WORDS)) fail(`"${x}" is no pose word: ${Object.keys(WORDS).join(' ')} hold`);
            (row.words ??= []).push({ word, side: side ?? 'r', k: k === undefined ? 1 : +k });
            const part = WORDS[word].on;
            for (const c of part ? (side ?? (part === 'knee' ? 'lr' : 'r')) : '')
              (row.on ??= {})[`${part}.${c}`] ??= { to: 'floor' };
          } else if (/^[A-Za-z]/.test(x) && !row.name && !col) row.name = x;
          else {
            const k =
              clip.poses.cols[col++] ?? fail(`more values than columns: poses ${clip.poses.cols.join(' ')}`);
            if (!/^[.-]$/.test(x)) nums(k, x);
          }
        }
        for (const [k, v] of row.more ?? []) {
          // grip.r=.6 schließt die Finger, dieselbe Zeile wie sonst auch
          const [n, ch] = /^grip\.(l|r|lr)$/.test(k) ? [k, 'x'] : split(k);
          if (!ch)
            fail(
              `"${k}" is no column: hips chest head hand.r hand.l elbow.r elbow.l or a joint like arm.r.twist, grip.r`,
            );
          for (const e of both(n)) {
            let T = clip.tracks.find(T => T.posed && T.node === e && T.ch === ch);
            if (!T)
              clip.tracks.push(
                (T = {
                  type: 'key',
                  node: e,
                  ch,
                  plus: true,
                  posed: true,
                  // Eine Zeile ohne diese Spalte hat dort nichts Eigenes, auch die Zeilen davor. Finger bleiben, wie die Haltung sie zeigt
                  k: clip.poses.rows.map(r => [r.t, n.startsWith('grip') ? v : v.map(() => 0)]),
                  ...(n.startsWith('grip') && { w: clip.poses.rows.map(r => [r.t, [0]]) }),
                  ease: 'smooth',
                  ln,
                }),
              );
            T.k.push([row.t, v]);
            T.w?.push([row.t, [1]]);
          }
        }
        for (const T of clip.tracks) {
          if (!T.posed || T.k.at(-1)[0] === row.t) continue;
          const last = T.k.at(-1)[1];
          T.k.push([row.t, row.hold || T.w ? last : last.map(() => 0)]);
          T.w?.push([row.t, row.hold ? T.w.at(-1)[1] : [0]]);
        }
        // Wer auf einem Knie kniet, legt die andere Hand auf das vordere, wenn sie nichts anderes zu tun hat
        const down =
            (row.words ?? []).some(w => w.word === 'kneel') && ['l', 'r'].filter(c => row.on[`knee.${c}`]),
          front = down?.length === 1 && (down[0] === 'l' ? 'r' : 'l');
        if (
          front &&
          !row.v[`hand.${front}`] &&
          !row.plus?.[`hand.${front}`] &&
          !row.on[`hand.${front}`] &&
          !m.weapons?.some(w => w.hand === front) &&
          !row.words.some(w => WORDS[w.word].hand)
        )
          if (row.on[`hand.${down[0]}`]?.to === 'floor' || row.words.some(w => w.word === 'bow' && w.k > 1))
            // Wer sich dabei aufstützt oder tief vorbeugt, kommt mit der Schulter so tief, dass die andere Hand neben dem Bein besser liegt.
            // Auf dem Knie wäre sie zwischen Brust und Schenkel eingeklemmt
            row.beside = front;
          else row.on[`hand.${front}`] = { to: `knee.${front}`, auto: true };
        // `hold` hält auch, was aufliegt
        if (row.hold)
          for (const [k, v] of Object.entries(clip.poses.rows.at(-1)?.on ?? {}))
            if (!row.v[k]) (row.on ??= {})[k] ??= v;
        clip.poses.rows.push(row);
      } else if (fingerLine(clip, t, ln, fail)) {
        // fingers.r fist
      } else if (faceLines(clip, t, ln, { fail, place, num })) {
        // mood, eyes, mouth, say, face off
      } else if (c === 'stab') {
        // Die Klinge fährt gerade hinein, steckt von a bis b und fährt gerade wieder heraus
        const q = /^([\d.]+)-([\d.]+):(.+)$/.exec(t[2] ?? '');
        if (!q || !/\.tip$/.test(t[1]) || !(+q[2] > +q[1]))
          fail('use: stab WEAPON.tip FROM-TO:POS [aim x,y,z] [body 0..1]');
        clip.tracks.push({
          type: 'ik',
          stab: true,
          end: place(t[1]),
          ...keys([t[2]], place),
          ...opts(t.slice(3), { aim: vec, body: num }),
          ln,
        });
      } else if (c === 'step') {
        // step foot.r .25-.64:X,Z[,TURN] ... [up CM]
        if (!clip.poses) fail('step belongs under a poses table');
        const use = 'use: step foot.l|foot.r FROM-TO:X,Z[,TURN] ... [up CM], or FROM-TO:start[+X,Z]';
        if (!/^foot\.[lr]$/.test(t[1] ?? '')) fail(use);
        const i = t.indexOf('up'),
          up = i > 0 ? num(t[i + 1]) : undefined;
        for (const x of t.slice(2, i > 0 ? i : undefined)) {
          const q = /^([\d.]+)-([\d.]+):(.+)$/.exec(x) ?? fail(use),
            home = /^start(?:\+(-?[\d.]+),(-?[\d.]+))?$/.exec(q[3]),
            by = home?.[1] ? [+home[1], +home[2]] : undefined,
            to = home ? null : q[3].split(',').map(v => (isNum(v) ? +v : fail(use)));
          if (!(+q[2] > +q[1]) || (to && (to.length < 2 || to.length > 3))) fail(use);
          clip.poses.steps.push({ foot: t[1], a: +q[1], b: +q[2], to, by, up, ln });
        }
      } else if (c === 'motion') {
        if (!m.figure || m.figure.beast || !(m.figure.from || m.motions))
          fail('motion needs "figure from FILE.glb" with animations in it, or "motions from FILE.glb"');
        if (clip.motion) fail('one motion per clip');
        clip.motion = {
          name: t[1] ?? fail('use: motion NAME [cycles n] [travel] [steady]'),
          cycles: 1,
          ...opts(t.slice(2), { cycles: num, travel: true, steady: true, tempo: num }),
          ln,
        };
        if (clip.motion.tempo !== undefined && !(clip.motion.tempo >= 0.2 && clip.motion.tempo <= 5))
          fail('tempo .2..5');
        if (!(clip.motion.cycles >= 1 && clip.motion.cycles % 1 === 0)) fail('cycles 1, 2, 3 ...');
      } else if (c === 'calm') {
        // `calm 0-.4 [1]`: Rucke der fertigen Bewegung in dieser Zeit glätten
        const r = /^(\d*\.?\d+)-(\d*\.?\d+)$/.exec(t[1] ?? '');
        if (!r || !(+r[2] > +r[1]) || (t[2] !== undefined && !(+t[2] > 0 && +t[2] <= 3)))
          fail('use: calm FROM-TO [STRENGTH 1, up to 3], below `motion`');
        if (!clip.motion) fail('calm smooths a finished motion: write `motion NAME` first');
        (clip.calm ??= []).push({ a: +r[1], b: +r[2], k: +(t[2] ?? 1), ln });
      } else if (c === 'end') {
        // `end stand` oder `end CLIP`: läuft am Schluss in den Stand oder in die erste Haltung eines anderen Clips
        if (!t[1] || (t[2] !== undefined && !(+t[2] >= 0.1 && +t[2] <= 10)))
          fail('use: end stand [SECONDS] or end CLIP [SECONDS]');
        clip.end = { to: t[1], s: t[2] === undefined ? 0.6 : +t[2], ln };
      } else if (c === 'expect') {
        (clip.expect ??= []).push({ ...parseExpect(t.slice(1), { fail, place, both }), ln });
      } else if (c === 'over') {
        if (!t[1]) fail('use: over PART (with a motion that climbs or vaults)');
        if (clip.climb) fail('one `over` per clip, put two clips into a chain');
        clip.climb = { part: t[1], ln };
      } else if (c === 'pace') {
        clip.pace = { ...keys(t.slice(1), s => [num(s)]), ln };
        const K = clip.pace.k;
        for (let i = 1; i < K.length; i++)
          if (K[i][1][0] < K[i - 1][1][0] || K[i][0] === K[i - 1][0])
            fail('pace CLIPTIME:MOTIONTIME ... both must ascend');
      } else if (c === 'runs') {
        // Eigene Tasten auf der Stelle: so schnell läuft der Boden unter der Figur durch
        clip.runs = num(t[1]);
        if (!(Math.abs(clip.runs) <= 40)) fail('runs METRES_PER_SECOND');
      } else if (c === 'natural') {
        if (!m.figure) fail('natural is for a figure or beast; use loose for parts');
        clip.natural = t[1] === undefined ? 1 : num(t[1]);
        if (!(clip.natural >= 0 && clip.natural <= 2)) fail('natural 0..2');
      } else if (c === 'march') {
        let i = 2;
        const feet = [];
        while (t[i] && !(t[i] in MARCH) && t[i] !== 'travel') feet.push(...both(t[i++]));
        if (!t[1] || feet.length < 2)
          fail('use: march BODY FOOT FOOT ... [stride m] [lift m] [weight 1] [duty .6] [sway 1] [adaptive 1 dynamic 1 continuous 1 workspace 1] [travel]');
        clip.march = {
          body: t[1],
          feet,
          ln,
          opt: opts(t.slice(i), {
            ...Object.fromEntries(Object.keys(MARCH).map(k => [k, num])),
            travel: true,
          }),
        };
      } else if (c === 'loose') {
        let i = 1;
        const L = [];
        while (t[i] && !['soft', 'hang', 'swing'].includes(t[i])) L.push(...both(t[i++]));
        if (!L.length) fail('use: loose PART ... [soft .5] [hang]');
        const g = opts(t.slice(i), { soft: num, hang: true });
        for (const n of L) clip.loose.push({ part: n, soft: 0.5, ...g, ln });
      } else if (c === 'bodyik') {
        if (t.length !== 2 || clip.bodyIK) fail('use once: bodyik BOX');
        clip.bodyIK = { part: t[1], ln };
      } else if (c === 'plant') clip.tracks.push({ type: 'plant', of: t.slice(1).flatMap(both), ln });
      else if (c === 'wave') {
        const g = opts(t.slice(2), { amp: num, rate: num, waves: num, side: true, both: true });
        for (const e of both(t[1] ?? fail('use: wave NAME [amp 15] [rate 1] [waves 1] [side|both]')))
          clip.tracks.push({ type: 'wave', node: e, amp: 15, rate: 1, waves: 1, ...g, ln });
      } else if (c === 'wrap') {
        let i = 3;
        const ks = [];
        while (t[i] && /^[\d.]+(-[\d.]+)?:|^(lin|step|smooth)$/.test(t[i])) ks.push(t[i++]);
        clip.tracks.push({
          type: 'wrap',
          node: str(t[1]),
          part: str(t[2]),
          ...keys(ks, s => (isNum(s) ? [+s] : fail('use: wrap NAME PART time:turns ...'))),
          ...opts(t.slice(i), { fade: num }),
          ln,
        });
      } else if (c === 'grab') {
        // ein ganzer Griff in einer Zeile: heranreichen, von innen nach aussen umschlingen, anheben, absetzen, loslassen
        const q = /^([\d.]+)-([\d.]+)$/.exec(t[3] ?? ''),
          use = 'use: grab TENTACLE PART from-to [lift .4] [to POS] [turns n] [snake 1.2] [keep]';
        if (/^(hands|hand\.lr)$/.test(t[1] ?? '')) {
          // Beide Hände: der Körper geht in die Knie, die Hände fassen die Seiten, die Figur trägt es vor dem Bauch
          const way =
              'use: grab hands PART from-to [to POS] [look 0], or: grab hands PART [from-to] throw to POS|PART or throw power M/S',
            own = m.parts.find(p => p.name === t[2]) ?? fail(`grab: "${t[2]}" not defined above`);
          if (own.joint !== 'free' || own.parent)
            fail(`grab hands: ${t[2]} must be a free part without parent`);
          if (t.includes('throw')) {
            // Werfen: Fehlen die Zeiten, liest sie das Werkzeug aus dem fertigen Clip oder nimmt übliche
            const { to, power, look, high } = opts(t.slice(q ? 4 : 3), {
              throw: true,
              high: true,
              to: place,
              power: num,
              look: num,
            });
            if (!to === !power || power <= 0)
              fail('throw needs a target or a speed: `to 0,0,3`, `to PART` or `power 5`');
            if (q && !(+q[2] > +q[1] + 0.6)) fail('grab ... throw: lift and throw need at least 0.6s');
            const h = {
              part: t[2],
              t0: q ? +q[1] : clip.motion ? null : 1.05,
              t1: q ? +q[2] : clip.motion ? null : 2.5,
              aim: to,
              power,
              high,
              throws: true,
              reach: true,
              eye: false,
              ln,
            };
            clip.pairs.push(h);
            for (const by of ['hand.l', 'hand.r'])
              clip.grips.push({ part: t[2], by, fixed: true, both: true, pair: h, ln });
            continue;
          }
          if (!q || !(+q[2] > +q[1] + 0.5)) fail(way);
          const { to, look } = opts(t.slice(4), { to: vec, look: num });
          if (!to && +q[2] < clip.dur)
            fail(
              `grab hands: say where it goes, \`to x,y,z\`, or hold it to the end of the clip (${clip.dur}s)`,
            );
          const pair = { part: t[2], t0: +q[1], t1: +q[2], to, reach: true, ln };
          clip.pairs.push({ ...pair, eye: look !== 0 && place(t[2]) });
          for (const by of ['hand.l', 'hand.r'])
            clip.grips.push({ ...pair, by, fixed: true, reach: false, both: true });
          continue;
        }
        if (/^hand\.[lr]$/.test(t[1] ?? '')) {
          // Hand: hinreichen, Finger schließen, halten, an `to` abstellen oder fallen lassen
          if (!q || !(+q[2] > +q[1])) fail('use: grab hand.r PART from-to [to POS] [level 1|0] [look 0]');
          const { to, look, level } = opts(t.slice(4), { to: vec, look: num, level: num });
          const g = {
              part: t[2],
              by: t[1],
              t0: +q[1],
              t1: +q[2],
              reach: true,
              to,
              level,
              eye: look !== 0 && place(t[2]),
              ln,
            },
            own = m.parts.find(p => p.name === t[2]) ?? fail(`grab: "${t[2]}" not defined above`);
          if (own.joint !== 'free' || own.parent) {
            // Griff, Geländer, Hebel: Die Hand hält sich daran fest und geht mit, wenn er sich bewegt
            if (to) fail(`grab ... to: ${t[2]} is not free, the hand can only hold on to it`);
            clip.grips.push({ ...g, fixed: true });
            continue;
          }
          clip.holds.push(g);
          if (!to && !(+q[2] >= clip.dur)) clip.drops.push({ part: t[2], by: t[1], t: +q[2], ln });
          continue;
        }
        if (!q) fail(use);
        const g = {
            lift: 0.4,
            ...opts(t.slice(4), { lift: num, to: vec, turns: num, snake: num, keep: true }),
          },
          live = g.snake !== 0 && +q?.[2] - +q?.[1] >= 3.5,
          r3 = v => Math.round(v * 1e3) / 1e3,
          a = +q[1],
          D = +q[2] - a,
          at = u => a + u * D,
          part = m.parts.find(p => p.name === t[2]) ?? fail(`"${t[2]}" not defined above`);
        if (part.joint !== 'free') fail(`grab: ${t[2]} must be a free part`);
        if (g.to && (part.at?.ref || part.at?.anchor))
          fail('grab ... to needs the part placed by plain numbers');
        if (D < 2) fail('grab needs at least 2 seconds');
        const from = clip.at?.[t[2]] ?? part.at?.off ?? [0, 0, 0],
          mv = g.to ? g.to.map((v, i) => v - from[i]) : [0, 0, 0];
        if (g.to) (clip.at ??= {})[t[2]] = g.to;
        const put = (ch, ks) =>
            clip.tracks.push({
              type: 'key',
              node: t[2],
              ch,
              plus: clip.tracks.some(k => k.type === 'key' && k.node === t[2] && k.ch === ch),
              ...keys(
                ks.map(([u, v]) => `${r3(at(u))}:${r3(v)}`),
                s => [+s],
              ),
              ln,
            }),
          end = g.keep
            ? []
            : live
              ? [
                  [0.79, 1],
                  [0.91, 0],
                ]
              : [
                  [0.76, 1],
                  [0.9, 0],
                ];
        clip.tracks.push({
          type: 'wrap',
          node: str(t[1]),
          part: t[2],
          hook: true,
          max: g.turns && Math.abs(g.turns),
          dirn: g.turns && Math.sign(g.turns),
          fade: r3((live ? 0.1 : 0.16) * D),
          ...(live && { fadeOut: r3(0.16 * D), live: { a, D, amp: g.snake ?? 1.2, keep: g.keep } }),
          ...keys(
            [
              ...(live
                ? [
                    [0.27, 0],
                    [0.45, 1],
                  ]
                : [
                    [0.16, 0],
                    [0.36, 1],
                  ]),
              ...end,
            ].map(([u, v]) => `${r3(at(u))}:${v}`),
            s => [+s],
          ),
          ...(g.keep && { stay: true }),
          ln,
        });
        if (live) {
          // Last mit Gewicht: anrucken, nachgeben, dann mit Schwung anheben, pendeln und weich absetzen
          const h = g.lift + Math.max(0, mv[1]),
            k = Math.min(0.03, 0.12 * g.lift),
            y0 = [
              [0.47, 0],
              [0.495, k],
              [0.525, k * 0.35],
              [0.62, h * 1.05],
              [0.67, h],
            ],
            sw = 1 - Math.min(0.5, Math.abs(g.lift) * 0.1);
          put(
            'y',
            g.keep
              ? [...y0.slice(0, 3), [0.72, (g.lift + mv[1]) * 1.04], [0.8, g.lift + mv[1]]]
              : [...y0, [0.7, h * 0.97], [0.77, mv[1] + 0.02 * h], [0.795, mv[1]]],
          );
          if (mv[0])
            put('x', [
              [0.57, 0],
              [0.74, mv[0]],
            ]);
          if (mv[2])
            put('z', [
              [0.57, 0],
              [0.74, mv[2]],
            ]);
          for (const [c, x] of [
            ['rz', 1],
            ['rx', -0.7],
          ])
            put(c, [
              [0.475, 0],
              [0.5, 2.5 * x],
              [0.53, -1.5 * x],
              [0.585, 7 * x * sw],
              [0.64, -5 * x * sw],
              [0.69, 4 * x * sw],
              [0.735, -2 * x * sw],
              [0.77, 0],
            ]);
        } else if (g.keep)
          put('y', [
            [0.38, 0],
            [0.7, g.lift + mv[1]],
          ]);
        else
          put('y', [
            [0.38, 0],
            [0.52, g.lift + Math.max(0, mv[1])],
            [0.62, g.lift + Math.max(0, mv[1])],
            [0.75, mv[1]],
          ]);
        if (!live && mv[0])
          put('x', [
            [0.46, 0],
            [0.68, mv[0]],
          ]);
        if (!live && mv[2])
          put('z', [
            [0.46, 0],
            [0.68, mv[2]],
          ]);
      } else if (c === 'pin') clip.pins.push({ a: place(t[1]), b: place(t[2]), ln });
      else if (c === 'hold') {
        const q = /^([\d.]+)-([\d.]+)$/.exec(t[3] ?? '');
        if (!q || (t[4] && t[4] !== 'drop')) fail('use: hold PART HOLDER from-to [drop]');
        clip.holds.push({ part: t[1], by: t[2], t0: +q[1], t1: +q[2], ln });
        if (t[4]) clip.drops.push({ part: t[1], by: t[2], t: +q[2], ln });
      } else if (c === 'drop') {
        if (!t[1] || !isNum(t[2])) fail('use: drop PART time (falls from there onto whatever is below)');
        clip.drops.push({ part: t[1], t: +t[2], ln });
      } else if (c === 'look') {
        if (!m.figure) fail('look is for a figure or beast');
        let i = 1;
        const ks = [];
        while (t[i] && /^[\d.]+(-[\d.]+)?:/.test(t[i])) ks.push(t[i++]);
        if (!ks.length) fail('use: look from-to:PART|x,y,z|DEGREES[,UP] ... [fade .5] [body 1]');
        clip.tracks.push({
          type: 'look',
          ...keys(ks, v => (/^-?[\d.]+(,-?[\d.]+)?$/.test(v) ? { deg: v.split(',').map(Number) } : place(v))),
          ...opts(t.slice(i), { fade: num, body: num }),
          ln,
        });
      } else if (c === 'ik') {
        let i = 2;
        const ks = [];
        while (t[i] && /^[\d.]+(-[\d.]+)?:|^(lin|step|smooth)$/.test(t[i])) ks.push(t[i++]);
        for (const e of both(t[1]))
          clip.tracks.push({
            type: 'ik',
            end: place(e),
            ...keys(ks, place),
            ...opts(t.slice(i), {
              aim: vec,
              face: vec,
              pole: vec,
              from: str,
              fade: num,
              body: num,
              lock: true,
            }),
            ln,
          });
      } else if (t[1] === '=') {
        const plus = c[0] === '+',
          [q, ch] = split(plus ? c.slice(1) : c);
        for (const n of both(q))
          clip.tracks.push({ type: 'expr', node: n, ch, plus, src: t.slice(2).join(' '), ln });
      } else {
        const plus = c[0] === '+',
          [n, ch] = split(plus ? c.slice(1) : c);
        const ks = keys(t.slice(1), s =>
          s.split(',').map(v => (isNum(v) ? +v : fail(`number expected, got "${v}"`))),
        );
        const w = ks.k[0][1].length;
        if (ks.k.some(k => k[1].length !== w)) fail('keys differ in value count');
        for (const e of both(n)) clip.tracks.push({ type: 'key', node: e, ch, plus, ...ks, ln });
      }
    }
  }
  function both(n) {
    return n.endsWith('.lr') ? [n.slice(0, -1), n.slice(0, -2) + 'r'] : [n];
  }
  function split(s) {
    const i = s.lastIndexOf('.'),
      e = s.slice(i + 1);
    return i > 0 && (e in CH || e === 'pos' || e === 'rot') ? [s.slice(0, i), e] : [s, null];
  }
  for (const p of m.parts) if (p.suckers) m.mats.sucker ??= { color: '#e9c9b6', rough: 0.6 };
  for (const p of [...m.parts, ...m.skins])
    if (p.mat && !m.mats[p.mat] && MATS[p.mat]) m.mats[p.mat] = { ...MATS[p.mat] };
  if (m.usesSteel) m.mats.steel ??= { ...MATS.steel };
  for (const p of m.parts)
    if (p.meshes) {
      m.ok.push([p.name, p.meshes]);
      let q = p;
      while (q && !q.joint) q = m.parts.find(x => x.name === q.parent); // fest auf einer drehbaren Welle: die Welle dreht, sonst das Rad selbst
      if (q?.joint !== 'hinge') {
        p.joint = 'hinge';
        p.jaxis = [...AX[p.axis ?? 'y']];
      }
    }
  for (const c of m.clips) for (const p of c.pins) if (p.a.ref && p.b.ref) m.ok.push([p.a.ref, p.b.ref]); // Gelenkpaare duerfen sich beruehren
  for (const c of m.clips) {
    const bad = (s, at = c.ln) => {
      throw new RigError(`line ${at}: ${s}`);
    };
    // Eine Kette ist so lang, wie ihre Clips zusammen brauchen
    if (c.dur === null && c.chain && !c.chain.fit) {
      c.dur = 0.1;
      c.chain.free = true;
    }
    if (c.poses) {
      if (c.gait || c.chain) bad('a poses table is the whole movement, no gait or chain beside it');
      // Mit `motion NAME` darüber ändert die Tabelle nur diese Bewegung
      if (c.motion) {
        const row = c.poses.rows.find(r => r.v.at || r.v.face || r.name);
        if (row)
          bad(`over a motion the rows only change its poses: no ${row.name ?? 'at= or face='} here`, row.ln);
        if (c.poses.steps.length) bad('over a motion the feet follow it, no step lines', c.poses.steps[0].ln);
        if (!c.poses.rows.length) bad('poses needs a row: TIME and what is different there', c.poses.ln);
      } else if (c.poses.rows.some(r => r.same))
        bad('`same` = as in the motion, it needs a `motion NAME` line');
      else if (c.poses.rows.length < 2) bad('poses needs at least two rows: TIME and values', c.poses.ln);
      if (!c.motion) c.dur ??= Math.max(c.poses.rows.at(-1).t, ...c.poses.steps.map(q => q.b));
    }
    if (c.dur === null && !c.motion) bad('clip ... auto takes its length from a motion or chain line');
    if (c.pace && !c.motion) bad('pace changes the timing of a motion line', c.pace.ln);
    // Schlag auf einem fertigen Clip: Der Clip gibt die Bewegung vor, die Zeile Tempo und Treffer
    if (c.motion && c.gait?.kind === 'strike') {
      if (c.gait.opt.word)
        bad(
          `strike ${c.gait.opt.word}: the motion already is the move, use \`strike [at ...] [stop|bounce|through]\``,
          c.gait.ln,
        );
      c.blow = { opt: c.gait.opt, ln: c.gait.ln };
      c.gait = null;
    }
    if (c.motion && (c.gait || c.march || c.bridge || c.chain))
      bad('motion and a generated move in one clip: use two clips', c.motion.ln);
  }
  if (!m.parts.length && !m.figure) throw new RigError('no parts and no figure');
  return m;
}
export const CHANNEL = CH;

// Kleiner sicherer Formelauswerter (Winkel in Grad)
export function compileExpr(src) {
  const tk = src.match(/[A-Za-z_][\w.]*|\d+\.?\d*|\.\d+|[-+*/^(),]/g) || [];
  if (tk.join('') !== src.replace(/\s/g, ''))
    throw new RigError(`expression "${src}" has unknown characters`);
  const R = Math.PI / 180,
    F = {
      sin: a => Math.sin(a * R),
      cos: a => Math.cos(a * R),
      tan: a => Math.tan(a * R),
      asin: a => Math.asin(a) / R,
      acos: a => Math.acos(a) / R,
      atan2: (a, b) => Math.atan2(a, b) / R,
      sqrt: Math.sqrt,
      abs: Math.abs,
      min: Math.min,
      max: Math.max,
      floor: Math.floor,
      mod: (a, b) => a - b * Math.floor(a / b),
    };
  let i = 0;
  const eat = s => tk[i] === s && ++i,
    need = s => {
      if (!eat(s)) throw new RigError(`expression "${src}": "${s}" expected`);
    };
  const sum = () => {
    let a = prod();
    for (;;) {
      if (eat('+')) {
        const x = a,
          y = prod();
        a = e => x(e) + y(e);
      } else if (eat('-')) {
        const x = a,
          y = prod();
        a = e => x(e) - y(e);
      } else return a;
    }
  };
  const prod = () => {
    let a = un();
    for (;;) {
      if (eat('*')) {
        const x = a,
          y = un();
        a = e => x(e) * y(e);
      } else if (eat('/')) {
        const x = a,
          y = un();
        a = e => x(e) / y(e);
      } else return a;
    }
  };
  const un = () => {
    if (eat('-')) {
      const x = un();
      return e => -x(e);
    }
    const b = atom();
    if (eat('^')) {
      const p = un();
      return e => Math.pow(b(e), p(e));
    }
    return b;
  };
  const atom = () => {
    const w = tk[i++];
    if (w === '(') {
      const x = sum();
      need(')');
      return x;
    }
    if (w === undefined) throw new RigError(`expression "${src}" is incomplete`);
    if (/^[\d.]/.test(w)) return () => +w;
    if (tk[i] === '(') {
      if (!Object.hasOwn(F, w))
        throw new RigError(`unknown function "${w}", allowed: ${Object.keys(F).join(' ')}`);
      i++;
      const a = [sum()];
      while (eat(',')) a.push(sum());
      need(')');
      return e => F[w](...a.map(x => x(e)));
    }
    if (w === 'pi') return () => Math.PI;
    return e => e(w);
  };
  const f = sum();
  if (i < tk.length) throw new RigError(`expression "${src}": unexpected "${tk[i]}"`);
  return f;
}
// Eine einzelne Frage von der Kommandozeile, ohne die Datei zu ändern
export const readExpect = text =>
  parse(`figure\nclip ask 1\nexpect ${text.replace(/^expect\s+/, '')}`).clips[0].expect[0];
