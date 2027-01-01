import {body} from '../../test/creatures.js'
import {mkdirSync,writeFileSync} from 'node:fs'
const tasks=[], out=new URL('../../out/u/',import.meta.url)
function make(task,bones,things=[],rigid=false){
 const dir=new URL(tasks.push(task)+'/',out)
 mkdirSync(dir,{recursive:true})
 writeFileSync(new URL('model.glb',dir),body(bones,{things,rigid}))
}
function limb(name,r,points,parent='core'){
 return points.slice(0,-1).map((p,i)=>[name+i,i?name+(i-1):parent,p,r*(1-.5*i/points.length),points[i+1],r*(1-.5*(i+1)/points.length)])
}
const pair=f=>[-1,1].flatMap(s=>f(s,s<0?'A':'B'))
const pedestal=(h,r)=>['core',null,[0,0,0],r,[0,h,0],r*.72]
make('Die beiden Trommelschlägel treffen gleichzeitig je eine der Platten und federn zurück.',[
 pedestal(.68,.24),...pair((s,n)=>limb('mallet'+n,.06,[[s*.14,.63,0],[s*.45,.95,.18],[s*.5,.78,.56],[s*.5,.64,.78]]))
],pair((s,n)=>[['Pad'+n,[s*.5,.36,.78],[.4,.1,.36]]]),true)
make('Die Kelchranke berührt mit ihrer Spitze erst die Perle, dann den Würfel und richtet sich wieder auf.',[
 pedestal(.28,.29),...limb('vine',.082,[[0,.26,0],[0,.58,-.06],[0,.91,.01],[0,1.12,.22],[0,1.19,.47],[0,1.15,.66]]),
 ...pair((s,n)=>limb('leaf'+n,.07,[[s*.12,.2,0],[s*.48,.34,-.14],[s*.6,.55,-.24]]))
],[['Perle',[-.49,.89,.75],.096],['Wuerfel',[.58,.72,.69],[.2,.2,.2]]])
make('Der Dreizack legt alle drei Taster gleichzeitig an ihre jeweilige Kugel und hält kurz inne.',[
 pedestal(.48,.35),...[-1,0,1].flatMap(s=>limb('prong'+(s+1)+'_',.043,[[s*.21,.46,0],[s*.32,.75,.19],[s*.38,.77,.48],[s*.4,.65,.66]]))
],[-1,0,1].map(s=>['Orb'+(s+1),[s*.53,.51,.77],.08]))
make('Der Schwanenkran senkt die Hakenspitze auf die hohe Stufe und setzt sie danach auf die niedrige.',[
 pedestal(.76,.19),...limb('boom',.073,[[0,.73,0],[0,1.25,-.16],[0,1.42,.51],[0,1.18,.98],[0,.95,.95]]),
 ...limb('weight',.13,[[0,.62,0],[0,.63,-.44]])
],[['Hoch',[-.33,.4,1],[.48,.8,.42]],['Tief',[.37,.17,1.12],[.48,.34,.42]]],true)
make('Die fest verwurzelte Peitsche streckt sich so nah wie möglich zur Frucht, zögert und gibt nach.',[
 pedestal(.21,.36),...limb('whip',.064,Array.from({length:7},(_,i)=>[0,.21+.2*i,.025*i*i]))
],[['Frucht',[.41,.84,1.62],.08]])
make('Der feststehende Signalarm versucht den Schalter zu erreichen und verharrt an seiner Reichweitengrenze.',[
 pedestal(.93,.18),...limb('lever',.055,[[0,.91,0],[.35,1.03,0],[.46,1.38,0],[.68,1.4,0]]),
 ...pair((s,n)=>limb('brace'+n,.042,[[0,.32,0],[0,.04,s*.48]]))
],[['Schalter',[1.1,1.25,.1],[.12,.19,.19]]],true)
const trunk=(h,r,z)=>['core',null,[0,h,-z],r,[0,h,z]]
const legs=(h,zs,w)=>pair((s,n)=>zs.flatMap((z,i)=>limb('leg'+n+i+'_',.05,[[s*.1,h,z],[s*w,h*.65,z+.13],[s*w*.84,.03,z],[s*w*.84,.03,z+.11]])))
make('Der sechsbeinige Kammkäfer läuft flott geradeaus und bremst bis zum Stillstand.',[
 trunk(.39,.14,.53),...legs(.39,[-.42,0,.42],.42),
 ...[-.32,0,.32].map((z,i)=>['crest'+i,'core',[0,.47,z],.085,[0,.78,z-.15],.01]),
 ['nose','core',[0,.39,.5],.1,[0,.36,.78],.055]
])
make('Das Stelzentier macht im Stand eine tiefe Verbeugung, alle vier Füße bleiben stehen.',[
 trunk(.88,.16,.34),...legs(.88,[-.31,.31],.34),
 ...limb('neck',.095,[[0,.9,.29],[0,1.26,.43],[0,1.57,.42],[0,1.59,.78]]),
 ...pair((s,n)=>limb('ear'+n,.042,[[s*.04,1.59,.49],[s*.21,1.8,.41]],'neck2'))
])
make('Die Fächerkoralle winkt mit ihren fünf Ästen als Welle von einer Seite zur anderen.',[
 pedestal(.53,.19),...[-2,-1,0,1,2].flatMap(k=>limb('fan'+(k+2)+'_',.043,Array.from({length:5},(_,i)=>[k*(.055+.112*i),.49+i*(.29-.021*k*k),.024*i])))
])
make('Der Gabelschweif trabt vorwärts, während seine beiden Schwänze gegenläufig pendeln.',[
 trunk(.53,.15,.45),...legs(.53,[-.37,.37],.31),
 ...pair((s,n)=>limb('tail'+n,.053,[[s*.07,.54,-.42],[s*.18,.67,-.7],[s*.31,.75,-.97],[s*.45,.68,-1.23],[s*.49,.57,-1.44]])),
 ['head','core',[0,.54,.42],.12,[0,.68,.73]]
])
make('Die schwebende Glockenqualle sinkt langsam ab, ihre vier Fäden schwingen nach.',[
 ['core',null,[0,1.34,0],.33,[0,1.68,0],.1],
 ...Array.from({length:4},(_,k)=>limb('thread'+k+'_',.037,Array.from({length:6},(_,i)=>{
 const a=k*Math.PI/2+.11*i,r=.22+.055*Math.sin(i)
 return [r*Math.cos(a),1.35-.155*i,r*Math.sin(a)]
 }))).flat()
])
make('Der fünfbeinige Wächter bleibt stehen und tastet mit dem langen Fühler zweimal über den Boden vor sich.',[
 trunk(.51,.21,.23),
 ...Array.from({length:5},(_,k)=>{const a=(k+.5)*Math.PI*2/5,p=(r,y)=>[r*Math.sin(a),y,r*Math.cos(a)]
 return limb('strut'+k+'_',.045,[p(.16,.51),p(.48,.57),p(.61,.26),p(.72,.012)])}).flat(),
 ...limb('probe',.047,[[0,.53,.2],[0,.71,.47],[0,.69,.78],[0,.48,.99],[0,.3,1.04]])
])
writeFileSync(new URL('tasks.json',out),JSON.stringify(tasks,null,2))
