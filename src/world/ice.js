import * as T from 'three';
import { project, convergence } from './projection.js';
import sites from '../../docs/data/landmarks.json';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { hash } from './meadow-plants.js';

export const lagoon = project(64.064, -16.208);

// 共点的二十面体细分球，每块冰的棱面在顶点着色器里按编号现切，两百块没有重样的。
function ball(detail) {
  const raw = new T.IcosahedronGeometry(1, detail).attributes.position, seen = new Map(), points = [], index = [];
  for (let i = 0; i < raw.count; i++) {
    const key = [raw.getX(i), raw.getY(i), raw.getZ(i)].map((v) => Math.round(v * 4096)).join();
    if (!seen.has(key)) {
      seen.set(key, points.length / 3);
      points.push(raw.getX(i), raw.getY(i), raw.getZ(i));
    }
    index.push(seen.get(key));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  return g;
}
const vertexShader = `varying vec3 n,p,c,seed;varying float thickness,above;uniform float seconds,drifting;uniform sampler2D field;
float shard(float k){return fract(sin(k*12.9898+float(gl_InstanceID)*4.1414+drifting*7.)*43758.547);}
vec3 carve(vec3 d){
 float sum=0.;
 for(int i=0;i<8;i++){
  float k=float(i),a=k*2.399+shard(k)*1.3,y=i==0?.95:mix(-.35,.62,shard(k+9.));
  vec3 face=normalize(vec3(cos(a)*(i==0?.25:1.),y,sin(a)*(i==0?.25:1.)));
  float cut=max(0.,dot(d,face)/mix(.56,1.02,shard(k+21.)));
  cut*=cut;cut*=cut;sum+=cut*cut*cut;
 }
 float r=pow(sum+.012,-1./12.);
 vec4 lump=textureLod(field,d.xz*.21+d.y*.17+seed.xy,1.),fine=textureLod(field,d.zy*.71+d.x*.33+seed.yz,1.);
 r*=.86+.42*(lump.r-.5)+.15*(fine.r-.5);
 vec3 q=d*r;
 // 水线一圈被湖水啃进去，上面留出冰檐。
 float lick=(q.y-.20)*4.6;q.xz*=1.-drifting*.20*exp(-lick*lick);
 return q;
}
void main(){
 seed=fract((17.+float(gl_InstanceID))*vec3(.618034,.754878,.569840));
 vec3 d=normalize(position),t=normalize(cross(d,abs(d.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.))),b=cross(d,t);
 c=carve(d);
 vec3 e1=carve(normalize(d+t*.055))-c,e2=carve(normalize(d+b*.055))-c;
 vec3 scales=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 vec3 bent=normalize(cross(e1,e2));bent*=sign(dot(bent,d));
 n=normalize(mat3(instanceMatrix)*(bent/(scales*scales)));
 thickness=min(scales.y,sqrt(scales.x*scales.z));
 vec4 at=instanceMatrix*vec4(c,1.);above=at.y-instanceMatrix[3].y;
 p=(modelMatrix*at).xyz;
 p.x+=drifting*1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=drifting*1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

const fragmentShader = airGLSL + localSunlightGLSL + `uniform sampler2D icePhoto;uniform float drifting;
varying vec3 n,p,c,seed;varying float thickness,above;
vec3 scan(vec2 uv){return textureGrad(icePhoto,(vec2(1,0)+.012+.976*fract(uv))*.5,dFdx(uv)*.488,dFdy(uv)*.488).rgb;}
void main(){
 vec3 N=normalize(n),V=normalize(cameraPosition-p);
 float size=max(.6,thickness),dist=length(p-cameraPosition);
 vec3 m=c*size;
 vec3 w=N*N;w/=w.x+w.y+w.z;
 vec3 skin=scan(m.zy*.31+seed.xy)*w.x+scan(m.xz*.31+seed.yz)*w.y+scan(m.xy*.31+seed.zx)*w.z;
 vec4 broad=texture2D(field,m.xy*.045+m.z*.037+seed.xy),grain=texture2D(field,m.xz*.19+m.y*.13+seed.yz);
 vec2 dimple=(vec2(texture2D(field,m.xy*.33+m.z*.2).a,texture2D(field,m.zy*.33+m.x*.2).a)-.5)*.55;
 N=normalize(N+vec3(dimple.x,(skin.g-.5)*.5,dimple.y)*(1.-smoothstep(60.,400.,dist)));
 float facing=clamp(dot(N,V),0.,1.),rim=pow(1.-facing,4.);
 float sunlight=localSunlight(p),through=max(0.,dot(-V,sun));
 // 灰带：火山灰层夹在冰里，倾斜、断续，有些冰块整面都脏。
 float tilt=dot(c,normalize(vec3(seed.x-.5,1.1,seed.z-.5)))+.13*(broad.r-.5)+.05*(grain.r-.5);
 float layer=abs(fract(tilt*(2.2+3.*seed.x)+seed.y)-.5);
 float dirty=smoothstep(.52,.80,seed.z+.12*(broad.a-.5));
 float ash=(1.-smoothstep(.02,.05+.17*dirty*grain.a,layer))*smoothstep(.34,.60,broad.a+.30*dirty)*mix(.35,1.,dirty);
 vec3 lit;
 if(drifting>.5){
  // 顶面风化成白霜，侧面和冰檐底下透出致密的蓝。
  float frost=smoothstep(.12,.62,N.y+.55*(broad.r-.5)+.35*(skin.g-.5));
  float shade=smoothstep(.85,.0,above/size)*.5+.5*smoothstep(.35,-.45,N.y);
  vec3 blue=mix(vec3(.50,.80,.86),vec3(.10,.44,.60),clamp(.18+.75*shade+.5*(broad.a-.5),0.,1.));
  vec3 ice=mix(blue*(.72+.55*skin.g),vec3(.86,.915,.93)*(.80+.30*skin.g),frost*.94);
  ice=mix(ice,vec3(.085,.088,.09)*(.7+.9*grain.r),ash*.88);
  float wet=1.-smoothstep(.0,.10,above);
  ice*=1.-.30*wet;
  lit=illuminate(ice,clamp(.22+.78*dot(N,sun),0.,1.),sunlight);
  // 光在冰里绕过来：背光面不发黑。
  lit+=vec3(.08,.34,.42)*(1.-frost)*(1.-ash)*daylight*(.20+.62*through*through*sunlight)*(.6+.8*skin.b);
  vec3 R=reflect(-V,N);
  lit=mix(lit,horizonColor(R),(.03+.5*rim)*(1.-frost)*(1.-ash));
 }else{
  // 沙滩上的冰被浪磨得像玻璃：往里看是折过去的天和黑沙，裂纹和气泡发白。
  vec3 T=refract(-V,N,.763),B=refract(-V,normalize(N+.45*vec3(broad.r-.5,grain.a-.5,broad.a-.5)),.763);
  vec3 sand=vec3(.035,.045,.05)*(.2+.8*daylight);
  vec3 behind=mix(sand,horizonColor(normalize(vec3(B.x,abs(B.y)+.05,B.z))),smoothstep(-.42,.10,B.y));
  float path=size*(.35+.65*facing)*(.8+.5*broad.r);
  vec3 absorb=exp(-vec3(.80,.22,.13)*path*.9);
  float crack=1.-smoothstep(.0,.045+fwidth(tilt),abs(dot(c,vec3(.72+seed.x,.31,-.46))+(broad.r-.5)*.5+seed.y-.55));
  float bubble=smoothstep(.50,.78,.55*broad.a+.45*skin.g);
  float frost=clamp(.80*bubble+.65*crack*grain.a+.55*smoothstep(.35,.95,N.y)+.10,0.,1.);
  lit=behind*absorb+vec3(.10,.30,.36)*(1.-absorb.r)*daylight*(.35+.9*through*sunlight);
  lit=mix(lit,illuminate(vec3(.74,.85,.88),clamp(.3+.7*dot(N,sun),0.,1.),sunlight),frost*.86);
  lit=mix(lit,illuminate(vec3(.07),.4,sunlight),ash*dirty*.5);
  lit=mix(lit,horizonColor(reflect(-V,N)),.03+.75*rim);
 }
 float glint=max(0.,dot(sun,reflect(-V,N)));glint*=glint;glint*=glint;glint*=glint;glint*=glint;
 lit+=vec3(1.,.94,.84)*(drifting>.5?.22:.75)*glint*glint*daylight*sunlight*(1.-ash)*(1.-cloud*.8);
 gl_FragColor=vec4(emitColor(haze(lit,-V,dist,p.y)),1.);}`;

// 水下的冰脚：贴着湖面画一圈透上来的青色，越往外越深。
const footVertex = `attribute float level;varying vec2 q;varying vec3 p;varying float k,big;uniform float seconds;
void main(){
 q=position.xz;k=fract(float(gl_InstanceID)*.618034);
 vec3 a=instanceMatrix[0].xyz,b=instanceMatrix[2].xyz;big=max(length(a),length(b));
 vec3 at=vec3(instanceMatrix[3].x,level+.05+.0012*float(gl_InstanceID%9),instanceMatrix[3].z)+vec3(a.x,0.,a.z)*q.x*1.75+vec3(b.x,0.,b.z)*q.y*1.75;
 p=(modelMatrix*vec4(at,1.)).xyz;
 p.x+=1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const footFragment = airGLSL + `varying vec2 q;varying vec3 p;varying float k,big;
void main(){
 vec3 V=normalize(cameraPosition-p);float dist=length(cameraPosition-p);
 vec2 ripple=texture2D(field,p.xz*.09+seconds*.02).ra-.5;
 float r=length(q+ripple*.16)+.30*(texture2D(field,normalize(q+.001)*.16+k*3.).r-.5);
 float a=(1.-smoothstep(.42,.98,r))*(1.-winter)*(1.-smoothstep(250.,700.,dist));
 a*=.80*(1.-pow(1.-clamp(V.y,0.,1.),5.))*(.35+.65*smoothstep(.02,.30,V.y));
 if(a<.01)discard;
 vec3 c=illuminate(mix(vec3(.30,.66,.70),vec3(.08,.32,.38),smoothstep(.35,.95,r)),.6,1.);
 gl_FragColor=vec4(emitColor(haze(c,-V,dist,p.y)),a);}`;

export function icebergs(scene, ground, climate) {
  const size = 218, beachSize = 116, g = ball(7), chunk = ball(5);
  const uniforms = { ...climate.u, drifting: { value: 1 }, icePhoto: { value: new T.TextureLoader().load('./tex/hero-surfaces.webp') } };
  const mat = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader });
  const m = new T.InstancedMesh(g, mat, size),
    d = new T.Object3D();
  const site = sites.find((s) => s.id === 'diamond-beach');
  const shore = project(site.lat, site.lon),
    angle = Math.PI - ((site.facing_deg - convergence(site.lon)) * Math.PI) / 180;
  const beachMat = new T.ShaderMaterial({ uniforms: { ...uniforms, drifting: { value: 0 } }, vertexShader, fragmentShader });
  const beach = new T.InstancedMesh(chunk, beachMat, beachSize);
  const level = new T.InstancedBufferAttribute(new Float32Array(size), 1);
  const disc = new T.CircleGeometry(1, 22).rotateX(-Math.PI / 2);
  disc.setAttribute('level', level);
  const foot = new T.InstancedMesh(disc, new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: footVertex, fragmentShader: footFragment, transparent: true, depthWrite: false,
  }), size);
  foot.instanceMatrix = m.instanceMatrix;
  foot.frustumCulled = false;
  m.layers.enable(3);
  beach.layers.enable(3);
  beach.count = 0;
  beach.frustumCulled = false;
  m.count = 0;
  m.frustumCulled = false;
  const eastBank = project(64.0492, -16.1809);
  function placeIce(x, y, s, j, alt) {
    d.position.set(x - lagoon[0], alt - s * 0.15, lagoon[1] - y);
    const breadth = hash(j, 7, 41);
    d.rotation.set((hash(j, 4, 2)-.5)*.57, j*2.4, (hash(j, 3, 3)-.5)*.68);
    d.scale.set(s*(.88+1.09*breadth), s*(.28+.81*hash(j, 4, 43)**1.5), s*(.72+.49*hash(j, 2, 71)));
    d.updateMatrix();
    level.setX(m.count, alt);
    m.setMatrixAt(m.count++, d.matrix);
  }
  for (let j = 0; j < 940 && m.count < size - 58; j++) {
    const x = lagoon[0] + (hash(j, 1, 3) - 0.5) * 3600,
      y = lagoon[1] + (hash(j, 6, 7) - 0.5) * 4400;
    if (ground.geo.type(x, y) !== 1) continue;
    const s = 1.5 + hash(j, 3, 2) ** 2 * 5.4;
    placeIce(x, y, s, j, ground.geo.coarseHeight(x, y));
  }
  const backgroundCount = m.count;
  let version;
  scene.add(m, beach, foot);
  let shoreVersion;
  return (x, y, ox, oy, on) => {
    beach.visible = on && Math.hypot(x - shore[0], y - shore[1]) < 1700;
    beach.position.set(shore[0] - ox, 0, oy - shore[1]);
    if (beach.visible && shoreVersion !== ground.geo.version) {
      shoreVersion = ground.geo.version;
      beach.count = 0;
      for (let i = 0; i < beachSize; i++) {
        const u = i < 60 ? 73 + (hash(i, 3, 1) - 0.5) * 74 : (hash(i, 3, 1) - 0.5) * 310;
        const v = i < 60 ? -72 + (hash(i, 4, 3) - 0.5) * 78 : (hash(i, 4, 3) - 0.5) * 146;
        const dx = u * Math.cos(angle) + v * Math.sin(angle),
          dy = u * Math.sin(angle) - v * Math.cos(angle);
        const r = 0.25 + hash(i, 2, 5) ** 3 * 2.1;
        d.position.set(dx, ground.geo.base(shore[0] + dx, shore[1] + dy), -dy);
        d.rotation.set(0.18 * Math.sin(i), i * 2.4, 0.21 * Math.cos(i));
        d.scale.set(r*(.83+.79*hash(i, 3, 41)), r*(.44+.51*hash(i, 4, 43)), r);
        d.updateMatrix();
        beach.setMatrixAt(beach.count++, d.matrix);
      }
      beach.instanceMatrix.needsUpdate = true;
    }
    m.position.set(lagoon[0] - ox, 0, oy - lagoon[1]);
    m.visible = on && Math.hypot(x - lagoon[0], y - lagoon[1]) < 16000;
    foot.position.copy(m.position);
    foot.visible = m.visible;
    if (!m.visible || version === ground.geo.version) return;
    version = ground.geo.version;
    m.count = backgroundCount;
    for (let j = 0; j < 58; j++) {
      const west = 22 + hash(j, 9, 5) ** 1.65 * 230,
        north = west * (0.23 + hash(j, 4, 7) * 1.6);
      const px = eastBank[0] - west,
        py = eastBank[1] + north,
        s = 0.95 + hash(j, 2, 8) ** 2 * 4.6;
      placeIce(px, py, s, j + 181, ground.geo.base(px, py));
    }
    foot.count = m.count;
    level.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
  };
}
