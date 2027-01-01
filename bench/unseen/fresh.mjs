import fs from 'node:fs';
import {openBody,checkBody} from '../../src/any/tools.js';
import {completion} from '../../src/any/command.js';
const goals=JSON.parse(fs.readFileSync(new URL('goals.json',import.meta.url)));
const tasks=JSON.parse(fs.readFileSync(new URL('tasks.json',import.meta.url)));
for(const [i,rules] of goals.entries()){
 const dir='out/fresh/'+(i+1)+'/';
 const read=p=>fs.readFileSync(dir+p);
 if(!fs.existsSync(dir+'out.glb'))continue;
 const src=read('f.rig').toString();
 const {B,clips:[s]}=openBody(read('out.glb'));
 const auto=checkBody(B,s);
 const expected=rules.map(line=>line.replace(/still 0-[\d.]+/,'still 0-'+s.dur));
 if(i===8)expected[0]=expected[0].replace('wave','ripple');
 const reference=checkBody(B,{...s,clip:{expect:expected.map(line=>({line,a:line.split(' ')}))}});
 const rig=openBody(src,read);
 const r=checkBody(rig.B,rig.clips[0]);
 fs.writeFileSync(dir+'audit.log',[r.text,completion(r),auto.text,completion(auto),reference.text,completion(reference)].join('\n'));
 console.log(i+1,src.includes(tasks[i])?'exact':'check intent',...[r,auto,reference].map(q=>completion(q).split(' ')[0]),rig.clips[0].repair?.label??'',...reference.problems);
}
