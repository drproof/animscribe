// Das kurze Textformat für beliebige Körper. Fehler nennen immer, was es gibt.
import { nature } from './nature.js';

const GO = ['walk', 'trot', 'slither', 'swim', 'fly', 'hop', 'glide', 'roll'];
const nums = (s, fail, what) =>
  s.split(',').map(v => {
    const x = v === '' || v === '-' ? 0 : +v;
    if (Number.isNaN(x)) fail(`${what}: "${v}" is no number`);
    return x;
  });

export const isBody = src => /^\s*(creature|body)\s+from\s/m.test(src);

export function parseBody(src) {
  const spec = { file: null, names: {}, natures: [], clips: [], faces: undefined, roles: {}, pivots: [] };
  let clip = null,
    table = false;
  src.split(/\r?\n/).forEach((raw, i) => {
    const ln = i + 1,
      line = raw.replace(/#.*$/, '').trim(),
      fail = m => {
        throw new Error(`line ${ln}: ${m}`);
      };
    if (!line) return;
    const t = line.split(/\s+/),
      [w, ...a] = t;
    if (/^(~|\+?\d*\.?\d+)$/.test(w)) {
      if (!clip || !table) fail('a row needs `clip NAME` and `poses` above it');
      clip.rows.push(row(w, a, ln, fail));
      return;
    }
    if (w === 'creature' || w === 'body') {
      if (a[0] !== 'from' || !a[1]) fail('use: creature from FILE.glb');
      spec.file = a[1];
      if (a[2] === 'faces') spec.faces = a[3];
      return;
    }
    if (w === 'faces') return void (spec.faces = a[0]);
    if (w === 'role') {
      if (
        clip ||
        a.length < 2 ||
        a.length > 4 ||
        !['head', 'prop', 'arm', 'tail'].includes(a[1]) ||
        (a[3] && !['x', 'y', 'z', '-x', '-y', '-z'].includes(a[3]))
      )
        fail('before clips: role CHAIN head|prop|arm|tail [PIVOT [AXIS]]');
      spec.pivots.push({ chain: a[0], kind: a[1], pivot: a[2], axis: a[3], ln });
      return;
    }
    if (w === 'rename') {
      if (a.length !== 2) fail('use: rename OLD NEW, e.g. rename tentacle1 trunk');
      return void (spec.names[a[0]] = a[1]);
    }
    if (w === 'kind') {
      if (a.length < 2) fail('use: kind CHAIN ... leg|arm|tail|head|wing|fin|tentacle');
      for (const n of a.slice(0, -1)) spec.roles[n] = a.at(-1);
      return;
    }
    if (w === 'nature') {
      if (!a.length) fail('use: nature [CHAINS] mech|organic|fluid [heavy|light|loose|playful|...]');
      const words = [],
        who = [];
      for (const x of a) {
        let ok = true;
        nature([x], () => (ok = false));
        (ok ? words : who).push(x);
      }
      if (!words.length) nature([a.at(-1)], fail);
      (clip ? clip.natures : spec.natures).push({ who, words, ln });
      return;
    }
    if (w === 'clip') {
      if (!a[0]) fail('use: clip NAME [loop]');
      const bad = a.slice(1).find(x => !/^(loop|auto|fps|\d+)$/.test(x));
      if (bad) fail(`clip: unknown "${bad}", use: clip NAME [loop]`);
      clip = {
        name: a[0],
        loop: a.includes('loop'),
        rows: [],
        lines: [],
        expect: [],
        natures: [],
        ln,
        life: 1,
      };
      spec.clips.push(clip);
      table = false;
      return;
    }
    if (!clip) fail(`unknown "${w}" before the first clip: creature from, faces, kind, rename, nature, clip`);
    if (w === 'poses') return void (table = true);
    if (w === 'life') {
      clip.life = +a[0];
      if (!(clip.life >= 0)) fail('use: life 0..2 (breathing and small stirrings, 0 = off)');
      return;
    }
    if (w === 'go') {
      const go = { kind: a[0], ln };
      if (!GO.includes(a[0])) fail(`go: ${GO.join(' ')}`);
      for (let k = 1; k < a.length; k += 2) {
        if (!['speed', 'stride', 'lift', 'rate', 'amp', 'waves'].includes(a[k]) || !(+a[k + 1] > 0))
          fail(
            'use: go KIND [speed CM_PER_SECOND, in place] [stride CM] [lift CM] [rate PER_SECOND] [amp DEG] [waves N]',
          );
        go[a[k]] = +a[k + 1];
      }
      clip.go = go;
      return;
    }
    if (w === 'wave' || w === 'flap' || w === 'shake') {
      const q = {
        type: w,
        who: a[0],
        amp: null,
        dir: w === 'flap' ? 'up' : w === 'shake' ? 'roll' : 'side',
        rate: null,
        waves: null,
        each: null,
        ln,
      };
      if (!a[0]) fail(`use: ${w} CHAINS [DEG] [side|up|roll] [rate PER_SECOND] [waves N] [each SECONDS] [FROM-TO]`);
      for (let k = 1; k < a.length; k++) {
        const x = a[k],
          r = /^(\d*\.?\d+)-(\d*\.?\d+)$/.exec(x);
        if (r) [q.a, q.b] = [+r[1], +r[2]];
        else if (x === 'side' || x === 'up' || x === 'roll') q.dir = x;
        else if (x === 'each' && w !== 'shake' && !(+a[k + 1] > 0))
          fail(`${w}: each SECONDS = how much later each next chain starts, e.g. \`${w} row6..1 35 each .25 .5-4\``);
        else if (x === 'rate' || x === 'waves' || (x === 'each' && w !== 'shake')) q[x] = +a[++k];
        else if (!Number.isNaN(+x)) q.amp = +x;
        else
          fail(
            `${w}: unknown "${x}", use: ${w} CHAINS [DEG] [side|up|roll] [rate PER_SECOND] [waves N] [each SECONDS] [FROM-TO]`,
          );
      }
      clip.lines.push(q);
      return;
    }
    if (w === 'step') {
      const r = /^(\d*\.?\d+)-(\d*\.?\d+)(?::(.+))?$/.exec(a[1] ?? '');
      if (!r) fail('use: step LEG T0-T1[:X,Z] [up CM]   (cm from where it stood at first)');
      const q = {
        type: 'step',
        who: a[0],
        a: +r[1],
        b: +r[2],
        to: r[3] ? nums(r[3], fail, 'step') : null,
        ln,
      };
      if (a[2] === 'up') q.up = +a[3];
      clip.lines.push(q);
      return;
    }
    if (w === 'expect') {
      const fixed = a.at(-1) === 'fixed' && a[1] === 'touches' && /^\d*\.?\d+-\d*\.?\d+$/.test(a.at(-2));
      if (fixed) a.pop();
      clip.expect.push({ line: a.join(' '), a, ln, fixed });
      return;
    }
    fail(`unknown "${w}": poses, a row (TIME ...), go, wave, shake, flap, step, life, nature, expect`);
  });
  if (!spec.file) throw new Error('the file starts with: creature from FILE.glb');
  return spec;
}

function row(w, a, ln, fail) {
  const r = { t: /^[~+]/.test(w) ? null : +w, ln, v: {}, words: [], hold: false };
  // `+.5`: so lange nach der Zeile davor
  if (w[0] === '+') r.plus = +w;
  for (const x of a) {
    const m = /^([A-Za-z*][\w.*]*)(\+?)=(.+)$/.exec(x);
    if (m) {
      const [, k, plus, v] = m;
      if (plus) fail(`${k}+=: write ${k}=, every number counts from the resting pose`);
      if (k === 'at' || k === 'face') r[k] = nums(v, fail, k);
      else if (/\.to$/.test(k) && /^[\p{L}_]/u.test(v)) (r.on ??= []).push({ k, v });
      else r.v[k] = nums(v, fail, k);
      continue;
    }
    const q = /^([a-z]+)(?:\.([\w.*]+))?(?::(-?\d*\.?\d+))?$/.exec(x);
    if (q?.[1] === 'hold') r.hold = true;
    else if (q?.[1] === 'hit') r.hit = true;
    else if (q?.[1] === 'rest') continue;
    else if (q && ['crouch', 'rise', 'spread', 'fold', 'curl'].includes(q[1]))
      r.words.push({ w: q[1], who: q[2], k: q[3] === undefined ? 1 : +q[3] });
    else
      fail(
        `"${x}": a row takes rest hold hit crouch[:K] rise[:K] spread[.CHAIN] fold[.CHAIN] curl[.CHAIN], at=X,Z face=DEG body=X,Y,Z,TURN,LEAN,TILT and CHAIN=SIDE,UP`,
      );
  }
  return r;
}
