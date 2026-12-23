import * as T from 'three';
import { reliefSegments } from './local-relief.js';
import { ringExtent, terrainGridGLSL } from './terrain-grid.js';
import { detailInner, detailOuter, baseHeightGLSL } from './grid.js';
import { landMaterial } from './land-material.js';
import { fineGLSL, fineLayer } from './fine-relief.js';
import { coastalWavesGLSL, surfGLSL } from './shore-ground.js';
import { airGLSL } from './climate.js';
import { harbourGLSL } from './harbours.js';
import rivers from '../generated/rivers.js';
import { fillHabitats, habitatVertexGLSL } from './woodland.js';
import { fillTownGround } from './meadow-ground.js';
import { bedSize, bedStep, outerSize, outerStep, bedTextureWidth } from './ground.js';

const sampling = `
uniform vec4 springBed;uniform vec2 springAxis;
uniform highp usampler2D baseMap;
uniform highp sampler2D detailMap,bedMap;
uniform highp sampler2DArray geoMaps;
float coastAt(ivec2 p){
 return texelFetch(geoMaps,ivec3(clamp(p,ivec2(0),textureSize(geoMaps,0).xy-1),2),0).r;
}
float coastGrid(vec2 p){
 ivec2 a=ivec2(floor(p));vec2 f=fract(p);
 return mix(mix(coastAt(a),coastAt(a+ivec2(1,0)),f.x),mix(coastAt(a+ivec2(0,1)),coastAt(a+1),f.x),f.y);
}
uniform bool coastalRelief,patchPass,patchVisible; uniform highp sampler2D reliefMap;uniform vec4 reliefRegion;
uniform vec2 gridOrigin,detailCenter,bedOrigin,outerOrigin,center;
float classAt(vec2 p){
  ivec2 a=ivec2(floor((p-gridOrigin)/100.+.5)), sz=textureSize(geoMaps,0).xy;
  if(any(lessThan(a,ivec2(0)))||a.x>=sz.x*2||a.y>=sz.y*2)return 0.;
  int pair=int(texelFetch(geoMaps,ivec3(a.x/2,a.y%sz.y,a.y/sz.y),0).r*255.+.5);
  return float(a.x%2==0?pair>>4:pair&15);
}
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
float localCoast(vec2 p,float coarse){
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
  vec2 uv=(p-reliefRegion.xy)/reliefRegion.w;
  float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
  if(edge>0.)h=mix(h,sampleGrid(reliefMap,uv),smoothstep(0.,6.,edge));
  return h;
}
float terrain(vec2 p){
  float h=elevation(p);
  float c=classAt(p),amp=c<2.?0.:c==3.?.23:c==5.?.14:.065;
  h+=amp*(sin(dot(p,vec2(.31,.19)))*.4+sin(dot(p,vec2(.081,-.117)))*.6);
  if(c==6.||c==7.)h+=.24*pow(.5+.5*sin(p.x*.74+sin(p.y*.49))*cos(p.y*.87+p.x*.13),3.);
  if(c==5. || (c==3. && p.x<372000. && p.y<427000.)){
    float flow=sin(dot(p,vec2(.25,.17))+.84*sin(p.y*.41));
    float ribs=sin(dot(p,vec2(-.21,.39))+.76*sin(p.x*.18));
    h+=.43*flow*ribs+.15*sin(dot(p,vec2(.71,-.49)));
  }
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
  return h;
}`;

export const terrainVertex = `
      ${sampling}
      ${habitatVertexGLSL}
      uniform vec2 origin;uniform float ringHalf;
      ${terrainGridGLSL}
      out vec3 local;out vec3 landNormal;out vec2 xy,coastal;out float altitude,ridgeLight,terrainBend;uniform vec3 sun;uniform float seconds,detailLevel,wind;uniform sampler2D field;
      ${surfGLSL}
      ${harbourGLSL}
      float shoreAt(vec2 p){return localCoast(p,(255.*coastGrid((p-gridOrigin)/200.)-127.)*3.);}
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
        if(patchPass){
          xy=reliefRegion.xy+(position.xy+.5)*(reliefRegion.z-1.)*reliefRegion.w;
          vec2 uv=(xy-reliefRegion.xy)/reliefRegion.w;
          float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
          altitude=terrain(xy);
          if(edge<4.){
            float s=cellStep(xy);
            vec2 cell=floor(xy/s)*s,t=(xy-cell)/s;
            bool upper=t.x+t.y>=1.;
            float h=0.;
            for(int i=0;i<3;i++){
              vec2 corner=i==0?vec2(upper?1.:0.):i==1?vec2(1.,0.):vec2(0.,1.);
              float weight=i==0?abs(1.-t.x-t.y):i==1?(upper?1.-t.y:t.x):(upper?1.-t.x:t.y);
              h+=weight*gridHeight(cell+corner*s,s);
            }
            altitude=mix(h,altitude,smoothstep(0.,4.,edge));
          }
        }else{
          xy=gridVertex(position.xy,position.z);
          altitude=gridHeight(xy,position.z);
        }
        vegetationCover=landHabitat(xy);
        float d=clamp(patchPass?0.:1.6*gridRadius(xy-center)/ringHalf,reliefRegion.z>0.?5.:20.,300.);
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
        vec2 heave=vec2(0.);
        if(altitude<26. && !(coastal.x==0. && altitude>9.)){
          float shore=shoreAt(xy);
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
            // 峡湾的岸距与百米高程格并不重合，水中的高程残差不能把海面抬成岸坡。
            float seaSide=1.-smoothstep(-18.,0.,shore);
            float seaCell=float((xy.x<600000. && coastal.x>0.) || classAt(xy)==0.);
            altitude*=1.-seaCell*float(xy.x>600000.)*coastal.x*seaSide*(1.-smoothstep(12.,25.,altitude));
            float near=seaCell*(1.-harbourCalm(xy))*(1.-smoothstep(2.,7.,altitude));
            if(near>0.){
              // 网格圈的外沿要落在外圈那条边上：奇数顶点取两邻的平均，和地形高程同一个办法，接缝处才不漏天。
              float cell=position.z,merge=0.;vec2 step_=vec2(0.);
              if(patchPass){
                vec2 uv=(xy-reliefRegion.xy)/reliefRegion.w;
                float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
                cell=mix(cellStep(xy),position.z*(reliefRegion.z-1.)*reliefRegion.w,smoothstep(0.,4.,edge));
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
  const pos = new Float32Array(vertices*3);
  const idx = new Uint32Array(cells*6);
  let vertex=0, index=0;
  for (const {step,extent,side,hole} of rings) {
    const base = vertex / 3;
    for (let j = -extent; j <= extent; j++) {
      for (let i = -extent; i <= extent; i++) {
        pos[vertex++] = i;
        pos[vertex++] = j;
        pos[vertex++] = step;
      }
      yield;
    }
    for (let j = -extent; j < extent; j++) {
      for (let i = -extent; i < extent; i++) {
        if (i >= -hole && i < hole && j >= -hole && j < hole) continue;
        const a = base + (j + extent) * side + i + extent,
          b = a + side;
        idx[index++] = a;
        idx[index++] = a + 1;
        idx[index++] = b;
        idx[index++] = b;
        idx[index++] = a + 1;
        idx[index++] = b + 1;
      }
      yield;
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}
export function landscape(scene, geo, ground, climate, geometry) {
  const maps = new T.DataArrayTexture(geo.mapLayers, geo.w, geo.h, fineLayer + 1);
  geo.mapTexture = maps;
  maps.onUpdate = () => { geo.fine.uploaded = true; };
  maps.format = T.RedFormat;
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
  // 辫状河滩中间漏标的格子补上：四周有三格以上是泥沙河，就跟着邻居流。空着会在河滩里画出一汪清水。
  const gaps = [], W = rivers.width;
  for (let k = W + 1; k < field.length - W - 1; k++) {
    if (field[k] > 127) continue;
    let silty = 0, code = 0;
    for (const d of [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) if (field[k + d] > 127) { silty++; code = code || field[k + d]; }
    if (silty > 2) gaps.push(k, code);
  }
  for (let i = 0; i < gaps.length; i += 2) field[gaps[i]] = gaps[i + 1];
  geo.riverCode = Object.assign((i, j) => (i < 0 || j < 0 || i >= rivers.width || j >= rivers.height ? 0 : field[i + j * rivers.width]), { origin: [geo.x, geo.y] });
  const ao = climate.u.terrainAO.value.image;
  const canvas = document.createElement('canvas');
  canvas.width = ao.width;
  canvas.height = ao.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(ao, 0, 0);
  const pixels = ctx.getImageData(0, 0, ao.width, ao.height).data;
  for (let i = 0; i < ao.width * ao.height; i++) geo.mapLayers[row + field.length + i] = pixels[i * 4];
  const habitatStart=fillTownGround(geo.mapLayers, row + field.length + ao.width * ao.height);
  fillHabitats(geo.mapLayers,habitatStart);
  const uniforms = {
    ...climate.u,
    habitatOffset: {value: habitatStart-row},
    patchPass: { value: false },
    patchVisible: { value: false },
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
    center: { value: new T.Vector2() },

    debugMap: { value: false },
    carXY: { value: new T.Vector2() },
    carDir: { value: new T.Vector2() },
  };
  const terrain = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms,
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
    }),
  );
  const patchMaterial = new T.ShaderMaterial({
    uniforms: { ...uniforms, patchPass: { value: true } },
    glslVersion: T.GLSL3,
    vertexShader: terrain.material.vertexShader,
    fragmentShader: terrain.material.fragmentShader,
  });
  const grids = new Map([64, 144, 208].map((n) => {
    const pos = new Float32Array((n + 1) * (n + 1) * 3),
      idx = new Uint16Array(n * n * 6);
    let k = 0;
    for (let y = 0; y <= n; y++)
      for (let x = 0; x <= n; x++) {
        const i = y * (n + 1) + x;
        pos[i * 3] = x / n - 0.5;
        pos[i * 3 + 1] = y / n - 0.5;
        pos[i * 3 + 2] = 1 / n;
        if (x && y) {
          idx.set([i - n - 2, i - n - 1, i - 1, i - n - 1, i, i - 1], k);
          k += 6;
        }
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setIndex(new T.BufferAttribute(idx, 1));
    return [n, g];
  }));
  const patch = new T.Mesh(grids.get(64), patchMaterial);
  patch.frustumCulled = false;
  patch.visible = false;
  scene.add(patch);
  terrain.frustumCulled = false;
  scene.add(terrain);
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
    lowDetail(on) {
      for (const material of [terrain.material, patchMaterial]) {
        if (material.defines.LOW_TERRAIN === +on) continue;
        material.defines.LOW_TERRAIN = +on;
        material.needsUpdate = true;
      }
    },
    update(x, y, ox, oy, heading) {
      const samples = geo.relief.active?.size ?? 0;
      patch.geometry = grids.get(reliefSegments(samples));
      patch.visible = uniforms.patchVisible.value = !!geo.relief.active && climate.u.detailLevel.value > 0.5;
      const spring=ground.spring;
      if(spring) {
        uniforms.springBed.value.set(spring.x,spring.y,ground.springBase,spring.r);
        uniforms.springAxis.value.set(spring.cs,spring.sn);
      } else uniforms.springBed.value.w=0;
      uniforms.center.value.set(x, y);
      uniforms.origin.value.set(ox, oy);
      uniforms.detailCenter.value.set(geo.tx, geo.ty);
      uniforms.bedOrigin.value.set(ground.beds[0].x, ground.beds[0].y);
      uniforms.outerOrigin.value.set(ground.beds[1].x, ground.beds[1].y);
      uniforms.carXY.value.set(x, y);
      uniforms.carDir.value.set(Math.sin(heading), Math.cos(heading));
    },
  };
}
export function atmosphere(scene, climate) {
  const mesh = new T.Mesh(
    new T.SphereGeometry(65000, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: climate.u,
      vertexShader:
        'varying vec3 dir;void main(){dir=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}',
      fragmentShader:
        airGLSL + `varying vec3 dir;void main(){
          auroraSteps=detailLevel>1.5?10:detailLevel>.5?7:4;vec3 v=normalize(dir),c;
          // 地平线以下只会从地形网格圈的细缝里露出来：给一个地面该有的暗色，不然水面和远岸上全是白点白线。
          float reach=max(2.,cameraPosition.y)/max(1e-5,-v.y);
          if(v.y<0.&&reach<30000.)c=mix(haze(horizonColor(v)*vec3(.40,.44,.48),v,reach,0.),horizonColor(v),smoothstep(15000.,30000.,reach));
          else c=skyColor(v);
          gl_FragColor=vec4(emitColor(c),1.);}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  scene.add(mesh);
}
