import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';
import { project } from './projection.js';

// 蓝湖：不透明的乳蓝水贴着黑熔岩岸，北边几间低矮的黑色木石房子。水面贴着地形铺（和地类里的水一致）。
const centre = project(63.8796, -22.4481);
const turn = -.45, cs = Math.cos(turn), sn = Math.sin(turn);
const major = 112, minor = 66;

// 湖岸：椭圆叠两层起伏；返回值小于 1 在水里。
function shore(x, y) {
  const dx = x - centre[0] - 34, dy = y - centre[1] + 4;
  const u = cs * dx + sn * dy, v = cs * dy - sn * dx, a = Math.atan2(v / minor, u / major);
  const wobble = 1 + .13 * Math.sin(a * 3 + 1) + .09 * Math.sin(a * 7 + 2) + .05 * Math.sin(a * 17);
  return Math.hypot(u / major, v / minor) / wobble;
}
export const inLagoon = (x, y, r) => Math.abs(x - centre[0]) < 260 && Math.abs(y - centre[1]) < 200 && shore(x, y) < 1 + r / minor;

// [自湖心的方向, 离岸距离, 长, 宽, 层数]。西南岸那组在常用机位里看得见。
const huts = [[-2.36, 13, 34, 11, 2], [-2.68, 11, 18, 9, 1], [-2.04, 17, 14, 8, 1], [2.55, 16, 20, 9, 1]];

// 湖岸线、房子和岸外的熔岩丘：画面和碰撞用同一份。
let cached = null, cachedKey = '';
function layout(ground) {
  const key = String(ground.geo.version);
  if (cached && key === cachedKey) return cached;
  const turns = 128, bank = [], mx = centre[0] + 34, my = centre[1] - 4;
  for (let j = 0; j < turns; j++) {
    const a = j / turns * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let r = 20;
    // 地类里的水面比椭圆大的地方跟着地类走（容得下十几米的缺口），不露出底下另一种水。
    for (let s = 20; s < 230 && s - r < 16; s += 1.5)
      if (shore(mx + dx * s, my + dy * s) < 1 || ground.geo.type(mx + dx * s, my + dy * s) === 1) r = s + 1.5;
    // 地面材质的水边比地类再宽几米。
    bank.push([dx, dy, r + 9]);
  }
  // 缺角补圆。
  const raw = bank.map((b) => b[2]);
  bank.forEach((b, j) => { b[2] = Math.max(raw[j], (raw[(j + turns - 2) % turns] + raw[(j + 2) % turns]) / 2); });
  const along = (a) => bank[((Math.round(a / 6.28319 * turns) % turns) + turns) % turns][2];
  const houses = huts.map(([a, out, long, wide, floors]) => {
    const r = along(a) + out;
    return { x: mx + Math.cos(a) * r, y: my + Math.sin(a) * r, long, wide, floors, angle: Math.atan2(Math.cos(a), -Math.sin(a)) };
  });
  // 熔岩带：离岸越远丘越高，让开公路和房子。[东, 北, 半径, 高, 种子]
  const mounds = [], hit = {};
  for (let i = 0; i < 4200; i++) {
    const a = noise(i, 91) * 6.28319, out = 3 + noise(i, 92) ** 1.3 * 190, r = along(a) + out;
    const x = mx + Math.cos(a) * r, y = my + Math.sin(a) * r;
    if (ground.geo.type(x, y) === 1 || shore(x, y) < 1.04) continue;
    const rise = Math.min(1, Math.max(0, (out - 8) / 45));
    const swell = .5 + .5 * Math.sin(x * .061 + 2 * Math.sin(y * .043)) * Math.sin(y * .074);
    const size = (1.4 + 3.4 * noise(i, 93) ** 2) * (.4 + .6 * Math.min(1, out / 30));
    const tall = .7 + size * (.45 + 1.9 * rise * (.3 + swell) * noise(i, 94));
    const q = ground.roads.nearest(x, y, 24, hit);
    if (q && q.d - q.s.half < size + 5) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.y - y) < h.long * .6 + size + 3)) continue;
    mounds.push([x, y, size, tall, i]);
  }
  cachedKey = key;
  return cached = { turns, bank, mx, my, houses, mounds };
}

// 湖区的岩石全由这里摆，苔垫和散石让开。
export const nearLagoon = (x, y) => Math.abs(x - centre[0]) < 330 && Math.abs(y - centre[1]) < 300 && Math.hypot(x - centre[0], y - centre[1]) < 300;

// 房子和高过车轮的熔岩丘挡车 [东, 北, 半径, 高]。
export function lagoonSolids(ground, x, y, radius) {
  if (Math.abs(x - centre[0]) > 420 || Math.abs(y - centre[1]) > 380) return [];
  const { houses, mounds } = layout(ground), out = [];
  for (const [mx, my, r, tall] of mounds)
    if (tall > 1 && Math.hypot(mx - x, my - y) < radius + r) out.push([mx, my, r * .8, tall]);
  for (const h of houses) {
    const ex = Math.cos(h.angle), ey = Math.sin(h.angle), r = h.wide * .55, n = Math.ceil(h.long / r);
    for (let i = 0; i <= n; i++) {
      const t = (i / n - .5) * (h.long - r), px = h.x + ex * t, py = h.y + ey * t;
      if (Math.hypot(px - x, py - y) < radius + r * 1.2) out.push([px, py, r * 1.15, h.floors * 3]);
    }
  }
  return out;
}

// 圆钝的石块：正二十面体细分一次，顶点里外错开，法线抹平。
function lumpy(seed, detail = 1) {
  let g = new T.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = .84 + .3 * noise(seed * 101 + i, 95);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

const water = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos;varying vec2 at;varying float edge;
void main(){
 float dist=length(cameraPosition-pos);
 vec3 V=normalize(cameraPosition-pos);
 vec4 broad=texture(field,at*.011),mid=texture(field,at*.06+broad.ra*.4);
 vec2 ripple=texture(field,at*.11+vec2(seconds*.014,-seconds*.009)).ra-texture(field,at*.17-vec2(seconds*.011,seconds*.008)).ra;
 vec3 N=normalize(vec3(ripple.x*.07,1.,ripple.y*.07));
 // 硅泥在水里成团，浅处发白。
 vec3 milk=mix(vec3(.47,.68,.74),vec3(.62,.79,.81),smoothstep(.3,.75,broad.r+.3*(mid.a-.5)));
 milk=mix(milk,vec3(.76,.83,.80),smoothstep(.90,1.,edge)*.8);
 vec3 c=milk*(.16+.84*daylight)*mix(.85,1.,castVisibility(pos));
 vec3 ray=reflect(-V,N);ray.y=max(.02,ray.y);
 float fres=.02+.55*pow(1.-max(0.,dot(V,N)),5.);
 c=mix(c,skyColor(ray,1.),fres);
 c=mix(c,vec3(.72,.76,.80)*daylight,winter*smoothstep(.93,1.,edge+.08*(mid.r-.5)));
 c=haze(c,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(c,toScene(milk)*headLight(pos,vec3(0.,1.,0.),.08)*airTransmit),1.);
}`;

const solid = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform float kind;
varying vec3 pos,smoothNormal;
void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 // 石块和熔岩丘用抹平的法线，棱角钝。
 if(kind<.5||kind>4.5)N=normalize(mix(normalize(smoothNormal),N,kind<.5?0.:.12));
 vec3 w=abs(N);
 vec2 st=w.y>.6?pos.xz:vec2(pos.x+pos.z,pos.y);
 vec4 mid=texture2D(field,st*.21),fine=texture2D(field,st*1.3);
 vec3 c;
 if(kind<.5){
   // 水边的黑熔岩。
   c=mix(vec3(.070,.060,.050),vec3(.245,.210,.165),mid.r)*(.5+1.1*fine.a);
   c=mix(c,vec3(.24,.22,.16),smoothstep(.62,.82,mid.a)*smoothstep(.4,.8,N.y)*.6);
 }else if(kind<1.5){
   // 竖向黑木板。
   float board=fract((pos.x+pos.z)*2.6);
   c=vec3(.050,.043,.036)*(.7+.6*fine.r)*(1.-.45*step(.88,board));
 }else if(kind<2.5){
   float course=fract(pos.y*2.8+mid.r*.3);
   c=mix(vec3(.075,.068,.060),vec3(.17,.155,.135),fine.a)*(1.-.4*step(.86,course));
 }else if(kind<3.5){
   c=vec3(.022,.028,.036);
   c=mix(c,horizonColor(reflect(-normalize(cameraPosition-pos),N))*.8,.6);
 }else if(kind<4.5)c=mix(vec3(.040,.040,.038),vec3(.095,.090,.070),mid.r);
 else{
   // 黑褐熔岩带，顶上零星干苔。
   c=mix(vec3(.085,.064,.045),vec3(.315,.245,.165),mid.r)*(.5+1.1*fine.a);
   c=mix(c,vec3(.40,.36,.255)*(.6+.8*fine.r),smoothstep(.45,.68,texture2D(field,pos.xz*.047).a*.6+mid.a*.4)*smoothstep(.25,.7,N.y));
 }
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.85,N.y));
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),castVisibility(pos)*localSunlight(pos));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

const vertex = `
varying vec3 pos,smoothNormal;
void main(){vec4 local=vec4(position,1.);vec3 n=normal;
 #ifdef USE_INSTANCING
 local=instanceMatrix*local;n=mat3(instanceMatrix)*(n/vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz)));
 #endif
 smoothNormal=mat3(modelMatrix)*n;
 vec4 w=modelMatrix*local;pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

export function lagoonScene(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const material = (kind) => new T.ShaderMaterial({ uniforms: { ...climate.u, kind: { value: kind } }, vertexShader: vertex, fragmentShader: solid });
  const sheet = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `attribute float rim;varying vec3 pos;varying vec2 at;varying float edge;
void main(){edge=rim;at=position.xz;vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: water, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
  }));
  root.add(sheet);
  let key = '', base = 0;
  function build() {
    for (const m of root.children.splice(1)) m.traverse((o) => o.geometry?.dispose());
    base = ground.height(...centre);
    const height = (x, y) => ground.height(x, y) - base;
    // 水面：从湖心向岸边的极坐标网格。
    const rings = 34, position = [], rim = [], index = [];
    const { turns, bank, mx, my, houses, mounds } = layout(ground);
    for (let i = 0; i <= rings; i++)
      bank.forEach(([dx, dy, r], j) => {
        const k = i / rings, x = mx + dx * r * k, y = my + dy * r * k;
        position.push(x - centre[0], height(x, y) + .5, centre[1] - y);
        rim.push(k);
        if (i) {
          const p = (i - 1) * turns, n = (j + 1) % turns;
          index.push(p + j, p + turns + j, p + turns + n, p + j, p + turns + n, p + n);
        }
      });
    sheet.geometry.dispose();
    sheet.geometry = new T.BufferGeometry();
    sheet.geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    sheet.geometry.setAttribute('rim', new T.Float32BufferAttribute(rim, 1));
    sheet.geometry.setIndex(index);
    sheet.geometry.computeBoundingSphere();
    // 岸边的黑熔岩块：大小混杂，多数是小的；水里不放零散石头。
    const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
    const place = (mesh, k, x, y, up, sx, sy, sz, i) => {
      euler.set((noise(i, 78) - .5) * .5, noise(i, 79) * 6.28, (noise(i, 80) - .5) * .5);
      matrix.compose(at.set(x - centre[0], height(x, y) + up, centre[1] - y), spin.setFromEuler(euler), scale.set(sx, sy, sz));
      mesh.setMatrixAt(k, matrix);
    };
    // 小石用二十个面的，大的细分一次。
    const count = 3600, rocks = [0, 1, 2].map((i) => new T.InstancedMesh(lumpy(11 + i, i < 2 ? 1 : 0), material(0), count));
    const used = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      const slot = noise(i, 71) * turns, j = Math.floor(slot), f = slot - j, a = bank[j], b = bank[(j + 1) % turns];
      const dx = a[0] + (b[0] - a[0]) * f, dy = a[1] + (b[1] - a[1]) * f, far = a[2] + (b[2] - a[2]) * f;
      const out = far - 1 + (noise(i, 72) ** 1.5) * 9;
      const x = mx + dx * out + (noise(i, 73) - .5) * 2.5, y = my + dy * out + (noise(i, 74) - .5) * 2.5;
      const r = .18 + .85 * noise(i, 75) ** 2.6, kind = r < .45 ? 2 : i % 2;
      // 在水面上的浮起半米，岸上的坐在地上。
      place(rocks[kind], used[kind]++, x, y, (out < far + .3 ? .42 : 0) + r * .12, r, r * (.45 + .4 * noise(i, 81)), r * (.7 + .6 * noise(i, 82)), i);
    }
    rocks.forEach((m, k) => { m.count = used[k]; });
    const hills = [0, 1, 2].map((i) => new T.InstancedMesh(lumpy(31 + i), material(5), Math.ceil(mounds.length / 3)));
    mounds.forEach(([x, y, size, tall, id], i) => place(hills[i % 3], Math.floor(i / 3), x, y, -tall * .12, size, tall, size * (.7 + .5 * noise(id, 96)), id));
    hills.forEach((m, k) => { m.count = Math.floor((mounds.length + 2 - k) / 3); });
    for (const m of [...rocks, ...hills]) { m.computeBoundingSphere(); m.castShadow = true; root.add(m); }
    // 黑色木石房子：石墙基、竖板墙、长条窗、缓坡黑顶。
    for (const h of houses) {
      const floor = height(h.x, h.y) - .2, house = new T.Group();
      const box = (w, ht, d, up, kind) => {
        const mesh = new T.Mesh(new T.BoxGeometry(w, ht, d), material(kind));
        mesh.position.y = up + ht / 2;
        mesh.castShadow = true;
        house.add(mesh);
      };
      box(h.long + .5, 1.6, h.wide + .5, -.4, 2);
      let up = 1.2;
      for (let f = 0; f < h.floors; f++) {
        box(h.long, 2.8, h.wide, up, 1);
        box(h.long * (.86 - .14 * f), 1.3, h.wide + .08, up + .9, 3);
        up += 2.9;
      }
      box(h.long + 1.4, .26, h.wide + 1.2, up, 4);
      house.position.set(h.x - centre[0], floor, centre[1] - h.y);
      house.rotation.y = h.angle;
      root.add(house);
    }
  }
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - centre[0], y - centre[1]) < 1600;
    if (!root.visible) return;
    const version = String(ground.geo.version);
    if (version !== key) { key = version; build(); }
    root.position.set(centre[0] - ox, base, oy - centre[1]);
  };
}
