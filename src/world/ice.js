import * as T from 'three';
import { project, convergence } from './projection.js';
import sites from '../../docs/data/landmarks.json';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { hash } from './meadow-plants.js';
import { iceShape, iceShapeSteps, iceDetail } from './ice-shapes.js';
import { landformJobs } from './landform-jobs.js';
import { surface } from './rock-window.js';

export const lagoon = project(64.064, -16.208);
const fjallsa = [627500, 393200];

export const iceVertex = `attribute float cavity,lowC;attribute vec4 look;attribute vec3 layering,lowP,lowN;
attribute vec2 transition;
varying vec3 n,p,m;varying vec4 k;varying float cav,above,size,stripe;uniform float seconds,drifting;
void main(){
 vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 float t=transition.x;
 vec3 q=mix(lowP,position,t);
 n=mat3(instanceMatrix)*(mix(lowN,normal,t)/(s*s));
 vec4 at=instanceMatrix*vec4(q*transition.y,1.);
 m=at.xyz-instanceMatrix[3].xyz;above=m.y;
 k=look;cav=mix(lowC,cavity,t);size=min(s.x,s.z);
 stripe=dot(q,layering);
 p=(modelMatrix*at).xyz;
 p.x+=drifting*1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=drifting*1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

// look：x 蓝的深浅（新翻身的冰最蓝），y 火山灰多少，z 透明程度，w 随机数。
export const iceFragment = airGLSL + localSunlightGLSL + `uniform sampler2D icePit;uniform float drifting;
varying vec3 n,p,m;varying vec4 k;varying float cav,above,size,stripe;
// 把一层火山灰对像素的覆盖率积分。远景逐渐趋近真实占比，避免细黑线随距离变粗。
float ashBand(float phase,float width){
 float px=max(.005,fwidth(phase)),d=abs(fract(phase)-.5);
 float area=clamp((width+.5*px-d)/px,0.,min(1.,2.*width/px));
 return mix(area,2.*width,smoothstep(.42,1.,px));
}
void main(){
 vec3 N=normalize(n),V=normalize(cameraPosition-p);
 float dist=length(p-cameraPosition);
 float tile=drifting>.5?clamp(size*.55,1.6,5.):clamp(size*1.3,.45,1.4);
 vec3 q=m/tile+k.w*7.;
 vec3 w=N*N;w*=w;w/=w.x+w.y+w.z;
 vec4 a=texture2D(icePit,q.zy),b=texture2D(icePit,q.xz),c=texture2D(icePit,q.xy);
 float pit=a.b*w.x+b.b*w.y+c.b*w.z,grit=a.a*w.x+b.a*w.y+c.a*w.z;
 vec3 slope=vec3(0.,a.g-.5,a.r-.5)*w.x+vec3(b.r-.5,0.,b.g-.5)*w.y+vec3(c.r-.5,c.g-.5,0.)*w.z;
 // 搁浅的冰断面是平的：按屏幕导数取面法线，棱才清楚。
 if(drifting<.5){
   vec3 facet=normalize(cross(dFdx(p),dFdy(p)));
   N=normalize(mix(N,facet*sign(dot(facet,N)),.44+.48*smoothstep(.22,.77,pit)));
 }
 vec3 S=N;
 float glass=(1.-drifting)*smoothstep(.62,.8,k.z);
 N=normalize(N+slope*(drifting>.5?.82:.54+.26*glass));
 float sunlight=localSunlight(p),through=max(0.,dot(-V,sun));
 vec4 broad=texture2D(field,(m.xz+m.y*.6)*.031+k.w),streak=texture2D(field,vec2(stripe*.55,(m.x+m.z)*.012)+k.w*3.);
 // 火山灰：随冰层倾斜的细黑线成组出现；脏冰整片发灰黑，只有棱上露白。
 // 大冰山上的灰层是又细又密、连得起来的平行线，不是大块斑。
 float big=drifting*smoothstep(5.,11.,size);
 float wob=stripe*(2.6+3.8*big)+.74*broad.r+.16*broad.a+.13*streak.a+.085*pit+k.w*5.;
 float thin=ashBand(wob,.018+.069*streak.a);
 float layer=fract(sin(floor(wob)*12.9898+k.w*78.)*437.585);
 thin*=mix(1.,mix(.08+.92*smoothstep(.42,.92,layer),.38,smoothstep(.4,1.,fwidth(wob))),big);
 float wide=ashBand(wob*.41+.3,.04+.084*broad.a);
 float gate=smoothstep(.60-.36*k.y,.78-.36*k.y,streak.r*.7+broad.a*.3);
 // 带子是碎的：一段浓一段断，边上撒着灰粒。
 float broke=smoothstep(.32,.69,streak.a*.33+broad.r*.25+pit*.23+grit*.19);
 float ash=clamp((thin*(.9-.2*big)+wide*(.60-.25*big))*mix(gate,.35+.5*smoothstep(.35,.7,broad.a),big)*mix(.14+1.03*broke,.45+.5*broke,big)*smoothstep(.15,.55,k.y),0.,1.);
 // 积灰留在朝上的凹窝；融水冲过的硬棱和崩口会重新露出青冰。
 float grime=smoothstep(.84,1.,k.y)*smoothstep(.43,.88,broad.r+.23*(.47-pit)+.17*S.y+.26*(streak.a-.5)-.12*cav);
 float facing=clamp(dot(N,V),0.,1.),rim=1.-facing;rim*=rim;rim*=rim;
 vec3 R=reflect(-V,N);
 float reflectedUp=R.y;
 R.y=abs(R.y)*.9+.02;
 vec3 sky=horizonColor(R)*(1.+.14*R.y);
 vec3 lit;
 float hollow=clamp(-cav,0.,1.),ridge=clamp(cav,0.,1.);
 if(drifting>.5){
  // 迎天面保留风化的白霜，靠近水线的凹槽和压实的夹层露出蓝冰。
  float wet=1.-smoothstep(.02,.21,above/max(size,.15)+.054*(broad.a-.5));
  float frost=smoothstep(.16,.74,S.y+.62*(broad.r-.5)+.32*(pit-.45)+.15*ridge);
  float weather=frost*(1.-.44*k.x)*(1.-.8*wet);
  float strata=smoothstep(.32,.67,.68*streak.r+.32*streak.a+.19*(broad.r-.5));
  float dense=clamp(k.x*.72+.55*hollow+.18*(1.-smoothstep(-.35,.25,S.y))+.5*(broad.a-.55)-.14*ridge
                   +big*(.18*(strata-.5)+.12*wet-.08*frost),0.,1.);
  vec3 ice=mix(vec3(.735,.775,.79),vec3(.60,.755,.80),smoothstep(.18,.55,dense));
  ice=mix(ice,vec3(.28,.55,.63),smoothstep(.58,.88,dense));
  ice=mix(ice,vec3(.09,.32,.42),smoothstep(.86,1.,dense));
  ice=mix(ice,vec3(.845,.87,.89),weather);
  ice*=.88+.22*pit+.08*ridge+.10*(streak.a-.5);
  ice=mix(ice,vec3(.19,.18,.165)*(.6+.8*grit),ash*.95);
  ice=mix(ice,mix(vec3(.13,.125,.115),vec3(.52,.53,.51),min(1.,pit*grit*1.9)),grime*.9);
  float clean=(1.-ash)*(1.-grime);
  ice*=1.-.20*(1.-smoothstep(.0,.20,above));
  float diffuse=clamp((dot(N,sun)+.45)/1.45,0.,1.);
  // 朝下的面收不到天光，压暗才有体积。
  lit=illuminate(ice,diffuse,sunlight)*(.80+.20*smoothstep(-.6,.6,N.y));
  float blue=smoothstep(.35,.9,dense);
  lit+=vec3(.01,.07,.09)*blue*clean*daylight*(.35+1.3*through*through*sunlight+.4*facing);
  // 透光：逆光时冰的薄边、棱脊和蓝冰面亮成青蓝；阴天也有一点。
  float shell=clamp(rim*1.6+.75*ridge+.45*(1.-smoothstep(.05,.45,above/size)),0.,1.);
  float back=through*through*(.3+.7*sunlight)+.12;
  lit+=vec3(.055,.39,.46)*daylight*back*shell*(.35+.65*dense)*clean*(1.-weather*.55);
  lit*=1.-.22*hollow*(1.-k.x);
  // 水线附近有一层薄水膜，朝下的反射取湖水的暗色。
  vec3 reflection=mix(sky*vec3(.24,.36,.41),sky,smoothstep(-.17,.13,reflectedUp));
  lit=mix(lit,reflection,(.045+.54*rim+.19*wet)*(.42+.58*k.x+.30*wet)*clean*(1.-weather*.8));
 }else{
  // 搁浅的冰：清冰像玻璃，透出背后的天和黑沙；气泡和风化面发白。
  vec3 D=refract(-V,N,.763);
  // 折射光穿过薄边可见天空，向下落到冰底时透出湿沙。背向天空的断面反射暗滩。
  float edge=clamp(.75*rim+.45*ridge,0.,1.);
  float bottom=smoothstep(-.13,.37,-D.y-.12*above/size);
  vec3 sand=vec3(.053,.051,.05)*(.25+.75*daylight)*(.68+.62*broad.a);
  vec3 behind=mix(horizonColor(normalize(vec3(D.x,abs(D.y)+.05,D.z))),sand,bottom*(1.-edge*.55));
  sky=mix(sky,sand,glass*.78*(1.-smoothstep(-.34,.18,reflectedUp)));
  vec3 deep=m+D*size*.6;
  float bubble=smoothstep(.52,.92,texture2D(icePit,(deep.xz+deep.y*.7)/tile*.8+k.w).a);
  // 内部的裂面和成串气泡：沿折射方向在两个深度各取一层。
  vec3 inner=m+D*size*.28;
  vec4 cracks=texture2D(field,(inner.xy*vec2(.8,1.1)+inner.z*.6)*.21+k.w*3.);
  float flake=dot(inner,vec3(.49,1.83,-.65))/size+.24*cracks.r+k.w*5.;
  float fissure=ashBand(flake,.008+.016*cracks.a)*smoothstep(.23,.57,cracks.a*.7+.3*grit);
  float depth=size*(.3+.7*facing)*(1.-.58*edge);
  vec3 absorb=exp(-vec3(.34,.10,.07)*depth);
  // 最清的冰像水晶：里面黑得能看见沙，只靠凹面的反光和棱上的亮边显形。
  lit=behind*absorb*(.78+.21*glass)+mix(vec3(.20,.34,.38),vec3(.037,.08,.094),glass)*daylight*(.55+.5*facing+.9*through*sunlight);
  float dimple=smoothstep(.10,.42,abs(dot(slope,vec3(.9,.7,-1.))));
  lit=mix(lit,horizonColor(normalize(vec3(R.x+slope.x*2.,abs(R.y+slope.y)+.15,R.z+slope.z*2.)))*1.15,dimple*glass*.32);
  lit+=vec3(.55,.60,.62)*daylight*glass*smoothstep(.78,.95,grit)*(.5+.5*facing);
  // 厚冰只在朝天风化面和密集的气泡层泛白。崩口及贴近湿沙的融化带露出深蓝的断面。
  float frost=smoothstep(.24,.82,.35*cracks.r+.39*pit+.26*broad.a+.23*S.y-.46*hollow);
  float milk=clamp((1.-k.z)*(1.-glass)*(.26+.50*frost)+.21*bubble+.17*smoothstep(.62,.9,pit)+.19*ridge,0.,1.);
  milk*=.69+.31*smoothstep(-.25,.22,above/size);
  vec3 rind=mix(vec3(.36,.65,.72),vec3(.81,.86,.87),.73*frost+.27*bubble);
  lit=mix(lit,illuminate(rind,clamp(.45+.55*dot(N,sun),0.,1.),sunlight),milk*.85);
  lit=mix(lit,illuminate(vec3(.09),.4,sunlight),min(1.,ash*.6+grime*.7));
  // 近表面的裂片和深层气泡分别按折射点定位，绕着冰走时可见视差。
  vec2 trapped=(inner.zy+inner.x*vec2(.45,-.38))/tile;
  vec4 beads=texture(icePit,trapped*1.7+k.w);
  vec4 split=texture(field,trapped*.87+k.w+.044*beads.rg);
  float hair=abs(split.a+.14*split.r-.59);
  float seam=1.-smoothstep(.002,.009+min(.028,fwidth(hair)),hair);
  float fracture=seam*smoothstep(.31,.72,cracks.a)*smoothstep(.22,.64,split.r);
  float air=smoothstep(.66,.92,beads.a)*(.25+.75*split.r);
  vec2 cell=(inner.xy+vec2(.38,-.27)*inner.z)*39./tile;
  vec2 jitter=textureLod(field,floor(cell)*.053,0.).ar-.5;
  float bead=length(fract(cell)-.5-.62*jitter);
  float bubbles=(1.-smoothstep(.051,.152,bead))*(1.-smoothstep(.13,.66,max(fwidth(cell.x),fwidth(cell.y))));
  bubbles*=smoothstep(.34,.83,beads.r+.42*jitter.y);
  lit+=vec3(.61,.75,.82)*daylight*(fissure*.71+air*.33+bubbles*.96+fracture*.65)*(1.-.55*milk)*(1.-ash);
  lit*=.90+.12*smoothstep(.26,.72,pit)+.09*smoothstep(.5,.61,split.a);
  float polish=(.29+.71*glass)*(1.-.76*milk)*(1.-ash)*(.72+.56*pit);
  float bevel=smoothstep(.15,.75,ridge);
  lit=mix(lit,sky,.045+.67*rim+.24*polish*bevel);
  lit+=vec3(.16,.20,.22)*(rim+(.6+.54*polish)*bevel)*daylight;
  lit*=1.-.32*hollow*(1.-milk);
  float heel=1.-smoothstep(-.13,.32,above/size+.11*(pit-.5));
  lit*=1.-heel*(.32+.28*bottom);
 }
 float glint=clamp(dot(sun,reflect(-V,N)),0.,1.);glint*=glint;glint*=glint;glint*=glint;glint*=glint;
 float shine=glint*glint;
 lit+=vec3(1.,.94,.84)*(drifting>.5?.09+.52*shine:1.08*shine)*shine*daylight*sunlight*(1.-ash)*(1.-cloud*.8);
 // 天光、透光和镜面反光叠加后保住冰层高光的细节，避免输出前先截白。
 vec3 bright=max(vec3(0.),lit-.84);
 lit-=bright*bright/(.16+bright);
 gl_FragColor=vec4(emitColor(haze(lit,-V,dist,p.y)),1.);}`;

// 水下的冰脚：贴着湖面画一圈透上来的青色，越往外越深。
// 水纹和湿沙在各自的冰区里取样。p 跟随浮动原点挪动，只用它计算视线和雾。
const footVertex = `attribute float level;varying vec2 q,meters;varying vec3 p;varying float k;uniform float seconds;
void main(){
 q=position.xz;k=fract(float(gl_InstanceID)*.618034);
 vec3 a=instanceMatrix[0].xyz,b=instanceMatrix[2].xyz;
 vec3 at=vec3(instanceMatrix[3].x,level+.05+.0012*float(gl_InstanceID%9),instanceMatrix[3].z)+vec3(a.x,0.,a.z)*q.x*1.7+vec3(b.x,0.,b.z)*q.y*1.7;
 vec2 drift=vec2(1.35*sin(seconds*.036+instanceMatrix[3].x),1.1*cos(seconds*.028+instanceMatrix[3].z));
 meters=at.xz+drift;
 p=(modelMatrix*vec4(at,1.)).xyz;
 p.xz+=drift;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const footFragment = airGLSL + `varying vec2 q,meters;varying vec3 p;varying float k;
void main(){
 vec3 V=normalize(cameraPosition-p);float dist=length(cameraPosition-p);
 vec2 ripple=texture2D(field,meters*.09+seconds*.02).ra-.5;
 float r=length(q+ripple*.16)+.30*(texture2D(field,normalize(q+.001)*.16+k*3.).r-.5);
 float a=(1.-smoothstep(.42,.98,r))*(1.-winter)*(1.-smoothstep(300.,800.,dist));
 a*=.80*(1.-pow(1.-clamp(V.y,0.,1.),5.))*(.35+.65*smoothstep(.02,.30,V.y));
 if(a<.01)discard;
 vec3 c=illuminate(mix(vec3(.24,.60,.66),vec3(.07,.30,.36),smoothstep(.35,.95,r)),.6,1.);
 gl_FragColor=vec4(emitColor(haze(c,-V,dist,p.y)),a);}`;

// 冰块脚下的湿沙：化出来的水膜，掠射时映天，正对时只是更黑。
const wetVertex = `varying vec2 q,meters;varying vec3 p;varying vec3 offset;
void main(){
 q=position.xz;
 vec4 at=instanceMatrix*vec4(position,1.);
 meters=at.xz;
 offset=vec3(at.xz-instanceMatrix[3].xz,length(instanceMatrix[0].xyz)/3.2);
 p=(modelMatrix*at).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const wetFragment = airGLSL + `varying vec2 q,meters;varying vec3 p;varying vec3 offset;
void main(){
 vec3 V=normalize(cameraPosition-p);float dist=length(cameraPosition-p);
 vec4 n=texture2D(field,meters*.42);
 float a=1.-smoothstep(.25,1.,length(q)+(n.r-.5)*.9);
 if(a<.02)discard;
 float up=clamp(V.y+(n.a-.5)*.16,0.,1.);
 float fres=.05+.95*pow(1.-up,4.);
 vec3 R=vec3(-V.x,abs(V.y)+.03+(n.g-.5)*.12,-V.z);
 vec3 c=mix(vec3(.012,.015,.018)*daylight,horizonColor(normalize(R)),fres*.8);
 // 沿视线反向推到冰块的竖直截面，融水纹路打散倒影。
 vec2 dir=normalize(V.xz+vec2(.0001));
 vec2 from=offset.xy/offset.z;
 float along=dot(from,dir);
 float h=along*V.y/max(.08,length(V.xz));
 float iceRadius=length(vec2(dot(from,vec2(-dir.y,dir.x)),h)+.34*(n.ra-.5));
 float ice=smoothstep(.08,.55,along)*(1.-smoothstep(.59,1.08,iceRadius));
 vec3 tint=mix(vec3(.07,.14,.16),vec3(.52,.68,.73),smoothstep(.1,1.,iceRadius)*(.61+.71*n.a));
 c=mix(c,tint*daylight,ice*(.37+.46*fres));
 gl_FragColor=vec4(emitColor(haze(c,-V,dist,p.y)),a*.9*(1.-winter));}`;

// 整数边界两侧的三角面重合。碎冰在最远处还可从 0 连续退到 -1。
const smooth = T.MathUtils.smoothstep;
function fleet(scene, ground, label, material, ranges) {
  const cache = new Map(), batches = new Map(), list = [], group = new T.Group(), queue = new Map();
  const work = landformJobs(ground, label);
  const drift = material.uniforms.drifting.value ? 1.76 : .01;
  let fresh = false, running = false, settling = false;
  scene.add(group);
  // 低模只有几百个三角，当场算。细模先做中档，按形态复用，纳入传送等待和驾驶预算。
  function base(kind, lod) {
    const key = kind * 5 + lod;
    if (!cache.has(key)) cache.set(key, iceShape(kind, lod, lod < (kind < 5 ? 3 : 4) ? base(kind, lod + 1) : null));
    return cache.get(key);
  }
  function* build() {
    for (const [key, kind] of queue) {
      cache.set(key, yield* iceShapeSteps(kind, key % 5, base(kind, key % 5 + 1)));
      queue.delete(key);
      fresh = true;
    }
    running = false;
  }
  function batch(kind, lod) {
    const key = kind * 5 + lod;
    let b = batches.get(key);
    if (!b) {
      const size = list.filter(r => r.kind === kind && (lod >= 2 || !r.brash)).length;
      const g = new T.BufferGeometry(), src = base(kind, lod);
      g.index = src.index;
      for (const name in src.attributes) g.setAttribute(name, src.attributes[name]);
      for (const [name, count] of [['look', 4], ['layering', 3], ['transition', 2]])
        g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(size * count), count).setUsage(T.DynamicDrawUsage));
      b = new T.InstancedMesh(g, material, size);
      b.instanceMatrix.setUsage(T.DynamicDrawUsage);
      b.userData = { order: [], bounds: new Float32Array(size * 4), lod, first: 0, dirty: false };
      b.count = 0;
      b.intersectsFrustum = cull;
      b.layers.enable(3);
      group.add(b);
      batches.set(key, b);
    }
    return b;
  }
  // 转档或离开视野时只搬本批的最后一个实例。避免一块碎冰离开后数千个矩阵都挪一格。
  function put(b, r, i) {
    const { look, layering, transition } = b.geometry.attributes;
    const state = b.userData, bounds = state.bounds, j = i * 4;
    state.order[i] = r;
    bounds[j] = r.x;
    bounds[j + 1] = r.matrix.elements[13];
    bounds[j + 2] = -r.y;
    bounds[j + 3] = -r.bound;
    state.first = Math.min(i, state.first);
    state.dirty = true;
    r.slot = i;
    b.setMatrixAt(i, r.matrix);
    look.array.set(r.look, i * 4);
    layering.array.set(r.layering, i * 3);
    transition.setXY(i, r.blend, r.scale);
  }
  function remove(r) {
    const b = r.batch, end = b.userData.order.length - 1;
    if (r.slot !== end) put(b, b.userData.order[end], r.slot);
    b.userData.order.pop();
    r.batch = null;
  }
  function hide(r) {
    if (r.batch) remove(r);
    r.shape = null;
  }
  function inside(planes, m, bounds, k) {
    const j = k * 4, x = m[12] + bounds[j], y = m[13] + bounds[j + 1], z = m[14] + bounds[j + 2];
    const limit = bounds[j + 3];
    for (let i = 0; i < 6; ++i) {
      const p = planes[i], n = p.normal;
      if (n.x * x + n.y * y + n.z * z + p.constant < limit) return false;
    }
    return true;
  }
  function upload(attr, start, end) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(start * attr.itemSize, (end - start) * attr.itemSize);
    attr.needsUpdate = true;
  }
  // Three 在每次渲染、上传实例前传入当前相机的视锥，包括后视镜和斜裁面的倒影。
  // order 保留整个距离批，只有可见的前缀提交给 GPU。两头交换，转头时只搬过界的冰。
  function cull(frustum) {
    const state = this.userData, { order, bounds } = state, m = this.matrixWorld.elements;
    let i = 0, end = order.length;
    while (i < end) {
      if (inside(frustum.planes, m, bounds, i)) { ++i; continue; }
      while (--end > i && !inside(frustum.planes, m, bounds, end)) {}
      if (i < end) {
        const r = order[i];
        put(this, order[end], i++);
        put(this, r, end);
      }
    }
    this.count = i;
    if (!i) return false;
    const { look, layering, transition } = this.geometry.attributes;
    if (state.first < i) {
      upload(this.instanceMatrix, state.first, i);
      upload(look, state.first, i);
      upload(layering, state.first, i);
    }
    if (state.dirty || state.first < i) upload(transition, 0, i);
    // 尾部的变更还没发给 GPU。下一台相机看得更多时，补传新露出的那一段。
    state.first = i;
    state.dirty = false;
    return true;
  }
  const candidates = [];
  function visit(x, y, full) {
    // 32 米内未入候选圈的冰不会有可见的三角形。候选圈只在移动半径耗尽后重算。
    candidates.length = 0;
    for (const r of list) {
      const dx = r.x - x, dy = r.y - y, square = dx * dx + dy * dy;
      if (square >= r.prefetch) { hide(r); continue; }
      // 已稳定的远冰留在原批。32 米内不会碰到细模预取或远端渐隐带的才可跳过。
      if (r.scale === 1 && r.shape === (r.brash ? -1 : 0) && (full || !r.brash || r.look[3] <= .34)
          && square >= (Math.max(r.far, r.brash ? 0 : r.mid + 65) + r.radius + 32) ** 2
          && square < (r.inner + r.radius - 32) ** 2) continue;
      candidates.push(r);
    }
    return { x, y, full };
  }
  return {
    group, list, pause: () => work.update(false),
    height(r, h) {
      r.matrix.elements[13] = h;
      if (r.batch) put(r.batch, r, r.slot);
    },
    reset() {
      list.length = 0;
      for (const b of batches.values()) { group.remove(b); b.geometry.dispose(); b.dispose(); }
      batches.clear();
      this.at = this.anchor = null;
      this.ready = false;
    },
    // x、y 是观察点在本群局部平面（东、北）里的米数。
    sort(x, y, quality, dt) {
      if (running) work.update(true);
      const detail = Math.min(1, quality);
      if (!fresh && !settling && this.at && this.at.x === x && this.at.y === y && this.at.detail === detail) return;
      if (!this.ready) {
        for (const r of list) {
          const radius = r.radius;
          // 单位冰体各档最远顶点不到 1.6，缩放含竖向拉伸，另留全幅水面漂移。
          r.bound = r.matrix.getMaxScaleOnAxis() * 1.6 + drift;
          r.out = Math.max(54, radius * (r.brash ? 500 : 700));
          r.maxD = (r.out + radius) ** 2;
          r.prefetch = (r.out + radius + 32) ** 2;
          r.inner = r.out - Math.max(32, .24 * r.out);
          r.far = radius * (r.brash ? 128 : 78);
          r.mid = radius * 24;
          r.near = r.brash ? Math.max(7, Math.min(19, radius * 22)) : Math.min(ranges[0], radius * 8);
        }
        this.ready = true;
      }
      fresh = settling = false;
      this.at = { x, y, detail };
      if (!this.anchor || (this.anchor.full && detail < 1) || Math.abs(x - this.anchor.x) + Math.abs(y - this.anchor.y) >= 32)
        this.anchor = visit(x, y, detail === 1);
      const middle = ranges[1] * (.6 + .4 * detail);
      for (let k = 0; k < candidates.length; k++) {
        const r = candidates[k], dx = r.x - x, dy = r.y - y;
        const square = dx * dx + dy * dy;
        if (square >= r.maxD) { hide(r); continue; }
        const d = Math.max(0, Math.sqrt(square) - r.radius);
        let scale = 1 - smooth(d, r.inner, r.out);
        let shape;
        if (r.brash) {
          // 流畅档保留脚边的碎冰，较远处的密度与画质一同渐变。
          if (detail < 1 && r.look[3] > .34) scale *= 1 - (1 - detail) * smooth(d, 15, 44);
          if (scale <= 0) { hide(r); continue; }
          shape = (1 - smooth(d, r.near * .35, r.near)) * detail - smooth(d, r.far * .57, r.far);
        } else {
          const far = r.far, mid = Math.min(middle, r.mid), near = r.near;
          const key = r.kind * 5;
          // 先纳入后台队列，错过预取窗口也只沿原轮廓逐层细化。
          if (d < mid + 65 && !cache.has(key + 1)) queue.set(key + 1, r.kind);
          if (detail && d < near + 55 && !cache.has(key)) queue.set(key, r.kind);
          shape = 1 - smooth(d, far * .57, far);
          if (d < mid && cache.has(key + 1)) shape += 1 - smooth(d, mid * .54, mid);
          if (d < near && cache.has(key)) shape += (1 - smooth(d, near * .36, near)) * detail;
        }
        if (dt && r.shape != null && Math.abs(shape - r.shape) > dt * 4) {
          shape = r.shape + Math.sign(shape - r.shape) * dt * 4;
          settling = true;
        }
        r.shape = shape;
        const lod = 3 - Math.ceil(shape);
        const blend = Math.fround(lod === 4 ? 1 : shape + lod - 2);
        scale = Math.fround(scale);
        if (r.batch && r.batch.userData.lod === lod) {
          if (blend === r.blend && scale === r.scale) continue;
          r.batch.geometry.attributes.transition.setXY(r.slot, blend, scale);
          r.batch.userData.dirty = true;
          r.blend = blend;
          r.scale = scale;
        } else {
          if (r.batch) remove(r);
          r.blend = blend;
          r.scale = scale;
          const b = r.batch = batch(r.kind, lod);
          put(b, r, b.userData.order.length);
        }
      }
      for (const b of batches.values()) {
        b.count = b.userData.order.length;
        b.visible = b.count > 0;
      }
      if (!running && queue.size) {
        running = true;
        work.start(build());
        work.update(true);
      }
    },
  };
}

// 湖后的冰碛垄：沿对岸堆的棕灰碎石长垄，高低参差，冰崖正中留个豁口。
const moraineVertex = `varying vec3 p,n;varying float h;attribute float rise;
void main(){h=rise;n=normal;p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const moraineFragment = airGLSL + localSunlightGLSL + `varying vec3 p,n;varying float h;
void main(){
 vec3 N=normalize(n),V=normalize(cameraPosition-p);
 float a=texture2D(field,p.xz*.0041).r,b=texture2D(field,p.xz*.031+p.y*.02).a,c=texture2D(field,p.xz*.19+p.y*.07).g;
 vec3 rock=mix(vec3(.17,.135,.105),vec3(.40,.30,.21),smoothstep(.35,.68,a+.4*(b-.5)));
 rock=mix(rock,vec3(.055,.052,.05),smoothstep(.56,.75,texture2D(field,vec2(p.x+p.z,p.y*6.)*.0023).r)*.8);
 rock*=.6+.85*c+.25*(b-.5);
 rock=mix(rock,vec3(.83,.86,.9),winter*smoothstep(.45,.8,N.y+.5*(b-.5))*.8);
 vec3 lit=illuminate(rock,clamp(dot(N,sun)*.7+.3,0.,1.),localSunlight(p))*(.75+.25*h);
 gl_FragColor=vec4(emitColor(haze(lit,-V,length(p-cameraPosition),p.y)),1.);}`;

function moraineGeometry(ground) {
  const spine = [];
  for (let bearing = 205; bearing <= 425; bearing += .8) {
    const a = bearing * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a);
    let shore = 0;
    for (let dist = 900, dry = 0; dist < 9000; dist += 45) {
      if (ground.geo.type(lagoon[0] + dx * dist, lagoon[1] + dy * dist) === 1) { dry = 0; continue; }
      if (++dry === 4) { shore = dist - 135; break; }
    }
    const turn = bearing % 360, gap = turn > 317 && turn < 331;
    spine.push(shore && !gap ? { dx, dy, dist: shore, bearing } : null);
  }
  const across = [[-30, 0], [10, .55], [55, 1], [100, .62], [150, .85], [240, 0]];
  const positions = [], rise = [], index = [];
  let previous = -1;
  spine.forEach((s, i) => {
    if (!s) { previous = -1; return; }
    // 相邻射线的岸距取平均，垄线不锯齿。
    let dist = 0, count = 0;
    for (let k = -3; k <= 3; k++) {
      const o = spine[i + k];
      if (o && Math.abs(o.dist - s.dist) < 700) { dist += o.dist; count++; }
    }
    dist /= count;
    const tall = 24 + 40 * hash(Math.floor(i / 9), 3, 17) * (.4 + .6 * Math.sin((i % 9) / 9 * Math.PI)) + 16 * hash(i, 5, 19) ** 2;
    const start = positions.length / 3;
    across.forEach(([off, k], j) => {
      const r = dist + off + (hash(i, j, 23) - .5) * 18;
      const x = lagoon[0] + s.dx * r, y = lagoon[1] + s.dy * r;
      const base = ground.geo.coarseHeight(x, y);
      const h = k * tall * (.75 + .5 * hash(i, j, 29));
      positions.push(s.dx * r, base + h - (k ? 0 : 3), -s.dy * r);
      rise.push(Math.min(1, k));
    });
    if (previous >= 0) for (let j = 0; j < across.length - 1; j++)
      index.push(previous + j, start + j, previous + j + 1, previous + j + 1, start + j, start + j + 1);
    previous = start;
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('rise', new T.Float32BufferAttribute(rise, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const d = new T.Object3D();
function record(kind, x, y, height, scale, rotation, look, seed) {
  d.position.set(x, height, -y);
  d.rotation.set(...rotation);
  d.scale.set(...scale);
  d.updateMatrix();
  // 冰层倾角各不相同：翻过身的冰条纹可以接近竖直。
  const a = seed * 6.283, lean = .25 + 1.1 * hash(Math.floor(seed * 9999), 5, 3);
  const layering = [Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)];
  return { kind, x, y, radius: Math.max(scale[0], scale[2]), matrix: d.matrix.clone(), look, layering,
    brash: false, draft: null, shape: null, bound: 0, out: 0, maxD: 0, inner: 0, far: 0, mid: 0, near: 0, prefetch: 0,
    batch: null, slot: 0, blend: 0, scale: 0 };
}
// 漂冰：kind 0 台状、1 尖峰、2 翻身蓝冰、3 碎块堆、4 脏冰板。
function floe(x, y, level, s, j) {
  const roll = hash(j, 11, 5);
  const kind = roll < .17 ? 0 : roll < .30 ? 1 : roll < .48 ? 2 : roll < .80 ? 3 : 4;
  const wide = .85 + .35 * hash(j, 7, 41), tall = [1.05, 1.05, .95, .9, .9][kind] * (.7 + .6 * hash(j, 4, 43));
  const narrow = .62 + .4 * hash(j, 2, 71);
  const dirt = hash(j, 8, 19);
  const ash = kind === 4 ? .62 + .38 * dirt : kind === 2 ? .2 * dirt : dirt < .12 ? .85 + dirt : dirt * .75;
  const fresh = hash(j, 3, 9);
  const blue = kind === 2 ? .45 + .5 * fresh : fresh < .12 ? .6 : .05 + .3 * fresh;
  return record(kind, x, y, level - s * .02, [s * wide, s * tall * (s > 20 ? .85 : 1), s * narrow],
    [(hash(j, 4, 2) - .5) * .2, j * 2.4, (hash(j, 3, 3) - .5) * .24], [blue, ash, .5, hash(j, 5, 77)], hash(j, 6, 23));
}

export function icebergs(scene, ground, climate) {
  const icePit = iceDetail();
  const uniforms = { ...climate.u, drifting: { value: 1 }, icePit: { value: icePit } };
  const drift = new T.ShaderMaterial({ uniforms, vertexShader: iceVertex, fragmentShader: iceFragment });
  const stranded = new T.ShaderMaterial({ uniforms: { ...uniforms, drifting: { value: 0 } }, vertexShader: iceVertex, fragmentShader: iceFragment });
  const bergs = fleet(scene, ground, 'ice-lagoon', drift, [50, 240]);
  const beach = fleet(scene, ground, 'ice-beach', stranded, [10, 34]);
  const wetCount = 900;
  const wet = new T.InstancedMesh(new T.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: wetVertex, fragmentShader: wetFragment, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), wetCount);
  wet.count = 0;
  scene.add(wet);
  const footCount = 240;
  const level = new T.InstancedBufferAttribute(new Float32Array(footCount), 1);
  const disc = new T.CircleGeometry(1, 22).rotateX(-Math.PI / 2);
  disc.setAttribute('level', level);
  const foot = new T.InstancedMesh(disc, new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: footVertex, fragmentShader: footFragment, transparent: true, depthWrite: false,
  }), footCount);
  foot.count = 0;
  scene.add(foot);
  const moraine = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: moraineVertex, fragmentShader: moraineFragment, side: T.DoubleSide,
  }));
  moraine.layers.enable(3);
  scene.add(moraine);
  const site = sites.find((s) => s.id === 'diamond-beach');
  const shore = project(site.lat, site.lon),
    angle = Math.PI - ((site.facing_deg - convergence(site.lon)) * Math.PI) / 180;
  const eastBank = project(64.0492, -16.1809);
  let version, shoreVersion, lagoonVersion, layout;
  function revision() {
    const geo = ground.geo;
    // 高山另一侧的新地块不改变湖岸。冰碛垄和远端冰崖只依赖整岛底图。
    return Number(!!geo.base800) + '/' + surface(geo, lagoon[0] - 1840, lagoon[1] - 2240, 4480)
      + '/' + surface(geo, fjallsa[0] - 1060, fjallsa[1] - 1100, 2120);
  }
  function updateLagoon() {
    const { geo } = ground;
    // 两座刚崩落的台状冰山和一块翻身的蓝冰，沿湖面找够开阔的位置。
    const front = [[308, 62, 15, 0], [341, 84, 12, 0], [289, 82, 18, 2]].map(([bearing, ahead, size, kind]) => {
      const b = bearing * Math.PI / 180;
      let x, y;
      for (let dist = ahead; dist < ahead + 160; dist += 4) {
        x = eastBank[0] + Math.sin(b) * dist;
        y = eastBank[1] + Math.cos(b) * dist;
        if (geo.type(x, y) === 1 && geo.base(x, y) < 3) break;
      }
      return [x, y, size, kind];
    });
    // 岸距补丁会重划水陆。没有它时，细高程瓦片只会改变水位和上面三块冰的选址。
    const key = [!!geo.base800, geo.relief.active?.name, ...front].join('/');
    if (key !== layout || geo.relief.coastal.value) {
      layout = key;
      fillLagoon(front);
      return;
    }
    let feet = false;
    for (const r of bergs.list) {
      if (r.draft === null) continue;
      const h = geo.base(lagoon[0] + r.x, lagoon[1] + r.y) + r.draft;
      if (h === r.matrix.elements[13]) continue;
      bergs.height(r, h);
      if (r.foot) feet = true;
    }
    if (feet) fillFeet();
  }
  function fillLagoon(front) {
    moraine.geometry.dispose();
    moraine.geometry = moraineGeometry(ground);
    bergs.reset();
    const list = bergs.list;
    const float = (x, y, s, j) => {
      if (ground.geo.type(x, y) !== 1) return;
      list.push(floe(x - lagoon[0], y - lagoon[1], ground.geo.coarseHeight(x, y), s, j));
    };
    // 全湖：多数是小块，少数几十米的大家伙。
    for (let j = 0; j < 2000 && list.length < 500; j++)
      float(lagoon[0] + (hash(j, 1, 3) - .5) * 3600, lagoon[1] + (hash(j, 6, 7) - .5) * 4400, 2 + hash(j, 3, 2) ** 4 * 32, j);
    const floating = (x, y, s, j, kind) => {
      const h = ground.geo.base(x, y);
      let r;
      do { r = floe(x - lagoon[0], y - lagoon[1], h, s, j++); } while (kind !== undefined && r.kind !== kind);
      r.draft = -s * .02;
      list.push(r);
      return r;
    };
    // 东岸观景处：冰挤在出水口前面，近处中小，往湖心越来越大。
    const near = (x, y, s, j) => {
      if (ground.geo.type(x, y) === 1 && ground.geo.type(x + s * 1.3, y) === 1)
        floating(x, y, s, j);
    };
    for (let j = 0; j < 300; j++) {
      const west = 16 + hash(j, 9, 5) ** 1.25 * 480, north = -90 + hash(j, 4, 7) * (260 + west * 1.25);
      const big = hash(j, 2, 8) ** 3;
      near(eastBank[0] - west, eastBank[1] + north, 1.1 + big * Math.min(20, 3 + west * .06), j + 181);
    }
    // 画面中景的几座大冰山。
    [[105, 96, 18, 0], [190, 215, 27, 1], [58, 130, 8, 2], [330, 250, 38, 0], [140, 34, 9, 3], [240, 105, 18, 4], [400, 140, 30, 1], [78, 38, 6, 2], [520, 420, 40, 1]].forEach(([west, north, s, kind], i) => {
      const x = eastBank[0] - west, y = eastBank[1] + north;
      if (ground.geo.type(x, y) !== 1) return;
      const r = floating(x, y, s, 3000 + i * 97, kind);
      // 观景处这几座要立得起来。
      r.matrix.scale(new T.Vector3(1, [1.55, 1.3, 1.15, 1.2, 1.1][kind], 1));
    });
    front.forEach(([x, y, size, kind], i) => {
      const r = floating(x, y, size, 8000 + i * 89, kind);
      r.matrix.scale(new T.Vector3(1, 1.05, 1));
      r.look = [.62 - .08 * i, .52, .5, r.look[3]];
    });
    // 碎冰：成团成带地铺开，岸边最密，冰山之间的水面几乎连成片。
    const brash = (x, y, s, j) => {
      if (ground.geo.type(x, y) !== 1) return;
      const r = record(5 + (j & 1), x - lagoon[0], y - lagoon[1], ground.geo.base(x, y) + s * .02,
        [s * (.8 + .7 * hash(j, 61, 1)), s * (.28 + .5 * hash(j, 62, 3) ** 2), s * (.6 + .5 * hash(j, 63, 5))],
        [.2 * Math.sin(j), j * 2.4, .2 * Math.cos(j * 1.7)],
        [.1 + .5 * hash(j, 64, 7) ** 3, hash(j, 65, 9) < .12 ? .9 : .2 * hash(j, 66, 1), .5, hash(j, 67, 3)], hash(j, 68, 5));
      r.brash = true;
      r.draft = s * .02;
      list.push(r);
    };
    const patch = (cx, cy, count, spread, size, j) => {
      const turn = hash(j, 71, 1) * 3.14;
      for (let i = 0; i < count; i++) {
        const along = (hash(j + i, 72, 3) - .5) * spread * 2.6, across = (hash(j + i, 73, 5) - .5) * spread;
        const big = hash(j + i, 74, 7) ** 4;
        brash(cx + along * Math.cos(turn) - across * Math.sin(turn), cy + along * Math.sin(turn) + across * Math.cos(turn),
          size * (.3 + big * 2.4), j + i);
      }
    };
    for (let j = 0; j < 170; j++) {
      const west = 2 + hash(j, 19, 5) ** 1.4 * 300, north = -110 + hash(j, 14, 7) * (330 + west * .8);
      patch(eastBank[0] - west, eastBank[1] + north, 14, 9 + west * .08, .72 + west * .004, 900 + j * 31);
    }
    for (let j = 0; j < 90; j++)
      patch(lagoon[0] + (hash(j, 81, 3) - .5) * 2600, lagoon[1] + (hash(j, 86, 7) - .5) * 3000, 14, 45, 1.8, 4000 + j * 31);
    // 费亚德尔冰湖：冰块低矮圆滑、偏白，挤在一起。
    for (let j = 0, start = list.length; j < 520 && list.length < start + 300; j++) {
      const x = fjallsa[0] + (hash(j, 31, 3) - .5) * 1600, y = fjallsa[1] + (hash(j, 36, 7) - .5) * 1900;
      if (ground.geo.type(x, y) !== 1) continue;
      const r = floating(x, y, 1 + hash(j, 33, 2) ** 3 * 11, j + 5000);
      r.look[0] *= .5;
      r.look[1] *= .35;
    }
    // 冰舌前缘：湖水尽头一道几十米高、参差的蓝白冰崖。沿湖面向西北找到地形抬起的地方。
    for (let j = 0; j < 150; j++) {
      const bearing = (268 + j * .66) * Math.PI / 180;
      for (let dist = 3500; dist < 10500; dist += 60) {
        const x = lagoon[0] + Math.sin(bearing) * dist, y = lagoon[1] + Math.cos(bearing) * dist;
        const h = ground.geo.coarseHeight(x, y);
        if (h < 9 || ground.geo.type(x, y) > 2) continue;
        const s = 45 + hash(j, 41, 3) * 45;
        const r = floe(x - lagoon[0], y - lagoon[1], h - 9, s, j + 7000);
        r.kind = hash(j, 43, 5) < .6 ? 0 : 1;
        r.matrix.scale(new T.Vector3(1, .9 + .9 * hash(j, 44, 7), 1));
        r.look = [.25 + .5 * hash(j, 45, 1), .15 + .6 * hash(j, 46, 1) ** 2, .5, hash(j, 47, 1)];
        list.push(r);
        break;
      }
    }
    // 费亚德尔东岸观景处眼前的一片。
    for (let j = 0; j < 320; j++) {
      const west = 25 + hash(j, 51, 5) ** 1.3 * 650, north = (hash(j, 54, 7) - .5) * (220 + west * 1.3);
      const x = fjallsa[0] + 950 - west, y = fjallsa[1] - 200 + north;
      if (ground.geo.type(x, y) !== 1) continue;
      const r = floating(x, y, 1.4 + hash(j, 52, 8) ** 2 * Math.min(17, 3 + west * .045), j + 9000);
      r.look[0] *= .5;
      r.look[1] *= .3;
    }
    fillFeet();
  }
  function fillFeet() {
    const extent = new T.Sphere();
    foot.boundingSphere = new T.Sphere();
    let count = 0;
    for (const r of bergs.list) {
      if (r.brash || r.radius < 2.2 || r.radius > 42 || count >= footCount) continue;
      r.foot = true;
      const h = r.matrix.elements[13] + r.radius * .02;
      foot.setMatrixAt(count, r.matrix);
      level.setX(count++, h);
      // 冰脚在顶点程序里扩宽、抬至水面并随冰漂动，默认实例包围球不含这些位移。
      extent.center.set(r.x, h + .05, -r.y);
      extent.radius = r.radius * 1.7 + 1.76;
      foot.boundingSphere.union(extent);
    }
    foot.count = count;
    foot.instanceMatrix.needsUpdate = true;
    level.needsUpdate = true;
  }
  function fillShore() {
    beach.reset();
    let patches = 0;
    // 离岸距离（米，负的是海里）。
    const offshore = (px, py) => ground.geo.relief.coastal.value ? ground.geo.relief.sample(px, py, 260, 1) : 260;
    const submerged = (px, py) => ground.geo.type(px, py) === 1 || offshore(px, py) < 1;
    const view = project(site.camera.lat, site.camera.lon), facing = site.camera.heading_deg * Math.PI / 180;
    for (let i = 0; i < 660; i++) {
      // 一部分聚在观景点前，其余沿滩撒开；大块少，拳头大的碎冰多。
      // 前一批聚在观景点所在的水边，其余沿滩撒开。
      const u = i < 230 ? (hash(i, 3, 1) - .5) * 74 : (hash(i, 3, 1) - .5) * 330;
      const v = (hash(i, 4, 3) - .5) * (i < 230 ? 60 : 150);
      let x = i < 230 ? view[0] - shore[0] + u : u * Math.cos(angle) + v * Math.sin(angle);
      let y = i < 230 ? view[1] - shore[1] + v - 8 : u * Math.sin(angle) - v * Math.cos(angle);
      // 观景点眼前的一片：前方三十米内几块齐膝到齐腰的大冰。
      if (i >= 620) {
        const ahead = 3.5 + hash(i, 13, 1) ** 1.3 * 26, side = (hash(i, 14, 3) - .5) * (6 + ahead * 1.1);
        x = view[0] - shore[0] + Math.sin(facing) * ahead + Math.cos(facing) * side;
        y = view[1] - shore[1] + Math.cos(facing) * ahead - Math.sin(facing) * side;
      }
      const px = shore[0] + x, py = shore[1] + y;
      const height = ground.geo.base(px, py);
      if (ground.geo.type(px, py) === 1 || offshore(px, py) < -1) continue;
      const big = hash(i, 2, 5);
      const r = i >= 620 ? .26 + big ** 2 * .95 : i % 4 ? .08 + big ** 3 * .55 : .34 + big ** 3 * 1.35;
      const tall = .8 + .55 * hash(i, 4, 43);
      beach.list.push(record(5 + (hash(i, 7, 2) < .5 ? 0 : 1), x, y, height + r * tall * .075,
        [r * (.85 + .6 * hash(i, 3, 41)), r * tall, r * (.7 + .4 * hash(i, 8, 3))],
        [.35 * Math.sin(i), i * 2.4, .3 * Math.cos(i * 1.7)],
        [.3, hash(i, 9, 9) < .12 ? .6 : 0, hash(i, 10, 4) < .16 ? .14 : hash(i, 10, 4) < .84 ? .95 : .55 + .3 * hash(i, 11, 4), hash(i, 5, 77)], hash(i, 6, 23)));
      // 拳头大的碎渣用最粗的模型。
      beach.list[beach.list.length - 1].brash = r < .24;
      if (r > .24) dampen(x, y, height, r);
    }
    // 退潮时小冰碴沿湿痕聚成断带，沿用同一批碎冰实例。
    for (let i = 0; i < 88; i++) {
      const x = view[0] - shore[0] + (hash(i, 88, 1) - .5) * 27;
      const y = view[1] - shore[1] + .38 * x - 5.6 - hash(i, 84, 4) ** 2 * 5;
      const h = ground.geo.base(shore[0] + x, shore[1] + y);
      const r = .052 + .111 * hash(i, 80, 9);
      const chip = record(5 + i % 2, x, y, h + .11 * r, [r, r * .76, r * .83],
        [.4, i * 2.4, .25], [.28, 0, .31, hash(i, 3, 18)], hash(i, 42, 5));
      chip.brash = true;
      beach.list.push(chip);
    }
    // 浪线和水边：按离岸距离找，冰块半泡在水里，拳头大的碎渣混在白沫里。
    for (let i = 0, made = 0; i < 30000 && made < 420; i++) {
      const near = i < 20000;
      const x = view[0] - shore[0] + (hash(i, 101, 1) - .5) * (near ? 180 : 520);
      const y = view[1] - shore[1] + (hash(i, 102, 3) - .5) * (near ? 180 : 520);
      const px = shore[0] + x, py = shore[1] + y;
      // 水边：七米外有一侧是另一种（海或出水口的河，和干沙）。
      const here = submerged(px, py);
      if (![[7, 0], [-7, 0], [0, 7], [0, -7]].some(([a, b]) => submerged(px + a, py + b) !== here)) continue;
      made++;
      const big = hash(i, 103, 5);
      const r = .11 + big ** 4 * 1.35;
      const height = Math.max(0, ground.geo.base(px, py));
      beach.list.push(record(5 + (i & 1), x, y, height + r * .06,
        [r * (.8 + .6 * hash(i, 104, 41)), r * (.75 + .6 * hash(i, 105, 43)), r * (.65 + .45 * hash(i, 106, 3))],
        [.5 * Math.sin(i), i * 2.4, .4 * Math.cos(i * 1.7)],
        [.45, 0, hash(i, 107, 4) < .7 ? .95 : .2 + .5 * hash(i, 107, 4), hash(i, 108, 77)], hash(i, 109, 23)));
      beach.list[beach.list.length - 1].brash = r < .35;
      if (r > .24 && !here) dampen(x, y, height, r);
    }
    wet.count = patches;
    wet.boundingSphere = null;
    wet.instanceMatrix.needsUpdate = true;
    // 冰脚下一圈泡透的沙，映着天和冰。
    function dampen(x, y, height, r) {
      if (patches >= wetCount) return;
      d.position.set(x, height + .021, -y);
      d.rotation.set(0, patches * 2.4, 0);
      d.scale.set(r * 3.2, 1, r * 2.5);
      d.updateMatrix();
      // 薄水膜沿沙滩实际坡度倾斜，避免在冰块两侧被地面切成直边。
      const px = shore[0] + x, py = shore[1] + y;
      const dx = (ground.geo.base(px+r, py) - ground.geo.base(px-r, py)) / (2*r);
      const dz = (ground.geo.base(px, py-r) - ground.geo.base(px, py+r)) / (2*r);
      const a = d.matrix.elements;
      a[1] = dx * a[0] + dz * a[2];
      a[9] = dx * a[8] + dz * a[10];
      wet.setMatrixAt(patches++, d.matrix);
    }
  }
  return (x, y, ox, oy, on, dt = 0) => {
    const quality = climate.u.sceneryLevel?.value ?? climate.u.detailLevel.value;
    beach.group.visible = on && Math.hypot(x - shore[0], y - shore[1]) < 1700;
    beach.group.position.set(shore[0] - ox, 0, oy - shore[1]);
    wet.visible = beach.group.visible;
    wet.position.copy(beach.group.position);
    if (beach.group.visible) {
      const patch = ground.geo.relief.active;
      const revision = patch?.name === 'diamond-beach' ? patch : ground.geo.version;
      if (shoreVersion !== revision) {
        shoreVersion = revision;
        fillShore();
      }
      beach.sort(x - shore[0], y - shore[1], quality, dt);
    } else beach.pause();
    bergs.group.position.set(lagoon[0] - ox, 0, oy - lagoon[1]);
    bergs.group.visible = on && Math.hypot(x - lagoon[0], y - lagoon[1]) < 16000;
    foot.position.copy(bergs.group.position);
    moraine.position.copy(bergs.group.position);
    moraine.visible = bergs.group.visible;
    foot.visible = bergs.group.visible;
    if (!bergs.group.visible) { bergs.pause(); return; }
    if (version !== ground.geo.version) {
      version = ground.geo.version;
      const key = revision();
      if (key !== lagoonVersion) {
        lagoonVersion = key;
        updateLagoon();
      }
    }
    bergs.sort(x - lagoon[0], y - lagoon[1], quality, dt);
  };
}
