import {pathToFileURL} from 'node:url';
export const models=[];
const generate=process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url;
import {body} from '../../test/creatures.js';
import {mkdirSync,writeFileSync} from 'node:fs';
const out = new URL('../../out/c/',import.meta.url), tasks=[];
function make(task,bones,options={}){
  const dir=new URL(tasks.push(task)+'/',out);
  const bytes=body(bones,options);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(0,true)!==0x46546c67 || view.getUint32(8,true)!==bytes.length) throw Error(task);
  models.push(bytes);
  if(!generate) return;
  mkdirSync(dir,{recursive:true});
  writeFileSync(new URL('model.glb',dir),bytes);
  console.log(tasks.length,bytes.length);
}
const pair=[-1,1];
make('Tippe mit der Spitze des langen Fühlers die Kugel an, ohne dabei den Querbalken zu berühren.',[
  ['Schneckenfuss',null,[0,.15,-.5],.15,[0,.15,.23]],
  ['Brust','Schneckenfuss',[0,.15,.1],.13,[0,.48,.12]],
  ['Haus','Schneckenfuss',[0,.25,-.28],.21,[0,.58,-.32],.12],
  ...pair.map(s=>['Auge'+s,'Brust',[.07*s,.42,.12],.03,[.17*s,.64,.14]]),
  ['F0','Brust',[0,.42,.19],.04],
  ['F1','F0',[0,.76,.32],.035],
  ['F2','F1',[0,.93,.58],.03],
  ['Spitze','F2',[0,.96,.78],.023,[0,.91,.98],.009]
],{things:[['Kugel',[0,.49,1.08],.105],['Querbalken',[0,.49,.67],[1,.17,.12]]]});
make('Lass erst den mittleren Hammer einmal zuschlagen, dann beide äußeren gleichzeitig. Alle drei sollen danach wieder oben stehen.',[
  ['Welle',null,[-.65,.39,0],.085,[.65,.39,0]],
  ...pair.map(s=>['Stuetze'+s,'Welle',[s*.58,.39,0],.07,[s*.58,0,0]]),
  ...[-1,0,1].flatMap(i=>[
    ['Stiel'+i,'Welle',[i*.4,.39,0],.032],
    ['Hammer'+i,'Stiel'+i,[i*.4,.83,.44],.09,[i*.4,.71,.56]]
  ])
],{rigid:true,things:[['Klangplatte',[0,.21,.65],[1.3,.12,.43]]]});
make('Bleib mit allen fünf Füßen fest am Boden und fächere die Krone zweimal weit auf und wieder zu.',[
  ['Kelch',null,[0,.35,0],.14,[0,.83,0],.22],
  ...Array.from({length:5},(_,i)=>{
    const a=2*Math.PI*i/5,p=(r,y)=>[r*Math.sin(a),y,r*Math.cos(a)];
    return [['Hufbein'+i,'Kelch',p(.1,.42),.055],['Knie'+i,'Hufbein'+i,p(.43,.29),.045],
      ['Fuss'+i,'Knie'+i,p(.49,.04),.04,p(.62,.04)],
      ['Blatt'+i,'Kelch',p(.16,.78),.055],['Knospe'+i,'Blatt'+i,p(.19,1.07),.085,p(.14,1.34),.012]];
  }).flat()
]);
make('Lass den Gabelrochen in einer engen Linkskurve abtauchen und dabei beide Schwanzspitzen nachschwingen.',[
  ['Rumpf',null,[0,2,-.32],.18,[0,2,.44],.12],
  ['Schnabel','Rumpf',[0,2,.4],.09,[0,2,.72],.01],
  ...pair.flatMap(s=>[
    ['Flosse'+s,'Rumpf',[s*.1,2,.09],.135],
    ['Saum'+s,'Flosse'+s,[s*.53,2.1,0],.085,[s*.9,2.04,-.26],.01],
    ...Array.from({length:5},(_,i)=>['Schweif'+s+'_'+i,i?'Schweif'+s+'_'+(i-1):'Rumpf',
      [s*(.08+i*.045),2-.03*i,-.3-.18*i],.05-.007*i,i===4?[s*.32,1.87,-1.2]:undefined])
  ])
]);
if(generate) writeFileSync(new URL('tasks.json',out),JSON.stringify(tasks,null,2)+'\n');
