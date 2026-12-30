// `points` zeigt ein Modell ohne Skelett mit Linien in Zentimetern, `rig` macht aus den abgelesenen Gelenken eine GLB mit Skelett
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { loadModel, parseSkeleton, placeJoints, rigModel } from './skeleton.js';
import { pointsPicture } from './points.js';

const cm = v => +(v * 100).toFixed(1),
  list = J => J.map((j, i) => `${i + 1} ${j.name} ${j.p.map(cm).join(',')}`).join(' | ');

export function rigCommand(cmd, file, o) {
  const read = p => readFileSync(resolve(dirname(file), p)),
    base = file.replace(/\.\w+$/, ''),
    model = /\.(glb|obj)$/i.test(file),
    say = s => console.log(s);
  if (cmd === 'rig' && model)
    throw new Error(`rig needs a file with joints: \`animscribe points ${file}\`, then \`animscribe guide rig\``);
  const head = [
      `skeleton for ${basename(file)}`,
      ...(o.faces ? [`faces ${o.faces}`] : []),
      ...(o.up ? [`up ${o.up}`] : []),
      ...(o.height ? [`height ${o.height}`] : []),
      ...(o.texture ? [`texture ${o.texture}`] : []),
    ],
    S = parseSkeleton(model ? head.join('\n') : readFileSync(file, 'utf8'));
  if (cmd === 'points') {
    const M = loadModel(S, read),
      { problems } = placeJoints(S, M),
      to = o.out ?? `${base}.points.png`,
      // `--focus hand.l` oder `--focus 50,100,0`, dahinter wahlweise der Umkreis in cm
      [who, r] = o.focus?.split(':') ?? [],
      at = who && (S.joints.find(j => j.name === who)?.p ?? (/^-?[\d.]+(,-?[\d.]+){2}$/.test(who) ? who.split(',').map(v => +v / 100) : null)),
      near = who ? { p: at, r: (+r || 14) / 100 } : null;
    if (near && !at) throw new Error(`--focus: no joint "${who}", there are: ${S.joints.map(j => j.name).join(' ')}; or LEFT,UP,FORWARD in cm`);
    writeFileSync(to, pointsPicture(M, S.joints, o.views, undefined, near));
    say(
      `${to}: ${[0, 1, 2].map(k => cm(M.hi[k] - M.lo[k])).join(' x ')} cm (wide, high, long). side: numbers = FORWARD and UP. front: LEFT and UP. top: LEFT and FORWARD, front is below`,
    );
    M.notes.forEach(say);
    if (model) say(`your file starts like this:\n${head.join('\n')}`);
    else say(list(S.joints));
    problems.forEach(say);
    return problems.length ? 2 : 0;
  }
  const R = rigModel(S, read),
    to = o.out ?? `${base}.glb`;
  if (resolve(to) === resolve(dirname(file), S.file)) throw new Error('this would overwrite the model, name another file with -o');
  writeFileSync(to, R.glb);
  R.notes.forEach(say);
  R.problems.forEach(say);
  say(`${R.problems.length ? '' : 'OK '}${R.joints.length} joints, ${R.M.P.length} points of skin`);
  say(`wrote ${to}: go on with \`animscribe pose ${to}\``);
  return R.problems.length ? 2 : 0;
}
