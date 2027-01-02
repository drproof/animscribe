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
    todl: `0 rest\n.2 body=0,0,0,0,0,-8\n1 body=0,${r(-h * 0.8)},0,0,0,-90\n2.5 hold`,
    todohne: `0 rest\n.9 body=0,0,0,0,0,85\n2.5 hold`,
    todschief: `0 rest\n.4 crouch:.5 body=0,0,0,0,0,10\n1.1 body=0,${r(-h * 0.6)},0,25,0,80 ${H}=0,-15\n2.5 hold`,
    todweg: `0 rest\n.2 body=0,0,0,0,0,8\n1 body=${r(h * 0.6)},${r(-h * 0.7)},0,0,0,80\n2.5 hold`,
    todlauf: `0 rest\n~ at=0,${r(s * 1.5)}\n+.7 at=0,${r(s * 1.8)} body=0,${r(-h * 0.7)},0,0,0,85\n+1 hold`,
    aufsteh: `0 body=0,${r(-h * 0.7)},0,0,0,80\n.5 hold\n1.8 rest\n2.3 hold`,
    sack: `0 rest\n.9 body=0,${r(-h * 0.7)},0 ${H}=0,-20\n2 hold`,
    rueck: `0 rest\n.4 body=0,0,0,0,0,10\n1.1 body=0,${r(-h * 0.7)},0,0,0,90\n1.7 body=0,${r(-h * 0.7)},0,0,0,175\n2.5 hold`,
    tottrifft: `0 rest\n.15 body=0,0,${r(-s * 0.08)},0,-12 hit\n.9 body=0,${r(-h * 0.7)},${r(-s * 0.2)},0,0,85 hit\n2.5 hold`,
    ...(two && {
      bauch: `0 rest\n.3 body=0,0,0,0,10\n1.1 body=0,${r(-h * 0.8)},0,0,85\n2.5 hold`,
      rueckwaerts: `0 rest\n.3 body=0,0,0,0,-10\n1.1 body=0,${r(-h * 0.8)},0,0,-85\n2.5 hold`,
      knie: `0 rest\n.5 crouch:.9\n.9 hold\n1.6 body=0,${r(-h * 0.8)},0,0,80\n2.5 hold`,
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
