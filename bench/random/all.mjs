// node bench/random/all.mjs acts6 [Aufgabe,Aufgabe]: ein Prozess je Körper, vier zugleich. Zählt ✓ und zeigt den Rest
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.env.NB ??= '60';
const { bodies } = await import('./bodies.mjs'),
  [script, tasks = ''] = process.argv.slice(2),
  file = fileURLToPath(new URL(`./${script}.mjs`, import.meta.url)),
  names = Object.keys(bodies),
  lines = [],
  one = name =>
    new Promise(done => {
      const p = spawn(process.execPath, [file, name, ...(tasks ? [tasks] : [])], { timeout: 1e5 });
      let out = '';
      for (const s of [p.stdout, p.stderr]) s.on('data', d => (out += d));
      p.on('close', code => {
        if (code !== 0) out += `✗ ${name} ABBRUCH\n`;
        lines.push(...out.split('\n').filter(Boolean));
        done();
      });
    });
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    while (names.length) await one(names.shift());
  }),
);
const good = lines.filter(l => l.startsWith('✓'));
console.log(
  lines
    .filter(l => !l.startsWith('✓'))
    .sort()
    .join('\n'),
);
console.log(`${script} ${good.length} von ${lines.length}`);
