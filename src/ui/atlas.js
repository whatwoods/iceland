// 全岛图和街道图共用游戏里的坐标、道路和探索进度。切换比例尺时只缓存静态路网。
import { towns } from '../world/itineraries.js';
import { project } from '../world/projection.js';
import { screen as device } from './screen.js';
import { theme } from './theme.js';
import { station } from '../game/ring-road.js';

const places = towns.map(([label,lat,lon])=>[label,...project(lat,lon)]);
const paint = (ctx, path, ink, w) => {
  ctx.strokeStyle=ink;
  ctx.lineWidth=w;
  ctx.stroke(path);
};
function line(path,e,spacing) {
  const first=e.segs[0];
  if(!first)return;
  path.moveTo(first.x,-first.y);
  let last=-Infinity;
  for(const s of e.segs)if(s.along-last>=spacing||s===e.segs[e.segs.length-1]) {
    path.lineTo(s.x+s.dx,-s.y-s.dy);
    last=s.along;
  }
}
const icons={
  in:'M4 12h16M12 4v16',
  out:'M4 12h16',
  locate:'M12 2v4m0 12v4M2 12h4m12 0h4M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0M11 12h2',
  fit:'M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5',
};

export function createAtlas({parent,jobs,roads,journey,selected,refresh,move}) {
  const steps=document.createElement('div'), legend=document.createElement('div');
  steps.className='chart-switch';legend.className='chart-legend';
  const mark=document.createElement('span'), rule=document.createElement('i');
  legend.append(mark,rule);
  const buttons={};
  for (const [id,name] of [['fit','全岛'],['locate','定位车辆'],['out','缩小'],['in','放大']]) {
    const b=document.createElement('button');
    b.className='chart-'+id;
    b.type='button';
    b.title=name;
    b.setAttribute('aria-label',name);
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[id]+'"/></svg>';
    b.onclick=()=>move(id);
    steps.append(b);
    buttons[id]=b;
  }
  parent.append(steps,legend);
  function scale(k,z,miles) {
    const unit=miles?1609.344:1000;
    const aim=(device.pc?155:94)*device.unit/k/unit;
    const pow=Math.pow(10,Math.floor(Math.log10(aim)));
    const span=(aim>=5*pow?5:aim>=2*pow?2:1)*pow;
    const width=span*k*unit;
    rule.style.width=width.toFixed(1)+'px';
    mark.textContent=span>=1?Math.round(span)+(miles?' 英里':' 公里'):
      miles?Math.round(span*5280)+' 英尺':Math.round(span*1000)+' 米';
    buttons.out.disabled=z<=.8001;
    buttons.in.disabled=z>=899.99;
  }
  const main = new Path2D(), secondary=new Path2D(), local=new Path2D();
  const visits=[];
  let visited=null;
  function* build() {
    let count=0;
    for(const e of roads.edges) {
      const no=e.attr[0];
      if(no==='1')line(main,e,45);
      else if(no)line(secondary,e,80);
      else line(local,e,95);
      if(++count%60===0)yield;
    }
    refresh();
  }
  jobs.add(build(),-2,'map');
  function open() {
    // 地图打开时物理已暂停，已驶过的道路无需在每次捏合或拖动时重算。
    visited=null;
    visits.length=0;
    for (const e of roads.edges) if (selected(e)) visits.push(e);
  }
  function draw(ctx,k,z,x,y,w,h) {
    ctx.lineCap=ctx.lineJoin='round';
    if(z<42) {
      if(z>3)paint(ctx,local,'#687578',Math.min(1.35,.5+z/38)/k);
      paint(ctx,secondary,z<3?'#718083':'#93a0a3',(z<3?.7:1.6)/k);
      paint(ctx,main,'#17232a',(z<3?3:4.5)/k);
      paint(ctx,main,'#dbd7b9',(z<3?1.45:2.65)/k);
    } else {
      const paths=[new Path2D(),new Path2D(),new Path2D()];
      const rx=w*.5/k,ry=h*.5/k;
      const segs=roads.nearby(x,y,Math.max(rx,ry)+64);
      for(const s of segs) {
        if(Math.abs(s.x-x)>rx+s.len||Math.abs(s.y-y)>ry+s.len)continue;
        const no=s.edge.attr[0],p=paths[no==='1'?2:no?1:0];
        p.moveTo(s.x,-s.y);p.lineTo(s.x+s.dx,-s.y-s.dy);
      }
      const weight=[Math.max(1.55,k*5),Math.max(2.8,k*7),Math.max(3.4,k*8)];
      for(let i=0;i<3;i++) paint(ctx,paths[i],'#18242b',(weight[i]+2)/k);
      for(let i=0;i<3;i++) paint(ctx,paths[i],['#849194','#b2bab6','#e6dcb2'][i],weight[i]/k);
    }
    if(!visited){
      visited=new Path2D();
      for(const e of visits)journey().paintRoad(visited,e);
    }
    if(visits.length)paint(ctx,visited,'#fff',(z<3?1.8:3)/k);
  }
  function labels(ctx,k,z,x,y,w,h,nav) {
    ctx.save();
    const size=Math.max(12,(device.pc?19:14)*device.unit);
    const taken=[];
    ctx.lineJoin='round';ctx.textAlign='center';
    function name(label,wx,wy,primary) {
      const a=w/2+(wx-x)*k,b=h/2+(y-wy)*k;
      if(a<0||a>=w||b<0||b>=h)return;
      const dy=primary?-15:20;
      ctx.font=primary?size+'px Gale,sans-serif':'600 '+size+'px sans-serif';
      const r=.5*ctx.measureText(label).width+6;
      if(!primary && taken.some(([A,B,R])=>Math.abs(A-a)<R+r&&Math.abs(B-b-dy)<size*1.5))return;
      taken.push([a,b+dy,r]);
      ctx.lineWidth=4;ctx.strokeStyle='#071319da';ctx.fillStyle=primary?theme.y:'#e2e9e7';
      ctx.strokeText(label,a,b+dy);ctx.fillText(label,a,b+dy);
    }
    const end=nav?.parts[nav.parts.length-1];
    if(end) {
      const {s,b}=end, wx=s.x+b*s.dx, wy=s.y+b*s.dy;
      const a=w/2+(wx-x)*k,j=h/2+(y-wy)*k;
      ctx.fillStyle=theme.y;ctx.strokeStyle=theme.k;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(a,j,6,0,Math.PI*2);ctx.fill();ctx.stroke();
      const id=nav.ringPatch??nav.ringTarget;
      if(id!=null)name(station(id),wx,wy,true);
    }
    if(z>2.6 && z<100)for(const [text,wx,wy] of places)name(text,wx,wy,false);
    ctx.restore();
  }
  return {open,draw,labels,scale};
}
