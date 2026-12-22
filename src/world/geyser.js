import * as T from 'three';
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
uniform vec3 pool;uniform float phase;
varying vec3 pos;varying vec2 at;
void main(){
 float R=pool.x,A=pool.y,r=length(at),a=atan(at.y,at.x);
 vec4 wide=texture(field,at*.012+pool.z),mid=texture(field,at*.055+wide.ra*.6),fine=texture(field,at*.31+mid.gb*.3);
 float wob=(mid.r-.5)*1.5+(fine.g-.5)*.5;
 float edge=R+wob*.45+.35*sin(a*5.+pool.z*9.)*.6;
 vec3 V=normalize(cameraPosition-pos);
 float dist=length(cameraPosition-pos);
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 n=vec3(0.,1.,0.);
 vec3 col;float alpha=1.;
 // 台地：壳层按到池心的距离分级，水往一侧流。
 float out_=smoothstep(R*1.6,A,r+wob*4.+(wide.g-.5)*14.);
 float step_=fract((r+mid.a*1.1+wide.r*2.)*.40);
 float lip=smoothstep(.72,.97,step_)*(1.-smoothstep(.97,1.,step_));
 float runoff=smoothstep(.66,.84,texture(field,vec2(a*.72+wide.a*.35,r*.012+pool.z)).r+.22*(mid.b-.5))*(1.-out_*.55);
 runoff*=smoothstep(edge+.2,edge+2.,r);
 vec3 crust=mix(vec3(.53,.50,.45),vec3(.36,.30,.235),smoothstep(.3,.75,mid.g+(wide.b-.5)*.8));
 crust=mix(crust,vec3(.66,.645,.60),(1.-smoothstep(edge+.5,edge+4.5,r))*.85+lip*.22);
 vec3 rust=mix(vec3(.30,.115,.055),vec3(.44,.25,.085),fine.r);
 crust=mix(crust,rust,smoothstep(.62,.84,wide.a*.6+mid.r*.55)*smoothstep(.18,.55,out_)*.75);
 // 翘起的壳板，板缝发黑。
 vec4 plate=texture(field,at*.075+vec2(mid.a,fine.r)*.035+pool.z);
 float crack=(1.-smoothstep(.02,.10,plate.g))*smoothstep(.35,.6,wide.a);
 crust*=1.-.42*crack*(1.-out_*.5);
 crust=mix(crust,vec3(.64,.62,.565),smoothstep(.45,.7,mid.a+.5*(wide.r-.5))*(1.-out_)*.6);
 crust=mix(crust,vec3(.25,.20,.14),smoothstep(.55,.95,out_)*smoothstep(.35,.7,mid.a));
 crust*=.70+.55*fine.a+.14*fine.g-.20*smoothstep(.55,.9,fine.b);
 float wet=max(runoff,1.-smoothstep(edge+.1,edge+1.4+mid.r,r));
 crust*=1.-wet*.34;
 float relief=lip*.03+fine.a*.05+mid.a*.07+smoothstep(.02,.16,plate.g)*.06;
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,n)*dFdx(relief)+cross(n,q)*dFdy(relief);
 float area=dot(q,cross(s,n));
 vec3 N=normalize(n-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.5),vec3(.5))*(1.-smoothstep(25.,90.,dist)));
 col=illuminate(crust,max(0.,dot(N,sun)),visibility);
 vec3 Rf=reflect(-V,n);
 float fres=.03+.97*pow(1.-max(0.,V.y),5.);
 col=mix(col,horizonColor(Rf)*.9,runoff*(.12+.75*fres)+wet*.08);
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
 float up=(spray.z>.5?11.:19.)+spray.w*(spray.z>.5?11.:16.);
 float ang=spray.x*6.28318,spread=(spray.z>.5?.6:.25)+fract(spray.x*17.)*(spray.z>.5?3.4:1.3);
 float h=spray.z>.5?up*(1.-exp(-k*3.2))*(1.-.35*k*k):up*4.*k*(1.-k)*1.1+up*.12*k;
 vec3 p=vec3(cos(ang)*spread*(.3+k*2.),max(.1,h),sin(ang)*spread*(.3+k*2.));
 p.x+=k*k*(2.+14.*wind)*(spray.z>.5?1.5:.5);
 float size=spray.z>.5?1.6+k*7.:.55+k*2.4+fract(spray.x*31.)*.7;
 fade=t<0.||t>life?0.:smoothstep(0.,.07,k)*(1.-smoothstep(.55,1.,k))*(spray.z>.5?.20:.55);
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
  const basins = geysers.map(([x, y, pool, apron], i) => {
    const material = new T.ShaderMaterial({
      uniforms: { ...climate.u, pool: { value: new T.Vector3(pool, apron, i * .37) }, phase },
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
 vec3 c=mix(vec3(.05,.30,.40),vec3(.45,.68,.72),f)*(.2+.8*daylight);
 vec3 ray=reflect(-V,N);ray.y=abs(ray.y);c=mix(c,horizonColor(ray),.1+.5*f);
 gl_FragColor=vec4(emitColor(c),.82);}`,
  }));
  bulge.renderOrder = 9;
  root.add(bulge);
  let key = '';
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - 437100, y - 424090) < 1800;
    if (!root.visible) return;
    const next = ground.geo.version + ':' + Math.round(x / 400) + ':' + Math.round(y / 400);
    if (next !== key) {
      key = next;
      geysers.forEach(([px, py, , apron], i) => {
        const [geometry, base] = disc(ground, px, py, apron);
        basins[i].geometry.dispose();
        basins[i].geometry = geometry;
        basins[i].userData.base = base;
      });
    }
    geysers.forEach(([px, py], i) => basins[i].position.set(px - ox, basins[i].userData.base, oy - py));
    // 喷发后安静一阵，末尾鼓包。
    const t = (climate.u.seconds.value + 3) % period / period;
    phase.value = t;
    const [px, py] = geysers[0], h = basins[0].userData.base;
    jet.position.set(px - ox, h + .1, oy - py);
    const swell = t > .93 ? Math.sin((t - .93) / .07 * Math.PI / 2) : t < .025 ? 1 - t / .025 : 0;
    bulge.visible = swell > .02;
    bulge.position.set(px - ox, h + .06, oy - py);
    bulge.scale.set(3.4 * (.55 + .45 * swell), 2.2 * swell, 3.4 * (.55 + .45 * swell));
  };
}
