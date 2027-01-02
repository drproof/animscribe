// Vierbeiner haben ausgearbeitete Gangarten, Sprung, Heulen und Flug. Der allgemeine Weg für jeden Körper ist
// schwächer; wer ihn für ein solches Tier nimmt, soll das wissen
import { load } from '../index.js';

export function knownBeast(bytes) {
  try {
    const M = load('beast from a.glb\nclip Stand 5 loop\nidle\n', () => bytes);
    return { wings: !!M.beast?.wings };
  } catch {
    return null;
  }
}

// aim: Der allgemeine Weg mit den Dingen in der Datei folgt gleich darunter
export function beastStart(name, { wings }, aim = false) {
  return [
    aim
      ? `touching, stepping on or avoiding something: \`creature from ${name}\`, all you need for it stands below this animal's own gaits`
      : `only for poses that none of the lines below cover: \`creature from ${name}\`, \`animscribe guide body ${name}\`; its steps${wings ? ' and wing beats' : ''} are plainer`,
    `four legs${wings ? ' and wings' : ''}: gaits${wings ? ', flight' : ''} and acts are worked out for it, your file starts like this, \`animscribe guide creatures\` has the rest:`,
    `beast from ${name}`,
    'clip Stand 5 loop',
    'idle',
    'clip Walk 1 loop',
    'gait walk             # also trot gallop; acts: jump howl roar bite hit death',
    ...(wings
      ? [
          'clip Fly 1 loop',
          'gait fly',
          'clip Takeoff 3',
          'takeoff',
          'clip Land 3',
          'land',
          'clip Flight 11',
          'chain Stand .8 Takeoff Fly 3 Land Stand fit',
        ]
      : []),
  ];
}

export const beastTip = ({ wings }) =>
  `TIP BEAST \`beast from\` knows this animal and moves it better: \`gait walk|trot|gallop\`${wings ? ', `gait fly`, `takeoff`, `land`' : ''}, \`jump\`, \`idle\` (\`animscribe guide creatures\`); keep \`creature from\` for poses it does not have`;
