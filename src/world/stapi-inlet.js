// 阿尔纳斯塔皮海拱朝向东南外海，十米格的陆地原先跨过拱门，门洞下露出干滩。
// 只修正拱脚至海侧的潮沟；高程、距岸使用同一张双通道浮点图，随地形一起卸载。
import records from '../../docs/data/landmarks.json';
import { project, convergence } from './projection.js';
const site=records.find(s=>s.id==='gatklettur');
const [cx,cy]=project(site.lat,site.lon);
const angle=Math.PI-(site.facing_deg-convergence(site.lon))*Math.PI/180;
const cs=Math.cos(angle),sn=Math.sin(angle);

// 只在海拱正下方和通向外海的一小段潮沟修正百米格水深，保留附近支路的原始水域。
export function inStapiInlet(x,y) {
  const east=x-cx,north=y-cy;
  const u=east*cs+north*sn,v=east*sn-north*cs;
  return v>=-76 && v<=32 && Math.abs(u+3) < 32 + Math.max(0,-v)*.29;
}

export function stapiInlet(p,data) {
  if(p.name!=='gatklettur')return;
  for(let j=0;j<p.size;j++)for(let i=0;i<p.size;i++){
    const x=p.x-cx+i*(p.step??10),y=p.y-cy+j*(p.step??10);
    const u=x*cs+y*sn,v=x*sn-y*cs;
    if(v>52 || v < -84 || Math.abs(u)>63)continue;
    // 潮沟在门外张开。外面原有的海格和内侧岸上步道都保留。
    const width=21+Math.max(0,-v)*.29;
    const d=Math.max(Math.abs(u+3)-width,v-22,-62-v);
    if(d>=14)continue;
    const k=2*(i+j*p.size),t=Math.min(1,(14-d)/15);
    data[k]*=1-t*t*(3-2*t);
    data[k+1]=Math.min(data[k+1],d-1.4);
  }
}
