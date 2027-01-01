// Independent per-frame measurements on the delivered GLB, in metres.
import fs from 'node:fs';
import {openBody, checkBody} from '../../src/any/tools.js';
import {skinOf, skinned} from '../../src/any/skin.js';
import {inside, nearest} from '../../src/any/things.js';
import {add,sub,qrot,dist} from '../../src/math.js';
for (const id of process.argv.slice(2)) {
  const dir = 'out/u/'+id+'/';
  const {B,clips} = openBody(fs.readFileSync(dir+'out.glb'));
  const skin=skinOf(B);
  for (const S of clips) {
    const samples=S.frames.map((f,i)=>{
      const row={t:S.times[i],body:f.p[B.body]};
      for (const c of Object.values(B.chains)) {
        const j=c.joints.at(-1), points=skin[j].map(v=>skinned(B,f,v));
        row[c.name]={tip:add(f.p[j],qrot(f.W[j],sub(c.tip,B.J[j].rest))),bottom:Math.min(...points.map(p=>p[1]))};
        for(const [name,obj] of Object.entries(B.things)){
          row[c.name][name]=Math.min(...points.map(p=>(inside(obj,p)?-1:1)*dist(nearest(obj,p),p)));
        }
      }
      return row;
    });
    fs.writeFileSync(dir+'audit.json',JSON.stringify(samples));
    console.log(id,S.name,checkBody(B,S).problems);
    for(const c of Object.keys(B.chains)){
      for(const obj of Object.keys(B.things)){
        const d=samples.map(r=>r[c][obj]),min=Math.min(...d);
        if(min<.1) console.log(c,obj,'min mm',Math.round(min*10000)/10,'at',samples[d.indexOf(min)].t);
      }
    }
  }
}
