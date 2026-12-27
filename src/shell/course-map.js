// 只用已加载的真实路段和高程。赛事路线的长度可以含多圈，缩略图只需描一圈。
import { theme } from '../ui/theme.js';
import { drawRidge, routeHeight } from '../ui/ridge.js';
import { h } from './kit.js';

const TAU = Math.PI*2;
function trace(course) {
  const points = [];
  let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
  function point(x,y) {
    points.push([x,y]);
    x0=Math.min(x0,x); x1=Math.max(x1,x);
    y0=Math.min(y0,y); y1=Math.max(y1,y);
  }
  for (const {s,a,b,start} of course.parts) {
    if (course.lapLength && start>=course.lapLength-.001) break;
    if (!points.length) point(s.x+s.dx*a,s.y+s.dy*a);
    point(s.x+s.dx*b,s.y+s.dy*b);
  }
  return {points,cx:(x0+x1)/2,cy:(y0+y1)/2,dx:x1-x0,dy:y1-y0};
}

// 静态预览适度加深坡面。高度取自游戏的两档地形，首屏不再另下底图。
function relief(g,geo,x,y,k,w,h) {
  const plane = document.createElement('canvas');
  const cols=plane.width=Math.min(140, Math.ceil(w/3));
  const rows=plane.height=Math.max(1,Math.round(h*cols/w));
  const pixels=plane.getContext('2d');
  const data=pixels.createImageData(cols,rows);
  const step=w/cols/k;
  const prev=new Float32Array(cols);
  let value=0;
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++) {
    const height=routeHeight(geo,x+(i+.5-cols/2)*step,y-(j+.5-rows/2)*step);
    const slope=((i ? height-value : 0)+(j ? height-prev[i] : 0))/step;
    value=prev[i]=height;
    const p=(j*cols+i)*4;
    const shade=Math.min(27,Math.max(-10,Math.min(12,height/50)+slope*70));
    data.data[p]=31+shade;
    data.data[p+1]=30+shade;
    data.data[p+2]=27+shade;
    data.data[p+3]=255;
  }
  pixels.putImageData(data,0,0);
  g.drawImage(plane,0,0,w,h);
}

function draw(canvas,course,roads,geo,mini) {
  const W=canvas.clientWidth,H=canvas.clientHeight;
  if (!W || !H) return;
  const px=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(W*px);
  canvas.height=Math.round(H*px);
  const g=canvas.getContext('2d');
  g.setTransform(px,0,0,px,0,0);
  const {points,cx,cy,dx,dy}=trace(course);
  if(points.length<2)return;
  // 不拉伸路线。终点旗和起点圆点留在画幅内。
  const unit=Math.max(.8,Math.min(1.8,W/(mini?178:392)));
  const margin=unit*(mini?7:13);
  const k=Math.min((W-margin*2)/Math.max(1,dx),(H-margin*2)/Math.max(1,dy));
  if(!(k>0))return;
  const x=t=>W/2+(t-cx)*k, y=t=>H/2-(t-cy)*k;
  g.lineCap=g.lineJoin='round';
  if (!mini) {
    relief(g,geo,cx,cy,k,W,H);
    // 公路之旅有的超过百公里，只画底图和路线，避免一次遍历全岛路网。
    const r=Math.hypot(W,H)/2/k;
    if(r<=15000){
      g.beginPath();
      for(const s of roads.segments(cx,cy,r)){
        g.moveTo(x(s.x),y(s.y));
        g.lineTo(x(s.x+s.dx),y(s.y+s.dy));
      }
      g.lineWidth=unit;
      g.strokeStyle='rgba(247,242,228,.18)';
      g.stroke();
    }
    // 两个刻度随地图比例尺调整。
    const scale=W*.18/k, power=10**Math.floor(Math.log10(scale));
    const m=power*(scale/power<2 ? 1 : scale/power<5 ? 2 : 5);
    g.save();
    g.lineWidth=1.2*unit;
    g.strokeStyle=g.fillStyle='rgba(252,250,245,.72)';
    g.font='600 '+11*unit+'px sans-serif';
    g.fillText(m>=1000 ? (m/1000)+' km' : m+' m',8*unit,H-11*unit);
    g.beginPath();
    g.moveTo(8*unit,H-7*unit);
    g.lineTo(8*unit+m*k,H-7*unit);
    g.stroke();
    g.restore();
  }
  g.beginPath();
  for(const [a,b] of points)g.lineTo(x(a),y(b));
  g.lineWidth=(mini?4.6:6.6)*unit;
  g.strokeStyle=theme.k;
  g.stroke();
  g.lineWidth=(mini?2.1:3.4)*unit;
  g.strokeStyle=theme.y;
  g.stroke();
  const [sx,sy]=points[0], [fx,fy]=points.at(-1);
  const spot=(a,b,r,fill)=>{
    g.beginPath();
    g.arc(x(a),y(b),r*unit,0,TAU);
    g.strokeStyle=theme.k;
    g.lineWidth=unit*2;
    g.stroke();
    g.fillStyle=fill;
    g.fill();
  };
  if(Math.hypot(sx-fx,sy-fy)*k>10*unit)spot(sx,sy,mini?3:5,theme.y);
  spot(fx,fy,mini?3.5:5.6,'white');
  if(!mini) {
    // 起终点重合时显示方格旗。
    g.translate(x(fx),y(fy));
    g.scale(unit,unit);
    g.fillStyle=theme.k;
    for(let j=0;j<3;j++)for(let i=0;i<3;i++)if((i+j)%2===0)g.fillRect(i*2.6-3.9,j*2.6-3.9,2.6,2.6);
  }
}

// 同一个观察器跟随容器变化，离开菜单时释放引用。
const drawings = new WeakMap();
let observer;
function observe(canvas,paint) {
  drawings.set(canvas,paint);
  observer ??= new ResizeObserver(entries=>{
    for (const {target} of entries) {
      if(!target.isConnected) observer.unobserve(target);
      else if(target.clientWidth && target.clientHeight) drawings.get(target)?.();
    }
  });
  // 合并快速切分区、换选中项造成的瞬时查路请求。
  requestAnimationFrame(()=>{ if(canvas.isConnected) observer.observe(canvas); });
}

export function courseMap(get,roads,geo,mini=false) {
  const map=h('canvas.route-shape',{'aria-label':'路线走向，白色为终点'});
  let course;
  observe(map,()=>draw(map,course??=get(),roads,geo,mini));
  if (mini) return map;
  const profile=h('canvas.ridge.wide',{'aria-label':'沿途海拔，白色为铺装路，棕色为砂石路'});
  observe(profile,()=>drawRidge(profile,course??=get(),geo));
  return h('div.hp-plan',null,map,h('div.hp-section',null,h('span',null,'海拔'),profile));
}
