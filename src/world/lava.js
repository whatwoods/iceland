import scanData from './lava-scans.js';
import { atDetail } from '../quality.js';
import { rockWindow, surface, overRoadbed } from './rock-window.js';
import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraRange, ditherPhase, groundDiscard } from './camera-fade.js';
import { carContactGLSL } from './road-cars.js';
import { hash } from './meadow-plants.js';
import { junctionClearance } from './road-junction.js';
import { inParking } from './reynis-parking.js';
import { houses } from './settlement-data.js';
import { onTrail } from './wild-trails.js';
import { raced } from './rocks.js';
import { mossyLavaAt, nearLava } from './volcanic-ground.js';
import { westLava } from './projection.js';
import { inRift } from './rift.js';
import { inLagoon, nearLagoon } from './lagoon.js';

// 挡车的露岩和近景苔垫都固定在 1.75 米格上。远层只补低缓起伏，不替换近景石头。
const rings = [
  { spacing: 1.75, variants: 4, salt: 800 },
  { spacing: 11, variants: 2, salt: 840 },
];
const extent = [62, 72, 80], horizon = [155, 186, 214];
const solidTall = 1.0;
export const fleeceEnd = 8;
const near = {};

// Laugahraun 黑曜岩熔岩舌，三个椭圆加边界起伏，和 mountain-light.js 的 rhyolite() 同一个式子。小于 1 在熔岩上。
export function obsidian(x, y) {
  const px = x - 497000, py = y - 387500;
  if (px < -2100 || px > 300 || py < -1700 || py > 150) return 9;
  const wx = px + 90 * Math.sin(py * .0093) + 55 * Math.sin(py * .031 + px * .013);
  const wy = py + 90 * Math.sin(px * .0081 + 1.7) + 55 * Math.sin(px * .027 - py * .017);
  return Math.min(Math.hypot((wx + 1100) / 760, (wy + 900) / 520), Math.hypot((wx + 560) / 560, (wy + 520) / 260),
    Math.hypot((wx + 190) / 300, (wy + 270) / 150));
}

// 归一化包围盒中的扫描坐标。每个顶点记录下一档折叠后的索引，UV 接缝也落在同一个点。
function scans() {
  const words = new Uint16Array(Uint8Array.from(atob(scanData), c => c.charCodeAt(0)).buffer);
  let cursor = 0;
  return Array.from({length: 8}, () => [14,8,8,8].map(stride => {
    const count = words[cursor++], length = words[cursor++];
    const data = words.subarray(cursor, cursor += count*stride);
    const faces = words.subarray(cursor, cursor += length);
    return { data, stride, faces };
  }));
}

export function scannedRocks() {
  const source = scans();
  return (id, lod) => cluster(source, [[id, 0, 0, 1, 1, 1, 0]], lod)[lod];
}

// 主脊顶高统一，侧板沿局部 X 轴翻起。编号、中心、半宽、半深、顶高、转角、坡度。
const clusters = [
  [[7,0,0,1.04,.92,1.1,.4]],
  [[5,.06,.13,.97,.78,1.1,-.34],[3,-.19,-.57,.82,.38,.56,-.46,.45]],
  [[4,0,0,.98,.96,1.1,-.59]],
  [[2,-.12,-.08,.80,.94,1.1,1.9],[0,.55,.30,.38,.54,.55,-.83,-.6],[6,-.46,.59,.46,.32,.45,.32,.54]],
];
const aspect = [[2.1227, 2.3272, 3.0322],
  [1.9415, 1.9109, 2.0072],
  [0.0769, 0.0477, 0.1443],
  [1.8933, 1.6989, 2.7014],
  [1.0674, 0.9434, 0.967],
  [1.5843, 0.897, 1.4239],
  [0.3672, 0.3083, 0.571],
  [1.1093, 1.0272, 1.8625]];

function cluster(source, pieces, finest = 0) {
  const levels = [];
  for (let level=3;level>=finest;level--) {
    const faces=[], pos=[], normal=[], skin=[], shift=[], uv=[], tangents=[], parents=[];
    let offset=0;
    for (const [id,x,z,w,d,h,angle,tilt=0] of pieces) {
      const {data,stride,faces:ix}=source[id][level], base=pos.length/3;
      for (const i of ix) faces.push(base+i);
      const cs=Math.cos(angle), sn=Math.sin(angle);
      const [ax,ay,az]=aspect[id], sx=2*w/ax, sy=(h+.52)/ay, sz=2*d/az;
      for (let k=0;k<data.length;k+=stride) {
        const u=data[k]/65535, v=data[k+1]/65535, b=data[k+2]/65535;
        const dx=(u*2-1)*w, dz=(b*2-1)*d, y=v*(h+.52)-.52+tilt*dx;
        // 深埋下半面抵消坡地高差，保留可见断面的扫描比例。
        const foot=1-T.MathUtils.smoothstep(v,.04,.35);
        pos.push(x+cs*dx-sn*dz,y-.69*foot,z+sn*dx+cs*dz);
        // 每个侧块按实例种子沿接缝滑移，不移动碰撞中心或改变岩冠高度。
        shift.push(.27*x,0,.29*z);
        skin.push(data[k+6]/65535,h/1.1,T.MathUtils.smoothstep(y,-.14,.23),v);
        const ny=(data[k+4]/32767.5-1)/sy;
        const nx=(data[k+3]/32767.5-1)/sx-tilt*ny, nz=(data[k+5]/32767.5-1)/sz;
        const len=Math.hypot(nx,ny,nz);
        normal.push((cs*nx-sn*nz)/len,ny/len,(sn*nx+cs*nz)/len);
        if (!level) {
          uv.push(data[k+8]/65535,1-data[k+9]/65535);
          const tx=(data[k+10]/32767.5-1)*sx, ty=(data[k+11]/32767.5-1)*sy, tz=(data[k+12]/32767.5-1)*sz;
          tangents.push(cs*tx-sn*tz,ty+tilt*tx,sn*tx+cs*tz,data[k+13]?1:-1);
        }
        parents.push(offset+data[k+7]);
      }
      if (level<3) {
        const low=source[id][level+1];
        offset+=low.data.length/low.stride;
      }
    }
    const g=new T.BufferGeometry();
    g.setIndex(faces);
    for (const [name,array] of Object.entries({position:pos,normal,lavaSkin:skin,rugged:shift})) {
      const size=name==='lavaSkin'?4:3;
      const attribute = data => name==='position' ? new T.Float32BufferAttribute(data,size)
        : new T.Int16BufferAttribute(Int16Array.from(data,v=>Math.round(v*32767)),size,true);
      g.setAttribute(name,attribute(array));
      if (level===3) continue;
      const src=levels[level+1].attributes[name].array, low=new src.constructor(array.length);
      for (let i=0;i<parents.length;i++) for (let j=0;j<size;j++) low[i*size+j]=src[parents[i]*size+j];
      g.setAttribute('low_'+name,new T.BufferAttribute(low,size,name!=='position'));
    }
    if (!level) {
      g.setAttribute('uv',new T.Uint16BufferAttribute(Uint16Array.from(uv,v=>Math.round(v*65535)),2,true));
      g.setAttribute('scanTangent',new T.Float32BufferAttribute(tangents,4));
    }
    levels[level]=g;
  }
  return levels;
}
// 4.8 米周期，最近两簇的距离差刻出枕边。顶点和像素共用同一张高度图。
function cushionMap() {
  const n=128, height=new Float32Array(n*n), pixels=new Uint8Array(n*n*4);
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const u=x*12/n+.115*Math.sin(y*Math.PI*22/n)+.054*Math.cos((x-y)*Math.PI*40/n);
    const v=y*12/n+.126*Math.sin(x*Math.PI*20/n)+.062*Math.sin((x+y)*Math.PI*44/n);
    let a=4,b=4;
    for (let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++) for (let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++) {
      const dx=u-i-.1-.8*hash((i+12)%12,(j+12)%12,35), dy=v-j-.1-.8*hash((i+12)%12,(j+12)%12,36);
      const d=dx*dx+dy*dy;
      if (d<a) { b=a; a=d; } else if (d<b) b=d;
    }
    height[y*n+x]=Math.sqrt(Math.min(1,(b-a)*1.85))*Math.max(.2,1-.88*a);
  }
  const h=(x,y)=>height[((y+n)%n)*n+(x+n)%n];
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const i=y*n+x;
    pixels[4*i]=128+120*(h(x-1,y)-h(x+1,y));
    pixels[4*i+1]=128+120*(h(x,y-1)-h(x,y+1));
    pixels[4*i+2]=255*height[i];
    pixels[4*i+3]=255;
  }
  const t=new T.DataTexture(pixels,n,n);
  t.wrapS=t.wrapT=T.RepeatWrapping;
  t.magFilter=T.LinearFilter;
  t.minFilter=T.LinearMipmapLinearFilter;
  t.generateMipmaps=true;
  t.needsUpdate=true;
  return t;
}

const vertexShader = `
#ifdef CLOSE
 uniform sampler2D pillows;
 attribute vec4 scanTangent;
 varying vec3 scanUV;
 varying vec4 axis;
#endif
attribute vec4 lavaTrait;
attribute vec4 lavaSkin;
attribute vec2 lavaRange;
attribute vec3 rugged;
#if defined(DETAIL) || defined(MIDDLE)
 uniform float focus;
 attribute vec3 low_position,low_normal,low_rugged;
 attribute vec4 low_lavaSkin;
#endif
uniform vec2 eye;uniform vec3 band;uniform float shell,winter,hairs;
#ifdef DETAIL
 uniform vec4 nearCar[4],nearWay[4],treadAt[4],underCar;
#endif
varying vec3 pos,norm;varying vec4 trait,skin;varying vec3 stoneP;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float d=length(ctr.xz-eye);
 float grow=1.-smoothstep(lavaRange.x,lavaRange.y,d);
 if(band.x>0.)grow*=smoothstep(band.x,band.x+band.z,d);
 if(grow<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 local=position, N=normal, roughness=rugged;
 vec4 st=lavaSkin;
 vec3 scale2=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
 vec3 size=sqrt(scale2);
 #if defined(DETAIL) || defined(MIDDLE)
  float scale=sqrt(max(max(size.x,size.z),size.y)*size.y)*focus;
  #ifdef CLOSE
   float end=clamp(scale*5.5,8.,11.);
   float t=smoothstep(end*.72,end,d);
  #elif defined(DETAIL)
   float t=smoothstep(19.,clamp(scale*10.,22.,band.z),d);
  #else
   float end=clamp(scale*19.,32.,52.);
   float t=smoothstep(end*.75,end,d);
  #endif
  local=mix(position,low_position,t);
  N=mix(normal,low_normal,t);
  st=mix(st,low_lavaSkin,t);
  roughness=mix(rugged,low_rugged,t);
 #endif
 skin=st;
 local+=roughness*(lavaTrait.z*2.-1.);
 // 岩冠的竖向比例受短轴约束。基底和柱顶不动，尖角下方的肩部抬宽。
 float cap=min(.97,.62*min(size.x,size.z)/size.y);
 float lift=smoothstep(-.36,.51,local.y);
 local.y+=lift*(1.-cap)*(1.1-local.y);
 local.xz*=1.09-.085*st.w+(1.-cap)*(.44-.74*smoothstep(.15,.98,st.w));
 if(lavaTrait.x<=0. && band.x<0.)local.xz*=vec2(1.41, .79+.53*lavaTrait.z);
 stoneP=m*local;
 #ifdef CLOSE
  float bed=textureLod(pillows,stoneP.xz/4.8+lavaTrait.z,0.).b;
  stoneP.y-=(1.-bed)*.094*(1.-t)*smoothstep(.18,.73,N.y)*st.z*(1.-smoothstep(.97,1.1,local.y));
 #endif
 vec3 p=stoneP*grow+ctr;p.y-=.1*(1.-grow);
 #ifdef CLOSE
  scanUV=vec3(uv,1.-t);
  axis=vec4(m*scanTangent.xyz,scanTangent.w);
 #endif
 // 远丘的底沿埋进地面。轮廓缩小时坡度不跟着缩，最后一段要连主体一起下沉。
 if(band.x>0.){
  float r=max(size.x,size.z);
  float skirt=(.64+.066*r)*smoothstep(.0,.13,-local.y)+(.16+.04*r)*smoothstep(.0,.23,.21-local.y);
  p.y-=skirt*grow+(.45+.085*r)*(1.-smoothstep(.0,.82,grow));

 }else if(lavaTrait.w>.9){
  // 西部熔岩的米级起伏在粗地形上会被抹平。沿底边封到坡下，退场时再收岩冠。
  p.y-=.76*smoothstep(14.,35.,d)*(1.-st.z*grow);
 }
 trait=lavaTrait;trait.x=abs(trait.x);
 norm=m*(N/scale2);
 #ifdef FLEECE
  float near=(1.-smoothstep(5.,${fleeceEnd.toFixed(1)},d))*(1.-winter)*hairs;
  if(near<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  p+=normalize(norm)*shell*near*smoothstep(.05,.65,N.y);
 #endif
 #ifdef DETAIL
  // 贴地苔垫在胎下压平，四个承重轮沿用胎痕的触地点，车底其余部分沿轮下坡面。
  if(d<10.&&nearCar[0].w>.5&&(lavaTrait.x<=0.||size.y<=${solidTall.toFixed(1)})){
   vec4 way=nearWay[0];
   vec2 q=p.xz-nearCar[0].xz;
   vec2 footprint=abs(vec2(dot(q,way.yx),dot(q,vec2(way.x,-way.y))))-way.zw;
   float cover=1.-smoothstep(.20,.65,max(footprint.x,footprint.y));
   float limit=nearCar[0].y+underCar.z+dot(q,underCar.xy);
   for(int i=0;i<4;i++){
    vec4 foot=treadAt[i];
    vec2 r=p.xz-foot.xz;
    float weight=1.-smoothstep(.07,.46,dot(r,r));
    if(foot.w>0.)limit=mix(limit,foot.y+dot(r,underCar.xy),weight);
   }
   p.y-=max(0.,p.y-limit)*cover;
  }
 #endif
 vec4 wp=modelMatrix*vec4(p,1.);pos=wp.xyz;
 gl_Position=projectionMatrix*viewMatrix*wp;}`;

// trait：岩石露出度（入顶点前非正数代表软苔）、色调、种子、熔岩区类型。
const fragmentShader = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `
#ifdef DETAIL
 ${carContactGLSL}
#endif
uniform sampler2D mossMap,rockMap,pillows;uniform vec2 stoneBlend;uniform float cameraRange,ditherPhase,shell;
varying vec3 pos,norm,stoneP;varying vec4 trait,skin;
#ifdef CLOSE
 varying vec3 scanUV;
 varying vec4 axis;
#endif
vec4 detailAt(vec2 p){
 return textureGrad(mossMap,(vec2(1366.,8.)+fract(p)*676.)/2048.,dFdx(p)*.33,dFdy(p)*.33);
}
void main(){
 vec3 N=normalize(norm),flatN=N;
 float dist=length(pos-cameraPosition);
 #ifdef DETAIL
  vec3 p=stoneP*2.45+trait.z*vec3(14.,28.,7.);
 #endif
 #ifdef FLEECE
  // 绒毛只在近处的轮廓上可辨，先剔掉正面和超出像素分辨率的绒片。
  float facing=dot(flatN,(cameraPosition-pos)/max(.01,dist));
  float tuft=detailAt(p.zx+shell*vec2(46.,73.)).b;
  if(tuft<.31+shell*16.+smoothstep(.1,.62,facing)*.64+smoothstep(2.4,5.4,dist)*.72)discard;
 #endif
 vec2 st=stoneP.xz+stoneP.y*vec2(.54,-.76)+trait.z*vec2(7.,13.);
 float ao=skin.x,above=skin.w;
 ao*=.76+.24*skin.y;
 // 中远景使用同一个底色，近处再沿折叠进度淡入烘焙结果。
 vec2 weather=texture2D(field,st*.12).rg-.5;
 // 斜投影保留断面纹理，近景细绒仍用三个面的扫描细节。
 vec2 patchUV=st*.43;
 vec4 crust=detailAt(patchUV);
 vec3 pore=texture2D(rockMap,patchUV).rgb;
 float fleck=dot(pore,vec3(.48,1.,.52))-.45;
 vec2 ridge=(crust.rg-.5)*stoneBlend.x;
 N=normalize(N+vec3(ridge.x,0.,ridge.y)*.84);
 float albedo=.48+.18*weather.g,mask=.34+.29*weather.r;
 vec3 micro=vec3(.5);
 float fibre=.5;
 #ifdef DETAIL
  float detail=1.-smoothstep(13.,19.,dist);
  vec3 w=N*N;w*=w;w/=w.x+w.y+w.z;
  // 图集右下单元为扫描微表面，显式梯度避免重复边缘的 mip 接缝。
  vec4 grain=detailAt(p.xz)*w.y+detailAt(p.zy)*w.x+detailAt(p.xy)*w.z;
  micro=mix(micro,vec3(grain.rg,grain.b*(.68+.37*grain.a)),stoneBlend.x*detail);
  fibre=mix(.5,.45+fleck,stoneBlend.y*detail);
 #endif
 #ifdef CLOSE
  // RG 是从原网格和扫描法线烘下来的切线法线，B 是带遮蔽的反照率，A 是苔斑。
  vec4 scan=texture2D(mossMap,scanUV.xy);
  float blend=scanUV.z*stoneBlend.x;
  vec2 xy=(scan.rg*2.-1.)*blend;
  vec3 T=normalize(axis.xyz-N*dot(N,axis.xyz));
  N=normalize(N*sqrt(max(.03,1.-dot(xy,xy)))+T*xy.x+cross(N,T)*axis.w*xy.y);
  albedo=mix(albedo,scan.b,blend);
  mask=mix(mask,(scan.a-.30)/.70,blend);
 #endif
 float mottling=(crust.b-.5)*stoneBlend.x+.36*fleck*stoneBlend.y;
 albedo+=mottling*mix(.38,1.10,smoothstep(4.,15.,dist));
 float seam=0.;
 #ifdef DETAIL
  vec3 pad=texture2D(pillows,stoneP.xz/4.8+trait.z).rgb;
  float loft=smoothstep(.22,.75,flatN.y)*detail;
  N=normalize(N+vec3(pad.r-.5,0.,pad.g-.5)*1.25*loft);
  seam=(1.-smoothstep(.04,.64,pad.b))*loft*clamp(.66-2.*mottling,.08,1.);
 #endif
 float nap=micro.b-.5;
 // 苔厚受坡向和破碎程度控制，迎风的陡棱与裂底先露岩。
 float slope=.72*flatN.y+.28*N.y;
 float windward=max(0.,dot(flatN.xz,vec2(.8,-.6)));
 float hold=slope*.68+.28*(above-.5)+.31*(mask-.35)+.21*nap+.12*(fibre-.5)+.5*mottling
   -.235*trait.x-.26*seam-.17*windward+.15*(trait.z-.5);
 float cover=smoothstep(.11,.49,hold);
 #ifdef DETAIL
  vec3 tx=normalize(cross(N,vec3(.13,.06,1.)));
  vec2 bump=(micro.rg-.5)*mix(1.12,.59,cover)*(1.-smoothstep(9.,19.,dist));
  N=normalize(N+tx*bump.x+cross(tx,N)*bump.y);
  #ifdef FLEECE
   if(cover<.66)discard;
  #endif
  #ifdef FADE
   ${groundDiscard}
  #endif
 #endif
 // 砂苔干时灰白，湿时透出黄绿。成片的色差来自底层苔斑，细绒只改变明度。
 float dry=clamp(.09+.64*trait.y+.78*weather.g+.32*(mask-.35),0.,1.);
 vec3 moss=mix(vec3(.465,.477,.278),vec3(.658,.647,.521),dry);
 moss=mix(moss,vec3(.413,.441,.231),wetness);
 moss*=.68+.55*albedo+.60*nap+.16*(fibre-.5);
 moss*=1.-vec3(.237,.077,.015)*grazingLight;
 moss*=1.-.29*smoothstep(18.,96.,dist);
 vec3 rock=vec3(.234,.228,.219)*max(.21,.29+1.32*albedo+.78*nap+.57*fibre);
 vec3 c=mix(rock,moss,cover)*(1.-.41*seam);
 c*=mix(.33,1.,smoothstep(.17,.76,above))*mix(.28,1.,ao*ao);
 c*=1.-.27*wetness*(1.-cover);
 float snowed=winter*smoothstep(.08,.51,flatN.y+.18*nap);
 c=mix(c,vec3(.82,.86,.91),snowed);
 #ifdef DETAIL
  vec2 delta=pos.xz-nearCar[0].xz;
  float d2=dot(delta,delta);
  if(d2<30.)c*=mix(1.,carContact(pos),.65*(1.-smoothstep(16.,30.,d2)));
 #endif
 float visibility=localSunlight(pos);
 #ifdef DETAIL
 visibility*=mix(castVisibility(pos),1.,smoothstep(12.,17.,dist));
 #endif
 moonDiffuse=max(0.,dot(N,moon.xyz));
 // 厚苔柔化扫描石面的硬法线，掠射角只保留微弱的逆光透绒。
 N=normalize(mix(N,flatN,.32*cover));
 float diffuse=mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.18)/1.18),cover);
 vec3 lit=illuminate(c,diffuse,visibility)*mix(.70,1.,clamp(N.y*.7+.5,0.,1.));
 lit=mix(lit,dot(lit,vec3(.3,.6,.1))*vec3(1.04,1.,.94),.76*(1.-cover)*(1.-snowed));
 lit*=1.+cloud*.37*dot(N,vec3(.74,.31,-.56));
 vec3 V=normalize(cameraPosition-pos);
 float rim=1.-clamp(dot(flatN,V),0.,1.);
 lit+=lit*rim*rim*(.06+.19*visibility*max(0.,dot(-V,sun)))*(1.+nap)*cover*(1.-winter);

 if(snowed>0.)lit=mix(lit,snowLight(vec3(.93,.925,.91),lit,normalize(mix(flatN,N,.12)),visibility,1.),snowed);
 // 晴朗白天只画到两百余米，此时近地消光可用一阶近似。
 if(mist<.0001&&groundMist<.00001&&daylight>.99){
  vec3 tau=dist*(mist*.73+vec3(.000016,.000026,.000037)*smoothstep(8.,155.,dist));
  tau+=vec3(.070,.077,.089)*.00083*max(0.,dist-90.);
  airTransmit=1.-tau;
  lit=sqrt(mix(lit*lit,vec3(.49,.59,.68),tau));
 }else lit=haze(lit,-V,dist,pos.y);
 if(headK.x<.002&&lampN<.5)gl_FragColor=vec4(emitColor(lit),1.);
 else gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

// 同一块岩纹也会在间歇泉、裂谷和地热区使用。只解码上传一次。
// 贴图到达时按墙钟过渡，暂停、慢动作和相片模式也能收敛。
const surfaces = new Map();
export function lazyMap(name) {
  if (surfaces.has(name)) return surfaces.get(name);
  const t = new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);
  t.needsUpdate = true;
  let readyAt = Infinity, task;
  const map = {
    value: t,
    blend:{ value:0 },
    load() {
      if (map.blend.value<1) map.blend.value=T.MathUtils.smoothstep(performance.now(),readyAt,readyAt+360);
      return task ??= new Promise(resolve => {
        const img = new Image();
        img.onerror = () => resolve(false);
        img.onload = async () => {
          if (img.decode) await img.decode().catch(() => {});
          const next = new T.Texture(img);
          next.wrapS = next.wrapT = T.RepeatWrapping;
          next.needsUpdate = true;
          t.dispose();
          map.value = next;
          readyAt = performance.now();
          resolve(true);
        };
        img.src = './tex/' + name + '.webp';
      });
    },
  };
  surfaces.set(name,map);
  return map;
}

// 画面和驾驶共用，物理只提前查可能挡车的格。保留最近经过的块，远山瓦片到达不清空整条路。
const surveys = new WeakMap();
const block = 8;
function lavaCache(ground, clear) {
  let s = surveys.get(ground);
  if (!s || s.clear !== clear) {
    s = { ground, clear, chunks: new Map() };
    surveys.set(ground, s);
  }
  return s;
}

function patch(s, i, j) {
  const a = Math.floor(i / block), b = Math.floor(j / block);
  const key = a * 131072 + b;
  const { ground, chunks } = s;
  let tile = chunks.get(key);
  if (tile && tile.version === ground.geo.version) return tile;
  const size = rings[0].spacing * block;
  const revision = surface(ground.geo, a * size, b * size, size);
  if (!tile || tile.revision !== revision) {
    if (chunks.size >= 740) chunks.delete(chunks.keys().next().value);
    tile = { revision, half: size*.5, cells: new Array(block*block), x: (a+.5)*size, y: (b+.5)*size };
    chunks.set(key, tile);
  }
  tile.version = ground.geo.version;
  return tile;
}

function sample(s, i, j, contact) {
  const tile = patch(s, i, j);
  const k = (i & 7) + (j & 7)*block;
  let value = tile.cells[k];
  if (value === undefined) {
    value = lumpAt(s.ground, s.clear, 0, i, j, tile, contact);
    // 只被物理略过的小块，还要留给绘制层完整求值。
    if (value !== undefined) tile.cells[k] = value;
  }
  return value;
}

// 一块内道路和房屋各取一次。仍按原半径核对石心，查询顺序不变。
function nearRoad(roads, x, y, tile) {
  if (!tile || !roads.nearby) return roads.nearest(x, y, 24, near);
  if (!tile.segs) {
    // nearby 按 256 米大格取数。只给这一小片保留距其边界 24 米以内的候选路段。
    const pad = 24 + tile.half;
    tile.segs = [];
    for (const s of roads.nearby(tile.x, tile.y, pad)) {
      const u = tile.x-s.x, v = tile.y-s.y;
      if (u < Math.min(0,s.dx)-pad || u > Math.max(0,s.dx)+pad ||
          v < Math.min(0,s.dy)-pad || v > Math.max(0,s.dy)+pad) continue;
      tile.segs.push(s);
    }
  }
  if (!tile.segs.length) return null;
  return roads.nearest(x, y, 24, near, tile.segs);
}
function byHouse(x, y, r, tile) {
  if (tile && !tile.houses) tile.houses = Array.from(houses(tile.x, tile.y, 40 + tile.half));
  for (const [hx, hy, w, d] of tile ? tile.houses : houses(x, y, 40)) {
    if (Math.abs(hx-x) <= 40 && Math.abs(hy-y) <= 40 && Math.hypot(hx-x,hy-y) < (w+d)*.6 + r + 3) return true;
  }
  return false;
}

// 一格里的一团苔垫：位置、大小、是不是露岩。画面和碰撞用同一份。
function lumpAt(ground, clear, index, i, j, tile, contact) {
  const { spacing, variants, salt } = rings[index];
  const px = (i + .15 + .7 * hash(i, j, salt)) * spacing, py = (j + .15 + .7 * hash(i, j, salt + 1)) * spacing;
  const flow = obsidian(px, py), glass = flow < 1;
  if (!glass) {
    if (mossyLavaAt(px, py) < .15 + .7 * hash(i, j, salt + 2)) return null;
    const type = ground.geo.type(px, py);
    if (type !== 3 && type !== 5 && type !== 6) return null;
  }
  const west = westLava(px, py);
  // 熔岩舌和塌陷：大尺度上有高有低。
  const swell = .5 + .5 * Math.sin(px * .043 + 2. * Math.sin(py * .031)) * Math.sin(py * .057 - px * .012);
  // 蓝湖边是发黑的碎熔岩，苔少。
  const lagoon = (px-330619)**2 + (py-379716)**2 < 900**2;
  // 远处的露岩只剩轮廓，像一块块硬棱大石，不要。
  const rocky = index === 0 && hash(i, j, salt + 3) < (glass ? .88 : lagoon ? .8 : (west ? .55 : .13) * (1.5 - swell)) ? 1 : 0;
  if (contact && !rocky) return;
  let r = spacing * (.40 + .85 * hash(i, j, salt + 4) ** 2.4) * (.82 + .36 * swell);
  let tall = r * (.34 + .48 * hash(i, j, salt + 5) ** 1.5) * (.55 + .9 * swell) * (rocky ? 1.6 : 1);
  if (rocky) r *= .78;
  else if (!index) {
    // 塌陷带穿过相邻格，沟底只剩碎块。实心露岩和赛道退让半径不变。
    const crack = Math.abs(Math.sin(px*.138 + py*.093 + 1.6*Math.sin(py*.12) + .54*Math.sin(px*.35)));
    const bank = T.MathUtils.smoothstep(crack,.03,.51);
    tall *= (.32+.68*bank)*(.68+.52*hash(i,j,salt+14));
  }
  if (index) { tall = Math.min(1.36, tall*.28); r = Math.min(r, spacing*.85); }
  else if (glass) tall *= 1.15 + 1.5 * Math.max(0, Math.min(1, (flow - .66) / .24));

  if (contact && tall <= solidTall) return;
  if (ground.geo.localPlace?.clearRocks?.(px,py,r)) return null;
  if (ground.geo.base(px, py) < 1.5) return null;
  const q = nearRoad(ground.roads, px, py, tile);
  if (q) {
    const gap = Math.min(q.d - q.s.half, junctionClearance(ground.roads, q.s, px, py) || Infinity) - r;
    if (gap < 1.2) return null;
    // 路边修路时推平过，矮一些。
    tall *= Math.min(1, .45 + gap / 16);
  }
  if (inParking(px, py) || raced(px, py, r) || clear(px, py, r) || inRift(px, py, r) || inLagoon(px, py, r * .6) || nearLagoon(px, py)) return null;
  if (byHouse(px, py, r, tile)) return null;
  // 留在原位的低矮苔垫：近处画面与碰撞都读这一处高度。
  if (!index && rocky && tall > .35 && onTrail(px, py, r)) tall = .16;
  return { px, py, r, tall, rocky, west, glass, salt, variants };
}

// 高出地面一截的露岩团挡车 [东, 北, 半径, 高]。只看最里圈，和画质无关。
export function lavaSolids(ground, clear, x, y, radius) {
  const out = [], { spacing } = rings[0], reach = radius + 2.2;
  if (mossyLavaAt(x, y) < .1 && obsidian(x, y) > 1.3) return out;
  const survey = lavaCache(ground, clear);
  for (let j = Math.floor((y - reach) / spacing); j <= Math.floor((y + reach) / spacing); j++)
    for (let i = Math.floor((x - reach) / spacing); i <= Math.floor((x + reach) / spacing); i++) {
      const lump = sample(survey, i, j, true);
      if (lump && lump.rocky && lump.tall > solidTall && Math.hypot(lump.px - x, lump.py - y) < radius + lump.r)
        out.push([lump.px, lump.py, lump.r * .9, lump.tall]);
    }
  return out;
}

export function lavaField(root, ground, climate, jobs, clear) {
  const mossMap = lazyMap('moss'), rockMap = lazyMap('lava-rock');
  const stoneBlend = { value:new T.Vector2() };
  const pillows={value:cushionMap()};
  const source = scans(), forms = clusters.map(pieces => cluster(source, pieces));
  const eye = new T.Vector2(), hairs = { value: 1 };
  const local = new T.Vector3(-1, 116, 33), remote = new T.Vector3(71, 294, 68);
  const focus = { value: 1 };
  function group(models, band, capacity, defines = {}) {
    const uniforms = { ...climate.u, cameraRange, ditherPhase, mossMap, rockMap, stoneBlend, pillows,
      eye: { value: eye }, hairs, focus, band: { value: band }, shell: { value: 0 } };
    const material = new T.ShaderMaterial({ defines, uniforms, vertexShader, fragmentShader });
    const fade = defines.DETAIL && new T.ShaderMaterial({ defines: { ...defines, FADE: 1 }, uniforms, vertexShader, fragmentShader });
    const meshes = models.map(g => {
      g.setAttribute('lavaTrait', new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4).setUsage(T.DynamicDrawUsage));
      g.setAttribute('lavaRange', new T.InstancedBufferAttribute(new Float32Array(capacity*2), 2).setUsage(T.DynamicDrawUsage));
      const m = new T.InstancedMesh(g, material, capacity);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      // 连续两帧都在视野里的实例保留原槽位。出画或换网格留下的孔，交给新实例和尾部填。
      // dirty 的低三位依次对应实例矩阵、岩性、渐隐区间。
      m.userData = { source: new Array(capacity), base: new Uint16Array(capacity), occupied: new Uint8Array(capacity),
        incoming: new Array(capacity), offset: new Uint16Array(capacity), hair: new Uint8Array(capacity),
        range: new Float32Array(capacity*2), dirty: new Uint8Array(capacity), furCount: 0 };
      m.count = 0;
      m.frustumCulled = m.visible = false;
      root.add(m);
      return m;
    });
    // 绒毛沿用真实近景表面，两个绒片层只提交能看见的前缀。
    const fur = !defines.CLOSE ? [] : [.003, .0065].flatMap(offset => {
      const strand = new T.ShaderMaterial({ defines: { ...defines, FADE: 1, FLEECE: 1 }, uniforms: { ...uniforms, shell: { value: offset } }, vertexShader, fragmentShader });
      return meshes.map(base => {
        const m = new T.InstancedMesh(base.geometry, strand, capacity);
        m.instanceMatrix = base.instanceMatrix;
        m.count = 0;
        m.frustumCulled = m.visible = false;
        root.add(m);
        return [m, base];
      });
    });
    return { meshes, fur, material, fade };
  }
  const macro = group(forms.map(f => f[0]), local, 100, { DETAIL: 1, CLOSE: 1 });
  const close = group(forms.map(f => f[1]), local, 290, { DETAIL: 1 });
  const middle = group(forms.map(f => f[2]), local, 1024, { MIDDLE: 1 });
  const outer = group(forms.map(f => f[3]), local, 1024);
  const far = group([forms[0][3].clone(),forms[2][3].clone()], remote, 1300);
  const fur = macro.fur;
  const meshes = [...macro.meshes,...close.meshes, ...middle.meshes, ...outer.meshes, ...far.meshes];
  // 让场景预热也编译贴近镜头的渐隐版本，首次裁剪时再按实际距离分配。
  macro.meshes[0].material = macro.fade;
  close.meshes[0].material = close.fade;
  const normal = new T.Vector3(), up = new T.Vector3(0,1,0);
  const axis = new T.Quaternion(), roll = new T.Quaternion(), at = new T.Vector3(), size = new T.Vector3();
  let height, ox, oy, tier, level, shown = false;
  const survey = lavaCache(ground,clear);
  // 熔岩区每帧要筛数千块。连续存放地块内的实例，避免逐石分配对象、矩阵和材质数组。
  // 每条依次为 [东,北,中心高,地高,待校地,半径,变体,渐隐,岩高,质地×4,线性变换×9,槽位,尺寸]。
  const stride = 24;
  const measure = new T.Matrix4();
  function place(i,j,distant,tile,items) {
    const lump = distant ? lumpAt(ground,clear,1,i,j,tile) : sample(survey,i,j,false);
    if (!lump) return;
    const { px, py, r, tall, rocky, west, glass, salt, variants } = lump;
    let bed;
    const solid = rocky && tall > solidTall;
    if (solid) {
      // 驾驶层在 DEM 原点竖直立柱。坡上只让软苔随坡倾斜，实心断面向下封边。
      bed = ground.geo.base(px,py);
      normal.copy(up);
    } else if (distant) {
      // 苔丘直径可达二十米。取整片基岩的坡向，别把一米见方的石纹放大到整座丘。
      const geo = ground.geo;
      bed = geo.base(px,py);
      normal.set(geo.base(px-r,py)-geo.base(px+r,py),2*r,geo.base(px,py+r)-geo.base(px,py-r)).normalize();
    } else bed = height(px,py,px,py,normal);
    if (normal.y < .86) return;
    const m = measure.compose(at,roll.setFromUnitVectors(up,normal)
      .multiply(axis.setFromAxisAngle(up,hash(i,j,salt+6)*6.28)),
      size.set(r*(.85+.4*hash(i,j,salt+7)),tall,r*(.75+.35*hash(i,j,salt+8)))).elements;
    const tone = hash(i>>2,j>>2,salt+9)*.6 + hash(i,j,salt+10)*.4;
    const seed = hash(i,j,salt+12);
    const wear = rocky ? (glass ? .9 : .47) + (glass ? .4 : .29)*hash(i,j,salt+11) : west ? -.37 : 0;
    const kind = glass ? .6 : west ? 1 : (px-397015)**2+(py-419068)**2 < 900**2 ? .85 : 0;
    const variant = Math.floor(hash(i,j,salt+13)*variants);
    const span = distant ? .82+.18*seed : .55+.36*Math.min(1,tall*.77+r*.2)+.09*seed;
    const radius = Math.max(rocky ? 2.1*r : 2.55*r,1.5*tall)+.1;
    // 用岩高和最大轴的几何平均估算屏幕占比，扁苔垫可比同宽的尖岩早收拢。
    const spanSize = Math.sqrt(Math.max(size.x,size.y,size.z)*size.y);
    items.push(px,py,bed-tall*.10,bed,solid||distant||overRoadbed(ground,px,py)?0:1,radius,variant,span,tall,
      wear,tone,seed,kind,m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10],-1,spanSize);
  }
  const rocks = rockWindow(rings[0].spacing,block,'lava0',1,(i,j,tile,items)=>place(i,j,false,tile,items),finish);
  const ridges = rockWindow(rings[1].spacing,5,'lava2',.25,(i,j,tile,items)=>place(i,j,true,tile,items),finish);
  const previous = new T.Frustum();
  let oxLast, oyLast, version, strands, settled=false;
  function enqueue(s,data,b,hair,start,end) {
    const i=s.pending++;
    s.incoming[i]=data;
    s.offset[i]=b;
    s.hair[i]=+hair;
    s.range[i*2]=start;
    s.range[i*2+1]=end;
  }
  function send(m,data,b,hair,start,end) {
    const s=m.userData;
    if (m.count >= s.source.length) return;
    m.count++;
    if (hair) s.furCount++;
    const at=data[b+22];
    if (at<0 || s.source[at]!==data || s.base[at]!==b || (at<s.previousFur)!==hair) {
      enqueue(s,data,b,hair,start,end);
      return;
    }
    s.occupied[at]=1;
    const range=m.geometry.attributes.lavaRange.array;
    if (range[at*2]!==Math.fround(start) || range[at*2+1]!==Math.fround(end)) {
      range[at*2]=start;
      range[at*2+1]=end;
      s.dirty[at]=4;
      s.fading=true;
    }
  }
  function publish(m,shifted) {
    const s=m.userData, n=m.count;
    const matrix=m.instanceMatrix.array, a=m.geometry.attributes;
    const trait=a.lavaTrait.array, range=a.lavaRange.array;
    // 前缀和总数缩放时，边界外仍可见的岩石和新进场的岩石一起补空位。
    const first = s.previousFur===s.furCount ? n : Math.min(n,s.previousFur,s.furCount);
    for (let i=first;i<s.previousCount;i++) {
      if (!s.occupied[i] || (i<n && (i<s.previousFur)===(i<s.furCount))) continue;
      enqueue(s,s.source[i],s.base[i],i<s.previousFur,range[i*2],range[i*2+1]);
      s.occupied[i]=0;
    }
    if (n<s.previousCount) s.source.fill(null,n,s.previousCount);
    let hair=0, body=s.furCount;
    for (let i=0;i<s.pending;i++) {
      const data=s.incoming[i], b=s.offset[i];
      let at;
      if (s.hair[i]) {
        while (s.occupied[hair]) hair++;
        at=hair++;
      } else {
        while (s.occupied[body]) body++;
        at=body++;
      }
      data[b+22]=at;
      s.source[at]=data;
      s.base[at]=b;
      s.incoming[i]=null;
      s.dirty[at]=7;
      const o=at*16;
      matrix[o]=data[b+13]; matrix[o+1]=data[b+14]; matrix[o+2]=data[b+15];
      matrix[o+4]=data[b+16]; matrix[o+5]=data[b+17]; matrix[o+6]=data[b+18];
      matrix[o+8]=data[b+19]; matrix[o+9]=data[b+20]; matrix[o+10]=data[b+21];
      matrix[o+12]=data[b]-ox; matrix[o+13]=data[b+2]; matrix[o+14]=oy-data[b+1];
      trait[at*4]=data[b+9]; trait[at*4+1]=data[b+10]; trait[at*4+2]=data[b+11]; trait[at*4+3]=data[b+12];
      range[at*2]=s.range[i*2];
      range[at*2+1]=s.range[i*2+1];
    }
    if (shifted) for (let at=0;at<n;at++) {
      const data=s.source[at], b=s.base[at];
      matrix[at*16+12]=data[b]-ox;
      matrix[at*16+14]=oy-data[b+1];
      s.dirty[at] |= 1;
    }
    if (!n) return;
    if (s.pending || shifted) upload(m.instanceMatrix,s.dirty,n,1);
    if (s.pending) upload(a.lavaTrait,s.dirty,n,2);
    if (s.pending || s.fading) upload(a.lavaRange,s.dirty,n,4);
  }
  // 整块写完才提交，远离视锥的地块每块只测一次。
  function finish(tile, items, spacing) {
    let min = Infinity, max = -Infinity, radius = 0;
    for (let i=0; i<items.length; i+=stride) {
      min=Math.min(min,items[i+2]); max=Math.max(max,items[i+2]); radius=Math.max(radius,items[i+5]);
    }
    tile.h = (min + max)*.5;
    tile.r = Math.hypot(spacing*Math.SQRT1_2,(max-min)*.5) + radius;
    return new Float64Array(items);
  }
  // 极低预算下，先从与碰撞相同的格里取露岩和大苔墩。已经驶近的块本次不再
  // 塞入新的小团，整块离开渐隐范围以后才允许替换为完整密度。
  function protect(tile) {
    const items = [];
    for (let j = tile.j; j < tile.j + block; ++j)
      for (let i = tile.i; i < tile.i + block; ++i) {
        const small = hash(i,j,804) < .67;
        if (small) {
          const lump = sample(survey,i,j,true);
          if (!lump?.rocky || lump.tall <= solidTall) continue;
        }
        place(i,j,false,tile,items);
      }
    tile.items = items.length ? finish(tile,items,block*rings[0].spacing) : items;
    tile.reduced = tile.ready = true;
    tile.entered = undefined;
  }
  function gather(tiles, distant, frustum) {
    const band = distant ? remote : local;
    const x = eye.x+ox, y = oy-eye.y;
    // 极高的轮廓多留一帧的剔除余量，让顶点着色器先完全收完再回收实例。
    const rim = distant ? 0 : 3;
    const limit = distant ? band.y : Math.max(band.y,84);
    const planes = frustum.planes;
    const look = planes[5].normal, horizontal = Math.hypot(look.x,look.z);
    tileLoop: for (let t=0; t<tiles.visible.length; t++) {
      const tile = tiles.visible[t];
      const dist = (tile.x-x)**2 + (tile.y-y)**2;
      if (!distant && rocks.moving && !tile.ready && !tile.items.length && dist < 68*68) {
        protect(tile);
      }
      if (!tile.ready) settled=false;
      const list = tile.items;
      if (!list.length) continue;
      const progress = tiles.opening(tile);
      if (progress<limit) settled=false;
      if (dist > (limit+rim+tile.halfDiagonal)**2) continue;
      if (distant && dist < (band.x-tile.halfDiagonal)**2) continue;
      // 整块已在某个裁面内，块里的岩石就不必再测这一面。
      let mask=0;
      const tx=tile.x-ox, tz=oy-tile.y, radius=tile.r+1;
      for (let j=0;j<6;j++) {
        const plane=planes[j], n=plane.normal;
        const gap=n.x*tx+n.y*tile.h+n.z*tz+plane.constant;
        if (gap < -radius) continue tileLoop;
        if (gap < radius) mask |= 1<<j;
      }
      rockLoop: for (let i=0;i<list.length;i+=stride) {
        const px=list[i], py=list[i+1], tall=list[i+8], dx=px-x, dy=py-y;
        const d2=dx*dx + dy*dy;
        // 高耸岩尖在流畅档额外保留一段渐隐带，避免 2 米步距内丢掉半个车轮的高度。
        const peak = !distant && tall > 1.9;
        const end = (peak ? Math.max(band.y,84) : band.y)*list[i+7];
        if (d2 >= (end + (tall > 1.25 ? rim : 0))**2 || (distant && d2 <= band.x*band.x)) continue;
        if (list[i+4]) {
          if (overRoadbed(ground,px,py)) {
            const bed = height(px,py,px,py,normal);
            list[i+2] += bed - list[i+3];
            tile.r += Math.abs(bed-list[i+3]);
            list[i+4] = 0;
            list[i+22] = -1;
          } else settled=false;
        }
        for (let bits=mask;bits;bits&=bits-1) {
          const plane=planes[31-Math.clz32(bits & -bits)], n=plane.normal;
          if (n.x*(px-ox)+n.y*list[i+2]+n.z*(oy-py)+plane.constant < -list[i+5]) continue rockLoop;
        }
        let group=far;
        if (!distant) {
          const scale=list[i+23]*focus.value;
          const nearEnd=Math.min(band.z,Math.max(22,scale*10));
          const smallEnd=Math.min(52,Math.max(32,scale*19));
          const macroEnd=Math.min(11,Math.max(8,scale*5.5));
          group=d2<macroEnd*macroEnd ? macro : d2<nearEnd*nearEnd ? close : d2<smallEnd*smallEnd ? middle : outer;
        }
        // 只有车尾到相机的走廊内需要逐像素淡出。其余整批不写 discard，允许显卡先剔除被挡住的岩面。
        if ((group === close || group === macro) && d2 < 16*16 && dx*look.x-dy*look.z < 4 &&
            Math.abs(dx*look.z+dy*look.x) <= horizontal*(2.2+list[i+5]*.82)) {
          group.meshes[list[i+6]].material = group.fade;
        }
        const start = distant ? end*.70 : peak ? Math.max(51,end*.57) : end*.57;
        const delay = progress >= end-start ? 0 :
          Math.max(0, end - Math.sqrt(d2) - progress * Math.max(1,(end-start)/27));
        send(group.meshes[list[i+6]],list,i,!distant && strands && list[i+9]===0 && d2<fleeceEnd*fleeceEnd,start-delay,end-delay);
      }
    }
  }
  // 合并间隔不超过 768 字节的上传。两次剔除之间没有绘制时，提交整个可见前缀。
  function upload(attr, dirty, count, mask) {
    const gap=192/attr.itemSize;
    if (attr.updateRanges.length) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count*attr.itemSize);
      attr.needsUpdate=true;
      return;
    }
    let start=-1, end=0;
    for (let k=0;k<count;k++) {
      if (!(dirty[k]&mask)) continue;
      if (start===-1) start=k;
      else if (k-end>gap) {
        attr.addUpdateRange(start*attr.itemSize,(end-start)*attr.itemSize);
        start=k;
      }
      end=k+1;
    }
    if (start===-1) return;
    attr.addUpdateRange(start*attr.itemSize,(end-start)*attr.itemSize);
    attr.needsUpdate=true;
  }
  return {
    update(x, y, originX, originY, quality, on, sampleHeight) {
      const next = climate.u.sceneryLevel?.value ?? quality;
      const showFur = next > 0 && climate.u.winter.value < 1;
      if (version!==ground.geo.version || quality!==tier || next!==level || strands!==showFur ||
          ox!==originX || oy!==originY || eye.x!==x-ox || eye.y!==oy-y) settled=false;
      version=ground.geo.version; tier=quality; level=next; strands=showFur;
      hairs.value = Math.min(1,level);
      const preload = Math.ceil(Math.max(level,tier));
      const pad = horizon[preload] + 86;
      shown = on && (nearLava(x,y,pad) || (x > 494900-pad && x < 497300+pad && y > 385800-pad && y < 387650+pad));
      if (!shown) {
        settled=false;
        for (const m of meshes) m.visible = false;
        for (const [m] of fur) m.visible = false;
        return;
      }
      mossMap.load();
      rockMap.load();
      stoneBlend.value.set(mossMap.blend.value,rockMap.blend.value);
      ox = originX; oy = originY; height = sampleHeight;
      eye.set(x-ox,oy-y);
      local.set(-1,atDetail(level,...extent),atDetail(level,24,25,27));
      remote.set(local.y*.59,atDetail(level,...horizon),local.y*.48);
      rocks.update(x,y,Math.max(extent[preload],84),ground.geo,jobs,climate.u.seconds?.value);
      ridges.update(x,y,horizon[preload],ground.geo,jobs,climate.u.seconds?.value);
    },
    cull(frustum) {
      if (!shown) return;
      // 静止相机也要等地块、路床和入场渐隐都完成，才可重用整帧的可见列表。
      if (settled && frustum.planes.every((p,i)=>previous.planes[i].equals(p))) return;
      previous.copy(frustum);
      settled=true;
      // 视锥上下裁面的夹角决定单位长度投到屏幕上的比例，与顶点着色器共用。
      const dot = frustum.planes[2].normal.dot(frustum.planes[3].normal);
      focus.value = Math.sqrt((1-dot)/(1+dot));
      for (const m of meshes) {
        const s=m.userData;
        s.previousCount=m.count;
        s.previousFur=s.furCount;
        s.occupied.fill(0,0,m.count);
        s.dirty.fill(0);
        s.fading=false;
        m.count=s.furCount=s.pending=0;
      }
      for (const m of macro.meshes) m.material = macro.material;
      for (const m of close.meshes) m.material = close.material;
      gather(rocks,false,frustum);
      gather(ridges,true,frustum);
      const shifted = ox!==oxLast || oy!==oyLast;
      for (const m of meshes) {
        m.visible = m.count > 0;
        publish(m,shifted);
      }
      oxLast=ox; oyLast=oy;
      for (const [m,base] of fur) {
        m.count = base.userData.furCount;
        m.visible = m.count > 0;
      }
    },
  };
}
