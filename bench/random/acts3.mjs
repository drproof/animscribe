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
  const T = {
    biss: `0 rest\n.6 body=0,0,${r(-s * 0.06)} ${H}=0,20\n.75 body=0,0,${r(s * 0.1)} ${H}=0,-10 hit\n.95 hold\n1.6 rest`,
    sprungbiss: `0 rest\n.5 crouch:.7\n.8 at=0,${r(s * 0.5)} body=0,${r(h * 0.3)} ${H}=0,20\n1.1 at=0,${g} crouch:.4 ${H}=0,-15\n1.7 at=0,${g}`,
    bruell: `0 rest\n.6 body=0,0,${r(-s * 0.05)},0,5 ${H}=0,-15\n1 body=0,0,${r(s * 0.05)},0,-8 ${H}=0,25\n2.2 hold\n2.8 rest\nshake head 12 1.1-2.1`,
    tod: `0 rest\n.3 body=0,0,0,0,0,10\n1.1 body=0,${r(-h * 0.7)},0,0,0,80\n3 hold`,
    setz: `0 rest\n1 body=0,${r(-h * 0.3)},0,0,-15\n2.5 hold\n3.3 rest`,
    ausweich: `0 rest\n.25 crouch:.6\n.5 at=${r(s * 0.35)},0 body=0,${r(h * 0.25)}\n.75 at=${r(s * 0.7)},0 crouch:.5\n1.2 at=${r(s * 0.7)},0`,
    treffer: `0 rest\n.12 body=0,0,${r(-s * 0.08)},0,-10 ${H}=0,20 hit\n.5 at=0,${r(-s * 0.15)} body=0,0,0,0,-3\n1.1 at=0,${r(-s * 0.15)}`,
    trink: `0 rest\n1 body=0,${r(-h * 0.15)},0,0,10 ${H}=0,-45\n3 hold\n3.8 rest`,
    umschau: `0 rest\n~ at=0,${g} ${H}=25,0\n~ at=0,${r(2 * s)} ${H}=-25,0\n~ at=0,${r(2 * s)}`,
    stampfen: `0 rest\n~ ${leg}=0,25\n+.15 rest hit\n+.3 hold\n~ ${leg}=0,25\n+.15 rest hit\n+.4 hold`,
    tritt: `0 rest\n~ ${leg}=-20,15\n+.15 ${leg}=45,20 hit\n+.2 hold\n~ rest`,
    jubel: `0 rest\n.25 crouch:.5\n.5 body=0,${r(h * 0.3)} ${arm1 ? arm1.replace(/\.r$/, '.lr') + '=0,110' : H + '=0,20'}\n.75 crouch:.4\n1.3 rest`,
    zitter: `0 rest\n1 crouch:.3\n3 hold\nshake body 3 1-3`,
    schleichloop: `LOOP 2\ngo walk\nnature sneaky\n0 crouch:.5\n2 crouch:.5`,
    ...(arm1 && {
      schlag: `0 rest\n.5 ${arm1}=-50,30 body=0,0,0,-12\n.65 ${arm1}=80,70 body=0,0,0,15 hit\n.85 hold\n1.5 rest`,
      wink: `0 rest\n.5 ${arm1}=0,120\n2 hold\n2.6 rest\nwave ${arm1}.end 25 side .5-2`,
      zeig: `0 rest\n~ ${arm1}=80,75 ${H}=-15,0\n+1 hold\n~ rest`,
      schulter: `LOOP 2\ngo walk\n0 ${arm1}=0,90\n2 ${arm1}=0,90`,
      hocharm: `0 rest\n~ ${arm1}=0,150\n+.5 hold\n~ rest`,
    }),
    ...(tail && {
      schwanzhieb: `0 rest\n.5 ${tail}=-50,10 body=0,0,0,15\n.7 ${tail}=60,10 body=0,0,0,-25 hit\n.9 hold\n1.6 rest`,
      wedellauf: `0 rest\n~ at=0,${r(2 * s)}\nwave ${tail} 20 side`,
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
