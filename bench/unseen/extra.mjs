import { mkdirSync, writeFileSync } from 'node:fs';
import { body } from '../../test/creatures.js';

const out = new URL('../../out/u/', import.meta.url);
const prompts = [];
function make(task, bones, things = [], rigid = false) {
  const dir = new URL((13 + prompts.length) + '/', out);
  mkdirSync(dir, { recursive: true });
  const data = body(bones, { things, rigid, rings: 8 });
  if (new DataView(new Uint8Array(data).buffer).getUint32(0, true) !== 0x46546c67) throw Error('GLB');
  writeFileSync(new URL('model.glb', dir), new Uint8Array(data));
  prompts.push(task);
}

make('Die Luftqualle soll sanft einen Meter aufsteigen und wieder auf ihre Ausgangshöhe sinken.', [
  ['bell', null, [0,1.3,0], .32, [0,1.58,0], .11],
  ...Array.from({ length: 5 }, (_, i) => {
    const a = i * Math.PI * .4;
    const p = (r,y) => [r*Math.cos(a),y,r*Math.sin(a)];
    return [
      ['rim'+i,'bell',p(.22,1.31),.042],
      ['strand'+i,'rim'+i,p(.29,1.1),.033],
      ['thread'+i,'strand'+i,p(.24,.89),.026,p(.31,.65),.008],
    ];
  }).flat(),
]);

make('Der Trommler soll die Spitzen seiner beiden Schlägel vor der Brust zweimal zusammenschlagen.', [
  ['torso',null,[0,0,0],.28,[0,.86,0],.17],
  ['head','torso',[0,.83,0],.14,[0,1.09,.05],.09],
  ...[-1,1].flatMap(s => [
    ['arm'+s,'torso',[.16*s,.72,0],.065],
    ['elbow'+s,'arm'+s,[.41*s,.54,.11],.052],
    ['stick'+s,'elbow'+s,[.39*s,.68,.33],.025],
    ['mallet'+s,'stick'+s,[.32*s,.89,.45],.047,[.29*s,.95,.49],.052],
  ]),
], [], true);

make('Der Schnabel soll zuerst die kleine Kugel und dann die große Kugel antippen.', [
  ['breast',null,[0,0,0],.23,[0,.39,0],.14],
  ['neck','breast',[0,.38,0],.088],
  ['throat','neck',[0,.63,-.11],.067],
  ['chin','throat',[0,.83,.06],.08],
  ['beak','chin',[0,.84,.22],.062,[0,.77,.48],.008],
], [['small',[-.27,.57,.53],.064],['large',[.31,.45,.48],.13]]);

// Five links of length .2, sphere surface .99 from the first joint.
make('Der fest verwurzelte Polyp soll mit der Tentakelspitze die Kugel berühren.', [
  ['foot',null,[0,0,0],.19,[0,.24,0],.085],
  ['stem','foot',[0,.24,0],.075],
  ['bend','stem',[0,.44,0],.062],
  ['curl','bend',[0,.6,.12],.052],
  ['lash','curl',[0,.72,.28],.038],
  ['tip','lash',[0,.72,.48],.028,[0,.6,.64],.009],
], [['orb',[0,.24+.6*1.07,.8*1.07],.08]]);
writeFileSync(new URL('extra.json', out), JSON.stringify(prompts,null,2)+'\n');
