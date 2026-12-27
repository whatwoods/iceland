import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { convergence, project } from './projection.js';
import { noise } from './site-mesh.js';
import { landformJobs } from './landform-jobs.js';
import { lazyMap } from './lava.js';
import { stoneShape } from './rocks.js';

// Almannagjá：竖向节理加水平断口的玄武岩乱柱墙，夹着草地和一条碎石步道。西墙高，东墙矮。
// 谷底和西侧陡坎在高程里压出来（tools/data/rift-floor.py）。u 向西北，v 沿裂谷向北东北。
const centre = project(64.2585, -21.1247);
const angle = Math.PI - (34 - convergence(-21.1247)) * Math.PI / 180;
const cs = Math.cos(angle), sn = Math.sin(angle);
const span = 520;
const meander = (z) => 3 * Math.sin(z * .035) + 1.4 * Math.sin(z * .093);
// 南端在西侧陡坎里多出一段折向坡后的岩柱，随坡顶逐渐降低。东侧保留原来的入口。
const half = 205, south = 21;
const westFace = (v) => -3 + meander(v) * .7 + 2.65 * (1 - T.MathUtils.smoothstep(v, -213, -182));
const eastFace = (v) => -28 + meander(v + 40) * .6;
const westHigh = (v) => 19 + 2.6 * Math.sin(v * .041) + 1.6 * Math.sin(v * .13 + 2);
const eastHigh = (v) => 10.5 + 2.4 * Math.sin(v * .057 + 1) + 1.3 * Math.sin(v * .17);
const ends = (v, side) => T.MathUtils.clamp(v < 0 && side > 0
  ? (half + south + v) / 48 : (half - Math.abs(v)) / 45, 0, 1);
const inValley = (v, r) => v > -half - south - r && v < half + r;
const local = (x, y) => {
  const dx = x - centre[0], dy = y - centre[1];
  return [cs * dx + sn * dy, sn * dx - cs * dy];
};
// 裂谷里不长苔垫。
export const inRift = (x, y, r) => {
  const [u, v] = local(x, y);
  return inValley(v, r) && u > -36 - r && u < 14 + r;
};
// 两面墙的实心柱，和石头一起交给碰撞：[东, 北, 半径, 高]。
export function riftSolids(x, y, radius) {
  const [u, v] = local(x, y), out = [];
  if (!inValley(v, radius) || u < -50 - radius || u > 20 + radius) return out;
  for (let k = Math.floor((v - radius) / 2.4); k <= Math.ceil((v + radius) / 2.4); k++) {
    const z = k * 2.4;
    for (const side of [1, -1]) {
      if (ends(z, side) < .25) continue;
      const a = side > 0 ? westFace(z) + 1.2 : eastFace(z) - 1.2;
      const px = centre[0] + cs * a + sn * z, py = centre[1] + sn * a - cs * z;
      if (Math.hypot(px - x, py - y) < radius + 1.8) out.push([px, py, 1.9, 8]);
    }
  }
  return out;
}

const vertex = `
attribute float shade;
varying vec3 pos,body;varying float tint;
void main(){body=position;tint=shade;vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

const fragment = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `
uniform float kind;uniform sampler2D rockMap;uniform float rockBlend;
varying vec3 pos,body;varying float tint;
void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 // 轴向投影以裂谷自身坐标为准。墙体与世界坐标夹角较大，混用会把竖缝拉成单色条。
 vec3 w=abs(cross(dFdx(body),dFdy(body)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 vec2 st=w.x>max(w.y,w.z)?body.zy:w.y>w.z?body.xz:body.xy;
 // 风积雪绕过岩柱，在步道上顺着谷地延伸。抑制草甸上裸露的高频碎石凹凸。
 float bed=kind>.5&&kind<2.5?winter:0.;
 vec2 driftUV=mat2(.964,.265,-.265,.964)*st;
 vec4 wide=texture(field,st*.043);
 vec4 mid=texture(field,mix(st*.19+wide.ra*.065,driftUV*vec2(.098,.043)+wide.ra*.038,bed));
 vec4 fine=texture(field,mix(st*.83,st*.31,bed));
 vec3 c;
 float dist=length(cameraPosition-pos),relief=fine.a*.04;
 // 灌木的叶片冬天落光。
 if(kind>2.5&&winter>.5)discard;
 if(kind<.5){
   vec3 rock=mix(vec3(.502),texture(rockMap,st*.23).rgb,rockBlend),grit=mix(vec3(.502),texture(rockMap,st*.97+.37).rgb,rockBlend);
   float tone=dot(rock,vec3(.3,.6,.1)),grain=dot(grit,vec3(.3,.6,.1));
   c=mix(vec3(.178,.168,.159),vec3(.345,.330,.293),smoothstep(.25,.75,wide.r+.35*(tint-.5)));
   c*=(.74+.50*tone+.55*grain)*(.80+.40*tint)*(.8+.4*mid.a);
   // 竖向节理：格子边纹沿高度拉长成缝；横向断口短一些。
   float joint=1.-smoothstep(.02,.13,texture(field,vec2(st.x*.34+mid.r*.05,st.y*.055)).g);
   float split=1.-smoothstep(.015,.09,texture(field,vec2(st.x*.09,st.y*.42+wide.a*.1)).g);
   float crack=max(joint,split*.7)*(1.-smoothstep(60.,160.,dist));
   c*=1.-.55*crack;
   // 灰白地衣斑和锈黄的渗痕。
   c=mix(c,vec3(.36,.36,.31)*(.7+.6*fine.r),smoothstep(.68,.80,mid.a*.65+mid.r*.45)*.75);
   c=mix(c,vec3(.27,.17,.08)*(.8+.4*fine.a),smoothstep(.74,.88,wide.a+.25*(mid.r-.5))*.6);
   float top=smoothstep(.55,.85,N.y+.8*(mid.r-.5));
   vec3 moss=mix(vec3(.095,.120,.038),vec3(.250,.265,.120),mid.a)*(.55+.9*fine.a);
   c=mix(c,moss,max(top,smoothstep(.76,.9,wide.a+.4*(mid.a-.5))*.7));
   relief=tone*.105+grain*.026+mid.r*.045-crack*.066;
 }else if(kind<1.5){
   // 步道：压实的碎石。
   c=mix(vec3(.215,.185,.150),vec3(.385,.345,.280),mid.r)*(.45+1.1*fine.a)*(.85+.3*fine.b);
   relief=fine.a*.018+mid.a*.016;
 }else if(kind<2.5){
   c=mix(vec3(.190,.270,.090),vec3(.405,.425,.165),smoothstep(.3,.75,wide.r+.4*(mid.a-.5)));
   c=mix(c,vec3(.300,.265,.135),smoothstep(.70,.88,mid.a+.3*(wide.a-.5))*.45)*(.55+.75*fine.a+.2*fine.b);
   relief=fine.a*.014+mid.a*.022;
 }else{
   // 墙脚的矮柳和桦丛。
   c=mix(vec3(.085,.135,.030),vec3(.215,.270,.060),tint)*(.65+.7*fine.a);
   c*=mix(vec3(1.),vec3(1.5,1.,.5),autumn*.8);
 }
 vec3 flatN=N;
 // 断口留雪，陡直节理和松脱的碎石透出。风纹沿连贯的局部坐标越过三角面边界。
 float weatherPatch=.40*wide.a+.35*mid.r+.25*fine.a;
 float snowed=winter*rockSnow(N.y,weatherPatch)*float(kind<2.5);
 float crust=.60+.36*smoothstep(.17,.67,weatherPatch+.35*(N.y-.5));
 snowed*=crust;
 relief=mix(relief,.006*wide.r+.010*mid.a+.001*fine.r,bed*smoothstep(.3,.9,snowed));
 vec3 drift=mix(vec3(.755,.782,.797),vec3(.885,.907,.91),weatherPatch);
 // 步道上的积雪被行人踩实，比两边的松雪略暗。
 if(kind>.5&&kind<1.5)drift*=vec3(.90,.923,.94)*(.94+.085*mid.r);
 c=mix(c,drift,snowed);
 c*=1.-wetness*.3*(1.-winter);
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 // 同时限制两个方向的坡度。逐轴截断会在细碎裂隙上留下两像素一格的黑点。
 float gain=sign(area)*inversesqrt(area*area+11.*dot(bump,bump)+1.e-14);
 N=normalize(N-bump*gain*(1.-smoothstep(25.,110.,dist)));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility)*mix(.82,1.06,clamp(N.y*.5+.6,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 lit=mix(lit,snowLight(drift,lit,normalize(mix(flatN,N,.25)),visibility,.88+.12*mid.a),snowed);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

// 顶点流：直接拼非索引三角形，面法线在片元里用导数求。
function stream(capacity = 3072) {
  let position = new Float32Array(capacity * 9), shade = new Float32Array(capacity * 3), vertices = 0;
  function point(p, t) {
    const i = vertices * 3;
    position[i] = p[0]; position[i + 1] = p[1]; position[i + 2] = p[2];
    shade[vertices++] = t;
  }
  return {
    get empty() { return vertices === 0; },
    tri(a, b, c, t) {
      if (vertices === shade.length) {
        const p = new Float32Array(position.length * 2), s = new Float32Array(shade.length * 2);
        p.set(position); s.set(shade);
        position = p; shade = s;
      }
      point(a, t); point(b, t); point(c, t);
    },
    geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(position.slice(0, vertices * 3), 3));
      g.setAttribute('shade', new T.BufferAttribute(shade.slice(0, vertices), 1));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// 一截棱柱：五到七边，上下两圈各自错位，顶面是斜断口。
// 向谷底的一排在侧面分格，抖动顶点，形成凿口、台阶和竖缝。同一点抖量相同，面与面不裂开。
function chunk(out, x, y0, y1, z, rx, rz, seed, tint, side) {
  const sides = 5 + Math.floor(noise(seed, 1) * 3), turn = noise(seed, 2) * 6.28;
  const ring = (y, k) => Array.from({ length: sides }, (_, i) => {
    const a = turn + i / sides * 6.283 + (noise(seed + i, 3) - .5) * .5;
    const s = .82 + .36 * noise(seed + i, 4 + k);
    return [x + Math.cos(a) * rx * s, y + (noise(seed + i, 7 + k) - .5) * .32, z + Math.sin(a) * rz * s];
  });
  const low = ring(y0 - .12, 0), high = ring(y1, 1);
  const top = [x + (noise(seed, 9) - .5) * rx, y1 + (noise(seed, 10) - .3) * .3, z + (noise(seed, 11) - .5) * rz];
  const up = Math.max(1, Math.min(3, Math.round((y1 - y0) / .74)));
  const rough = (p) => {
    const id = Math.round(p[0] * 37) * 7919 + Math.round(p[1] * 31) * 104729 + Math.round(p[2] * 29);
    const k = noise(id, 61), push = (noise(id, 62) - .5) * .30 - (k > .84 ? .30 : 0) + (k < .06 ? .2 : 0);
    const dx = p[0] - x, dz = p[2] - z, d = Math.hypot(dx, dz) || 1;
    return [p[0] + dx / d * push, p[1] + (noise(id, 63) - .5) * .2, p[2] + dz / d * push];
  };
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    if (side) {
      // 朝谷底的一面多保留一道凿痕，背面减少一列。相邻格共用同一行破面顶点。
      const across = side * (low[i][0] + low[j][0] - 2 * x) > .4 * rx ? 1 : 2;
      const points = [];
      for (let b = 0; b <= up; b++) {
        const v = b / up;
        for (let a = 0; a <= across; a++) {
          const u = a / across, p = (1 - u) * (1 - v), q = u * (1 - v), r = (1 - u) * v, t = u * v;
          points.push(rough([
            p * low[i][0] + q * low[j][0] + r * high[i][0] + t * high[j][0],
            p * low[i][1] + q * low[j][1] + r * high[i][1] + t * high[j][1],
            p * low[i][2] + q * low[j][2] + r * high[i][2] + t * high[j][2],
          ]));
        }
      }
      const point = (a, b) => points[a + b * (across + 1)];
      for (let b = 0; b < up; b++)
        for (let a = 0; a < across; a++) {
          const p = point(a, b), q = point(a + 1, b), r = point(a + 1, b + 1), t = point(a, b + 1);
          // 每小块自己的深浅，碎面分得开。
          const shade = Math.min(1, Math.max(0, tint + (noise(seed + i * 17 + a * 5 + b, 64) - .5) * .45));
          if ((a + b) & 1) { out.tri(p, q, t, shade); out.tri(q, r, t, shade); }
          else { out.tri(p, q, r, shade); out.tri(p, r, t, shade); }
        }
      for (let a = 0; a < across; a++) out.tri(point(a, up), point(a + 1, up), top, tint);
    } else {
      out.tri(low[i], low[j], high[j], tint); out.tri(low[i], high[j], high[i], tint);
      out.tri(high[i], high[j], top, tint);
    }
  }
  return top;
}

export function rift(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const rockMap = lazyMap('lava-rock');
  const materials = [0, 1, 2, 3].map((kind) => new T.ShaderMaterial({ uniforms: { ...climate.u, rockMap, rockBlend: rockMap.blend, kind: { value: kind } }, vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide }));
  const height = (u, v) => ground.height(centre[0] + cs * u + sn * v, centre[1] + sn * u - cs * v);
  let key = '', base = 0, dormant;
  // 新高程分帧造墙时，上一整套石壁、谷底与投影继续使用原来的基准高程。
  const pending = [];
  function discard(meshes) {
    for (const m of meshes) m.geometry.dispose();
    meshes.length = 0;
  }
  const tasks = landformJobs(ground, 'rift');
  const add = (out, kind, shadow, dormantLayer = kind === 3) => {
    if (out.empty) return;
    const mesh = new T.Mesh(out.geometry(), materials[kind]);
    mesh.castShadow = shadow;
    mesh.userData.dormantLayer = dormantLayer;
    if (dormantLayer) mesh.visible = !dormant;
    pending.push(mesh);
  };
  // 一段 50 米的墙：逐根柱子从下往上垒，水平断口沿墙大致连着。
  function* wall(from, to, side, turf, shrubs) {
    const out = stream(24576), pitch = 1.5;
    // 墙顶的草丛和苔团。
    const crown = (top, id) => {
      const green = noise(id, 71);
      if (green < .45) return;
      const shrub = green > .9, list = shrub ? shrubs : turf, count = shrub ? 40 : 16;
      for (let j = 0; j < count; j++) {
        const a = noise(id + j, 72) * 6.28, d = Math.sqrt(noise(id + j, 73)) * .75;
        const px = top[0] + Math.cos(a) * d, pz = top[2] + Math.sin(a) * d, py = top[1] - .06 - d * d * .12;
        const h = (shrub ? .5 : .24) * (.4 + noise(id + j, 74)), w = shrub ? .12 : .07;
        list.tri([px - w, py, pz], [px + w, py, pz + w * .5], [px + Math.cos(a) * h * .5, py + h, pz + Math.sin(a) * h * .5], .3 + .6 * noise(id + j, 75));
      }
    };
    for (let v = from, column = 0; v < to; v += pitch, column++) {
      if (column && column % 12 === 0) yield;
      const k = Math.round(v / pitch) + (side > 0 ? 5000 : 9000), fade = ends(v, side);
      if (fade <= 0) continue;
      const face = side > 0 ? westFace(v) : eastFace(v);
      const high = (side > 0 ? westHigh(v) : eastHigh(v)) * fade;
      // 柱脚按谷底取，埋进坡脚，不悬空。
      const floor = height(face - side * (side > 0 ? 10 : 3), v) - base;
      const rows = 3;
      for (let row = 0; row < rows; row++) {
        const id = k * 4 + row;
        // 成束的柱子一起进出、一起高低。
        const bunch = noise(Math.floor(v / 5.5) + row * 71 + side * 13, 21) - .5;
        const top = high + bunch * 4.6 + (noise(id, 22) - .5) * 2.6 - (noise(Math.floor(v / 13) + side * 7, 30) > .72 ? 3.5 : 0) + (row === 1 ? .6 : row === 2 ? -.6 : 0);
        if (top < .8) continue;
        const back = side * (row * 2.5 + (row === 2 ? 1.6 : 0));
        let y = row === 2 ? top - 4.5 : -2.5;
        for (let n = 0; y < top - .3; n++) {
          // 断口高度按层带取，邻柱相差不大。
          let step = .9 + 2.3 * noise(Math.floor((y + 3) * .9) + Math.floor(v / 9) * 17, 23);
          step *= .55 + .9 * noise(id * 31 + n, 24);
          if (row > 0) step *= 1.5;
          const next = Math.min(top, y + step);
          const jut = noise(id * 37 + n, 25);
          const out_ = -side * (bunch * 1.3 + (jut - .5) * .95 + (jut > .86 ? .8 : 0) - (jut < .08 ? .7 : 0));
          const lean = side * Math.max(0, y) * (side > 0 ? .10 : .07);
          // 大小不一：偶尔两三根并成一大块，偶尔碎成小柱。
          const size = noise(id * 67 + n, 70), wide = size > .86 ? 1.45 : size < .2 ? .65 : 1;
          const cap = chunk(out, face + back + lean + out_ + side * .9, floor + y, floor + next, v + (noise(id * 41 + n, 26) - .5) * .45,
            (1.05 + .5 * noise(id * 43 + n, 27)) * wide, (.72 + .34 * noise(id * 47 + n, 28)) * wide, id * 53 + n * 7,
            Math.min(1, Math.max(0, .5 + (noise(id * 59 + n, 29) - .5) * .9 + bunch * .4)), row === 0 ? side : 0);
          if (next >= top - .3 && row < 2) crown(cap, id * 79 + n);
          y = next;
        }
      }
    }
    add(out, 0, true);
    yield;
  }
  // 墙脚落石和灌木。
  function* litter() {
    const stones = stream(55296), bushes = stream(30720);
    const shapes = [0, 1].map(detail => [0, 1, 2].map(i => stoneShape(false, detail, i + 4).attributes.position));
    for (let i = 0; i < 1100; i++) {
      if (i && i % 180 === 0) yield;
      const v = (noise(i, 31) - .5) * 2 * (half - 20), side = noise(i, 32) < .55 ? 1 : -1;
      const reach = noise(i, 33) ** 1.6 * (side > 0 ? 8 : 5);
      const u = side > 0 ? westFace(v) - .2 - reach : eastFace(v) + .2 + reach;
      const r = .2 + 1.7 * noise(i, 34) ** 3.5 * (1 - reach / 10), y = height(u, v) - base + r * .22;
      const p = shapes[r < .38 ? 0 : 1][i % 3], a = noise(i, 35) * 6.28, c = Math.cos(a), s = Math.sin(a), tone = noise(i, 36);
      const at = (j) => [u + r * (p.getX(j) * c - p.getZ(j) * s), y + p.getY(j) * r * .72, v + r * (p.getX(j) * s + p.getZ(j) * c)];
      for (let j = 0; j < p.count; j += 3) stones.tri(at(j), at(j + 1), at(j + 2), tone);
    }
    add(stones, 0, true);
    yield;
    for (let i = 0; i < 340; i++) {
      if (i && i % 110 === 0) yield;
      const v = (noise(i, 41) - .5) * 2 * (half - 15), side = noise(i, 42) < .5 ? 1 : -1;
      const u = side > 0 ? westFace(v) - 1.5 - 6 * noise(i, 43) : eastFace(v) + .8 + 2.5 * noise(i, 43);
      const size = .4 + 1.1 * noise(i, 44) ** 2, y = height(u, v) - base, tone = noise(i, 45);
      for (let j = 0; j < 90; j++) {
        const a = noise(i * 97 + j, 46) * 6.28, up = noise(i * 97 + j, 47), r = Math.sqrt(1 - up * up) * (.55 + .5 * noise(i * 97 + j, 48));
        const x = u + Math.cos(a) * r * size, z = v + Math.sin(a) * r * size, h = y + up * size * .95;
        const leaf = .10 + .08 * noise(j, 49);
        bushes.tri([x - leaf, h, z], [x + leaf * .4, h + leaf, z + leaf * .7], [x + leaf * .5, h - leaf * .2, z - leaf * .8],
          Math.min(1, tone * .6 + up * .45));
      }
    }
    add(bushes, 3, true);
  }
  // 谷底：草地中间一条碎石步道。
  function* ribbon(offsets, lift, kind) {
    const count = 300, out = stream(count * (offsets.length - 1) * 2);
    const point = (i, o) => {
      const v = i / count * (half * 2 + south) - half - south, mid = -15.5 + meander(v) * .9 + .5 * Math.sin(v * .21);
      const u = mid + o + .2 * Math.sin(v * .7 + o * 3);
      return [u, height(u, v) - base + lift, v];
    };
    // 相邻面共用高程，墙脚和步道无需四次查询同一处谷底。
    let previous = offsets.map(o => point(0, o));
    for (let i = 1; i <= count; i++) {
      if (i % 64 === 0) yield;
      const row = offsets.map(o => point(i, o));
      for (let j = 0; j + 1 < offsets.length; j++) {
        out.tri(previous[j], row[j], row[j + 1], .5);
        out.tri(previous[j], row[j + 1], previous[j + 1], .5);
      }
      previous = row;
    }
    // 冬季谷底直接使用连续的地面积雪，避免抬高的草甸在两侧雪坡上切出一串三角。
    add(out, kind, false, kind === 2);
  }
  function* plan() {
    base = height(-15, 0);
    yield* ribbon([-14, -12, -11, -9, -7, -5, -3, -1, 1, 3, 5, 7, 9, 11, 12.5, 14], .16, 2);
    yield;
    yield* ribbon([-1.25, -.4, .4, 1.25], .24, 1);
    yield;
    for (const start of [-half, 0]) {
      // 两侧崖顶的零碎植物按半段合批，石壁仍按五十米一段裁剪。
      const turf = stream(), shrubs = stream();
      for (let v = start; v < start + half; v += 51.25) {
        for (const side of [1, -1]) {
          const first = v === -half && side > 0 ? v - south : v;
          yield* wall(first, v + 51.25, side, turf, shrubs);
        }
      }
      add(turf, 2, false);
      add(shrubs, 3, false);
    }
    yield* litter();
    const old = root.children.slice();
    root.clear();
    root.position.y = base;
    root.add(...pending);
    pending.length = 0;
    discard(old);
  }
  return (x, y, ox, oy, on) => {
    const distance = Math.hypot(x - centre[0], y - centre[1]);
    root.visible = on && distance < 2200;
    if (!on || distance >= 2600) return tasks.update(false);
    // 整段谷底都在同一块精细高程中，邻区地形到达时不应把石墙拆掉重建。
    const data = ground.geo.relief?.active;
    const version = data?.name === 'almannagja' ? data : ground.geo.version;
    rockMap.load();
    if (version !== key) {
      key = version;
      discard(pending);
      tasks.start(plan());
    }
    const winter = climate.u.winter.value > .5;
    if (winter !== dormant) {
      dormant = winter;
      for (const m of root.children.concat(pending)) if (m.userData.dormantLayer) m.visible = !winter;
    }
    tasks.update(true);
    root.position.set(centre[0] - ox, root.position.y, oy - centre[1]);
    root.rotation.y = angle;
  };
}
