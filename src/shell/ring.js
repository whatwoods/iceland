import { at, coast, line, toChart } from '../ring-chart.js';
import { points, MIN_KM } from '../game/ring.js';
import { amount, validKm, station, nextStation, sectionLabel, duration } from '../game/ring-road.js';
import { h } from './kit.js';

const path = list => list.map(([x,y],i) => (i ? 'L' : 'M') + x + ' ' + y).join('') + 'Z';
const drawing = '<path class="coast" d="' + path(coast) + '"/><path class="route" d="' + path(line) + '"/>';
const dot = (xy,r,name) => '<circle class="' + name + '" cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) + '" r="' + r + '"/>';

export function ringBlock(p, car, actions) {
  const r=p.ring, cert=p.certificate, mask=cert?-1:r?.mask || 0;
  const been=cert?points.length:amount(r), valid=validKm(r);
  const active=actions.ringActive(), next=active?.ringTarget ?? nextStation(r,car);
  const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  map.setAttribute('viewBox', '0 0 688 512');
  map.setAttribute('aria-hidden','true');
  map.classList.add('ring-map');
  const target=active?.ringPatch ?? next;
  map.innerHTML=drawing +
    at.map((xy,i)=>dot(xy,8,(mask & (1<<i))?'stop on':'stop')).join('') +
    (!cert && target>=0?dot(at[target],16,'target'):'') +
    (r?dot(toChart(r.x,r.y),15,'origin'):'') +
    (cert?'':dot(toChart(car.x,car.y),9,'me'));
  const note=h('p.ring-note',{role:'status'});
  const controls=h('div.ring-buttons');
  const add=(text,dir,primary=false) => controls.append(h('button'+(primary?'.lead':''),{onclick:()=>{
    const message=actions.ringRoute(dir);
    if (message) note.textContent=message;
  }},text));
  if (cert) {
    note.textContent=cert.date + '　' + duration(cert.seconds) + '　' + cert.days + ' 天';
    controls.append(h('button.lead',{onclick:()=>actions.certificate()},'保存绕岛证书'));
  } else if (!actions.ringOpen()) {
    note.textContent='回到自由驾驶后可开启导航';
  } else if (active) {
    note.textContent='导航中　' + sectionLabel(active) + '　' + (Math.max(0,active.length-active.progress)/1000).toFixed(1) + ' 公里';
    add('重新规划',active.ringDirection,true);
    add('结束导航',0);
  } else if (r?.dir) {
    const patch=next<0 && valid<=MIN_KM;
    note.textContent=patch?'优先补走未计入的路段，再回到出发点':next<0?'回到出发点，领取绕岛证书':'下一站　'+station(next)+'　'+duration(r.seconds);
    add(patch?'补齐里程并返程':next<0?'返回出发点':'继续导航',r.dir,true);
  } else {
    const start=r?.last??next;
    const option=d=>station((start+d+points.length)%points.length);
    note.textContent=r?.last!=null?'选择下一站，沿一号公路绕岛':'经'+station(start)+'出发，重复路段只计一次';
    add('往'+option(1),1,true);
    add('往'+option(-1),-1);
  }
  return h('div.pp-ring',null,map,h('div.ring-info',null,
    h('h3',null,'一号公路绕岛'),
    h('p.ring-meter',null,been+'/13 站　',cert?Math.round(cert.km)+' 公里':'有效 '+Math.floor(valid)+' / '+MIN_KM+' 公里'),
    h('div.ring-track',null,h('i',{style:'width:'+(cert?100:Math.min(100,valid*100/MIN_KM))+'%'})),
    note,controls));
}
