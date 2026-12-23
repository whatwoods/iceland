import * as T from 'three';
import { project, convergence } from './projection.js';
import sites from '../../docs/data/landmarks.json';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { hash } from './meadow-plants.js';
import { iceShape, iceShapeSteps, iceDetail } from './ice-shapes.js';

export const lagoon = project(64.064, -16.208);
const fjallsa = [627500, 393200];

const vertexShader = `attribute float cavity;attribute vec4 look;attribute vec3 layering;
varying vec3 n,p,m;varying vec4 k;varying float cav,above,size,stripe;uniform float seconds,drifting;
void main(){
 vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 n=normalize(mat3(instanceMatrix)*(normal/(s*s)));
 vec4 at=instanceMatrix*vec4(position,1.);
 m=at.xyz-instanceMatrix[3].xyz;above=m.y;
 k=look;cav=cavity;size=min(s.x,s.z);
 stripe=dot(position,layering);
 p=(modelMatrix*at).xyz;
 p.x+=drifting*1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=drifting*1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

// look：x 蓝的深浅（新翻身的冰最蓝），y 火山灰多少，z 透明程度，w 随机数。
const fragmentShader = airGLSL + localSunlightGLSL + `uniform sampler2D icePit;uniform float drifting;
varying vec3 n,p,m;varying vec4 k;varying float cav,above,size,stripe;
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
 if(drifting<.5){vec3 facet=normalize(cross(dFdx(p),dFdy(p)));N=normalize(mix(N,facet*sign(dot(facet,N)),.7));}
 vec3 S=N;
 float glass=(1.-drifting)*smoothstep(.62,.8,k.z);
 N=normalize(N+slope*(drifting>.5?.95:.8+.55*glass));
 float sunlight=localSunlight(p),through=max(0.,dot(-V,sun));
 vec4 broad=texture2D(field,(m.xz+m.y*.6)*.031+k.w),streak=texture2D(field,vec2(stripe*.55,(m.x+m.z)*.012)+k.w*3.);
 // 火山灰：随冰层倾斜的细黑线成组出现；脏冰整片发灰黑，只有棱上露白。
 // 大冰山上的灰层是又细又密、连得起来的平行线，不是大块斑。
 float big=drifting*smoothstep(5.,11.,size);
 float wob=stripe*(3.1+5.5*big)+.55*broad.r+.12*broad.a+k.w*5.;
 float thin=1.-smoothstep(.03,.11+.08*streak.a+fwidth(wob),abs(fract(wob)-.5));
 float layer=fract(sin(floor(wob)*12.9898+k.w*78.)*437.585);
 thin*=mix(1.,.08+.92*smoothstep(.42,.92,layer),big);
 float wide=1.-smoothstep(.09,.27+.14*broad.a,abs(fract(wob*.41+.3)-.5));
 float gate=smoothstep(.60-.36*k.y,.78-.36*k.y,streak.r*.7+broad.a*.3);
 // 带子是碎的：一段浓一段断，边上撒着灰粒。
 float broke=smoothstep(.20,.62,streak.a*.55+broad.r*.25+pit*.45+grit*.35);
 float ash=clamp((thin*(.95-.25*big)+wide*(.8-.62*big))*mix(gate,.35+.5*smoothstep(.35,.7,broad.a),big)*mix(.15+1.05*broke,.45+.5*broke,big)*smoothstep(.15,.55,k.y),0.,1.);
 float grime=smoothstep(.84,1.,k.y)*smoothstep(.30,.62,broad.r+.35*(pit-.4)+.25*(N.y-.3)+.3*(streak.a-.5));
 float facing=clamp(dot(N,V),0.,1.),rim=1.-facing;rim*=rim;rim*=rim;
 vec3 R=reflect(-V,N);R.y=abs(R.y)*.9+.02;
 vec3 sky=horizonColor(R)*(1.+.14*R.y);
 vec3 lit;
 float hollow=clamp(-cav,0.,1.),ridge=clamp(cav,0.,1.);
 if(drifting>.5){
  // 朝天的面风化成白霜；陡面、蚀槽和凹坑露出致密的蓝冰。
  // 大多是风化的白到浅灰蓝；蓝只在新翻出的面、蚀槽和凹坑深处。
  float weather=smoothstep(.05,.70,S.y+.55*(broad.r-.5)+.3*(pit-.45)+.25)*(1.-.8*k.x);
  float dense=clamp(k.x*.72+.55*hollow+.18*smoothstep(.25,-.35,S.y)+.5*(broad.a-.55)-.14*ridge,0.,1.);
  vec3 ice=mix(vec3(.735,.775,.79),vec3(.60,.755,.80),smoothstep(.18,.55,dense));
  ice=mix(ice,vec3(.34,.62,.71),smoothstep(.58,.88,dense));
  ice=mix(ice,vec3(.13,.40,.52),smoothstep(.86,1.,dense));
  ice=mix(ice,vec3(.845,.86,.865),weather*.85);
  ice*=.88+.22*pit+.08*ridge+.10*(streak.a-.5);
  ice=mix(ice,vec3(.19,.18,.165)*(.6+.8*grit),ash*.84);
  ice=mix(ice,mix(vec3(.13,.125,.115),vec3(.52,.53,.51),pit*grit*1.9),grime*.9);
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
  lit+=vec3(.04,.34,.44)*daylight*back*shell*(.35+.65*dense)*clean*(1.-weather*.55);
  lit*=1.-.22*hollow*(1.-k.x);
  lit=mix(lit,sky,(.04+.5*rim)*(.35+.65*k.x)*clean*(1.-weather*.8));
 }else{
  // 搁浅的冰：清冰像玻璃，透出背后的天和黑沙；气泡和风化面发白。
  vec3 D=refract(-V,N,.763);
  vec3 sand=vec3(.045,.05,.055)*(.25+.75*daylight);
  vec3 behind=mix(sand,horizonColor(normalize(vec3(D.x,abs(D.y)+.05,D.z))),smoothstep(-.55,.18,D.y));
  vec3 deep=m+D*size*.6;
  float bubble=smoothstep(.52,.92,texture2D(icePit,(deep.xz+deep.y*.7)/tile*.8+k.w).a);
  // 内部的裂面和成串气泡：沿折射方向在两个深度各取一层。
  vec3 inner=m+D*size*.28;
  float fissure=1.-smoothstep(.004,.028,abs(texture2D(field,(inner.xy*vec2(.8,1.1)+inner.z*.6)*.21+k.w*3.).r-.5));
  float depth=size*(.3+.7*facing);
  vec3 absorb=exp(-vec3(.34,.10,.07)*depth);
  // 冰里的散射让清冰也泛着亮，不会黑得像玻璃块。
  // 最清的冰像水晶：里面黑得能看见沙，只靠凹面的反光和棱上的亮边显形。
  lit=behind*absorb*(.8+.25*glass)+mix(vec3(.20,.34,.38),vec3(.085,.15,.17),glass)*daylight*(.55+.5*facing+.9*through*sunlight);
  float dimple=smoothstep(.10,.42,abs(dot(slope,vec3(.9,.7,-1.))));
  lit=mix(lit,horizonColor(normalize(vec3(R.x+slope.x*2.,abs(R.y+slope.y)+.15,R.z+slope.z*2.)))*1.15,dimple*glass*.32);
  lit+=vec3(.55,.60,.62)*daylight*glass*smoothstep(.78,.95,grit)*(.5+.5*facing);
  float milk=clamp((1.-k.z)*(1.-glass)+.55*bubble+.55*smoothstep(.62,.9,pit)+.3*ridge+.4*smoothstep(.45,.95,S.y)*(broad.a),0.,1.);
  lit=mix(lit,illuminate(mix(vec3(.78,.82,.84),vec3(.95,.96,.96),bubble),clamp(.45+.55*dot(N,sun),0.,1.),sunlight),milk*.82);
  lit=mix(lit,illuminate(vec3(.09),.4,sunlight),(ash*.6+grime*.7));
  float beads=smoothstep(.62,.95,texture2D(icePit,(inner.zy+inner.x*.5)/tile*1.7+k.w).a);
  lit+=vec3(.50,.66,.72)*daylight*(fissure*.22+beads*.2)*(1.-milk)*(1.-ash);
  lit=mix(lit,sky,.05+.8*rim);
  lit+=vec3(.16,.20,.22)*(rim+.6*smoothstep(.2,.8,ridge))*daylight;
  lit*=1.-.25*hollow*(1.-milk);
 }
 float glint=max(0.,dot(sun,reflect(-V,N)));glint*=glint;glint*=glint;glint*=glint;glint*=glint;
 lit+=vec3(1.,.94,.84)*(drifting>.5?.20:1.1)*glint*glint*daylight*sunlight*(1.-ash)*(1.-cloud*.8);
 gl_FragColor=vec4(emitColor(haze(lit,-V,dist,p.y)),1.);}`;

// 水下的冰脚：贴着湖面画一圈透上来的青色，越往外越深。
const footVertex = `attribute float level;varying vec2 q;varying vec3 p;varying float k,big;uniform float seconds;
void main(){
 q=position.xz;k=fract(float(gl_InstanceID)*.618034);
 vec3 a=instanceMatrix[0].xyz,b=instanceMatrix[2].xyz;big=max(length(a),length(b));
 vec3 at=vec3(instanceMatrix[3].x,level+.05+.0012*float(gl_InstanceID%9),instanceMatrix[3].z)+vec3(a.x,0.,a.z)*q.x*1.7+vec3(b.x,0.,b.z)*q.y*1.7;
 p=(modelMatrix*vec4(at,1.)).xyz;
 p.x+=1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const footFragment = airGLSL + `varying vec2 q;varying vec3 p;varying float k,big;
void main(){
 vec3 V=normalize(cameraPosition-p);float dist=length(cameraPosition-p);
 vec2 ripple=texture2D(field,p.xz*.09+seconds*.02).ra-.5;
 float r=length(q+ripple*.16)+.30*(texture2D(field,normalize(q+.001)*.16+k*3.).r-.5);
 float a=(1.-smoothstep(.42,.98,r))*(1.-winter)*(1.-smoothstep(300.,800.,dist));
 a*=.80*(1.-pow(1.-clamp(V.y,0.,1.),5.))*(.35+.65*smoothstep(.02,.30,V.y));
 if(a<.01)discard;
 vec3 c=illuminate(mix(vec3(.24,.60,.66),vec3(.07,.30,.36),smoothstep(.35,.95,r)),.6,1.);
 gl_FragColor=vec4(emitColor(haze(c,-V,dist,p.y)),a);}`;

// 冰块脚下的湿沙：化出来的水膜，掠射时映天，正对时只是更黑。
const wetVertex = `varying vec2 q;varying vec3 p;
void main(){q=position.xz;p=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const wetFragment = airGLSL + `varying vec2 q;varying vec3 p;
void main(){
 vec3 V=normalize(cameraPosition-p);float dist=length(cameraPosition-p);
 vec4 n=texture2D(field,p.xz*.42);
 float a=1.-smoothstep(.25,1.,length(q)+(n.r-.5)*.9);
 if(a<.02)discard;
 float up=clamp(V.y+(n.a-.5)*.16,0.,1.);
 float fres=.05+.95*pow(1.-up,4.);
 vec3 R=vec3(-V.x,abs(V.y)+.03+(n.g-.5)*.12,-V.z);
 vec3 c=mix(vec3(.012,.015,.018)*daylight,horizonColor(normalize(R)),fres*.8);
 // 冰的浅蓝色也映在水膜里。
 c+=vec3(.09,.14,.16)*daylight*(1.-smoothstep(.15,.55,length(q)));
 gl_FragColor=vec4(emitColor(haze(c,-V,dist,p.y)),a*.9*(1.-winter));}`;

// 一群冰块按形状和远近分批实例化：近处细模，远处低模，几何用到时才生成。
function fleet(scene, material, details, ranges) {
  const cache = new Map(), batches = new Map(), list = [], group = new T.Group(), queue = new Map();
  let job = null;
  scene.add(group);
  // 低模只有几百个三角，当场算；细模排队，每帧花不超过 4 毫秒。
  const geometry = (kind, lod) => {
    const key = kind * 4 + lod;
    if (!cache.has(key) && lod >= 2) cache.set(key, iceShape(kind, details[lod]));
    return cache.get(key);
  };
  function pump() {
    const until = performance.now() + 2.5;
    let fresh = false;
    do {
      if (!job) {
        const next = queue.entries().next().value;
        if (!next) break;
        job = { key: next[0], steps: iceShapeSteps(...next[1]) };
      }
      const step = job.steps.next();
      if (step.done) {
        cache.set(job.key, step.value);
        queue.delete(job.key);
        job = null;
        fresh = true;
      }
    } while (performance.now() < until);
    return fresh;
  }
  function batch(kind, lod) {
    const key = kind * 4 + lod;
    let b = batches.get(key);
    if (!b) {
      const size = list.filter((r) => r.kind === kind && !!r.brash === (lod === 3)).length;
      const g = new T.BufferGeometry(), base = geometry(kind, lod);
      g.index = base.index;
      for (const name of ['position', 'normal', 'cavity']) g.setAttribute(name, base.attributes[name]);
      g.setAttribute('look', new T.InstancedBufferAttribute(new Float32Array(size * 4), 4));
      g.setAttribute('layering', new T.InstancedBufferAttribute(new Float32Array(size * 3), 3));
      b = new T.InstancedMesh(g, material, size);
      b.count = 0;
      b.frustumCulled = false;
      // 碎冰太小，不进倒影。
      if (lod < 3) b.layers.enable(3);
      group.add(b);
      batches.set(key, b);
    }
    return b;
  }
  return {
    group, list,
    reset(keep = 0) {
      list.length = keep;
      for (const b of batches.values()) { group.remove(b); b.geometry.dispose(); b.dispose(); }
      batches.clear();
      this.at = null;
    },
    // x、y 是观察点在本群局部平面（东、北）里的米数。
    // low 是流畅档：碎冰只画三分之一，细模只给贴身的几块。
    sort(x, y, low) {
      const fresh = queue.size > 0 && pump();
      if (!fresh && this.at && this.low === low && Math.hypot(x - this.at[0], y - this.at[1]) < 9) return;
      this.at = [x, y];
      this.low = low;
      for (const b of batches.values()) b.count = 0;
      for (const r of list) {
        const d = Math.hypot(r.x - x, r.y - y) - r.radius;
        if (low && r.brash && r.look[3] > .34) continue;
        let lod = r.brash ? 3 : d < ranges[0] * (low ? 0 : 1) ? 0 : d < ranges[1] * (low ? .6 : 1) ? 1 : 2;
        // 太小太远的碎冰不画。
        if (d > r.radius * (r.brash ? 500 : 700)) continue;
        if (lod < 2 && !cache.has(r.kind * 4 + lod)) {
          queue.set(r.kind * 4 + lod, [r.kind, details[lod]]);
          lod = 2;
        }
        const b = batch(r.kind, lod), i = b.count++;
        b.setMatrixAt(i, r.matrix);
        b.geometry.attributes.look.array.set(r.look, i * 4);
        b.geometry.attributes.layering.array.set(r.layering, i * 3);
      }
      for (const b of batches.values()) {
        b.visible = b.count > 0;
        b.instanceMatrix.needsUpdate = true;
        b.geometry.attributes.look.needsUpdate = true;
        b.geometry.attributes.layering.needsUpdate = true;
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
  return { kind, x, y, radius: Math.max(scale[0], scale[2]), matrix: d.matrix.clone(), look, layering };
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
  const drift = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader });
  const stranded = new T.ShaderMaterial({ uniforms: { ...uniforms, drifting: { value: 0 } }, vertexShader, fragmentShader });
  const bergs = fleet(scene, drift, [20, 7, 2, 1], [50, 240]);
  const beach = fleet(scene, stranded, [15, 6, 2, 1], [10, 34]);
  const wetCount = 900;
  const wet = new T.InstancedMesh(new T.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: wetVertex, fragmentShader: wetFragment, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), wetCount);
  wet.frustumCulled = false;
  wet.count = 0;
  scene.add(wet);
  const footCount = 240;
  const level = new T.InstancedBufferAttribute(new Float32Array(footCount), 1);
  const disc = new T.CircleGeometry(1, 22).rotateX(-Math.PI / 2);
  disc.setAttribute('level', level);
  const foot = new T.InstancedMesh(disc, new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: footVertex, fragmentShader: footFragment, transparent: true, depthWrite: false,
  }), footCount);
  foot.frustumCulled = false;
  foot.count = 0;
  scene.add(foot);
  const moraine = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: moraineVertex, fragmentShader: moraineFragment, side: T.DoubleSide,
  }));
  moraine.frustumCulled = false;
  moraine.layers.enable(3);
  scene.add(moraine);
  const site = sites.find((s) => s.id === 'diamond-beach');
  const shore = project(site.lat, site.lon),
    angle = Math.PI - ((site.facing_deg - convergence(site.lon)) * Math.PI) / 180;
  const eastBank = project(64.0492, -16.1809);
  let version, shoreVersion;
  function fillLagoon() {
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
    // 东岸观景处：冰挤在出水口前面，近处中小，往湖心越来越大。
    const near = (x, y, s, j) => {
      if (ground.geo.type(x, y) === 1 && ground.geo.type(x + s * 1.3, y) === 1)
        list.push(floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), s, j));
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
      let j = 3000 + i * 97, r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), s, j);
      while (r.kind !== kind) r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), s, ++j);
      // 观景处这几座要立得起来。
      r.matrix.scale(new T.Vector3(1, [1.55, 1.3, 1.15, 1.2, 1.1][kind], 1));
      list.push(r);
    });
    // 近处三座平顶大冰山：十几米宽，顶上压着黑灰，水线一圈透蓝。向湖心找到水面够开阔的位置再放。
    [[308, 62, 15], [341, 84, 12], [289, 82, 18]].forEach(([bearing, ahead, size], i) => {
      const b = bearing * Math.PI / 180;
      let dist = ahead, x, y;
      for (; dist < ahead + 160; dist += 4) {
        x = eastBank[0] + Math.sin(b) * dist;
        y = eastBank[1] + Math.cos(b) * dist;
        if (ground.geo.type(x, y) === 1 && ground.geo.base(x, y) < 3) break;
      }
      let j = 8000 + i * 89, r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), size, j);
      while (r.kind !== 0) r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), size, ++j);
      r.matrix.scale(new T.Vector3(1, 1.05, 1));
      r.look = [.62 - .08 * i, .52, .5, r.look[3]];
      list.push(r);
    });
    // 碎冰：成团成带地铺开，岸边最密，冰山之间的水面几乎连成片。
    const brash = (x, y, s, j) => {
      if (ground.geo.type(x, y) !== 1) return;
      const r = record(5 + (j & 1), x - lagoon[0], y - lagoon[1], ground.geo.base(x, y) + s * .02,
        [s * (.8 + .7 * hash(j, 61, 1)), s * (.28 + .5 * hash(j, 62, 3) ** 2), s * (.6 + .5 * hash(j, 63, 5))],
        [.2 * Math.sin(j), j * 2.4, .2 * Math.cos(j * 1.7)],
        [.1 + .5 * hash(j, 64, 7) ** 3, hash(j, 65, 9) < .12 ? .9 : .2 * hash(j, 66, 1), .5, hash(j, 67, 3)], hash(j, 68, 5));
      r.brash = true;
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
      const r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), 1 + hash(j, 33, 2) ** 3 * 11, j + 5000);
      r.look[0] *= .5;
      r.look[1] *= .35;
      list.push(r);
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
      const r = floe(x - lagoon[0], y - lagoon[1], ground.geo.base(x, y), 1.4 + hash(j, 52, 8) ** 2 * Math.min(17, 3 + west * .045), j + 9000);
      r.look[0] *= .5;
      r.look[1] *= .3;
      list.push(r);
    }
    let count = 0;
    for (const r of list) {
      if (r.brash || r.radius < 2.2 || r.radius > 42 || count >= footCount) continue;
      const m = r.matrix.clone();
      foot.setMatrixAt(count, m);
      level.setX(count++, m.elements[13] + r.radius * .02);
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
      beach.list.push(record(5 + (hash(i, 7, 2) < .5 ? 0 : 1), x, y, height + r * tall * .16,
        [r * (.85 + .6 * hash(i, 3, 41)), r * tall, r * (.7 + .4 * hash(i, 8, 3))],
        [.35 * Math.sin(i), i * 2.4, .3 * Math.cos(i * 1.7)],
        [.3, hash(i, 9, 9) < .12 ? .6 : 0, hash(i, 10, 4) < .16 ? .14 : hash(i, 10, 4) < .84 ? .95 : .55 + .3 * hash(i, 11, 4), hash(i, 5, 77)], hash(i, 6, 23)));
      // 拳头大的碎渣用最粗的模型。
      beach.list[beach.list.length - 1].brash = r < .24;
      if (r > .24) dampen(x, y, height, r);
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
    wet.instanceMatrix.needsUpdate = true;
    // 冰脚下一圈泡透的沙，映着天和冰。
    function dampen(x, y, height, r) {
      if (patches >= wetCount) return;
      d.position.set(x, height + .012, -y);
      d.rotation.set(0, patches * 2.4, 0);
      d.scale.set(r * 3.2, 1, r * 2.5);
      d.updateMatrix();
      wet.setMatrixAt(patches++, d.matrix);
    }
  }
  return (x, y, ox, oy, on) => {
    beach.group.visible = on && Math.hypot(x - shore[0], y - shore[1]) < 1700;
    beach.group.position.set(shore[0] - ox, 0, oy - shore[1]);
    wet.visible = beach.group.visible;
    wet.position.copy(beach.group.position);
    if (beach.group.visible) {
      if (shoreVersion !== ground.geo.version) {
        shoreVersion = ground.geo.version;
        fillShore();
      }
      beach.sort(x - shore[0], y - shore[1], !climate.u.detailLevel.value);
    }
    bergs.group.position.set(lagoon[0] - ox, 0, oy - lagoon[1]);
    bergs.group.visible = on && Math.hypot(x - lagoon[0], y - lagoon[1]) < 16000;
    foot.position.copy(bergs.group.position);
    moraine.position.copy(bergs.group.position);
    moraine.visible = bergs.group.visible;
    foot.visible = bergs.group.visible;
    if (!bergs.group.visible) return;
    if (version !== ground.geo.version) {
      version = ground.geo.version;
      fillLagoon();
    }
    bergs.sort(x - lagoon[0], y - lagoon[1], !climate.u.detailLevel.value);
  };
}
