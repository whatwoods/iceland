import * as T from 'three';
import { frameGLSL } from './mountain-light.js';
import { islandGLSL, lakeGLSL, islandUVGLSL } from './photo-ground.js';
import { provincesGLSL, mossTint } from './volcanic-ground.js';
import { turfGLSL, hayGLSL } from './meadow-ground.js';
import { size, stride, steps, width, height, ringHeight, halfMap, soilAddressGLSL } from './soil-layout.js';

const vertexShader = `
in vec4 rect;
in vec4 address;
out vec2 world;
flat out float spacing;
flat out int panel;
void main(){
  vec2 offset=(position.xy+.5)*rect.zw;
  world=(address.xy+offset-.5)*address.z;
  spacing=address.z;
  panel=int(address.w);
  gl_Position=vec4((rect.xy+offset)*2./vec2(${width}.,${height}.)-1.,0.,1.);
}`;

// 抑制积雪、水边与阴影的偏色，亮度保留到地块尺度。冰面由独立的冰川材质着色。
const baseGLSL = `
vec3 soilBase(vec3 survey){
 float value=dot(survey,vec3(.27,.60,.13));
 vec3 hue=clamp(survey-value,vec3(-.065,-.045,-.12),vec3(.1,.065,.014));
 return clamp(vec3(value*1.02)+.71*hue+vec3(.012,.012,.002),vec3(.095,.086,.073),vec3(.565,.55,.49));
}
`;

const bake = `
uniform sampler2D field;
uniform highp sampler2DArray photoGround,photoResponse;
uniform vec2 hydroSize,aoSize;
const float autumn=0.;
in vec2 world;
flat in float spacing;
flat in int panel;
out vec4 result;
${frameGLSL}
${islandGLSL}
${lakeGLSL}
${baseGLSL}
${provincesGLSL}
${turfGLSL}
${hayGLSL}
// 在渲染地形使用的合成高程上分别量短坡和山脊，避免拼接处重复叠加残差。
vec3 contour(vec2 p,float h,float r){
 vec2 dx=vec2(r,0.);
 vec2 lo=vec2(elevation(p-dx),elevation(p-dx.yx));
 vec2 hi=vec2(elevation(p+dx),elevation(p+dx.yx));
 return vec3(hi-lo,4.*h-dot(hi+lo,vec2(1.)))*(.5/r);
}
vec4 relief(vec2 p){
 vec2 uv=(p-reliefRegion.xy)/reliefRegion.w;
 float edge=min(min(uv.x,uv.y),reliefRegion.z-1.-max(uv.x,uv.y));
 if(edge>=6.)return mountainFrame(uv,reliefRegion.w,2);
 vec4 m=mountainFrame((p-gridOrigin)/200.,200.,0);
 float w=detailWeight(p),far=fineWeight(p);
 if(w>0.)m+=w*mountainFrame(p/30.,30.,1);
 if(far>0.)m+=far*(1.-w*slopeOverlap(p,m.w))*mountainFrame(p/30.,30.,3);
 if(edge>0.)m=mix(m,mountainFrame(uv,reliefRegion.w,2),smoothstep(0.,6.,edge));
 return m;
}
float cover(ivec4 ids,vec4 w,int code){return dot(vec4(equal(ids,ivec4(code))),w);}
float skyAt(vec2 p){
 ivec2 cell=clamp(ivec2((p-gridOrigin)/800.+.5),ivec2(0),ivec2(aoSize)-1);
 int i=int(hydroSize.x*hydroSize.y)+cell.x+cell.y*int(aoSize.x),w=textureSize(geoMaps,0).x;
 return texelFetch(geoMaps,ivec3(i%w,i/w,3),0).r;
}
// 每个三角格点保留固定相位，跨边时第三个格点权重为零。
vec4 stoneSample(vec2 p,float period,float layer){
 vec2 uv=p/period;
 vec2 q=vec2(uv.x-uv.y*.57735,uv.y*1.1547)*.84;
 vec2 cell=floor(q),f=fract(q);
 float flip=step(1.,f.x+f.y);
 f=mix(f,1.-f,flip);
 vec3 w=max(vec3(1.-f.x-f.y,f),0.);
 w*=w;w/=dot(w,vec3(1.));
 float lod=max(0.,log2(spacing*float(textureSize(photoGround,0).x)/period)-.6);
 vec4 v=vec4(0.);
 for(int i=0;i<3;i++){
   if(w[i]<.002)continue;
   vec2 corner=cell+flip+(1.-2.*flip)*(i==0?vec2(0.):i==1?vec2(1.,0.):vec2(0.,1.));
   float id=parcelSeed(ivec2(corner));
   float angle=6.283185*id;
   vec2 axis=vec2(cos(angle),sin(angle));
   mat2 turn=mat2(axis,vec2(-axis.y,axis.x));
   vec2 st=turn*uv*(.82+.36*fract(id*71.))+fract(id*vec2(37.,113.));
   vec4 a=textureLod(photoGround,vec3(st,layer),lod);
   if(panel==1){
     vec4 b=textureLod(photoResponse,vec3(st,layer),lod);
     a=vec4((b.rg-.5)*turn+.5,b.b,a.a);
   }
   v+=a*w[i];
 }
 return v;
}
void main(){
 if(panel==3){
   vec2 st=(world+.5)/vec2(${2*halfMap}.);
   result=vec4(soilBase(textureLod(islandPhoto,st,0.).rgb),1.);
   return;
 }
 vec2 p=world;
 vec2 grid=(p-gridOrigin)/100.,cell=floor(grid),t=fract(grid);
 ivec4 ids=classQuad(ivec2(cell));
 vec4 w=vec4(1.-t.x,t.x,1.-t.x,t.x)*vec4(1.-t.y,1.-t.y,t.y,t.y);
 vec2 surveyUV;
 float coverage;
 vec3 survey=islandColor(p,surveyUV,coverage);
 float sand=cover(ids,w,4),rock=cover(ids,w,3),urban=cover(ids,w,8);
 float west=mossyLava(p);
 float moss=clamp(cover(ids,w,5)+west*(rock+.65*cover(ids,w,6)),0.,1.);
 if(panel==2){
   float lake=lakeBoundary(p,gridOrigin+100.*cell,ids,cover(ids,w,1),surveyUV,survey,spacing*120.);
   float retained=smoothstep(.4,.66,dot(survey,vec3(.25,.61,.14)));
   result=vec4(lake,cover(ids,w,2),cover(ids,w,9)*(.42+.58*retained),(128.+127.*(sand-moss))/255.);
   return;
 }
 vec4 dem=relief(p);
 float h=dem.w,grade=length(dem.xy);
 float mountain=smoothstep(.063,.25,grade);
 if(mountain>0.&&spacing<=36.){
   vec3 shortSlope=contour(p,h,max(18.,spacing));
   vec3 ridge=contour(p,h,94.);
   vec2 edge=clamp(shortSlope.xy-ridge.xy,vec2(-.32),vec2(.32));
   dem.xy+=mountain*(1.07*edge+.62*(shortSlope.xy-dem.xy));
   dem.z=mix(dem.z,.69*shortSlope.z+.54*ridge.z,mountain);
 }
 vec3 N=normalize(vec3(-dem.x,1.,dem.y));
 vec2 q=p-vec2(500000.,400000.);
 vec2 zones=volcanicProvinces(p);
 float gravel=clamp(rock*(1.-west)+urban+zones.y,0.,1.);
 vec4 hill=stoneSample(mat2(.96,-.28,.28,.96)*q,325.,18.);
 vec4 chips=stoneSample(mat2(.80,.60,-.60,.80)*q,63.,17.);
 vec4 turf=stoneSample(q,15.,20.);
 float hollow=smoothstep(.006,.19,-dem.z);
 float shoulder=smoothstep(.015,.18,dem.z);
 float incline=smoothstep(.06,.44,grade);
 // 横坡凹曲率指示汇水，纵坡变缓的地方堆积坡脚碎石。
 vec2 direction=dem.xy/max(.001,length(dem.xy));
 float channel=0.,fan=0.;
 if(incline>.01 && spacing<=36.){
   vec2 crossHill=vec2(-direction.y,direction.x)*48.;
   float transverse=elevation(p+crossHill)+elevation(p-crossHill)-2.*h;
   float runoff=smoothstep(.6,10.,transverse);
   float above=elevation(p+direction*83.)-h;
   channel=runoff*smoothstep(.08,.48,grade);
   fan=smoothstep(5.,31.,above-83.*grade)*smoothstep(.09,.22,grade)
       *(1.-smoothstep(.47,.71,grade))*(.47+.53*runoff);
 }
 float bed=h+dot(q,vec2(-.021,.013));
 float band=(sin(bed*.196)+.43*sin(bed*.657)+.47*sin(bed*.103))*(1.-smoothstep(4.,22.,spacing*grade));
 float path=0.;
 if(grade>.06&&grade<.48&&spacing<4.){
   float stepH=abs(fract((bed+.65*hill.a)/4.7)-.5)*4.7;
   path=(1.-smoothstep(.035,.16+.16*spacing,stepH))*smoothstep(.06,.15,grade)
      *(1.-smoothstep(.28,.48,grade))*smoothstep(.70,.84,turf.a)*(1.-hollow);
 }
 float exposure=grade+.14*shoulder-.105*hollow+.46*(hill.a-.75)+.28*(chips.a-.75);
 float cliff=smoothstep(.45,.88,exposure+.13*band);
 float debris=incline*smoothstep(.15,.58,grade+.23*hollow+.64*(chips.a-.75));
 float scree=max(max(debris*(.15+.62*hollow),gravel*(1.-.41*incline)),max(.94*fan,.93*channel));
 float dry=clamp(.51+1.16*(hill.a-.75)+.97*(turf.a-.75)+.24*shoulder-.26*hollow,0.,1.);
 float ash=smoothstep(.28,.86,scree+1.16*(chips.a-turf.a));
 float plant=(1.-ash)*(1.-cliff)*(1.-sand);
 if(panel==1){
   vec2 micro=(turf.rg-.5)*.9+(hill.rg-.5)*1.24+(chips.rg-.5)*(.45+.65*ash);
   vec3 bump=normalize(N+vec3(micro.x,0.,-micro.y)*(1.+.62*moss-.46*urban));
   float ao=skyAt(p)*(.94-.15*hollow-.11*channel+.08*shoulder+.46*(turf.a-.75)+.26*(chips.a-.75));
   result=vec4(bump.xz*.5+.5,mix(chips.b,turf.b,plant),ao);
   return;
 }
 float block=dot(chips.rgb,vec3(.27,.6,.13));
 vec3 base=soilBase(survey);
 // 同一块地里，卫星图偏绿的地方多留鲜草，坡肩保留原来的枯梢。
 dry=clamp(dry+clamp(1.8*(survey.r-survey.g-.035),-.19,.16),0.,1.);
 vec3 grass=mix(vec3(.285,.374,.18),vec3(.574,.512,.297),dry);
 // 新熔岩的凹陷露出深色碎石；苔面入秋后也比野草灰绿。
 float cushion=smoothstep(.62,.85,.67*turf.a+.33*hill.a+.09*shoulder);
 vec3 lichen=lichenTone(cushion);
 grass=mix(grass,lichen*${mossTint},moss);
 if(hayOrigin.x==0.&&cover(ids,w,7)>.01)grass=mix(grass,pastureColor(grass,hayField(p,spacing),dry),.46*cover(ids,w,7));
 fieldGrass(grass,base,p,grade,h,cover(ids,w,6)+cover(ids,w,7),surveyUV.x>0.,spacing);
 vec3 stone=mix(vec3(.289,.294,.285),vec3(.45,.43,.385),.35+.65*hollow);
 stone*=.62+1.3*block;
 stone*=1.+.23*fan-.24*channel;
 // 沟底积水，缓坡上的碎石间仍有成片的草甸。
 vec3 col=mix(grass,stone,ash*(1.-.39*incline*(1.-cliff)*(1.-channel)));
 col=mix(col,vec3(.248,.251,.253)*(.65+block+.15*band),.94*cliff);
 col=mix(col,vec3(.40,.33,.24),plant*path*.81);
 col=mix(col,vec3(.19,.18,.165)*(.73+block),sand);
 if(zones.x>.001){
   // 流纹岩的倾斜层面被沟谷切开，沟底露出灰绿蚀变岩，坡脚堆积浅灰砾。
   vec2 offset=p-vec2(497063.,387405.);
   // 层面在横向起伏，蚀变斑在不同尺度上侵入原岩。
   vec2 fold=textureLod(field,offset*.0021,1.).ra-.5;
   vec2 stain=textureLod(field,offset*.0063,1.).ra-.5;
   float strata=h+dot(offset,vec2(.14,-.06))+43.*fold.x+16.*stain.x+6.*dem.z;
   float iron=.5+.26*sin(.211*strata)+.18*sin(.357*strata+.55)+.83*stain.x;
   float oxide=smoothstep(.32,.82,.45+.24*sin(.137*strata+1.1)+.88*fold.y+.84*stain.y);
   vec3 rhy=mix(vec3(.579,.459,.267),vec3(.546,.346,.249),oxide);
   rhy=mix(vec3(.307,.325,.269),rhy,smoothstep(.16,.74,iron+.84*(chips.a-.75)));
   float pale=smoothstep(.22,.56,fold.x-.56*stain.y+.23*shoulder);
   rhy=mix(rhy,vec3(.557,.54,.493),pale);
   float talus=smoothstep(.27,.94,max(channel,fan)+.28*hollow+.44*stain.y+.82*(hill.a-.75));
   rhy=mix(rhy,mix(vec3(.301,.284,.245),vec3(.448,.428,.387),fan),.75*talus);
   rhy=mix(rhy,vec3(dot(rhy,vec3(.27,.61,.12))),.15);
   rhy*=.945+.12*shoulder-.08*hollow-.11*channel+.13*fan;
   vec3 plain=mix(vec3(.312,.29,.259),grass*.74,max(plant,smoothstep(.025,.15,grade)));
   col=mix(col,mix(plain,rhy,smoothstep(.23,.57,grade+.08*shoulder)),zones.x);
 }
 col=mix(col,vec3(.531,.32,.172),zones.y*.65);
 // 16 米格仍能分辨草场和砾滩。仅有全岛底图时，保留它们的平均色，细颗粒单独淡出。
 float detail=1.-smoothstep(2.5,20.,spacing);
 float plain=(1.-mountain)*(1.-coverage)*(1.-sand);
 float tone=mix(detail,1.,plain*(1.-smoothstep(8.,36.,spacing)));
 float grain=clamp(1.045+.94*(turf.r-.39)+.68*(hill.r-.31)+.54*(chips.a-.75),.74,1.4);
 // 百米格把村边空地也算作碎石。洼地潮暗，两侧长草；风向上的细带穿过大块苔原。
 float lowland=plain*(1.-smoothstep(115.,300.,h))*(1.-moss);
 if(lowland>.001&&spacing<=16.){
   vec2 wind=mat2(.86,-.51,.51,.86)*q;
   vec2 broad=textureLod(field,q*.00039,1.).ra-.5;
   vec2 strip=textureLod(field,(wind+67.*broad)*vec2(.00081,.0032),log2(spacing)+.5).ra-.5;
   float moisture=.73*broad.x+.26*broad.y+.52*strip.x+.24*strip.y+.48*hollow-.27*shoulder
                 +.75*(hill.a-.75)+.52*(turf.a-chips.a);
   float damp=smoothstep(.19,.46,moisture);
   float coverGrass=smoothstep(-.06,.19,moisture);
   vec3 heath=mix(vec3(.343,.349,.26),vec3(.285,.335,.18),coverGrass);
   heath=mix(heath,vec3(.219,.233,.183),damp);
   float colonized=smoothstep(-.17,.04,moisture)*lowland*gravel;
   col=mix(col,heath,colonized);
   plant=mix(plant,1.-.65*damp,colonized);
   col*=1.+lowland*(.42*strip.x+.18*strip.y-.15*damp);
   grain=mix(grain,1.10,.52*lowland*gravel);
 }
 col=mix(base,col,.73+.18*max(zones.x,zones.y));
 col=mix(base,col*grain,detail)+(tone-detail)*(1.12*col-base);
 col*=1.+detail*mountain*(.12*shoulder-.11*hollow-.14*channel);
 result=vec4(col,plant);
}`;

export const readCacheGLSL = `
${soilAddressGLSL}
#if LOW_TERRAIN != 1
${islandUVGLSL}
#endif
vec3 farSoil(vec2 p){
 vec2 uv=clamp(islandUV(p),0.,1.);
 float east=step(.5,uv.x);
 vec2 st=vec2(2.*uv.x-east,1.-uv.y)*${halfMap}.;
 st.y=clamp(st.y,.5,${halfMap}.-.5);
 return texture(soilCache,(st+vec2(1.,${ringHeight}.+east*${halfMap}.))/vec2(${width}.,${height}.)).rgb;
}
uniform int firstSoil;
struct Soil {vec4 color,response,mask;};
Soil cachedSoil(int level,vec2 meters){
 vec2 uv=soilAddress(level,origin,meters);
 return Soil(texture(soilCache,uv),texture(soilCache,uv+vec2(1./3.,0.)),texture(soilCache,uv+vec2(2./3.,0.)));
}
Soil soilAt(vec2 p,vec3 N,vec2 meters,float dist){
 vec2 delta=abs(p-center);
 // 高空俯视时细环也远离相机，避免草冠色在画面中心铺成整块。
 float r=max(max(delta.x,delta.y),min(452.,.25*dist));
 int i=r<67.?0:r<452.?1:r<2900.?2:r<6500.?3:4;
 // 传送后先让已填好的外环覆盖中心，内环到齐再渐入。
 i=max(i,firstSoil);
 const float reach[5]=float[5](67.,452.,2900.,6500.,20300.);
 float weight=(1.-smoothstep(.64,1.,r/reach[i]))*soilReady[i];
 Soil a=cachedSoil(i,meters);
 if(weight<1.){
   Soil b;
   if(i<4&&soilReady[i+1]>.99)b=cachedSoil(i+1,meters);
   else{
     int id=int(classAt(p));
     b=Soil(vec4(farSoil(p),float(id==5||id==6||id==7)),vec4(N.xz*.5+.5,.82,.93),vec4(float(id==1),float(id==2),float(id==9),id==4?1.:id==5?1./255.:128./255.));
   }
   a.color=mix(b.color,a.color,weight);
   a.response=mix(b.response,a.response,weight);
   a.mask=mix(b.mask,a.mask,weight);
 }
 return a;
}`;

// 把连续的世界格区间拆到环形图内。格 0 在右边界还有一份。
function wrapped(a, b, visit) {
  while (a < b) {
    const at = ((a % size) + size) % size;
    const n = Math.min(size - at, b - a);
    visit(a, at, n);
    if (!at) visit(a, size, 1);
    a += n;
  }
}

export function groundCache(uniforms, sampling) {
  const target = new T.WebGLRenderTarget(width, height, { depthBuffer: false });
  const ready = new Float32Array(steps.length);
  uniforms.soilReady = { value: ready };
  uniforms.firstSoil = { value: steps.length-1 };
  uniforms.soilCache = { value: target.texture };
  const scene = new T.Scene(), camera = new T.Camera();
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1));
  // 每级两条新带、一条高程重采带。每个轴最多拆成两段加一条过滤边。
  const capacity = steps.length * 3 * 3 * 3 * 3 + 2;
  const rect = new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4);
  const address = new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4);
  geometry.setAttribute('rect', rect);
  geometry.setAttribute('address', address);
  const quad = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms, glslVersion: T.GLSL3, vertexShader, fragmentShader: sampling + bake,
    depthWrite: false, depthTest: false,
  }));
  quad.frustumCulled = false;
  scene.add(quad);
  let count, previous, version, survey;
  const levels = steps.map(() => ({ x:0, y:0, rows:0, refresh:0 }));
  function strip(i, left, bottom, right, top) {
    if (left >= right || bottom >= top) return;
    wrapped(left, right, (x,u,w) => wrapped(bottom, top, (y,v,h) => {
      for (let plane=0; plane<3; plane++) {
        rect.setXYZW(count, u + stride*plane, v + stride*i, w, h);
        address.setXYZW(count++, x, y, steps[i], plane);
      }
    }));
  }
  return function update(renderer, revision, low) {
    const c = uniforms.center.value;
    const map = uniforms.photoResponse.value;
    count = 0;
    if (survey !== uniforms.islandPhoto.value) {
      for (let side=0; side<2; side++) {
        rect.setXYZW(count, 0, ringHeight+side*halfMap, halfMap+2, halfMap);
        address.setXYZW(count++, side*halfMap-1, 0, 1, 3);
      }
    }
    if (previous !== map || survey !== uniforms.islandPhoto.value) {
      for (const level of levels) level.rows = level.refresh = 0;
      previous = map;
      survey = uniforms.islandPhoto.value;
    }
    // 新高程到达时分帧重采，未更新的格子继续显示，不退回预览色。
    if (version !== revision) {
      version = revision;
      for (const l of levels) l.refresh = l.rows;
    }
    let budget = 64;
    // 从外向内填充，全图共用一个就绪下限，避免每个片元循环查找。
    uniforms.firstSoil.value = levels.length-1;
    // 低档用 2.5 米环覆盖脚下，草根和地表都不再读或更新最细一环。
    if (low) ready[0] = levels[0].rows = levels[0].refresh = 0;
    for (let i=levels.length-1; i>=(low ? 1 : 0); i--) {
      const l = levels[i], step = steps[i];
      const x = Math.floor(c.x/step) - size/2, y = Math.floor(c.y/step) - size/2;
      if (Math.max(Math.abs(l.x-x),Math.abs(l.y-y)) > size/2) l.rows = l.refresh = 0;
      if (l.rows < size) {
        if (!l.rows) {
          ready[i] = 0;
          l.x = x;
          l.y = y;
        }
        const rows = Math.min(size-l.rows, budget);
        strip(i,l.x,l.y+l.rows,l.x+size,l.y+l.rows+rows);
        budget -= rows;
        l.rows += rows;
        continue;
      }
      // 两条带只在角上相交，横带去掉已补的角。
      if (x > l.x) strip(i,l.x+size,y,x+size,y+size);
      if (x < l.x) strip(i,x,y,l.x,y+size);
      const left = Math.max(x,l.x), right = Math.min(x,l.x)+size;
      if (y > l.y) strip(i,left,l.y+size,right,y+size);
      if (y < l.y) strip(i,left,y,right,l.y);
      l.x=x; l.y=y;
      ready[i] = Math.min(1, ready[i]+.25);
      uniforms.firstSoil.value = i;
    }
    budget = Math.min(8, budget);
    for (let i=0; i<levels.length && budget; i++) {
      const l = levels[i];
      if (!l.refresh) continue;
      const rows = Math.min(l.refresh, budget);
      strip(i,l.x,l.y+l.refresh-rows,l.x+size,l.y+l.refresh);
      l.refresh -= rows;
      budget -= rows;
    }
    if (!count) return;
    geometry.instanceCount = count;
    rect.needsUpdate = address.needsUpdate = true;
    const old = renderer.getRenderTarget(), clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(old);
    renderer.autoClear = clear;
  };
}
