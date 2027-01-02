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
  const has = k => !!C[k],
    A = Object.keys(C).filter(k => /^arm/.test(k)),
    arm1 = A.find(k => /\.r$/.test(k)) ?? A[0],
    tail = Object.keys(C).find(k => /^tail/.test(k)),
    two = B.legs.length === 2;
  const all2 = arm1 ? arm1.replace(/\.r$/, '.lr') : H,
    F2 = B.legs.filter(c => c.name.startsWith('leg1')).length ? 'leg1' : 'leg';
  const T = {
    idle: `LOOP 4\n0 rest\n2 body=0,${r(-h * 0.02)} ${H}=6,2\n4 rest`,
    lauer: `0 rest\n.8 crouch:.7 ${H}=0,8\n2 hold\nshake body 1.5 1-2`,
    anspring: `0 rest\n~ crouch:.7\n~ at=0,${r(s * 0.8)} body=0,${r(h * 0.5)}\n~ at=0,${r(1.6 * s)} crouch:.5\n~ at=0,${r(1.6 * s)}`,
    dash: `0 rest\n~ crouch:.4\n+.5 at=0,${r(1.2 * s)}\n~ rest at=0,${r(1.2 * s)}`,
    block: `0 rest\n.2 crouch:.4 ${all2}=40,60 hit\n1 hold\n1.4 rest`,
    parade: `0 rest\n.15 ${all2}=60,40 body=0,0,0,20 hit\n.5 hold\n.9 rest`,
    drehhieb: `0 rest\n.4 body=0,0,0,-30 ${H}=20,0\n.8 face=180 body=0,0,0,20\n1.2 face=360\n1.8 face=360`,
    schleich: `go walk\nnature sneaky\n0 crouch:.5\n~ at=0,${r(1.5 * s)} crouch:.5\n~ rest`,
    patrouille: `0 rest\n~ at=0,${r(2 * s)}\n~ face=180 at=0,${r(2 * s)}\n~ at=0,0 face=180\n~ face=360 at=0,0`,
    tanz: `LOOP 2\n0 rest\n.5 body=${r(h * 0.12)},${r(-h * 0.08)},0,0,0,6\n1 rest\n1.5 body=${r(-h * 0.12)},${r(-h * 0.08)},0,0,0,-6\n2 rest`,
    aufbaeum: `0 rest\n.5 crouch:.4\n1 body=0,${r(h * 0.1)},0,0,-25 ${F2}.lr.tip=0,${r(h * 0.4)},${r(h * 0.2)}\n1.6 hold\n2.1 rest hit`,
    graben: `0 body=0,${r(-h * 0.15)},0,0,10\n.25 body=0,${r(-h * 0.15)},0,0,10 ${F2}.r.tip=0,${r(h * 0.2)},${r(h * 0.2)}\n.5 body=0,${r(-h * 0.15)},0,0,10\n.75 body=0,${r(-h * 0.15)},0,0,10 ${F2}.l.tip=0,${r(h * 0.2)},${r(h * 0.2)}\n1 body=0,${r(-h * 0.15)},0,0,10`,
    schuettel: `0 rest\n2.4 rest\nshake body 10 .3-2\nshake head 14 .2-1.9`,
    gaehn: `0 rest\n1.2 body=0,${r(-h * 0.1)},0,0,-8 ${H}=0,20\n2 hold\n3 rest`,
    stolper: `0 rest\n~ at=0,${r(s)}\n+.2 at=0,${r(1.15 * s)} body=0,${r(-h * 0.2)},0,0,22\n+.5 at=0,${r(1.5 * s)}\n~ rest at=0,${r(1.5 * s)}`,
    blickfolge: `0 rest\n.4 ${H}=40,0\n1 hold\n1.5 ${H}=-40,10\n2 hold\n2.5 rest`,
    rueckstoss: `0 rest\n.1 body=0,0,${r(-s * 0.06)},0,-8 hit\n.25 body=0,0,${r(-s * 0.08)},0,-6\n.8 rest`,
    wirbel: `0 rest\n.3 crouch:.6\n.6 body=0,${r(h * 0.5)} face=180\n.9 crouch:.5 face=360\n1.3 face=360`,
    hinlegen: `0 rest\n1.2 crouch:1 ${H}=0,-5\n3 hold\n4 rest`,
    schlafen: `LOOP 4\n0 crouch:1 ${H}=10,-10\n2 crouch:.95 ${H}=10,-8\n4 crouch:1 ${H}=10,-10`,
    ...(arm1 && {
      wurf: `0 rest\n.4 ${arm1}=-40,100 body=0,0,0,-20\n.55 ${arm1}=70,60 body=0,0,0,20 hit\n.9 hold\n1.5 rest`,
      aufheben: `0 rest\n.8 body=0,${r(-h * 0.35)},0,0,25 ${arm1}.to=0,0,${r(h * 0.5)}\n1.2 hold\n2 rest`,
      klatsch: `0 rest\n.4 ${all2}=70,60\n.6 ${all2}=95,70\n.8 ${all2}=70,60\n1 ${all2}=95,70\n1.5 rest`,
      zielen: `0 rest\n.5 ${arm1}=85,85\n1.5 hold\n1.58 ${arm1}=85,95 body=0,0,${r(-s * 0.02)} hit\n1.9 ${arm1}=85,85\n2.5 rest`,
    }),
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
