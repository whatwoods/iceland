import * as T from 'three';
import { lazyMap } from './lava.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

// 史托克间歇泉和大间歇泉：硅华台地、水池、喷发。坐标见 landmarks 的 strokkur。
export const geysers = [
  // [东, 北, 水池半径, 台地半径, 喷发]
  [437072, 424038, 4.6, 30, true],
  [437133, 424148, 9.5, 44, false],
];
const period = 26;

const basinVertex = `
uniform vec3 pool;
varying vec3 pos;varying vec2 at;
void main(){at=position.xz;
 vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

// 水池：中心蓝得发深，向池沿变浅见底；硅华：灰白的壳、梯级细棱、湿黑的水路、外圈铁锈色。
const basinFragment = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform vec3 pool;uniform float phase;uniform sampler2D rockMap;
varying vec3 pos;varying vec2 at;
void main(){
 float R=pool.x,A=pool.y,r=length(at),a=atan(at.y,at.x);
 vec4 wide=texture(field,at*.021+pool.z),mid=texture(field,at*.085+wide.ra*.06),fine=texture(field,at*.37);
 float wob=(mid.r-.5)*1.3+(fine.r-.5)*.5;
 float edge=R+wob*.45+.35*sin(a*5.+pool.z*9.)*.6;
 vec3 V=normalize(cameraPosition-pos);
 float dist=length(cameraPosition-pos);
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));if(n.y<0.)n=-n;
 vec3 col;float alpha=1.;
 // 台地：壳层按到池心的距离分级，水往一侧流。
 float out_=smoothstep(R*1.6,A,r+wob*4.+(wide.g-.5)*14.);
 float bend=1.6*sin(a*3.+r*.11)+.9*sin(a*7.+1.3-r*.23)+.45*sin(a*17.+r*.5);
 float stair=(r+bend-R-.6)/2.1,step_=fract(stair),terraced=step(0.,stair)*(1.-step(7.,stair));
 float torn=smoothstep(.22,.48,texture(field,at*.13+vec2(floor(stair)*.31,.0)).a);
 float lip=smoothstep(.80,.96,step_)*terraced*torn,under=(1.-smoothstep(.0,.16,step_))*terraced*torn;
 // 两三条弯弯的溢水沟从池口淌向外圈。
 float runoff=0.,stain=0.;
 for(int i=0;i<5;i++){
   float dir=pool.z*9.+float(i)*1.26+(wide.a-.5)*1.3+sin(r*(.19+float(i)*.05))*.34;
   float off=abs(atan(sin(a-dir),cos(a-dir)))*r;
   float width=.35+r*.055*(.6+mid.r);
   runoff=max(runoff,(1.-smoothstep(width*.45,width,off+(fine.r-.5)*.9))*(i<3?1.:0.));
   // 沟两边和下游沉一层铁锈。
   stain=max(stain,(1.-smoothstep(width*.8,width*2.3,off+(fine.r-.5)*2.2+(mid.a-.5)*1.5))*(i<3?1.:0.));
 }
 runoff*=smoothstep(edge-.2,edge+.6,r)*(1.-out_*.7);
 // 硅华的颗粒用岩面照片给，远看是匀净的灰白，不靠大块噪声分色。
 float grain=dot(texture(rockMap,at*.43).rgb,vec3(.3,.6,.1)),coarse=dot(texture(rockMap,at*.13+.31).rgb,vec3(.3,.6,.1));
 vec3 crust=mix(vec3(.485,.445,.380),vec3(.400,.340,.265),smoothstep(.35,.75,wide.a)*.8);
 crust=mix(crust,vec3(.66,.645,.60),(1.-smoothstep(edge+.5,edge+4.5,r))*.85+lip*.22);
 vec3 rust=mix(vec3(.30,.115,.055),vec3(.44,.25,.085),fine.r);
 crust=mix(crust,rust,stain*smoothstep(edge+1.5,edge+6.,r)*(1.-smoothstep(.75,1.,out_))*smoothstep(.25,.65,fine.r*.6+mid.a*.4)*.85);
 crust=mix(crust,vec3(.70,.67,.60),lip*.8);
 crust*=1.-.45*under;
 // 台阶的立面背天光，比台面暗一截。
 float riser=smoothstep(.02,.16,1.-n.y);
 crust*=1.-.48*riser;
 // 翘起的壳板，板缝发黑。
 vec4 plate=texture(field,at*.075+vec2(mid.a,fine.r)*.035+pool.z);
 float crack=(1.-smoothstep(.02,.10,plate.g))*smoothstep(.35,.6,wide.a);
 crust*=1.-.45*crack*(1.-out_*.5);
 crust=mix(crust,vec3(.62,.60,.545),smoothstep(.55,.75,wide.r)*(1.-out_)*.4);
 crust=mix(crust,vec3(.27,.215,.145),smoothstep(.55,.95,out_)*smoothstep(.35,.7,mid.a));
 crust*=(.78+1.0*grain+.75*coarse)*(.94+.12*fine.b);
 // 成片的薄水膜：深一号、映着天。
 vec4 film=texture(field,at*.047+vec2(.37,.11)+mid.aa*.02);
 float sheet=smoothstep(.62,.70,film.r*.7+film.a*.3)*(1.-out_*.6)*smoothstep(edge+1.,edge+3.,r);
 runoff=max(runoff,sheet*.8);
 float wet=max(runoff,1.-smoothstep(edge+.1,edge+1.4+mid.r,r));
 crust*=1.-wet*.30;
 float relief=lip*.05+grain*.09+coarse*.12+smoothstep(.02,.16,plate.g)*.06;
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,n)*dFdx(relief)+cross(n,q)*dFdy(relief);
 float area=dot(q,cross(s,n));
 vec3 N=normalize(n-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.5),vec3(.5))*(1.-smoothstep(25.,90.,dist)));
 // 冬天只有池边和水路还热着，往外积雪成片。
 float snow=winter*smoothstep(.32,.62,smoothstep(A*.34,A*.92,r+(mid.r-.5)*14.+(wide.g-.5)*10.)+(fine.r-.5)*.3)*(1.-runoff)*(1.-riser*.5);
 crust=mix(crust,vec3(.80,.84,.88),snow);
 N=normalize(mix(N,n,snow));
 col=illuminate(crust,max(0.,dot(N,sun)),visibility);
 vec3 Rf=reflect(-V,n);
 float fres=.03+.97*pow(1.-max(0.,V.y),5.);
 col=mix(col,horizonColor(Rf)*.8,runoff*(.06+.55*fres)+wet*.05);
 // 水池
 if(r<edge){
   float deep=1.-smoothstep(0.,edge,r);
   vec3 shallow=mix(vec3(.40,.42,.36),vec3(.16,.36,.38),smoothstep(0.,.35,deep));
   vec3 water=mix(shallow,vec3(.012,.105,.165),smoothstep(.42,.93,deep+(mid.r-.5)*.12));
   water*=.2+.8*daylight;
   vec2 ripple=texture(field,at*.09+vec2(seconds*.021,-seconds*.014)).rg-texture(field,at*.13-vec2(seconds*.017,seconds*.009)).rg;
   float boil=smoothstep(.55,1.,phase)*(1.-smoothstep(0.,R*.7,r));
   vec3 wn=normalize(vec3(ripple.x*(.10+.5*boil),1.,ripple.y*(.10+.5*boil)));
   vec3 ray=reflect(-V,wn);ray.y=max(.03,ray.y);
   float f2=.02+.98*pow(1.-max(0.,dot(V,wn)),5.);
   water=mix(water,skyColor(ray,visibility),f2);
   col=mix(col,water,smoothstep(edge,edge-.35,r));
   col=mix(col,illuminate(vec3(.66,.66,.62),.7,visibility),smoothstep(edge-.55,edge-.1,r)*.35*fine.g);
 }
 alpha=1.-smoothstep(A*.72,A,r+wob*3.+(fine.r-.5)*4.);
 vec3 E=headLight(pos,n,.08);
 col=haze(col,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(col,E*.2*airTransmit),alpha);
}`;

// 喷发：每颗水团按自己的出发时刻走抛物线，回落时散成雾随风飘。
const jetVertex = `
attribute vec4 spray;uniform float seconds,wind,phase,span;
varying vec2 st;varying float fade,seed;
void main(){
 seed=spray.x;st=uv;
 float t=phase*span-spray.y*1.25;
 float life=spray.z>.5?5.5:3.4;
 float k=clamp(t/life,0.,1.);
 float up=(spray.z>.5?12.:20.)+spray.w*(spray.z>.5?12.:17.);
 float ang=spray.x*6.28318,spread=(spray.z>.5?.6:.18)+fract(spray.x*17.)*(spray.z>.5?3.4:.9);
 float h=spray.z>.5?up*(1.-exp(-k*3.2))*(1.-.35*k*k):up*4.*k*(1.-k)*1.1+up*.12*k;
 vec3 p=vec3(cos(ang)*spread*(.3+k*2.),max(.1,h),sin(ang)*spread*(.3+k*2.));
 p.x+=k*k*(2.+14.*wind)*(spray.z>.5?1.5:.5);
 float size=spray.z>.5?1.6+k*7.:.55+k*2.4+fract(spray.x*31.)*.7;
 fade=t<0.||t>life?0.:smoothstep(0.,.07,k)*(1.-smoothstep(.55,1.,k))*(spray.z>.5?.22:.9);
 vec4 eye=modelViewMatrix*vec4(p,1.);
 eye.xy+=position.xy*size*vec2(spray.z>.5?1.:.8,spray.z>.5?1.:1.5);
 gl_Position=projectionMatrix*eye;
}`;
const jetFragment = airGLSL + `
varying vec2 st;varying float fade,seed;
void main(){
 if(fade<=0.)discard;
 vec2 q=(st-.5)*2.;
 float grain=texture2D(field,st*.8+seed*vec2(3.7,9.1)).r;
 float fine=texture2D(field,st*2.6+seed*vec2(7.3,2.9)+vec2(0.,seconds*.7)).g;
 float alpha=(1.-smoothstep(.15,1.,length(q)+(.5-grain)*.9+(.5-fine)*.55))*fade;
 vec3 lit=mix(vec3(.30,.36,.45),vec3(1.05,1.05,1.04),.5+.5*q.y*.6+.25*grain)*(.12+.88*daylight)*(1.-.25*smoothstep(.5,.95,cloud));
 gl_FragColor=vec4(emitColor(lit),alpha);
}`;

// 硅华一层层薄壳：从池沿往外每一级低一截，级沿弯弯曲曲。着色器里用同一个式子描级沿。
const stepRun = 2.1, stepRise = .17, steps = 7;
const wander = (r, a) => 1.6 * Math.sin(a * 3 + r * .11) + .9 * Math.sin(a * 7 + 1.3 - r * .23) + .45 * Math.sin(a * 17 + r * .5);
function terrace(r, a, pool) {
  return stepRise * Math.max(0, steps - Math.max(0, Math.floor((r + wander(r, a) - pool - .6) / stepRun) + 1));
}
function mound(ground, x, y, pool, apron) {
  const rings = 130, turns = 144, position = [], index = [];
  const base = ground.height(x, y);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, r = apron * (t < .75 ? t * (pool + steps * stepRun + 4) / .75 / apron : (pool + steps * stepRun + 4) / apron + (t - .75) * 4 * (1 - (pool + steps * stepRun + 4) / apron));
    for (let j = 0; j < turns; j++) {
      const a = j / turns * Math.PI * 2, px = r * Math.cos(a), pz = r * Math.sin(a);
      position.push(px, ground.height(x + px, y - pz) + .07 + terrace(r, a, pool) - base, pz);
      if (i) {
        const k = (i - 1) * turns, n = (j + 1) % turns;
        index.push(k + j, k + turns + n, k + turns + j, k + j, k + n, k + turns + n);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return [g, base];
}

// 台地不让车开上去（画的壳丘比地面高）：沿最外一级摆一圈挡柱。
export function geyserSolids(ground, x, y, radius) {
  const out = [];
  for (const [px, py, pool] of geysers) {
    const rim = pool + steps * stepRun + 1;
    if (Math.abs(Math.hypot(px - x, py - y) - rim) > radius + 3) continue;
    const n = Math.ceil(rim * 6.2832 / 2.2);
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.2832, qx = px + rim * Math.cos(a), qy = py + rim * Math.sin(a);
      if (Math.hypot(qx - x, qy - y) > radius + 1.3) continue;
      const q = ground.roads.nearest(qx, qy, 14, {});
      if (!q || q.d - q.s.half > 3) out.push([qx, qy, 1.4, 1.2]);
    }
  }
  return out;
}

export function disc(ground, x, y, radius) {
  const rings = 26, turns = 72, position = [], index = [];
  const base = ground.height(x, y);
  for (let i = 0; i <= rings; i++) {
    const r = radius * (i / rings) ** 1.25;
    for (let j = 0; j < turns; j++) {
      const a = j / turns * Math.PI * 2, px = r * Math.cos(a), pz = r * Math.sin(a);
      position.push(px, ground.height(x + px, y - pz) + .07 - base, pz);
      if (i) {
        const k = (i - 1) * turns, n = (j + 1) % turns;
        index.push(k + j, k + turns + n, k + turns + j, k + j, k + n, k + turns + n);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return [g, base];
}

export function geyser(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const phase = { value: 0 }, span = { value: period };
  const rockMap = lazyMap('lava-rock');
  const basins = geysers.map(([x, y, pool, apron], i) => {
    const material = new T.ShaderMaterial({
      uniforms: { ...climate.u, pool: { value: new T.Vector3(pool, apron, i * .37) }, phase, rockMap },
      vertexShader: basinVertex, fragmentShader: basinFragment,
      transparent: true, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
    });
    const mesh = new T.Mesh(new T.BufferGeometry(), material);
    mesh.renderOrder = 1;
    root.add(mesh);
    return mesh;
  });
  const count = 620;
  const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const spray = new Float32Array(count * 4);
  const rnd = (i, k) => (Math.sin(i * 127.1 + k * 311.7) * 43758.5453 % 1 + 1) % 1;
  for (let i = 0; i < count; i++) spray.set([rnd(i, 1), rnd(i, 2) ** 1.6, i < 170 ? 1 : 0, rnd(i, 3) ** .6], i * 4);
  g.setAttribute('spray', new T.InstancedBufferAttribute(spray, 4));
  g.instanceCount = count;
  const jet = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: { ...climate.u, phase, span },
    vertexShader: jetVertex, fragmentShader: jetFragment, transparent: true, depthWrite: false,
  }));
  jet.frustumCulled = false;
  jet.renderOrder = 11;
  root.add(jet);
  // 喷前水面鼓起的蓝色水包。
  const bulge = new T.Mesh(new T.SphereGeometry(1, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), new T.ShaderMaterial({
    uniforms: climate.u, transparent: true, depthWrite: false,
    vertexShader: `varying vec3 n,pos;void main(){n=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: airGLSL + `varying vec3 n,pos;void main(){vec3 N=normalize(n),V=normalize(cameraPosition-pos);
 float f=pow(1.-max(0.,dot(N,V)),2.);
 vec3 c=mix(vec3(.03,.34,.48),vec3(.42,.72,.80),f)*(.2+.8*daylight);
 vec3 ray=reflect(-V,N);ray.y=abs(ray.y);c=mix(c,horizonColor(ray),.1+.5*f);
 gl_FragColor=vec4(emitColor(c),.82);}`,
  }));
  bulge.renderOrder = 9;
  root.add(bulge);
  // 台地上散落的硅华碎块。
  const chips = 3200;
  const stones = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `varying vec3 pos;void main(){vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: airGLSL + shadowGLSL + localSunlightGLSL + `varying vec3 pos;void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 float n=texture2D(field,pos.xz*.9+pos.y).a;
 vec3 c=mix(vec3(.33,.285,.22),vec3(.60,.55,.46),n);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.5,.85,abs(N.y))*.8);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),castVisibility(pos)*localSunlight(pos));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);}`,
  }), chips);
  stones.frustumCulled = false;
  root.add(stones);
  const stoneAt = (base) => {
    const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3();
    for (let i = 0; i < chips; i++) {
      const [px, py, pool, apron] = geysers[i % 3 === 2 ? 1 : 0];
      const a = rnd(i, 4) * Math.PI * 2, r = pool + .8 + (apron - pool) * rnd(i, 5) ** 1.7;
      const x = px + r * Math.cos(a), y = py + r * Math.sin(a);
      const size = .045 + .34 * rnd(i, 6) ** 5;
      e.set(rnd(i, 7) * .5, rnd(i, 8) * 6, rnd(i, 9) * .5);
      m.compose(p.set(x - geysers[0][0], ground.height(x, y) + .07 + terrace(r, a, pool) + size * .2 - base, geysers[0][1] - y),
        q.setFromEuler(e), s.set(size * 1.4, size * .65, size));
      stones.setMatrixAt(i, m);
    }
    stones.instanceMatrix.needsUpdate = true;
    stones.userData.base = base;
  };
  let key = '';
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - 437100, y - 424090) < 1800;
    if (!root.visible) return;
    rockMap.load();
    const next = ground.geo.version + ':' + Math.round(x / 400) + ':' + Math.round(y / 400);
    if (next !== key) {
      key = next;
      geysers.forEach(([px, py, , apron], i) => {
        const [geometry, base] = mound(ground, px, py, geysers[i][2], apron);
        basins[i].geometry.dispose();
        basins[i].geometry = geometry;
        basins[i].userData.base = base;
      });
      stoneAt(basins[0].userData.base);
    }
    stones.position.set(geysers[0][0] - ox, stones.userData.base, oy - geysers[0][1]);
    geysers.forEach(([px, py], i) => basins[i].position.set(px - ox, basins[i].userData.base, oy - py));
    // 喷发后安静一阵，末尾鼓包。
    const t = (climate.u.seconds.value + 3) % period / period;
    phase.value = t;
    const [px, py] = geysers[0], h = basins[0].userData.base + stepRise * steps;
    jet.position.set(px - ox, h + .1, oy - py);
    const swell = t > .93 ? Math.sin((t - .93) / .07 * Math.PI / 2) : t < .025 ? 1 - t / .025 : 0;
    bulge.visible = swell > .02;
    bulge.position.set(px - ox, h + .06, oy - py);
    bulge.scale.set(3.8 * (.55 + .45 * swell), 1.7 * swell, 3.8 * (.55 + .45 * swell));
  };
}
