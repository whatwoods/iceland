import { Vector2, Vector3 } from 'three';
import channels from '../generated/channels.js';
import { fineLayer, fineSlots } from './fine-relief.js';

// 远山高程只占第五层左下角的 1024²。其余两块存同一水线的近、远岸距，5 级/米。
// 255 留给海湖和专用水体，248 是原百米水域格里退出来的干地。
const side = fineSlots * 128, block = 3000;
function reader(source) {
  const bytes = atob(source);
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
  const runs = reader(channels.runs), index = reader(channels.index), paths = reader(channels.paths);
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

  // 近图中心到最近的接管格。留出双线性插值的边，干地上的两遍地形都能跳过取样。
  function dryRadius(x, y) {
    const u = x-geo.x, v = y-geo.y, col = Math.floor(u/200), row = Math.floor(v/200);
    let gap = 500;
    for (let j=row-3; j<=row+3; j++) for (let i=col-3; i<=col+3; i++) {
      if (!mask[j*stride+i]) continue;
      gap = Math.min(gap, Math.max(Math.abs(i*200+100-u), Math.abs(j*200+100-v))-100);
    }
    return Math.max(0, gap-2);
  }
  function chart(left, bottom, width, height, step, snap, origin) {
    let x0, y0, leftEdge, rightEdge, lower, upper;
    const offset = bottom * stride + left;
    function paint(x, y, r, u, v, s) {
      const pad = Math.max(r, s, .55*step) + 34;
      const a = Math.max(leftEdge, Math.ceil((Math.min(x,u)-pad-x0)/step));
      const b = Math.min(rightEdge-1, Math.floor((Math.max(x,u)+pad-x0)/step));
      if (b < a) return;
      const c = Math.max(lower, Math.ceil((Math.min(y,v)-pad-y0)/step));
      const d = Math.min(upper-1, Math.floor((Math.max(y,v)+pad-y0)/step));
      const dx = u-x, dy = v-y, inv = 1/Math.max(1, dx*dx+dy*dy);
      for (let j = c; j <= d; j++) {
        const row = offset + j*stride, py = y0+j*step-y;
        for (let i = a; i <= b; i++) {
          const k = row+i;
          if (!field[k] || field[k] === 255) continue;
          const px = x0+i*step-x;
          const t = Math.min(1, Math.max(0, (px*dx+py*dy)*inv));
          const ex = px-dx*t, ey = py-dy*t;
          // 远图至少跨一格，避免弯道两侧采样都落在干滩上。
          const edge = Math.sqrt(ex*ex+ey*ey)-Math.max(.55*step, r+(s-r)*t);
          field[k] = Math.min(field[k], Math.max(0, Math.round(80+5*edge)));
        }
      }
    }
    function move(x, y) {
      const cx = Math.round(x/snap)*snap, cy = Math.round(y/snap)*snap;
      const west = cx-width*step/2, south = cy-height*step/2;
      if (west === x0 && south === y0) return;
      const dx = (west-x0)/step, dy = (south-y0)/step;
      x0 = west;
      y0 = south;
      origin.set(cx,cy);
      if (origin.isVector3) origin.z = dryRadius(cx,cy);
      if (Math.abs(dx)<width && Math.abs(dy)<height) {
        // 坐标对齐世界格点，平移后只需补两条新带。按源行方向拷贝以免覆盖未读的行。
        const a = Math.max(0,-dx), b = Math.min(width,width-dx);
        const c = Math.max(0,-dy), d = Math.min(height,height-dy);
        for (let j = c; j < d; j++) {
          const row = offset + (dy<0 ? d-1-j+c : j)*stride;
          field.copyWithin(row+a, row+a+dx+dy*stride, row+b+dx+dy*stride);
        }
        if (dx) strip(dx>0?b:0, c, dx>0?width:a, d);
        if (dy) strip(0, dy>0?d:0, width, dy>0?height:c);
      } else strip(0, 0, width, height);
      geo.fine.upload();
    }
    function strip(x1, y1, x2, y2) {
      leftEdge=x1;
      rightEdge=x2;
      lower=y1;
      upper=y2;
      // 整段填同一地类，避开在车位换格时遍历每一个远图像素。
      for (let j = y1; j < y2; j++) {
        const row = offset + j*stride, line = Math.floor((y0+j*step-geo.y)/200)*stride;
        let col = Math.floor((x0+x1*step-geo.x)/200);
        for (let i = x1; i < x2; col++) {
          const end = Math.min(x2, Math.ceil((geo.x+(col+1)*200-x0)/step));
          field.fill(mask[line+col] ? 248 : 255, row+i, row+end);
          i = end;
        }
      }
      // 线段从 3 km 格内起笔，跨格延伸不到一个格。
      for (let j = Math.floor((y0+y1*step)/block)-1; j <= Math.floor((y0+y2*step)/block)+1; j++)
        for (let i = Math.floor((x0+x1*step)/block)-1; i <= Math.floor((x0+x2*step)/block)+1; i++) {
          const range = ranges.get(i+j*1024);
          if (!range) continue;
          paths.seek(range[0]);
          while (paths.position() < range[1]) {
            let n = paths.uint(), x = paths.uint()*3, y = paths.uint()*3, r = paths.uint();
            while (--n) {
              let dx = paths.step(), dy = paths.step(), s = r;
              if (!dx && !dy) {
                s = paths.uint();
                dx = paths.step();
                dy = paths.step();
              }
              paint(x,y,r,x+3*dx,y+3*dy,s);
              x += 3*dx;
              y += 3*dy;
              r = s;
            }
          }
        }
    }
    function distance(x, y) {
      const u = (x-x0)/step, v = (y-y0)/step;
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
float channelEdge(vec2 p){
 vec2 d=abs(p-center);
 float span=max(d.x,d.y);
 if(span>7700.)return 255.;
 vec2 size=vec2(textureSize(geoMaps,0).xy);
 float a=0.;
 if(span<590.){
   vec2 localP=p-riverNear.xy;
   if(span<=335.&&max(abs(localP.x),abs(localP.y))<riverNear.z)return 255.;
   vec2 uv=localP/1.5+vec2(${side/2}.,${side*1.5}.)+.5;
   a=textureLod(geoMaps,vec3(uv/size,${fineLayer}.),0.).r;
   if(span<=335.)return 255.*a;
 }
 vec2 uv=(p-riverFar)*.1+(size+vec2(${side}.,0.))*.5+.5;
 float b=textureLod(geoMaps,vec3(uv/size,${fineLayer}.),0.).r;
 return 255.*mix(a,b,smoothstep(335.,590.,span));
}`;
