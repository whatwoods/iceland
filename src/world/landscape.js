import * as T from 'three';
import { reliefSegments, useReliefGrid } from './local-relief.js';
import { groundFrustum, ringExtent, selectPatch, selectTerrain, terrainGridGLSL } from './terrain-grid.js';
import { detailInner, detailOuter, baseHeightGLSL } from './grid.js';
import { groundCache } from './ground-cache.js';
import { landMaterial } from './land-material.js';
import { fineGLSL, placeLayer } from './fine-relief.js';
import { coastalWavesGLSL, surfGLSL } from './shore-ground.js';
import { waveOrigins } from './water-surface.js';
import { airGLSL } from './climate.js';
import { harbourGLSL, basinGLSL, portBlend, waterline } from './harbours.js';
import { apronGLSL } from './airport-apron.js';
import rivers from '../generated/rivers.js';
import { fillHabitats, habitatVertexGLSL } from './woodland.js';
import { fillTownGround } from './meadow-ground.js';
import { braidRows, packBraidEdge } from './braids.js';
import { bedSize, bedStep, outerSize, outerStep, bedTextureWidth } from './ground.js';

import { localPlaces } from './local-places.js';
import { iceBedGLSL } from './ice-bed.js';
import { airfieldGLSL } from './airfield-ground.js';

const sampling = `
${basinGLSL}
${apronGLSL}
${harbourGLSL}
uniform vec4 springBed;uniform vec2 springAxis;
uniform highp usampler2D baseMap;
uniform highp sampler2D detailMap,bedMap;
uniform highp sampler2DArray geoMaps;
${airfieldGLSL}
${iceBedGLSL}
float coastAt(ivec2 p){
 return texelFetch(geoMaps,ivec3(clamp(p,ivec2(0),textureSize(geoMaps,0).xy-1),2),0).r;
}
float coastGrid(vec2 p){
 ivec2 a=ivec2(floor(p));vec2 f=fract(p);
 return mix(mix(coastAt(a),coastAt(a+ivec2(1,0)),f.x),mix(coastAt(a+ivec2(0,1)),coastAt(a+1),f.x),f.y);
}
uniform bool coastalRelief,patchPass,patchVisible,reflecting;
uniform highp sampler2D reliefMap;
uniform vec4 reliefRegion,patchRegion;
uniform float patchBlend;
uniform vec2 gridOrigin,detailCenter,bedOrigin,outerOrigin,center;
float patchMargin(vec2 p){
  vec2 r=(p-patchRegion.xy)/patchRegion.w;
  return min(min(r.x,r.y),patchRegion.z-1.-max(r.x,r.y));
}
int classByte(ivec2 a){
  ivec2 sz=textureSize(geoMaps,0).xy;
  if(any(lessThan(a,ivec2(0)))||any(greaterThanEqual(a,2*sz)))return 0;
  int layer=int(a.y>=sz.y);
  return int(texelFetch(geoMaps,ivec3(a.x>>1,a.y-layer*sz.y,layer),0).r*255.+.5);
}
float classAt(vec2 p){
  ivec2 a=ivec2(floor((p-gridOrigin)/100.+.5));
  int pair=classByte(a);
  return float((a.x&1)==0?pair>>4:pair&15);
}
// 一字节存两列，只有从奇数列开始才跨字节。
ivec2 classRow(ivec2 a){
  int pair=classByte(a);
  if((a.x&1)==0)return ivec2(pair>>4,pair&15);
  return ivec2(pair&15,classByte(a+ivec2(1,0))>>4);
}
ivec4 classQuad(ivec2 a){return ivec4(classRow(a),classRow(a+ivec2(0,1)));}
float bedAt(int i){
  return texelFetch(bedMap,ivec2(i%${bedTextureWidth},i/${bedTextureWidth}),0).r;
}
float sampleBed(vec2 p,int size,int offset){
  ivec2 a=ivec2(floor(p));vec2 f=fract(p);
  int i=offset+a.y*size+a.x;
  return mix(mix(bedAt(i),bedAt(i+1),f.x),mix(bedAt(i+size),bedAt(i+size+1),f.x),f.y);
}
float sampleGrid(highp sampler2D map,vec2 p){
  ivec2 a=ivec2(floor(p)),hi=textureSize(map,0)-1;
  vec2 f=fract(p);
  a=clamp(a,ivec2(0),hi);
  return mix(mix(texelFetch(map,a,0).r,texelFetch(map,min(hi,a+ivec2(1,0)),0).r,f.x),
    mix(texelFetch(map,min(hi,a+ivec2(0,1)),0).r,texelFetch(map,min(hi,a+1),0).r,f.x),f.y);
}
${baseHeightGLSL}
float shoreAt(vec2 p){
  float coarse=(255.*coastGrid((p-gridOrigin)/200.)-127.)*3.;
  if(!coastalRelief)return coarse;
  vec2 uv=(p-reliefRegion.xy)/reliefRegion.w;
  float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
  if(edge<=0.)return coarse;
  ivec2 k=ivec2(floor(uv));vec2 t=fract(uv);
  float coast=mix(mix(texelFetch(reliefMap,k,0).g,texelFetch(reliefMap,k+ivec2(1,0),0).g,t.x),
      mix(texelFetch(reliefMap,k+ivec2(0,1),0).g,texelFetch(reliefMap,k+1,0).g,t.x),t.y);
  // 补丁里的岸距只存到 127 米，再往外换回粗格，不然补丁圈住的整片外海都被当成近岸。
  if(coast<-96.)coast=mix(coast,min(coast,coarse),1.-smoothstep(-124.,-96.,coast));
  return mix(coarse,coast,smoothstep(0.,6.,edge));
}
${coastalWavesGLSL}
float deltaAt(ivec2 a){
  if(any(greaterThan(abs(floor(vec2(a)/128.)-detailCenter),vec2(1))))return 0.;
  return texelFetch(detailMap,a%512,0).r;
}
float detailWeight(vec2 p){
  vec2 d=abs(p-center);
  return 1.-smoothstep(${detailInner}.,${detailOuter}.,max(d.x,d.y));
}
${fineGLSL()}
float elevation(vec2 p){
  vec2 uv=(p-reliefRegion.xy)/reliefRegion.w;
  float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
  if(edge>=6.)return sampleGrid(reliefMap,uv);
  float h=baseHeight((p-gridOrigin)/200.);
  float w=detailWeight(p);
  float far=fineHeight(p);
  if(far!=0.){
    if(w>0.)far*=1.-slopeOverlap(p,h)*w;
  }
  if(w>0.){
    ivec2 a=ivec2(floor(p/30.));vec2 f=fract(p/30.);
    h+=w*mix(mix(deltaAt(a),deltaAt(a+ivec2(1,0)),f.x),mix(deltaAt(a+ivec2(0,1)),deltaAt(a+1),f.x),f.y);
  }
  h+=far;
  if(edge>0.)h=mix(h,sampleGrid(reliefMap,uv),smoothstep(0.,6.,edge));
  return h;
}
float terrain(vec2 p){
  float h=elevation(p),bedrock=h;
  float c=classAt(p),amp=c<2.?0.:c==3.?.23:c==5.?.14:.065;
  h+=amp*(sin(dot(p,vec2(.31,.19)))*.4+sin(dot(p,vec2(.081,-.117)))*.6);
  if(c==6.||c==7.)h+=.24*smoothstep(0.,4.,apronEdge(p))*pow(.5+.5*sin(p.x*.74+sin(p.y*.49))*cos(p.y*.87+p.x*.13),3.);
  if(c==5. || (c==3. && p.x<372000. && p.y<427000.)){
    float flow=sin(dot(p,vec2(.25,.17))+.84*sin(p.y*.41));
    float ribs=sin(dot(p,vec2(-.21,.39))+.76*sin(p.x*.18));
    h+=.43*flow*ribs+.15*sin(dot(p,vec2(.71,-.49)));
  }
  if(atAirport)h=mix(h,bedrock,smoothstep(-6.,0.,pavingDepth(p)));
  if(iceBed)h*=1.-lakeCut(p);
  if(h<8.)h=mix(h,${waterline},basinWater(p));
  if(springBed.w>0.){
    vec2 delta=p-springBed.xy;
    float r=length(vec2(dot(delta,springAxis),dot(delta,vec2(springAxis.y,-springAxis.x))/.76))/springBed.w;
    h=mix(min(h,springBed.z-1.05),h,smoothstep(1.19,1.59,r));
  }
  vec2 b=(p-bedOrigin)/${bedStep}.;
  if(all(greaterThanEqual(b,vec2(0)))&&all(lessThan(b,vec2(${bedSize - 1}))))h+=sampleBed(b,${bedSize},${outerSize * outerSize});
  else{
    b=(p-outerOrigin)/${outerStep}.;
    if(all(greaterThanEqual(b,vec2(0)))&&all(lessThan(b,vec2(${outerSize - 1}))))h+=sampleBed(b,${outerSize},0);
  }
  // 东部峡湾水域格的高程残差要在混合父网格前压回海面，保证共边的中点仍在两端的连线上。
  if(c==0.&&p.x>600000.&&h<25.){
    float fjord=coastRegion(p);
    if(fjord>0.){
      float seaSide=1.-smoothstep(-18.,0.,shoreAt(p));
      float level=h*(1.-fjord*seaSide*(1.-smoothstep(12.,25.,h)));
      if(level<7.&&harbourCalm(p)<1.)h=level;
    }
  }
  return h;
}`;

export const terrainVertex = `
      ${sampling}
      ${habitatVertexGLSL}
      uniform vec2 origin;uniform float ringHalf;uniform vec4 groundCone;
      ${terrainGridGLSL}
      out vec3 local;out vec3 landNormal;out vec2 xy,coastal;out float coastRange,altitude,ridgeLight,terrainBend;uniform vec3 sun;uniform float seconds,detailLevel,wind;uniform sampler2D field;
      ${surfGLSL}
      // 海面的抬升：近岸一道道的浪，加外海的长涌。返回 (水平前探, 高度)；浪峰至少占住一格半，粗格上矮一点、宽一点。
      vec3 seaLift(vec2 p,float shore,float fetch,float cell,float t){
        vec3 rise=vec3(0.);
        if(cell<20.&&shore>-190.){
          Surf w=surfAt(p,shore,fetch,t);
          rise.z=surfLift(w,1.4*cell)*(1.-smoothstep(8.,20.,cell));
          // 浪尖往岸边探，前坡就立起来了。
          rise.xy=swellDirection(p)*rise.z*(.35+.5*w.brokenNext)*(1.-smoothstep(3.,8.,cell));
        }
        rise.z+=fetch*smoothstep(40.,160.,-shore)*openSwell(p,t).x*(1.-smoothstep(20.,64.,cell));
        return rise;
      }
      void main(){
        float fineWeight=0.;
        if(position.z<0.){
          xy=position.xy;
          // 隧道开挖带上方用未经路床压低的地形。远处宽格会把沟槽摊开，外侧随之放宽并埋回山坡。
          float side=-position.z-1.;
          float sink=.08+.82*max(0.,side-21.-min(92.,.10*gridRadius(xy-center)));
          altitude=mix(uv.x,max(uv.x,elevation(xy)-sink),uv.y);
        }else if(patchPass){
          xy=patchRegion.xy+(position.xy+.5)*(patchRegion.z-1.)*patchRegion.w;
          altitude=terrain(xy);
          fineWeight=patchBlend*smoothstep(0.,4.,patchMargin(xy));
          if(fineWeight<1.){
            float s=cellStep(xy);
            vec2 cell=floor(xy/s)*s,t=(xy-cell)/s;
            bool upper=t.x+t.y>=1.;
            float h=0.;
            for(int i=0;i<3;i++){
              vec2 corner=i==0?vec2(upper?1.:0.):i==1?vec2(1.,0.):vec2(0.,1.);
              float weight=i==0?abs(1.-t.x-t.y):i==1?(upper?1.-t.y:t.x):(upper?1.-t.x:t.y);
              h+=weight*gridHeight(cell+corner*s,s);
            }
            altitude=mix(h,altitude,fineWeight);
          }
        }else{
          xy=gridVertex(position.xy,position.z);
          // 竖直裁面与地形高度无关，留出相邻三角形和近岸浪的水平位移。
          vec2 flatPos=(xy-origin)*vec2(1.,-1.);
          vec2 offset=flatPos-cameraPosition.xz;
          if(min(dot(offset,groundCone.xy),dot(offset,groundCone.zw)) < -2.*position.z-4.){
            gl_Position=projectionMatrix*viewMatrix*vec4(flatPos.x,0.,flatPos.y,1.);
            return;
          }
          // 补丁内侧一格留给接缝，再留两格主网格，保证相邻三角形也在补丁之下。
          if(patchVisible&&!reflecting&&(patchMargin(xy)-1.)*patchRegion.w>2.*position.z){
            gl_Position=projectionMatrix*viewMatrix*vec4(flatPos.x,0.,flatPos.y,1.);
            gl_Position.z=abs(gl_Position.w)+1.;
            return;
          }
          altitude=gridHeight(xy,position.z);
        }
        vegetationCover=landHabitat(xy);
        float low=reliefRegion.z>0.?5.:20.;
        float d=mix(clamp(1.6*gridRadius(xy-center)/ringHalf,low,300.),low,fineWeight);
        vec2 gradient=vec2(0.);
        float curvature=0.;
        for(int i=0;i<4;i++){
          vec2 ray=i==0?vec2(1.,0.):i==1?vec2(-1.,0.):i==2?vec2(0.,1.):vec2(0.,-1.);
          float other=elevation(xy+ray*d);
          gradient+=ray*other;
          curvature+=altitude-other;
        }
        landNormal=normalize(vec3(-gradient.x,2.*d,gradient.y));
        terrainBend=clamp(curvature/(d*2.),-.45,.45);
        ridgeLight=1.;
        if(detailLevel>.5 && max(abs(xy.x-center.x),abs(xy.y-center.y))>2400.){
          vec2 ray=normalize(vec2(sun.x,-sun.z));
          // 和同一张 200 米网格比，沟里的细高程才不会被整片判成背阴。
          float own=max(altitude,baseHeight((xy-gridOrigin)/200.));
          for(int i=1;i<=5;i++){
            float d=120.*float(i*i*i);
            float ridge=baseHeight((xy+ray*d-gridOrigin)/200.);
            ridgeLight=min(ridgeLight,1.-.76*smoothstep(-3.,38.,ridge-own-d*sun.y/max(.1,length(sun.xz))));
          }
        }
        float surfaceHeight=altitude;
        coastal=vec2(coastRegion(xy),0.);
        coastRange=0.;
        vec2 heave=vec2(0.);
        if(position.z>=0. && altitude<26. && !(coastal.x==0. && altitude>9.)){
          float shore=shoreAt(xy);
          coastRange=shore;
          if(shore<90.){
            coastal.y=coastalFetch(xy);
            // 背着来浪的岸和一百来米宽的小岛留不住浪：浪绕过去了，不会围着它成圈。
            if(shore<60. && shore>-200.){
              vec2 d=swellDirection(xy),e=vec2(40.,0.);
              float ahead=shoreAt(xy+d*(170.-min(0.,shore)));
              vec2 up=vec2(shoreAt(xy+e),shoreAt(xy+e.yx))-shore;
              float facing=smoothstep(-.4,.3,dot(up/max(1.,length(up)),d))*smoothstep(-20.,60.,ahead);
              coastal.y*=mix(1.,mix(.12,1.,facing),1.-smoothstep(60.,135.,-shore));
            }
            float seaCell=float((xy.x<600000. && coastal.x>0.) || classAt(xy)==0.);
            float near=seaCell*(1.-harbourCalm(xy))*(1.-smoothstep(2.,7.,altitude));
            if(near>0.){
              // 网格圈的外沿要落在外圈那条边上：奇数顶点取两邻的平均，和地形高程同一个办法，接缝处才不漏天。
              float cell=position.z,merge=0.;vec2 step_=vec2(0.);
              if(patchPass){
                cell=mix(cellStep(xy),position.z*(patchRegion.z-1.)*patchRegion.w,fineWeight);
              }else{
                float extent=ringExtent(cell);
                merge=smoothstep(extent-min(5.,extent*.25),extent-1.,gridRadius(xy-center)/cell);
                step_=mod(xy,2.*cell)*vec2(1.,-1.);cell*=1.+merge;
                if(all(equal(step_,vec2(0.))))merge=0.;
              }
              vec3 rise=vec3(0.);
              if(cell<64.){
                if(merge<1.)rise=(1.-merge)*seaLift(xy,shore,coastal.y,cell,seconds);
                if(merge>0.)rise+=.5*merge*(seaLift(xy+step_,shoreAt(xy+step_),coastal.y,cell,seconds)+seaLift(xy-step_,shoreAt(xy-step_),coastal.y,cell,seconds));
              }
              heave=near*rise.xy;surfaceHeight=altitude+near*rise.z;
            }
          }
        }
        local=vec3(xy.x-origin.x+heave.x,surfaceHeight,origin.y-xy.y-heave.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(local,1);
      }`;
export const terrainFragment = sampling + landMaterial;

export function* clipmapGeometry(n = 32) {
  const levels = n === 12 ? 13 : 12;
  const rings = Array.from({length:levels}, (_,level) => {
    const step=2**level, extent=ringExtent(step,n)+1;
    return {step, extent, side:2*extent+1, hole:level ? ringExtent(step/2,n)/2 : 0};
  });
  const vertices=rings.reduce((sum,r)=>sum+r.side*r.side,0);
  const cells=rings.reduce((sum,r)=>sum+4*(r.extent*r.extent-r.hole*r.hole),0);
  // 格点和步长都是小整数，最大步长 4096，传入着色器时能精确转回浮点。
  const pos = new Int16Array(vertices*3);
  const idx = vertices <= 65535 ? new Uint16Array(cells*6) : new Uint32Array(cells*6);
  // 扇区过窄会让同一顶点在相邻扇区重复计算高程和法线。
  const bands = 32, radii = [1.5, 4.5, 8.5];
  const sectors = new Uint32Array(bands * radii.length + 1), margins = radii.map(() => []);
  const bins = new Uint8Array(cells), starts = new Uint32Array(cells);
  let vertex=0, cell=0;
  for (const {step,extent,side,hole} of rings) {
    // 按追车视角的典型偏移分带，近处的安全余量不会放大远处扇区。
    const limits = radii.map(f => ((10 + 2.13*step) * f) ** 2);
    const base = vertex / 3;
    for (let j = -extent; j <= extent; j++) {
      for (let i = -extent; i <= extent; i++) {
        pos[vertex++] = i;
        pos[vertex++] = j;
        pos[vertex++] = step;
      }
      yield;
    }
    const distances = radii.map(() => Infinity);
    // 六格宽的条带相邻两行只需 14 个顶点，缓存较小时也能复用上一行。
    for (let left = -extent; left < extent; left += 6) {
      const right = Math.min(left + 6, extent);
      for (let j = -extent; j < extent; j++) {
        for (let i = left; i < right; i++) {
          if (i >= -hole && i < hole && j >= -hole && j < hole) continue;
          const x = i + .5, z = -j - .5, r = (x*x + z*z) * step*step;
          let bin = 0;
          if (r >= limits[0]) {
            let band = limits.length - 1;
            while (r < limits[band]) band--;
            bin = 1 + band*bands + (Math.floor(Math.atan2(z,x) * bands / (2*Math.PI)) + bands) % bands;
            distances[band] = Math.min(distances[band], r);
          }
          sectors[bin] += 6;
          bins[cell] = bin;
          starts[cell++] = base + (j + extent) * side + i + extent;
        }
        if (!(j % 16)) yield;
      }
    }
    distances.forEach((d, band) => {
      if (d < Infinity) margins[band].push({ step, distance: Math.sqrt(d) });
    });
  }
  const cursor = new Uint32Array(sectors.length);
  for (let i = 1; i < sectors.length; i++) {
    cursor[i] = sectors[i-1];
    sectors[i] += cursor[i];
  }
  cell = 0;
  for (const { extent, hole, side } of rings) {
    const end = cell + 4*(extent*extent-hole*hole);
    while (cell < end) {
      const bin = bins[cell], a = starts[cell++], b = a + side;
      let k = cursor[bin];
      idx[k++] = a; idx[k++] = a + 1; idx[k++] = b;
      idx[k++] = b; idx[k++] = a + 1; idx[k++] = b + 1;
      cursor[bin] = k;
      if (!(cell % 2048)) yield;
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setIndex(new T.BufferAttribute(idx, 1));
  g.userData = { sectors, margins };
  g.addGroup(0, sectors[0], 0);
  for (let i = 0; i < margins.length; i++) {
    g.addGroup(sectors[i*bands], 0, 0);
    g.addGroup(sectors[i*bands], sectors[(i+1)*bands] - sectors[i*bands], 0);
  }
  return g;
}

// 一列最多 7 格，相邻两列共用的顶点可留在 16 项缓存里。
const patchBands = n => Math.ceil(n/7);

export function patchGrid(n, multiDraw = true) {
  const g = new T.BufferGeometry();
  const pos = new Float32Array((n+1)*(n+1)*3), idx = new Uint16Array(n*n*6);
  for (let y = 0; y <= n; y++)
    for (let x = 0; x <= n; x++) {
      const i = y*(n+1)+x;
      pos[i*3] = x/n-.5;
      pos[i*3+1] = y/n-.5;
      pos[i*3+2] = 1/n;
    }
  const bands = multiDraw ? patchBands(n) : n > 96 ? 6 : 2;
  let k = 0;
  for (let b = 0; b < bands; b++) {
    const first = Math.floor(n*b/bands), last = Math.floor(n*(b+1)/bands);
    g.addGroup(k, (last-first)*n*6, 0);
    for (let x = 0; x < n; x++)
      for (let y = first; y < last; y++) {
        const i = y*(n+1)+x;
        idx[k++] = i; idx[k++] = i+1; idx[k++] = i+n+1;
        idx[k++] = i+1; idx[k++] = i+n+2; idx[k++] = i+n+1;
      }
  }
  g.userData.segments = n;
  g.setAttribute('position', new T.BufferAttribute(pos,3));
  g.setIndex(new T.BufferAttribute(idx,1));
  return g;
}

// 只检查泥沙河附近的漏格。等全部判完再回填，避免新格子改变后续流向。
export function fillRiverGaps(field, width) {
  const gaps = [];
  const around = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  for (let source = 0; source < field.length; source++) {
    if (field[source] <= 127) continue;
    for (const offset of around) {
      const k = source + offset;
      if (k <= width || k >= field.length - width - 1 || field[k] > 127) continue;
      let silty = 0;
      for (const d of around) {
        if (field[k + d] <= 127) continue;
        // 只由原来取流向的首个泥沙邻居回填。
        if (!silty && k + d !== source) break;
        if (++silty === 3) {
          gaps.push(k, field[source]);
          break;
        }
      }
    }
  }
  for (let i = 0; i < gaps.length; i += 2) field[gaps[i]] = gaps[i + 1];
}

// 网格按相机重选索引，合并相邻段。主网格至多 7 段。
function groundMesh(geometry, material, select, capacity = 7) {
  const mesh = new T.BatchedMesh(capacity, 0, 0, material);
  mesh.geometry = geometry;
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.onBeforeRender = (_, scene, camera, grid) => {
    select?.(camera, grid);
    const starts = mesh._multiDrawStarts, counts = mesh._multiDrawCounts;
    const stride = grid.index.array.BYTES_PER_ELEMENT;
    let n = 0, end = -1;
    for (const { start, count } of grid.groups) {
      if (!count) continue;
      if (start === end) counts[n-1] += count;
      else {
        starts[n] = start * stride;
        counts[n++] = count;
      }
      end = start + count;
    }
    mesh._multiDrawCount = n;
  };
  return mesh;
}

export function landscape(scene, geo, ground, climate, geometry, multiDraw = true, renderer) {
  const maps = new T.DataArrayTexture(geo.mapLayers, geo.w, geo.h, placeLayer + 1);
  geo.mapTexture = maps;
  // 只在完整图集已经上卡后补矩形。源纹理只作 CPU 视图，不创建第二份显存。
  const source = new T.DataTexture(null, geo.w, geo.h, T.RedFormat);
  const region = new T.Box2(), dest = new T.Vector3();
  geo.fine.copy = (layer, x, y, width, height) => {
    if (!geo.fine.uploaded) return;
    source.image.data = layer === placeLayer ? geo.fine.places : geo.fine.codes;
    region.min.set(x,y);
    region.max.set(x+width,y+height);
    renderer.copyTextureToTexture(source, maps, region, dest.set(x,y,layer));
  };
  maps.onUpdate = () => { geo.fine.uploaded = true; };
  maps.format = T.RedFormat;
  // 水道图连续取样，其余地图记录仍由 texelFetch 按格读取。
  maps.magFilter = maps.minFilter = T.LinearFilter;
  maps.needsUpdate = true;
  const row = 3 * geo.w * geo.h;
  const field = geo.mapLayers.subarray(row, row + rivers.width * rivers.height);
  const bytes = atob(rivers.cells);
  for (let i = 0, k = -1; i < bytes.length; ) {
    let delta = 0,
      shift = 0,
      b;
    do {
      b = bytes.charCodeAt(i++);
      delta += (b & 127) << shift;
      shift += 7;
    } while (b & 128);
    k += delta;
    field[k] = bytes.charCodeAt(i++);
  }
  fillRiverGaps(field, rivers.width);
  geo.riverCode = Object.assign((i, j) => (i < 0 || j < 0 || i >= rivers.width || j >= rivers.height ? 0 : field[i + j * rivers.width]), { origin: [geo.x, geo.y] });
  const ao = climate.u.terrainAO.value.image;
  const canvas = document.createElement('canvas');
  canvas.width = ao.width;
  canvas.height = ao.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(ao, 0, 0);
  const pixels = ctx.getImageData(0, 0, ao.width, ao.height).data;
  for (let i = 0; i < ao.width * ao.height; i++) geo.mapLayers[row + field.length + i] = pixels[i * 4];
  const edgeStart = row + (geo.h - braidRows) * geo.w;
  const records = geo.mapLayers.subarray(0, edgeStart);
  const townStart = row + field.length + ao.width * ao.height;
  const habitatStart = fillTownGround(records, townStart);
  geo.townLand = records.subarray(townStart, habitatStart);
  fillHabitats(records, habitatStart);
  let edgeReady = false;
  const uniforms = {
    ...climate.u,
    habitatOffset: {value: habitatStart-row},
    riverNear: { value: geo.channels.near.origin },
    riverFar: { value: geo.channels.far.origin },
    fineBraid: { value: false },
    patchPass: { value: false },
    patchVisible: { value: false },
    patchRegion: { value:new T.Vector4(0,0,0,1) },
    patchBlend: { value:1 },
    coastalRelief: geo.relief.coastal,
    reliefMap: { value: geo.relief.texture },
    reliefRegion: geo.relief.region,
    geoMaps: { value: maps },
    hydroSize: { value: new T.Vector2(rivers.width, rivers.height) },
    aoSize: { value: new T.Vector2(ao.width, ao.height) },
    lakeMirror: { value: null },
    mirrorMatrix: { value: new T.Matrix4() },
    mirrorHeight: { value: 0 },
    mirrorValid: { value: 0 },
    ringHalf: { value: 32 },
    groundCone: { value: new T.Vector4() },
    reflecting: { value: false },
    springBed: { value: new T.Vector4(0,0,0,0) },
    springAxis: { value: new T.Vector2() },
    baseMap: { value: geo.heightTex },
    detailMap: { value: geo.detailTex },
    bedMap: { value: ground.bedTexture },
    outerOrigin: { value: new T.Vector2() },
    gridOrigin: { value: new T.Vector2(geo.x, geo.y) },
    detailCenter: { value: new T.Vector2() },
    fineCenter: geo.fine.center,
    bedOrigin: { value: new T.Vector2() },
    origin: { value: new T.Vector2() },
    wavePhase: waveOrigins(),
    center: { value: new T.Vector2() },

    debugMap: { value: false },
    carXY: { value: new T.Vector2() },
    carDir: { value: new T.Vector2() },
  };
  const places = localPlaces(scene,ground,uniforms);
  const bake = groundCache(uniforms, sampling);
  climate.soil = { soilCache: uniforms.soilCache, soilReady: uniforms.soilReady, soilCenter: uniforms.center };
  let dirty = false;
  scene.onBeforeRender = (renderer) => {
    if (!dirty) return;
    dirty = false;
    bake(renderer, geo.version, climate.u.detailLevel.value === 0);
  };
  const shader = { glslVersion: T.GLSL3, vertexShader: terrainVertex, fragmentShader: terrainFragment };
  const terrainMaterial = new T.ShaderMaterial({ ...shader, uniforms });
  const patchMaterial = new T.ShaderMaterial({ ...shader, uniforms: { ...uniforms, patchPass: { value: true } } });
  const grids = new Map();
  function gridFor(n) {
    if (grids.has(n)) return grids.get(n);
    const g = patchGrid(n, multiDraw);
    grids.set(n, g);
    return g;
  }
  // Uint16 索引容纳的最大方格网为 254×254。没有批量绘制时限制逐次提交的段数。
  const patch = groundMesh(gridFor(64), patchMaterial, (camera, grid) => {
    const o = uniforms.origin.value, m = camera.matrixWorld.elements;
    const cone = groundFrustum(camera, uniforms.groundCone.value);
    selectPatch(grid, cone, uniforms.patchRegion.value, o.x+m[12], o.y-m[14]);
  }, multiDraw ? patchBands(254) : 6);
  patch.visible = false;
  scene.add(patch);
  const terrain = groundMesh(geometry, terrainMaterial, (camera, grid) => {
    const cone = groundFrustum(camera, uniforms.groundCone.value);
    const c = uniforms.center.value, o = uniforms.origin.value, m = camera.matrixWorld.elements;
    selectTerrain(grid, cone, Math.hypot(m[12] - (c.x-o.x), m[14] - (o.y-c.y)));
  });
  scene.add(terrain);
  // 隧道盖板也走同一种网格，预热和首次进洞都复用主地形程序。
  const lid = groundMesh(geometry, terrainMaterial);
  lid.visible = false;
  // 洞顶和主地形共用材质。主地形先写入本相机的裁面，否则 Three 会沿用上一幅倒影的值。
  lid.renderOrder = terrain.renderOrder + .1;
  terrain.add(lid);
  // 重用本次裁出的索引和变换。倒影和调试图不再画水。
  const water = (material) => new T.ShaderMaterial({
    ...shader, uniforms: material.uniforms, defines: { LOW_TERRAIN: 0, WATER_PASS: 1 },
    // 陆地刚写入的等深像素跳过水面。预绘有正偏移，不会挡住陆地丢弃的水域。
    depthFunc: T.LessDepth,
  });
  const wetTerrain = water(terrainMaterial), wetPatch = water(patchMaterial);
  const channel = new T.ShaderMaterial({
    ...shader, uniforms, defines: { LOW_TERRAIN: 1, FORD_PASS: 1 }, depthFunc: T.LessDepth,
  });
  let warmed = false;
  function drawWater(renderer, scene, camera, grid, material, group) {
    if (material !== this.material ||
        uniforms.reflecting.value || uniforms.debugMap.value) return;
    // 均衡档先写入完全覆盖的河槽，复杂水面程序用严格深度测试跳过同一批像素。
    // 首帧也实绘一次，预热 MSAA 管线。
    if (wetTerrain.defines.SEPARATE_FORD && material === terrainMaterial && (!warmed || uniforms.fordCenter.value.x !== 1e6)) {
      renderer.renderBufferDirect(camera, scene, grid, channel, this, group);
      warmed = true;
    }
    const wet = material === patchMaterial ? wetPatch : wetTerrain;
    renderer.renderBufferDirect(camera, scene, grid, wet, this, group);
  }
  terrain.onAfterRender = patch.onAfterRender = lid.onAfterRender = drawWater;
  let currentCover;
  return {
    uniforms,
    mesh: terrain,
    patch,
    riverVolume(x, y) {
      let volume = 0;
      const i = Math.round((x - geo.x) / 100), j = Math.round((y - geo.y) / 100);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const col = i + dx, line = j + dy;
        if (col < 0 || line < 0 || col >= geo.w * 2 || line >= geo.h * 2) continue;
        if (!field[(col >> 2) + (line >> 2) * rivers.width]) continue;
        const px = geo.x + col * 100, py = geo.y + line * 100;
        if (geo.type(px, py) !== 1) continue;
        volume = Math.max(volume, .5 * Math.max(0, 1 - Math.hypot(px - x, py - y) / 155));
      }
      return volume;
    },
    lowDetail(low) {
      // 预热可以临时请求流畅档。流畅和均衡共用底材，只有均衡主网格把河槽单独画。
      const on = low || climate.u.detailLevel.value < 2;
      const separate = !low && climate.u.detailLevel.value < 2;
      if (wetTerrain.defines.SEPARATE_FORD !== separate) {
        wetTerrain.defines.SEPARATE_FORD = separate;
        wetTerrain.needsUpdate = true;
      }
      for (const material of [terrainMaterial, patchMaterial, wetTerrain, wetPatch]) {
        if (material.defines.LOW_TERRAIN === +on) continue;
        material.defines.LOW_TERRAIN = +on;
        material.needsUpdate = true;
      }
    },
    update(x, y, ox, oy, heading) {
      places(x,y,ox,oy);
      const tier = climate.u.detailLevel.value;
      if (terrainMaterial.defines.LOW_TERRAIN !== +(tier < 2)) this.lowDetail(tier === 0);
      dirty = true;
      const cover = ground.beds[1].cover;
      if (cover !== currentCover) {
        if (currentCover) lid.geometry.dispose();
        lid.geometry = cover ? new T.BufferGeometry() : geometry;
        lid.visible = !!cover;
        if (cover) {
          lid.geometry.setAttribute('position', new T.BufferAttribute(cover.position, 3));
          lid.geometry.setAttribute('uv', new T.BufferAttribute(cover.uv, 2));
          lid.geometry.setIndex(new T.BufferAttribute(cover.index, 1));
          lid.geometry.addGroup(0, cover.index.length, 0);
        }
        currentCover = cover;
      }
      geo.channels.far.move(x, y);
      // 预览图阶段不生成河床。地表图集换好后复用其原始字节，一次填好，切换档位不再上传。
      const width = uniforms.photoResponse.value.image.width;
      uniforms.fineBraid.value = width > 32 && width < 512;
      if (uniforms.fineBraid.value && !edgeReady) {
        packBraidEdge(geo.mapLayers.subarray(edgeStart, row + geo.h * geo.w), geo.w);
        if (geo.fine.uploaded) maps.addLayerUpdate(3);
        maps.needsUpdate = true;
        edgeReady = true;
      }
      // 港口用细网格截住泊位边缘。地形的采样范围仍由 reliefRegion 决定，
      // 船下不跟随车位换格。远离码头先和大环相合，再撤去这块网。
      const port=geo.port, scan=geo.relief.active;
      const local=useReliefGrid(scan);
      patch.visible = uniforms.patchVisible.value = !!(port || (local && climate.u.detailLevel.value>.5));
      if (lid.visible) lid.material = patch.visible ? patchMaterial : terrainMaterial;
      if (port) {
        uniforms.patchRegion.value.set(port.x,port.y,port.n+1,port.step);
        uniforms.patchBlend.value=portBlend(port,x,y);
        patch.geometry=gridFor(port.n);
      } else if (patch.visible) {
        uniforms.patchRegion.value.copy(geo.relief.region.value);
        uniforms.patchBlend.value=1;
        patch.geometry=gridFor(reliefSegments(scan.size,scan.name));
      }
      const spring=ground.spring;
      if(spring) {
        uniforms.springBed.value.set(spring.x,spring.y,ground.springBase,spring.r);
        uniforms.springAxis.value.set(spring.cs,spring.sn);
      } else uniforms.springBed.value.w=0;
      uniforms.center.value.set(x, y);
      uniforms.origin.value.set(ox, oy);
      uniforms.wavePhase.update(ox, oy);
      uniforms.detailCenter.value.set(geo.tx, geo.ty);
      uniforms.bedOrigin.value.set(ground.beds[0].x, ground.beds[0].y);
      uniforms.outerOrigin.value.set(ground.beds[1].x, ground.beds[1].y);
      uniforms.carXY.value.set(x, y);
      uniforms.carDir.value.set(Math.sin(heading), Math.cos(heading));
    },
  };
}
export function atmosphere(scene, climate) {
  const u = climate.u, blend = new T.Vector3();
  // 天空只依赖视线。用覆盖整个屏幕的三角形反投影，保留 TAA 偏移和后视镜视角。
  const screen = new T.BufferGeometry();
  screen.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  const mesh = new T.Mesh(
    screen,
    new T.ShaderMaterial({
      defines: { SKY_DOME: 1 },
      depthWrite: false,
      uniforms: { ...u, cloudBlend: { value: blend } },
      vertexShader: `varying vec3 dir;
        void main(){
          vec2 p=(position.xy+projectionMatrix[2].xy)/vec2(projectionMatrix[0].x,projectionMatrix[1].y);
          dir=vec3(p,-1.)*mat3(viewMatrix);
          gl_Position=vec4(position.xy,1.,1.);
        }`,
      fragmentShader:
        airGLSL + `varying vec3 dir;void main(){
          auroraSteps=detailLevel>1.5?10:detailLevel>.5?7:4;vec3 v=normalize(dir),c;
          skyPixel=max(length(dFdx(v)),length(dFdy(v)));
          // 地平线以下只会从地形网格圈的细缝里露出来：给一个地面该有的暗色，不然水面和远岸上全是白点白线。
          float reach=max(2.,cameraPosition.y)/max(1e-5,-v.y);
          if(v.y<0.&&reach<30000.)c=mix(haze(horizonColor(v)*vec3(.40,.44,.48),v,reach,0.),horizonColor(v),smoothstep(15000.,30000.,reach));
          else c=skyColor(v);
          gl_FragColor=vec4(emitColor(c),1.);}`,
    }),
  );
  mesh.frustumCulled = false;
  // 高清图到达时从实际显示过的清晰度开始，切后视镜和暂停都不改变天气时钟。
  let width = 0, start = 0, bias = 0, moving = 0;
  mesh.onBeforeRender = () => {
    const next = u.cloudPhoto.value.image.width;
    if (width !== next) {
      bias = width ? Math.max(0, blend.x + Math.log2(next / width)) : 0;
      start = performance.now();
      width = next;
      blend.x = bias;
    } else if (bias) {
      blend.x = bias * (1 - T.MathUtils.smoothstep(performance.now() - start, 0, 330));
      if (!blend.x) bias = 0;
    }
    const tier = u.detailLevel.value;
    const level = u.sceneryLevel?.value ?? tier;
    if (tier > 0) moving = u.movingClouds.value;
    blend.y = level;
    blend.z = moving * Math.min(1, level);
  };
  mesh.renderOrder = 9;
  mesh.layers.enable(6); // 后视镜
  scene.add(mesh);
}
