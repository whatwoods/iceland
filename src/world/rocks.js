import { snowLightGLSL } from './frozen-ground.js';
import { atDetail } from '../quality.js';
import { rockWindow, overRoadbed } from './rock-window.js';
import { uploadInstances } from './planting-window.js';
import { tideFlat } from './stokksnes.js';
import { westLava } from './projection.js';
import { mossyLavaAt } from './volcanic-ground.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraRange, ditherPhase, cameraDiscard } from './camera-fade.js';
import { hash } from './meadow-plants.js';
import { junctionClearance } from './road-junction.js';
import { inParking } from './reynis-parking.js';
import { houses } from './settlement-data.js';
import content from '../generated/events.js';
import { onTrail } from './wild-trails.js';
import { lavaSolids } from './lava.js';
import { geyserSolids } from './geyser.js';
import { inRift, riftSolids } from './rift.js';
import { inLagoon, lagoonSolids, nearLagoon } from './lagoon.js';

// 野外赛的赛道两侧各留十米，不放石头。
const lanes = new Map(), LANE = 64;
for (const { points = [] } of content.events)
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], seg = [ax, ay, bx - ax, by - ay];
    for (let u = Math.floor((Math.min(ax, bx) - 12) / LANE); u <= (Math.max(ax, bx) + 12) / LANE; u++)
      for (let v = Math.floor((Math.min(ay, by) - 12) / LANE); v <= (Math.max(ay, by) + 12) / LANE; v++) {
        const k = u * 65536 + v;
        lanes.has(k) ? lanes.get(k).push(seg) : lanes.set(k, [seg]);
      }
  }
export const raced = (x, y, r) => (lanes.get(Math.floor(x / LANE) * 65536 + Math.floor(y / LANE)) || []).some(([ax, ay, dx, dy]) => {
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * t - x, ay + dy * t - y) < 10 + r;
});

const CELL = 6;
let scene; // 地形、道路和避让区，nearGround 建立时登记。
const found = new Map();
let foundVersion;

export function rockGround(ground, clear) { scene = { ground, clear }; found.clear(); }

// 一格最多一块。来源决定密度、大小和形状：崖脚的崩石、河滩圆石、熔岩块、冰碛、荒原上的散石。
function survey(i, j) {
  const { ground, clear } = scene, geo = ground.geo;
  const x = (i + hash(i, j, 501)) * CELL, y = (j + hash(i, j, 502)) * CELL, u = hash(i, j, 503);
  if (u > .62) return null;
  const type = geo.type(x, y);
  if (type < 3 || type === 8 || type === 9) return null;
  // 苔藓熔岩的露头由 lava.js 接手，不再逐块探查坡度与水域。
  if (mossyLavaAt(x,y) > .5) return null;
  const patch = .5 + .28*Math.sin(x*.031 + 1.7*Math.sin(y*.023)) + .22*Math.sin(y*.047 - x*.019);
  let chance, big, round = 0, moss = 0;
  const west = westLava(x, y);
  if (type === 3) { chance = .02 + .42*patch**3; big = .9; moss = west ? .75 : .12; }
  else if (type === 5) { chance = .05 + .34*patch**2; big = 1; moss = .85; }
  else if (type === 4) { chance = .10*Math.max(0, patch-.45); big = .5; round = 1; }
  else { chance = .004; big = .7; moss = .5; }
  const h = geo.base(x, y);
  // 水线以下和西角潮水漫过的平滩不放石头：水面盖住它们的脚，看着像漂在海上。
  if (type === 4 && h < .45 || h < 9 && tideFlat(x, y)) return null;
  if (u < .5 && h > 3) {
    // 上坡一侧有陡坎就是崩积；附近有水面就是河滩。
    let rise = 0, water = 0, slope = 0;
    for (const [a, b] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const up = geo.base(x + a*34, y + b*34) - h;
      rise = Math.max(rise, up);
      slope = Math.max(slope, Math.abs(geo.base(x + a*6, y + b*6) - h));
      if (type !== 7 && geo.type(x + a*42, y + b*42) === 1) water++;
    }
    if (slope > 5.2) return null;
    if (rise > 15) { chance = Math.max(chance, .20 + .30*patch*Math.min(1, (rise-15)/16)); big = 1.25; moss = Math.max(moss, type === 3 ? .3 : .55); }
    else if (water && type !== 5) { chance = Math.max(chance, .10 + .5*patch); big = .5; round = 1; moss *= .4; }
  }
  // 地热光地上没有散石，石锥由 hverir.js 摆。
  if (Math.hypot(x - 600700, y - 573300) < 700) return null;
  if (inRift(x, y, 0) || inLagoon(x, y, 1) || nearLagoon(x, y) || geo.type(x, y) === 1) return null;
  if (u > chance) return null;
  const f = u/chance, r = .30 + big*(.22*f + 1.05*f**6);
  const q = ground.roads.nearest(x, y, 14, {});
  if (q && (q.d - q.s.half < 3.6 + r || junctionClearance(ground.roads, q.s, x, y) < 3.6 + r)) return null;
  if (inParking(x, y) || raced(x, y, r) || clear(x, y, r)) return null;
  for (const [hx, hy, w, d] of houses(x, y, 40)) if (Math.hypot(hx - x, hy - y) < (w + d)*.6 + r + 2) return null;
  // [东, 北, 半径, 露出高度, 圆石, 苔量, 种子]
  const seed = hash(i, j, 507), riseOut = r*(round ? .72 : .95)*(.82 + .36*seed);
  return [x, y, r, riseOut >= .35 && onTrail(x, y, r) ? .14 : riseOut, round, moss*(.55 + .6*hash(i, j, 509)), seed];
}
function rockAt(i, j) {
  if (foundVersion !== scene.ground.geo.version || found.size > 9000) { found.clear(); foundVersion = scene.ground.geo.version; }
  const key = i*131072 + j;
  let rock = found.get(key);
  if (rock === undefined) found.set(key, rock = survey(i, j));
  return rock;
}
// 半径内的实心石头 [东, 北, 半径, 高]，画面和碰撞共用；与相机、画质无关。
export function solidRocks(x, y, radius = 2) {
  const rocks = [];
  if (!scene) return rocks;
  const reach = radius + 1.8;
  for (let j = Math.floor((y - reach)/CELL); j <= Math.floor((y + reach)/CELL); j++)
    for (let i = Math.floor((x - reach)/CELL); i <= Math.floor((x + reach)/CELL); i++) {
      const rock = rockAt(i, j);
      if (rock && Math.hypot(rock[0] - x, rock[1] - y) < radius + rock[2]) rocks.push(rock);
    }
  // 裂谷岩墙只挡车，画面在 rift.js。
  rocks.push(...riftSolids(x, y, radius));
  rocks.push(...geyserSolids(scene.ground, x, y, radius));
  rocks.push(...lagoonSolids(scene.ground, x, y, radius));
  rocks.push(...lavaSolids(scene.ground, scene.clear, x, y, radius));
  return rocks;
}

// 球面取样的凸多面体：平面切出棱角，圆石只留轻微起伏。
export function stoneShape(round, detail, seed = 0) {
  const g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new T.Vector3(), planes = [];
  for (let i = 0; i < (round ? 0 : 10); i++) {
    const a = i*2.39996 + hash(i, seed, 61), h = 1 - 2*(i + .5)/10;
    planes.push([new T.Vector3(Math.cos(a)*Math.sqrt(1 - h*h), h, Math.sin(a)*Math.sqrt(1 - h*h)), .52 + .36*hash(i, seed, 67)]);
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const [n, d] of planes) { const c = v.dot(n); if (c > 0) r = Math.min(r, d/c); }
    r *= round ? .90 + .07*Math.sin(v.x*2.7 + seed) + .05*Math.sin(v.y*3.1 + v.z*2.2) : 1 + .035*Math.sin(v.x*9 + v.y*7)*Math.sin(v.z*8 - v.y*5);
    p.setXYZ(i, v.x*r, v.y*r, v.z*r);
  }
  if (round) { const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } }
  else if (detail >= 1) {
    // 大块玄武岩在接近相邻切面处逐渐折向另一面，保留粗棱，避免整块三角形同时反光。
    const n = g.attributes.normal, axis = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      axis.copy(v).multiplyScalar(.14);
      for (const [face, offset] of planes) {
        const d = Math.max(0, v.dot(face) / offset), d2 = d*d, d4 = d2*d2, d8 = d4*d4;
        axis.addScaledVector(face, d8*d8);
      }
      axis.normalize();
      n.setXYZ(i, axis.x, axis.y, axis.z);
    }
  } else g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

// 石面：灰岩的细颗粒、气孔和裂纹，顶上积苔，贴地一圈压暗。取图三次。
export const stoneFragment = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `
uniform highp sampler2DArray photoGround;uniform float cameraRange,ditherPhase;
varying vec3 pos,norm;varying vec4 trait;varying float above;
#ifdef BOULDER
 varying vec2 rockUV;
#else
 varying vec3 body,bodyN;
#endif
void main(){
 ${cameraDiscard}
 vec3 N=normalize(norm);
 #ifdef BOULDER
 vec2 st=rockUV,dx=dFdx(rockUV),dy=dFdy(rockUV);
 #else
 vec3 w=abs(bodyN);
 vec2 st=w.x>max(w.y,w.z)?body.zy:w.y>w.z?body.xz:body.xy;
 vec2 dx=dFdx(body.xy+body.zz),dy=dFdy(body.xy+body.zz);
 #endif
 vec2 at=st+trait.z*vec2(7.3,3.1);
 vec4 wear=textureGrad(field,at*.17,dx*.17,dy*.17);
 #ifdef BOULDER
 // 岩砂贴图把高度存在透明度通道的后半段，和原色一起给出明暗与法线起伏。
 vec4 basalt=textureGrad(photoGround,vec3(at*.24,2.),dx*.24,dy*.24);
 float fine=basalt.a-.45+.20*basalt.g;
 #else
 float fine=dot(textureGrad(photoGround,vec3(at*.55,11.),dx*.55,dy*.55).rgb,vec3(.33));
 #endif
 vec3 moss=textureGrad(photoGround,vec3(at*.46,0.),dx*.46,dy*.46).rgb;
 vec3 tone=mix(vec3(.27,.267,.26),vec3(.46,.445,.415),fract(trait.z*5.7)*.62+.30*trait.x);
 float crack=1.-smoothstep(.02,.16,wear.g);
 vec3 c=tone*(.56+1.05*fine)*(.80+.42*wear.r)*(1.-.42*crack*(1.-trait.x));
 c=mix(c,vec3(.57,.575,.53),.55*smoothstep(.70,.82,wear.b*.35+wear.r*.75)*(1.-trait.x*.6));
 // 雪沿背风侧堆到石腰，融化时露出贴地的苔根。
 float bank=1.-smoothstep(.04,.42,above+.21*(wear.a-.5)+.11*N.x);
 float up=N.y+.52*bank+.55*(wear.r-.5)+.30*(moss.g-.4);
 float cover=trait.y*smoothstep(.92-.85*trait.y,1.20-.62*trait.y,up);
 c=mix(c,mix(vec3(.32,.36,.255),vec3(.52,.55,.41),wear.a)*(.42+1.35*moss.g)*mix(vec3(1.),vec3(1.05,.92,.79),autumn*.5),cover);
 float snowed=winter*max(bank,smoothstep(.16,.61,N.y+.42*(wear.r-.5)+.23*(fine-.45)+.2*above));
 c=mix(c,vec3(.84,.87,.9),snowed);
 c*=1.-wetness*.34*(1.-winter);
 float relief=fine*.55+wear.r*.25;
 vec3 q=dFdx(pos),s=dFdy(pos);
 vec3 bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 N=normalize(N-clamp(bump*sign(area)*.10/max(abs(area),1e-5),vec3(-.4),vec3(.4))*(1.-smoothstep(12.,40.,length(pos-cameraPosition))));
 #ifdef BOULDER
 float contact=mix(.32,1.,smoothstep(-.07,.47,above+.21*(fine-.4)+.14*(wear.r-.5)));
 #else
 float contact=mix(.34,1.,smoothstep(-.03,.55,above));
 #endif
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
 float diffuse=max(0.,dot(N,sun));
 vec3 lit=illuminate(c,diffuse,visibility);
 // 朝下的面只剩地面反光。
 lit*=mix(.66,1.,clamp(N.y*.62+.55,0.,1.))*mix(contact,1.,.35*diffuse);
 vec3 snowN=normalize(mix(N,vec3(0.,1.,0.),.35+.54*bank));
 lit=mix(lit,snowLight(vec3(.93,.925,.91),lit,snowN,visibility,.85+.15*bank),snowed);
 vec3 V=normalize(cameraPosition-pos);
 lit+=horizonColor(reflect(-V,N))*wetness*(1.-winter)*(1.-cover)*(.05+.35*pow(1.-clamp(dot(N,V),0.,1.),4.));
 vec3 E=headLight(pos,N,.05);
 lit=haze(lit,-V,length(pos-cameraPosition),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(lampBase)*E*airTransmit),1.);
}`;

// 碎石共用落点、坡向和入场进度，沿坡面向背光侧拖出软影。
export function pebbleShadows(stones) {
  const attrs = stones.geometry.attributes, centers = attrs.stoneCenter;
  const g = new T.BufferGeometry(), points = [], anchors = [], indices = [];
  for (let i = 0; i < centers.count; i++) {
    const x = centers.getX(i), z = centers.getY(i), r = centers.getZ(i);
    if (i && x === centers.getX(i-1) && z === centers.getY(i-1)) continue;
    const k = points.length / 3;
    points.push(-1,0,-1, -1,0,1, 1,0,1, 1,0,-1);
    for (let j = 0; j < 4; j++) anchors.push(x,z,r);
    indices.push(k,k+1,k+2,k,k+2,k+3);
  }
  g.setIndex(indices);
  g.setAttribute('position', new T.Float32BufferAttribute(points,3));
  g.setAttribute('stoneCenter', new T.Float32BufferAttribute(anchors,3));
  for (const key of ['cover','groundLift','entering']) g.setAttribute(key,attrs[key]);
  const shade = new T.InstancedMesh(g, new T.ShaderMaterial({
    uniforms: stones.material.uniforms, transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-4,
    vertexShader: `attribute vec4 cover,groundLift;attribute vec3 stoneCenter;attribute float entering;
uniform vec2 eye,offset;uniform float reach,daylight,cloud;uniform vec3 sun;
varying vec2 q;varying float tail,beam;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float fade=(1.-smoothstep(reach*.72,reach,length(ctr.xz-eye)))*(1.-entering);
 float keep=step(fract(stoneCenter.z*917.+cover.z*13.),cover.w);
 if(keep*fade<.02){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec2 anchor=stoneCenter.xy/1.8+.5;
 vec3 p=ctr+m*vec3(stoneCenter.x,0.,stoneCenter.y);
 p.y+=mix(mix(groundLift.x,groundLift.y,anchor.x),mix(groundLift.z,groundLift.w,anchor.x),anchor.y);
 vec2 rise=vec2(mix(groundLift.y-groundLift.x,groundLift.w-groundLift.z,anchor.y),
                mix(groundLift.z-groundLift.x,groundLift.w-groundLift.y,anchor.x));
 vec3 up=normalize(m*vec3(-rise.x,1.8,-rise.y));
 float facing=dot(up,sun);
 vec3 away=up*facing-sun;
 float slope=length(away);
 away=slope>.001?away/slope:normalize(m[2]);
 beam=daylight*(1.-cloud)*smoothstep(.015,.16,facing);
 tail=min(3.2,.53*slope/max(.08,facing));
 q=position.xz*1.45;
 q.y+=(1.+position.z)*.5*tail;
 p+=(cross(up,away)*q.x+away*q.y)*stoneCenter.z*fade*cover.x;
 p.xz+=offset;p.y+=.008;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
    fragmentShader: `varying vec2 q;varying float tail,beam;
void main(){
 float foot=1.-smoothstep(.20,1.42,length(q));
 vec2 d=q-vec2(0.,clamp(q.y,0.,tail));
 float penumbra=1.-smoothstep(.15,1.08,length(d));
 gl_FragColor=vec4(.012,.018,.026,.46*foot+.42*penumbra*beam);
}`,
  }), stones.instanceMatrix.count);
  shade.instanceMatrix = stones.instanceMatrix;
  shade.frustumCulled = false;
  shade.boundingSphere = stones.geometry.boundingSphere;
  shade.onBeforeRender = () => { shade.count = stones.count; };
  stones.add(shade);
}

const capacity = 1350;
export function solidStones(root, climate) {
  const uniforms = { ...climate.u, cameraRange, ditherPhase, eye: { value: new T.Vector2() }, reach: { value: 120 } };
  const material = new T.ShaderMaterial({
    uniforms, defines: { BOULDER: 1 },
    vertexShader: `attribute vec4 rockTrait;attribute vec2 rockBed,rockRange;uniform vec2 eye;
varying vec3 pos,norm;varying vec2 rockUV;varying vec4 trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float size=length(m[1]),fade=1.-smoothstep(rockRange.x,rockRange.y,length(ctr.xz-eye));
 // 岩脚贴入地形，按落地高度外展，保留岩冠轮廓。
 vec3 point=m*position;
 float foot=(1.-smoothstep(-.08,.56,(ctr.y-rockBed.x+point.y)/size))*(1.-.6*rockTrait.x);
 point.xz*=1.+.24*foot;
 point.y-=size*.25*foot;
 vec3 p=point*fade+ctr;p.y+=(rockBed.x-.06-ctr.y)*(1.-fade);
 // 从岩顶向下连续展开纹理，限制埋地一侧的拉伸。用相对中心的向量，不随浮动原点或远景收拢而滑动。
 vec3 dir=normalize(point);
 rockUV=dir.xz*(size/max(.35,.68+.5*dir.y));trait=rockTrait;
 norm=m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 above=(p.y-rockBed.x)/max(.12,rockBed.y);
 vec4 wp=modelMatrix*vec4(p,1.);pos=wp.xyz;
 gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader: stoneFragment,
  });
  const shapes = [0, 1].map((round) => {
    const g = stoneShape(round, 2, 4);
    g.setAttribute('rockTrait', new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4));
    g.setAttribute('rockRange', new T.InstancedBufferAttribute(new Float32Array(capacity*2), 2));
    g.setAttribute('rockBed', new T.InstancedBufferAttribute(new Float32Array(capacity*2), 2));
    const m = new T.InstancedMesh(g, material, capacity);
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = true;
    root.add(m);
    return m;
  });
  // 石脚的接触暗部：一张贴着坡面的软圆片。
  const disc = new T.CircleGeometry(1, 14).rotateX(-Math.PI/2);
  const dark = new T.InstancedMesh(disc, new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: `varying vec2 at,gritUV;varying float strength;uniform vec2 eye;uniform float reach;
void main(){at=position.xz;vec3 c=instanceMatrix[3].xyz;gritUV=at*length(instanceMatrix[0].xyz)*.73+fract(c.xz*.25);
 strength=1.-smoothstep(reach*.5,reach*.8,length(c.xz-eye));
gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 at,gritUV;varying float strength;uniform float winter;uniform highp sampler2DArray photoGround;
void main(){
 // 碎屑层贴坡，外沿跟随岩砂颗粒破开。
 vec4 grit=texture(photoGround,vec3(gritUV,2.));
 float r=dot(at,at)*(.62+.87*grit.g);
 float gritBed=smoothstep(.39,.63,grit.a)*(1.-smoothstep(.19,.89,r))*(1.-winter);
 // 遮蔽只削弱原地表的光，不把未受光的碎石贴图叠到暗砂上。
 float contact=.54*(1.-smoothstep(.12,.48,r))+.23*(1.-smoothstep(.10,.91,r));
 gl_FragColor=vec4(0.,0.,0.,strength*((1.-.27*winter)*contact+.16*gritBed));
}`,
  }), capacity*2);
  dark.count = 0;
  dark.frustumCulled = false;
  dark.renderOrder = 1;
  root.add(dark);
  const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
  const up = new T.Vector3(0, 1, 0), tilt = new T.Vector3(), sphere = new T.Sphere();
  let height, terrain, originX, originY;
  function plant(i, j) {
    const rock = rockAt(i, j);
    if (!rock) return;
    const [px, py, size, high, round, moss, seed] = rock;
    // 不把生成时相机的远景网格间距、浮动原点烤进石头。车开近时仍是同一块。
    const bed = height(px, py, px, py, tilt);
    euler.set(seed*17.1, seed*41.3, seed*29.7);
    const form = new T.Matrix4().compose(
      at.set(0, bed + high - size*(round ? .62 : .72), 0),
      spin.setFromEuler(round ? euler.set(.2*seed, seed*41.3, .2) : euler),
      scale.set(size*(1.05 + .25*seed), size*(round ? .66 : .86), size*(.9 + .2*((seed*7) % 1))));
    return { px, py, size, high, round, moss, seed, bed, form, fine: overRoadbed(terrain, px, py), nx: tilt.x, ny: tilt.y, nz: tilt.z };
  }
  const tiles = rockWindow(CELL, 4, 'rocks', 1.5, plant);
  const displayed = [[], []], shadows = [];
  let drawnX, drawnY;
  // 低配机器赶不上生成时，取最内圈的 4×4 个候选点，和物理共用已查过的样本。
  function protect(tile) {
    for (let j = tile.j; j < tile.j+4; ++j) for (let i = tile.i; i < tile.i+4; ++i) {
      const s = plant(i,j);
      if (s) tile.items.push(s);
    }
    tile.entered = undefined;
    tile.ready = true;
  }
  return {
    update(x, y, ox, oy, tier, ground, jobs, sample) {
      height = sample;
      terrain = ground;
      originX = ox; originY = oy;
      uniforms.eye.value.set(x - ox, oy - y);
      const level = climate.u.sceneryLevel?.value ?? tier;
      uniforms.reach.value = atDetail(level,96,136,178);
      // 升档先备好外圈，降档等到过渡结束再允许回收。
      tiles.update(x,y,atDetail(Math.ceil(Math.max(level,tier)),96,136,178),ground.geo,jobs,climate.u.seconds?.value);
    },
    cull(frustum) {
      const eye = uniforms.eye.value, reach = uniforms.reach.value;
      const moved = drawnX !== originX || drawnY !== originY, moving = tiles.moving;
      drawnX = originX; drawnY = originY;
      let changed = 0, fading = 0, shadowChanged = false;
      for (const m of shapes) m.count = 0;
      dark.count = 0;
      for (const tile of tiles.visible) {
        if (moving && !tile.ready && !tile.items.length &&
            (tile.x-originX-eye.x)**2 + (originY-tile.y-eye.y)**2 < 76*76) protect(tile);
        if (!tile.items.length) continue;
        const progress = tiles.opening(tile);
        for (const s of tile.items) {
          const x = s.px - originX, z = originY - s.py, d2 = (x - eye.x)**2 + (z - eye.y)**2;
          const end = reach*(.78 + .14*Math.min(s.size,1) + .08*s.seed);
          if (d2 > end*end) continue;
          const corrected = !s.fine && overRoadbed(terrain, s.px, s.py);
          if (corrected) {
            const h = height(s.px, s.py, s.px, s.py, tilt);
            s.form.elements[13] += h - s.bed;
            s.bed = h;
            s.nx = tilt.x; s.ny = tilt.y; s.nz = tilt.z;
            s.fine = true;
          }
          const m = shapes[s.round], i = m.count;
          sphere.center.set(x, s.form.elements[13], z);
          // 车旁的石头在画面外也要投影。
          sphere.radius = s.size*1.5 + 6;
          if (i >= capacity || !frustum.intersectsSphere(sphere)) continue;
          m.count++;
          // 地形重建会产生新实例。同一实例只有路床补齐和换原点时会移动。
          const a = m.geometry.attributes, prior = displayed[s.round], bit = 1 << s.round;
          if (moved || corrected || prior[i] !== s) {
            prior[i] = s;
            changed |= bit;
            s.form.setPosition(sphere.center).toArray(m.instanceMatrix.array, i*16);
            a.rockTrait.setXYZ(i, s.round, s.moss, s.seed);
            a.rockBed.setXY(i, s.bed, s.high);
          }
          const start = end*.56;
          const delay = progress >= end-start ? 0 :
            Math.max(0, end - Math.sqrt(d2) - progress*(end-start)/27);
          if (a.rockRange.getX(i) !== Math.fround(start-delay) || a.rockRange.getY(i) !== Math.fround(end-delay)) {
            fading |= bit;
            a.rockRange.setXY(i, start-delay, end-delay);
          }
          if (d2 > reach*reach*.64) continue;
          const k = dark.count++;
          const shadow = delay > 0 ? T.MathUtils.smoothstep(progress,0,27) : 1;
          if (!moved && !corrected && shadow === 1 && shadows[k] === s) continue;
          shadows[k] = shadow === 1 ? s : null;
          shadowChanged = true;
          spin.setFromUnitVectors(up, tilt.set(s.nx, s.ny, s.nz));
          matrix.compose(at.set(x, s.bed + .03, z), spin, scale.setScalar(s.size*1.75*shadow));
          matrix.toArray(dark.instanceMatrix.array, k*16);
        }
      }
      for (let i = 0; i < shapes.length; i++) {
        const m = shapes[i], a = m.geometry.attributes, bit = 1 << i;
        displayed[i].length = m.count;
        if ((changed & bit) || m.instanceMatrix.updateRanges.length) {
          uploadInstances(m.instanceMatrix, m.count);
          uploadInstances(a.rockTrait, m.count);
          uploadInstances(a.rockBed, m.count);
        }
        if (((changed | fading) & bit) || a.rockRange.updateRanges.length) uploadInstances(a.rockRange, m.count);
        m.visible = m.count > 0;
      }
      shadows.length = dark.count;
      if (shadowChanged || dark.instanceMatrix.updateRanges.length) uploadInstances(dark.instanceMatrix, dark.count);
      dark.visible = dark.count > 0;
    },
  };
}
