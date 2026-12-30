import { theme } from './theme.js';

// 小地图朝北缓存在离屏画布上。基础路网在第一帧可用，地形采样和等高线分帧完成。
// 1120 米的视域转 45° 后需 1584 米，另给换图和高速行驶留余量。
const SIDE = 2160, BASE = 112, HALF = SIDE/2;
const colors = [
  [21,51,70], [29,72,91], [72,90,100], [48,50,54], [39,41,44],
  [42,50,46], [40,56,47], [47,57,44], [54,53,52], [61,70,76],
];
function contour(g, field, n, step, h) {
  const pts = new Float32Array(8);
  let count=0;
  const cut = (p,q,x0,y0,x1,y1) => {
    if ((p<h)===(q<h)) return;
    const t=(h-p)/(q-p);
    pts[count++]=(x0+(x1-x0)*t)*step;
    pts[count++]=(y0+(y1-y0)*t)*step;
  };
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){
    const o=i+j*(n+1),a=field[o],b=field[o+1],c=field[o+n+2],d=field[o+n+1];
    if (Math.min(a,b,c,d)>=h || Math.max(a,b,c,d)<h) continue;
    count=0;
    cut(a,b,i,j,i+1,j); cut(b,c,i+1,j,i+1,j+1); cut(c,d,i+1,j+1,i,j+1); cut(d,a,i,j+1,i,j);
    for(let k=0;k+3<count;k+=4){g.moveTo(pts[k],pts[k+1]);g.lineTo(pts[k+2],pts[k+3]);}
  }
}
function dot(g,x,y,r,fill,stroke,width) {
  g.beginPath(); g.arc(x,y,r,0,7);
  g.fillStyle=fill; g.fill();
  if (stroke) {g.lineWidth=width;g.strokeStyle=stroke;g.stroke();}
}
function compass(ctx, angle, width) {
  const k=Math.max(.9,width/146);
  ctx.translate(width*.17,width*.87);
  ctx.scale(k,k);
  dot(ctx,0,0,10,'#0c151ee6');
  ctx.fillStyle='#fff';
  ctx.strokeStyle='#fff';ctx.lineWidth=1.4;ctx.lineJoin='miter';
  ctx.beginPath();ctx.moveTo(-2.5,4);ctx.lineTo(-2.5,-3);ctx.lineTo(2.5,4);ctx.lineTo(2.5,-3);ctx.stroke();
  ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(0,-12);ctx.lineTo(-3,-7);ctx.lineTo(3,-7);ctx.closePath();
  ctx.fillStyle=theme.y;ctx.fill();
}
export function createMinimap({ canvas, geo, roads, jobs, car, route, journey, selected, settings }) {
  const dpr=Math.min(2,devicePixelRatio||1),ctx=canvas.getContext('2d');
  const relief=document.createElement('canvas'), field=relief.getContext('2d');
  const owner = {};
  let base=null, spare=null, pending=null, scale=.15, CSS=0, size=0, seenAt=0;
  function measure(now) {
    if(now<seenAt)return;
    seenAt=now+1000;
    const w=canvas.clientWidth||BASE;
    if(Math.abs(w-CSS)<1)return;
    CSS=w;size=canvas.width=canvas.height=Math.round(CSS*dpr);
  }
  // 三种比例用不同的进出速度，避免临界速度反复切换。
  function level(v) {
    if(v>26)scale=.1;
    else if(v<11)scale=.16;
    else if((v>13&&scale!==.1)||(scale===.1&&v<22))scale=.125;
    return scale;
  }
  function streets(x,y) {
    const paths=[new Path2D(),new Path2D(),new Path2D(),new Path2D()];
    const seen=journey()?.surveyed;
    let previous, pen;
    for (const s of roads.segments(x,y,HALF)) {
      if (s.x+Math.max(0,s.dx)<x-HALF || s.x+Math.min(0,s.dx)>x+HALF ||
          s.y+Math.max(0,s.dy)<y-HALF || s.y+Math.min(0,s.dy)>y+HALF) continue;
      const e=s.edge;
      const tier=e.attr[0]==='1'?2:e.attr[0]?1:0;
      const i=selected(e)&&seen?.({s,t:.5})?3:tier;
      // 沿同一条路连续描边。分段画圆头会在城区重复栅格化上万个接缝。
      if (pen!==paths[i] || previous.edge!==e || previous.i+1!==s.i) paths[i].moveTo(s.x,-s.y);
      pen=paths[i];
      pen.lineTo(s.x+s.dx,-s.y-s.dy);
      previous=s;
    }
    return paths;
  }
  function network(g,paths,k) {
    const unit=1/k;
    const weights=[1.15,2,2.8,2.9];
    const ink=['#818787','#a3a9a9','#d9dbc9','#fff'];
    g.lineCap='round';g.lineJoin='round';
    for (let i=0;i<paths.length;i++) {
      g.lineWidth=(weights[i]+1.65)*unit;g.strokeStyle='#111a20';
      g.stroke(paths[i]);
    }
    for (let i=0;i<paths.length;i++) {
      g.lineWidth=weights[i]*unit; g.strokeStyle=ink[i];g.stroke(paths[i]);
    }
  }
  function* paint(request) {
    const {x,y,k,paths}=request, m=k*dpr, n=56, cell=SIDE/n;
    const px=Math.ceil(SIDE*m),el=spare||document.createElement('canvas'),g=el.getContext('2d',{alpha:false,willReadFrequently:true});
    spare=null;
    el.width=el.height=px;
    relief.width=relief.height=n+1;
    const img=field.createImageData(n+1,n+1), height=new Float32Array((n+1)**2);
    let lo=Infinity, hi=-Infinity;
    for(let j=0;j<=n;j++) {
      for(let i=0;i<=n;i++) {
        const wx=x-HALF+i*cell,wy=y+HALF-j*cell,o=i+j*(n+1);
        const z=height[o]=geo.base(wx,wy),type=geo.type(wx,wy);
        lo=Math.min(lo,z);hi=Math.max(hi,z);
        const color=colors[type]||colors[3];
        // 西北侧来光，水面不参与山体晕渲。
        const s=(!i||!j||type<2)?0:Math.max(-17,Math.min(18,(2*z-height[o-1]-height[o-n-1])*.8));
        for(let c=0;c<3;c++) img.data[o*4+c]=color[c]+s;
        img.data[o*4+3]=255;
      }
      if(j%6===5)yield;
    }
    field.putImageData(img,0,0);
    const extra=cell*m*.5;
    g.drawImage(relief,-extra,-extra,px+2*extra,px+2*extra);
    yield;
    const step=hi-lo>600?100:hi-lo>160?50:20;
    for(let h=Math.ceil(lo/step)*step;h<hi;h+=step){
      g.beginPath();
      contour(g,height,n,cell*m,h+.01);
      g.strokeStyle=h%(step*5)===0?'#d6f0ff44':'#d6f0ff24';
      g.lineWidth=dpr*.8;
      g.stroke();
      yield;
    }
    g.setTransform(m,0,0,m,(HALF-x)*m,(HALF+y)*m);
    network(g,paths,k);
    // 密集城区有数万条路径。整张图只栅格化一次，旋转时直接采样位图。
    spare=base?.el||null;
    base={el,x,y,k,n:request.n,percent:request.percent,at:performance.now()};
    pending=null;
  }

  let paintedAt=-Infinity, heading=0, lastX=0, lastY=0, lastMap, lastRoute, lastNorth;
  return function draw(others) {
    if(!settings().showMap)return;
    const c=car(),now=performance.now();
    measure(now);
    const k=level(Math.abs(c.speed))*CSS/BASE;
    const gap=tile=>Math.max(Math.abs(c.x-tile.x),Math.abs(c.y-tile.y));
    // 换地方时同时替换排队中的请求，首帧先画矢量路网。高速越过重绘边缘也不会留空。
    const percent=journey()?.percent;
    if ((!pending||gap(pending)>230) && (!base||base.k!==k||gap(base)>170||
        geo.version!==base.n&&now-base.at>4000||percent!==base.percent&&now-base.at>9000)) {
      pending={x:c.x,y:c.y,k,paths:streets(c.x,c.y),n:geo.version,percent};
      jobs.add(paint(pending),2,'minimap',owner);
    }
    const mid=size/2, m=k*dpr, north=settings().mapTurn==='north',nav=route();
    // 不到半个像素的位移合并到下一帧。其他车辆和任务标记仍按时刷新。
    if(base && base===lastMap && nav===lastRoute && base.k===k && north===lastNorth &&
        now-paintedAt<80 && Math.abs(c.heading-heading)*mid<.4 &&
        (Math.abs(c.x-lastX)+Math.abs(c.y-lastY))*m<.4)return;
    paintedAt=now;heading=c.heading;lastX=c.x;lastY=c.y;lastMap=base;lastRoute=nav;lastNorth=north;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle='#273234';ctx.fillRect(0,0,size,size);
    ctx.translate(mid,mid);
    if(!north)ctx.rotate(-c.heading);
    const cached=base&&gap(base)<275;
    if(cached){
      const w=SIDE*m;
      ctx.drawImage(base.el,(base.x-c.x)*m-w/2,(c.y-base.y)*m-w/2,w,w);
    }
    ctx.scale(m,m);ctx.translate(-c.x,c.y);
    if(!cached&&pending)network(ctx,pending.paths,k);
    const r=CSS/k;
    if(nav) {
      ctx.beginPath();
      for(let i=Math.max(0,(nav.index||0)-12);i<nav.parts.length;i++) {
        const p=nav.parts[i];
        if(p.start>(nav.progress||0)+2*r)break;
        ctx.moveTo(p.s.x+p.s.dx*p.a,-p.s.y-p.s.dy*p.a);
        ctx.lineTo(p.s.x+p.s.dx*p.b,-p.s.y-p.s.dy*p.b);
      }
      ctx.lineCap='round';
      ctx.strokeStyle='#102029';ctx.lineWidth=7/k;ctx.stroke();
      ctx.strokeStyle=theme.y;ctx.lineWidth=4.4/k;ctx.stroke();
      const end=nav.parts[nav.parts.length-1];
      if(end&&nav.length-(nav.progress||0)<r*1.6) {
        dot(ctx,end.s.x+end.s.dx*end.b,-end.s.y-end.s.dy*end.b,5/k,theme.y,theme.k,2/k);
      }
    }
    ctx.lineWidth=1.3/k;
    journey()?.markers(ctx,k,c.x,c.y,r);
    for(const o of others) {
      if (Math.abs(o.x-c.x)>r||Math.abs(o.y-c.y)>r)continue;
      dot(ctx,o.x,-o.y,2.2/k,'#d6ebf9','#12212c',1/k);
    }
    for (const p of journey()?.convoy || []) {
      if (p.visible) dot(ctx,p.x,-p.y,4/k,'#65ead6',theme.k,1.4/k);
    }
    ctx.setTransform(dpr,0,0,dpr,mid,mid);
    if(north)ctx.rotate(c.heading);
    ctx.beginPath();
    ctx.moveTo(0,-9);ctx.lineTo(6.5,7);ctx.lineTo(0,4);ctx.lineTo(-6.5,7);
    ctx.closePath();ctx.lineJoin='round';ctx.lineWidth=2.5;ctx.strokeStyle=theme.k;
    ctx.stroke();ctx.fillStyle='#fff';ctx.fill();
    ctx.setTransform(dpr,0,0,dpr,0,0);
    compass(ctx,north?0:-c.heading,CSS);
  };
}
