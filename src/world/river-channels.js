import { Vector2, Vector3 } from 'three';
import channels from '../generated/channels.js';
import { fineLayer, fineSlots } from './fine-relief.js';

// 远山高程只占第五层左下角的 1024²。其余两块存同一水线的近、远岸距，5 级/米。
// 255 留给海湖和专用水体，248 是原百米水域格里退出来的干地。
const side = fineSlots * 128, block = 3000;
function reader(bytes) {
  let k = 0;
  function uint() {
    let v = 0, shift = 0, b;
    do {
      b = bytes.charCodeAt(k++);
      v |= (b & 127) << shift;
      shift += 7;
    } while (b & 128);
    return v;
  }
  const delta = v => (v >>> 1) ^ -(v & 1);
  return { uint, length: bytes.length, position: () => k, seek: offset => k = offset, step: () => delta(uint()) };
}

export function riverChannels(geo) {
  const stride = geo.w, field = geo.fine.codes;
  const mask = new Uint8Array(stride * geo.h);
  const runs = reader(atob(channels.runs)), index = reader(atob(channels.index)), lines = atob(channels.paths);
  for (let i = 0; runs.position() < runs.length;) {
    i += runs.uint();
    const end = i + runs.uint();
    mask.fill(1, i, end);
    i = end;
  }
  const ranges = new Map();
  for (let id = 0, end = 0; index.position() < index.length;) {
    id += index.uint();
    const start = end;
    end += index.uint();
    ranges.set(id, [start, end]);
  }

  // 靠近车的三层地表缓存用 100 米地类和米湖专图。先排除可能插值到的水面。
  function dryRadius(x, y, map) {
    if (Math.abs(x-592300)<3800 && Math.abs(y-568400)<3000) return 0;
    const u=x-geo.x, v=y-geo.y, col=Math.round(u/100), row=Math.round(v/100);
    let gap=540;
    for (let j=row-7; j<=row+7; j++) for (let i=col-7; i<=col+7; i++) {
      const pair=geo.classes[j*stride+(i>>1)];
      if ((i%2 ? pair&15 : pair>>4)===1)
        gap=Math.min(gap,Math.max(Math.abs(i*100-u),Math.abs(j*100-v))-118);
    }
    // 每 12 米找一次岸距小于 22 米的点，覆盖最细河道，并给 33 米砾滩留余量。
    const end=Math.ceil(gap/12)*8;
    for (let j=-end; j<=end; j+=8) {
      const base=(side/2+j)*side+side/2;
      for (let i=-end; i<=end; i+=8) {
        if (map[base+i]<190) gap=Math.min(gap,Math.max(Math.abs(i),Math.abs(j))*1.5-60);
      }
    }
    return Math.max(0,gap);
  }
  function chart(left, bottom, width, height, step, snap, origin) {
    let x0, y0, west, south, job, deadline, leftEdge, rightEdge, lower, upper;
    const offset = bottom * stride + left, paths = reader(lines);
    // 在备用图中分帧补带。最后才一起切换纹理、物理水线和图心。
    const next = new Uint8Array(width*height);
    const rows = Array.from({length: height}, (_, j) => next.subarray(j*width,(j+1)*width));
    const overlap = [-snap/step,0,snap/step].map(dx => Array.from({length:height}, (_, j) => {
      const row=offset+j*stride;
      return field.subarray(row+Math.max(0,dx),row+width+Math.min(0,dx));
    }));
    function paint(x, y, r, u, v, s, start) {
      const pad = Math.max(r, s) + 34;
      const a = Math.max(leftEdge, Math.ceil((Math.min(x,u)-pad-x0)/step));
      const b = Math.min(rightEdge-1, Math.floor((Math.max(x,u)+pad-x0)/step));
      if (b < a) return -1;
      const c = Math.max(lower, Math.ceil((Math.min(y,v)-pad-y0)/step));
      const d = Math.min(upper-1, Math.floor((Math.max(y,v)+pad-y0)/step));
      const dx = u-x, dy = v-y, inv = 1/Math.max(1, dx*dx+dy*dy);
      for (let j = Math.max(c,start); j <= d; j++) {
        if (!(j&15) && performance.now()>=deadline) return j;
        const row = j*width, py = y0+j*step-y;
        for (let i = a; i <= b; i++) {
          const k = row+i;
          if (!next[k] || next[k] === 255) continue;
          const px = x0+i*step-x;
          const t = Math.min(1, Math.max(0, (px*dx+py*dy)*inv));
          const ex = px-dx*t, ey = py-dy*t;
          const edge = Math.sqrt(ex*ex+ey*ey)-(r+(s-r)*t);
          next[k] = Math.min(next[k], Math.max(0, Math.round(80+5*edge)));
        }
      }
      return -1;
    }
    function move(x, y) {
      const cx = Math.round(x/snap)*snap, cy = Math.round(y/snap)*snap;
      if (cx===origin.x && cy===origin.y && west!==undefined) {
        job = null;
        return true;
      }
      if (!job || cx!==x0+width*step/2 || cy!==y0+height*step/2) {
        x0 = cx-width*step/2;
        y0 = cy-height*step/2;
        job = prepare(cx,cy);
      }
      // 首次定位和跨区传送没有可沿用的旧图，在载入画面内完成。
      const drift = Math.max(Math.abs(origin.x-cx), Math.abs(origin.y-cy));
      deadline = west===undefined || drift>snap ? Infinity : performance.now()+.39;
      const ready = job.next().done;
      if (ready) job = null;
      return ready;
    }
    function* prepare(cx, cy) {
      const dx = (x0-west)/step, dy = (y0-south)/step;
      if (deadline!==Infinity) {
        const a = Math.max(0,-dx), b = Math.min(width,width-dx);
        const c = Math.max(0,-dy), d = Math.min(height,height-dy);
        const input = overlap[1+dx*step/snap];
        for (let j=c; j<d; j++) {
          if (!(j&63) && performance.now()>=deadline) yield;
          next.set(input[j+dy],j*width+a);
        }
        if (dx) yield* strip(dx>0?b:0, c, dx>0?width:a, d);
        if (dy) yield* strip(0, dy>0?d:0, width, dy>0?height:c);
        yield;
      } else yield* strip(0, 0, width, height);
      for (let j=0; j<height; j++) field.set(rows[j],offset+j*stride);
      west=x0;
      south=y0;
      origin.set(cx,cy);
      if (origin.isVector3) origin.z = dryRadius(cx,cy,next);
      geo.fine.copy?.(fineLayer, left, bottom, width, height);
    }
    function* strip(x1, y1, x2, y2) {
      const xMin=Math.floor((x0+x1*step)/block)-1, xMax=Math.floor((x0+x2*step)/block)+1;
      const yMin=Math.floor((y0+y1*step)/block)-1, yMax=Math.floor((y0+y2*step)/block)+1;
      leftEdge=x1;
      rightEdge=x2;
      lower=y1;
      upper=y2;
      // 整段填同一地类，避开在车位换格时遍历每一个远图像素。
      for (let j = y1; j < y2; j++) {
        if (!(j&15) && performance.now()>=deadline) yield;
        const row = j*width, line = Math.floor((y0+j*step-geo.y)/200)*stride;
        let col = Math.floor((x0+x1*step-geo.x)/200);
        for (let i = x1; i < x2; col++) {
          const end = Math.min(x2, Math.ceil((geo.x+(col+1)*200-x0)/step));
          next.fill(mask[line+col] ? 248 : 255, row+i, row+end);
          i = end;
        }
      }
      // 线段从 3 km 格内起笔，跨格延伸不到一个格。
      for (let j=yMin; j<=yMax; j++)
        for (let i=xMin; i<=xMax; i++) {
          const range = ranges.get(i+j*1024);
          if (!range) continue;
          paths.seek(range[0]);
          while (paths.position() < range[1]) {
            if (performance.now()>=deadline) yield;
            let n = paths.uint(), x = paths.uint()*3, y = paths.uint()*3, r = paths.uint();
            while (--n) {
              const code = paths.uint(), s = code & 1 ? paths.uint() : r;
              const dx = (code >>> 2) ^ -((code >>> 1) & 1), dy = paths.step();
              let start=0;
              while ((start=paint(x,y,r,x+3*dx,y+3*dy,s,start))>=0) yield;
              x += 3*dx;
              y += 3*dy;
              r = s;
            }
          }
        }
    }
    function distance(x, y) {
      const u = (x-west)/step, v = (y-south)/step;
      if (!(u>=0 && v>=0 && u<width-1 && v<height-1)) return null;
      const i = Math.floor(u), j = Math.floor(v), k = offset + j*stride+i;
      const a = u-i, b = v-j;
      const edge = (field[k]*(1-a)+field[k+1]*a)*(1-b)+(field[k+stride]*(1-a)+field[k+stride+1]*a)*b;
      if (edge > 251.5) return null;
      const d = (edge-80)*.2;
      return Math.abs(d)<4 ? d+bankRoughness(x,y) : d;
    }
    return { move, distance, origin };
  }
  const near = chart(0, side, side, side, 1.5, 300, new Vector3());
  const far = chart(side, 0, stride-side, geo.h, 10, 1600, new Vector2());
  return { near, far };
}

// 水边只做米级起伏。和着色器一起计算，细砾的明暗不改变车轮触水位置。
function bankRoughness(x,y) {
  x-=500000;
  y-=400000;
  return .83*Math.sin(.086*x+.113*y+1.6*Math.sin(.19*y))+
    .36*Math.sin(.39*x-.41*y)+.15*Math.sin(1.47*x+1.12*y);
}

export const channelGLSL = `
uniform vec3 riverNear;
uniform vec2 riverFar;
float bankRoughness(vec2 p){
 vec2 q=p-vec2(500000.,400000.);
 return .83*sin(dot(q,vec2(.086,.113))+1.6*sin(.19*q.y))+
   .36*sin(dot(q,vec2(.39,-.41)))+.15*sin(dot(q,vec2(1.47,1.12)));
}
// 十米格双线性插值会削平窄河的槽底。在中心两侧跨岸取样还原断面。
// 沿两轴各走 15 米，距中线的投影平方和为 225；两端岸距之差给出离心距离。
float sectionEdge(vec2 p,float edge,float blend,out float radius){
 radius=16.;
 if(blend==0.||edge< -10.)return edge;
 vec2 size=vec2(textureSize(geoMaps,0).xy);
 vec2 uv=(p-riverFar)*.1+(size+vec2(${side}.,0.))*.5+.5;
 vec2 dx=vec2(1.5,0.);
 vec2 a=vec2(textureLod(geoMaps,vec3((uv+dx)/size,${fineLayer}.),0.).r,
             textureLod(geoMaps,vec3((uv+dx.yx)/size,${fineLayer}.),0.).r)*51.-16.;
 vec2 b=vec2(textureLod(geoMaps,vec3((uv-dx)/size,${fineLayer}.),0.).r,
             textureLod(geoMaps,vec3((uv-dx.yx)/size,${fineLayer}.),0.).r)*51.-16.;
 vec2 m=.5*(a+b),h=.5*abs(a-b);
 float r=.5*(sqrt(max(0.,450.-(m.x-m.y)*(m.x-m.y)))-m.x-m.y);
 // 弯道内侧两次取样可能落在同一岸，修正限于半格。
 r=max(1.35,r);
 radius=mix(radius,r,blend);
 float d=max(h.x,h.y)-r;
 return edge-blend*clamp(edge-d,0.,5.);
}
float channelEdge(vec2 p){
 vec2 d=abs(p-center);
 float span=max(d.x,d.y);
 if(span>7500.)return 255.;
 vec2 size=vec2(textureSize(geoMaps,0).xy);
 float a=0.;
 if(span<510.){
   vec2 localP=p-riverNear.xy;
   vec2 uv=localP/1.5+vec2(${side/2}.,${side*1.5}.)+.5;
   a=textureLod(geoMaps,vec3(uv/size,${fineLayer}.),0.).r;
   if(span<=335.)return 255.*a;
 }
 vec2 uv=(p-riverFar)*.1+(size+vec2(${side}.,0.))*.5+.5;
 float b=textureLod(geoMaps,vec3(uv/size,${fineLayer}.),0.).r;
 return 255.*mix(a,b,smoothstep(335.,510.,span));
}`;
