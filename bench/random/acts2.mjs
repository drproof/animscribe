import { bodies } from './bodies.mjs';
const { openBody, checkBody } = await import('../../src/any/tools.js');
const { loadBody } = await import('../../src/any/body.js');
const only = process.argv[2]?.split(','),
  what = process.argv[3]?.split(',');
for (const [n, f] of Object.entries(bodies)) {
  if (only && only[0] !== '' && !only.includes(n)) continue;
  const glb = f();
  const B = loadBody(glb, {}),
    C = B.chains,
    s = 100 * B.size,
    h = 100 * B.tall,
    r = v => Math.round(v * 10) / 10;
  const arm = Object.keys(C).find(k => /^(arm|wing|tentacle)/.test(C[k].kind)),
    leg = B.legs[0]?.name;
  const g = r(s),
    H = C.head ? 'head' : C.spine ? 'spine' : 'body';
  const T = {
    schleich: `0 rest\n~ crouch:.5\n~ at=0,${g} crouch:.5\n~ at=0,${g}`,
    renn: `0 rest\n1.2 at=0,${r(2 * s)}\n1.8 hold`,
    halt: `0 rest\n~ at=0,${r(s * 0.6)}\n+.5 hold\n~ at=0,${r(1.4 * s)}\n+.4 hold`,
    kreis: `0 rest\n~ at=${r(s * 0.5)},${r(s * 0.5)} face=90\n~ at=${r(s)},0 face=180\n~ at=${r(s * 0.5)},${r(-s * 0.5)} face=270\n~ at=0,0 face=360`,
    acht: `0 rest\n~ at=${r(s * 0.6)},${g} face=50\n~ at=${r(-s * 0.2)},${r(2 * s)} face=-50\n+.4 hold`,
    seitblick: `0 rest\n~ at=${r(s * 0.4)},0 ${H === 'body' ? 'body=0,0,0,10' : H + '=30,0'}\n+.3 hold\n~ at=0,0 ${H === 'body' ? 'body=0,0,0,-10' : H + '=-30,0'}\n~ at=0,0`,
    gehnick: `0 rest\n~ at=0,${r(s * 0.5)} ${H === 'body' ? 'body=0,0,0,0,5' : H + '=0,20'}\n~ at=0,${g} ${H === 'body' ? 'body=0,0,0,0,-5' : H + '=0,-15'}\n~ at=0,${g}`,
    schreck: `0 rest\n.15 crouch:.3 hit\n.5 at=0,${r(-s * 0.3)} crouch:.2\n1 hold\n~ at=0,${r(-s * 0.3)}`,
    angriff: `0 rest\n.5 body=0,0,${r(-s * 0.08)}\n.65 body=0,0,${r(s * 0.1)} hit\n.85 hold\n1.5 rest`,
    fall: `0 rest\n~ body=0,${r(-h * 0.35)},0\n1.5 hold\n~ rest`.replace('1.5 hold', '+1 hold'),
    schlaf: `0 rest\n1.5 crouch ${H === 'body' ? '' : H + '=0,-25'}\n4 hold`,
    schuettel: `0 rest\n2 hold\nshake body 6 .3-1.5`,
    loopkopf: `LOOP 3\n0 rest\n1 ${H === 'body' ? 'body=0,0,0,8' : H + '=25,0'}\n2 ${H === 'body' ? 'body=0,0,0,-8' : H + '=-25,0'}`,
    loopgeh: `LOOP 2\ngo walk\n0 rest\n.5 ${H === 'body' ? 'body=0,0,0,0,3' : H + '=0,10'}\n1 rest\n1.5 ${H === 'body' ? 'body=0,0,0,0,3' : H + '=0,10'}`,
    loopidle: 'LOOP 4\n0 rest\n2 crouch:.15',
    hopser: `0 rest\n.3 crouch:.5\n.5 body=0,${r(h * 0.3)}\n.75 crouch:.4\n.95 body=0,${r(h * 0.3)}\n1.2 crouch:.4\n1.6 rest`,
    ruecksprung: `0 rest\n.35 crouch:.6\n.6 at=0,${r(-s * 0.35)} body=0,${r(h * 0.3)}\n.85 at=0,${r(-s * 0.7)} crouch:.4\n1.3 at=0,${r(-s * 0.7)}`,
    drehsprung: `0 rest\n~ crouch:.6\n~ face=90 body=0,${r(h * 0.35)}\n~ face=180 crouch:.4\n~ face=180`,
  };
  for (const [k, w] of Object.entries(T)) {
    if (what && !what.includes(k)) continue;
    const src = `creature from m.glb\nclip T${w.startsWith('LOOP') ? ' ' + w.slice(5).replace('\n', ' loop\n') : '\n' + w}`;
    try {
      const { B, clips } = openBody(src, () => glb),
        c = checkBody(B, clips[0]);
      console.log(
        `${c.problems.length ? '✗' : '✓'} ${n} ${k} ${clips[0].times.at(-1).toFixed(2)}s`,
        c.problems.map(p => p.slice(0, +process.env.W || 130)).join(' | '),
      );
    } catch (e) {
      console.log('E', n, k, process.env.S ? e.stack.slice(0, 500) : e.message.slice(0, 160));
    }
  }
}
