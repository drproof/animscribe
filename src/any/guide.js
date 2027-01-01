import { dist, dot, sub, mix } from '../math.js';

const cm = x => Math.round(100 * x);
export function bodyGuide(B, model) {
  const C = B.chains,
    chains = Object.values(C),
    legs = B.legs.length;
  const thing = Object.keys(B.things).find(n => /^[\w.-]+$/.test(n));
  const hints = [],
    rows = ['0 rest'];
  let nature = 'organic',
    expect = '';
  if (thing) {
    const { lo, hi } = B.things[thing],
      center = mix(lo, hi, 0.5);
    // Grounded tentacles can be effectors too. Prefer a nearby tip.
    const arms = chains.filter(c => /^(tentacle|arm|trunk)/i.test(c.name));
    const pool = arms.length ? arms : C.head ? [C.head] : chains.filter(c => !c.sub && !c.ground);
    const c = pool.sort((a, b) => dist(a.tip, center) - dist(b.tip, center))[0];
    if (c) {
      const n = c.name,
        root = B.J[c.joints[0]].rest;
      const tentacle = /^tentacle/i.test(n);
      const walk = legs && !tentacle;
      const t = walk ? 2 : 1;
      if (walk) {
        const d = sub(center, root);
        const reach = Math.sqrt(Math.max(0, c.len ** 2 - (hi[1] - root[1]) ** 2));
        if (dist(center, root) > 0.85 * c.len)
          rows.push('1.5 at=' + [dot(d, B.left), dot(d, B.fwd) - 0.8 * reach].map(cm));
      }
      const lift = cm(Math.max(0.2, hi[1] - c.tip[1] + 0.14));
      if (tentacle) {
        nature = 'fluid';
        rows.push('.55 ' + n + '.tip=0,' + Math.round(0.75 * lift) + ',0');
      }
      rows.push(
        t + ' ' + n + '.to=' + thing + '.top',
        t + 0.3 + ' hold',
        t + 1 + ' ' + (tentacle ? n + '.tip=0,' + lift + ',0' : walk ? n + '=0,45' : 'rest'),
      );
      expect = 'expect ' + n + '.tip touches ' + thing + ' ' + t + '-' + (t + 0.3);
      hints.push(
        '.to=OBJECT.top targets the upper surface. .tip=X,Y,Z offsets the resting tip in cm. To test absolute height in metres: expect ' +
          n +
          '.y >.2 end',
      );
    }
  }
  if (!expect) {
    if (C['wing.l'] && C['wing.r']) {
      rows[0] = '0 wing.lr=-65,12';
      rows.push('1 wing.lr=0,20' + (C.head ? ' head=0,-20' : ''), '1.5 hold', '2.5 wing.lr=-65,12');
      hints.push('.lr mirrors both sides. Rest wings may already be spread.');
    } else if (C.jaw && C.head) {
      rows.push('.6 head=0,20', '1 head=0,20 jaw=0,-18', '1.4 head=0,20', '2 rest');
    } else if (legs) {
      rows.push('1.6 at=0,50', '2 hold');
      const leg = chains.find(c => /^leg\d*\.l$/.test(c.name));
      if (leg) hints.push('Single leg lift: ' + leg.name + '=0,30 then rest.');
      if (C.head) hints.push('Look left head=40,0 or right head=-40,0.');
      if (legs === 2)
        hints.push(
          'Jump poses: body=0,-12,0 crouch, body=0,20,0 at=0,20 airborne, at=0,40 land, body=0,-10,0 absorb, rest.',
        );
    } else {
      const c = C.spine ?? chains[0];
      if (c) {
        const base = B.coords(B.J[c.joints[0]].rest),
          tip = B.coords(c.tip);
        const target = mix(base, tip, 0.65);
        target[1] += 0.28 * c.len;
        rows.push('1 ' + c.name + '.to=' + target.map(cm), '1.4 hold', '2.5 rest');
        hints.push(
          c.name +
            ' rest base ' +
            base.map(cm) +
            ' tip ' +
            tip.map(cm) +
            ' length ' +
            cm(c.len) +
            ' cm. .to=X,Y,Z is absolute scene position, not displacement.',
        );
      } else rows.push('1 body=0,-2,0', '2 rest');
    }
  }
  if (legs)
    hints.push(
      'at=LEFT,FORWARD walks automatically. For in-place waves at speed in cm/s replace the clip with:\nclip Cycle 1 loop\ngo walk speed 30\nposes\n0 rest\n1 rest',
    );
  return [
    'Save f.rig beside the model.',
    '```',
    'creature from ' + model,
    'clip Motion auto',
    'nature body ' + nature,
    'poses',
    ...rows,
    expect,
    '```',
    'Adapt times and distances. Repeat from clip for variants. nature body organic heavy or organic playful, mech for motors, fluid for tentacles.',
    'Seconds, cm, degrees. X left Y up Z forward. CHAIN=SIDE,UP bends it. Only at and face persist. hold repeats a pose.',
    ...hints,
    'animscribe check f.rig — FIX correct issues, REVIEW decide, READY stop editing. Style is optional.',
    'animscribe export f.rig --keep --verify -o out.glb',
  ]
    .filter(Boolean)
    .join('\n');
}
