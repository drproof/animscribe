import {body} from '../../test/creatures.js'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
const tasks=[], out=new URL('../../out/a/',import.meta.url)
function make(task,bones,things=[]){
 const dir=new URL(tasks.push(task)+'/',out)
 mkdirSync(dir,{recursive:true})
 const file=new URL('model.glb',dir)
 writeFileSync(file,body(bones,{things,rings:8}))
 const b=readFileSync(file)
 if(b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(8)!==b.length)throw Error(task)
 console.log(tasks.length,b.length)
}
const many=(n,f)=>Array.from({length:n},(_,i)=>f(i)).flat()
const pair=f=>[-1,1].flatMap(f)
const limb=(name,parent,r,...pts)=>pts.slice(1).map((end,i)=>[name+i,i?name+(i-1):parent,pts[i],r*(1-i*.12),end,r*(1-(i+1)*.12)])
make('Tippe mit dem langen Rüssel die Kugel an, ohne den Würfel zu berühren.',[
 ['Sockel',null,[0,0,0],.25,[0,.52,0],.12],
 ...limb('Ruessel','Sockel',.07,[0,.5,0],[0,.8,.2],[0,.88,.55],[0,.75,.9],[0,.59,1.12]),
 ...pair(s=>limb('Ohr'+s,'Sockel',.06,[s*.09,.45,0],[s*.38,.59,-.1],[s*.31,.8,-.2]))
],[['Kugel',[0,.48,1.29],.09],['Wuerfel',[0,.44,.84],[.28,.27,.25]]])
make('Berühre mit der oberen Zangenspitze den Würfel, ohne die Kugel zu berühren.',[
 ['Leib',null,[0,.45,-.4],.17,[0,.45,.18],.1],
 ...pair(s=>limb(s>0?'Oben':'Unten','Leib',.055,[0,.45+s*.06,.15],[0,.45+s*.28,.42],[0,.45+s*.25,.73],[0,.45+s*.14,.91])),
 ...pair(s=>limb('Kufe'+s,'Leib',.05,[s*.1,.38,-.16],[s*.24,.05,-.3],[s*.24,.05,.38]))
],[['Wuerfel',[0,.62,1.06],[.14,.14,.14]],['Kugel',[0,.49,.79],.085]])
make('Streiche mit dem mittleren Fühler zuerst über die kleine Kugel und dann über die große.',[
 ['Kamm',null,[-.41,.2,0],.11,[.41,.2,0]],
 ...many(3,i=>limb('Fuehler'+i,'Kamm',.036,[(i-1)*.31,.27,0],[(i-1)*.4,.59,.16],[(i-1)*.54,.72,.48],[(i-1)*.6,.64,.76]))
],[['Klein',[-.19,.51,.82],.06],['Gross',[.21,.49,.85],.115]])
make('Senke zuerst beide Flügel, dann krümme den Schwanz nach oben.',[
 ['Brust',null,[0,1,0],.16,[0,1,.43],.08],
 ...pair(s=>limb('Fluegel'+s,'Brust',.095,[s*.1,1,.15],[s*.49,1.25,.25],[s*.83,1.12,0],[s*1.14,1.2,-.18])),
 ...limb('Schwanz','Brust',.09,[0,1,0],[0,.91,-.25],[0,.77,-.5],[0,.72,-.78],[0,.75,-1]),
 ...pair(s=>limb('Bart'+s,'Brust',.02,[s*.04,1,.42],[s*.17,.83,.57]))
])
make('Schließe alle fünf Blütenblätter gleichzeitig über der Mitte und öffne sie langsam wieder.',[
 ['Stiel',null,[0,0,0],.085,[0,.8,0],.055],
 ...many(5,i=>{const p=(r,y)=>[r*Math.cos(i*2*Math.PI/5),y,r*Math.sin(i*2*Math.PI/5)]
 return limb('Blatt'+i,'Stiel',.079,p(.04,.8),p(.26,.86),p(.47,.99),p(.58,1.18))})
])
make('Hebe das einzelne Hinterbein für einen Moment an und balanciere auf den vier Vorderbeinen.',[
 ['Becken',null,[0,.58,-.35],.14,[0,.53,.42]],
 ...limb('Hinterbein','Becken',.08,[0,.55,-.33],[0,.37,-.63],[0,.07,-.49],[0,.07,-.27]),
 ...many(2,i=>pair(s=>limb('Vorderbein'+i+s,'Becken',.05,[s*.09,.5,.04+i*.33],[s*.38,.35,.04+i*.33],[s*.31,.045,.04+i*.33],[s*.31,.045,.2+i*.33])))
])
make('Lass die beiden Köpfe einander zugewandt abwechselnd nicken.',[
 ['Stamm',null,[0,0,0],.28,[0,.44,0],.14],
 ...pair(s=>[...limb('Hals'+s,'Stamm',.074,[s*.06,.43,0],[s*.37,.63,0],[s*.46,.95,0],[s*.37,1.2,0]),
 ['Kopf'+s,'Hals'+s+'2',[s*.37,1.2,0],.12,[s*.16,1.2,0],.045]])
])
make('Lass eine Welle vom kürzesten bis zum längsten Rückenstachel laufen.',[
 ['Ruecken',null,[0,.22,-.8],.15,[0,.22,.8]],
 ...many(7,i=>limb('Stachel'+i,'Ruecken',.05,[0,.33,i*.24-.72],[0,.46+.03*i,i*.24-.76],[0,.56+.07*i,i*.24-.81])),
 ...pair(s=>limb('Flosse'+s,'Ruecken',.065,[s*.12,.2,0],[s*.33,.16,-.13],[s*.48,.18,-.34]))
])
writeFileSync(new URL('tasks.json',out),JSON.stringify(tasks,null,2))
