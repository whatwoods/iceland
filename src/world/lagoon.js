import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';
import { landformJobs } from './landform-jobs.js';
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
function* layout(ground) {
  const turns = 128, bank = [], mx = centre[0] + 34, my = centre[1] - 4;
  for (let j = 0; j < turns; j++) {
    if (j % 16 === 0) yield;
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
    if (i % 96 === 0) yield;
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
  return { turns, bank, mx, my, houses, mounds };
}

// 岸线和碰撞只问静态的 100 米地类和道路，细地形分块到达时不必重跑几千次邻路查询。
// 仅当初次远区数据补上并改变湖区水陆时替换。玩家直接传送到岸上时，碰撞可同步做完余下部分。
const layouts = new WeakMap();
function plan(ground) {
  const prev = layouts.get(ground), { geo } = ground;
  if (prev && prev.version === geo.version) return prev;
  let water = '';
  for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++)
    water += geo.type(centre[0] + i * 100, centre[1] + j * 100) === 1 ? '1' : '0';
  const entry = prev?.water === water ? prev : { water, task: layout(ground) };
  entry.version = geo.version;
  layouts.set(ground, entry);
  return entry;
}
function advance(entry) {
  if (!entry.data) entry.data = entry.task.next().value;
  return entry.data;
}

// 湖区的岩石全由这里摆，苔垫和散石让开。
export const nearLagoon = (x, y) => Math.abs(x - centre[0]) < 330 && Math.abs(y - centre[1]) < 300 && Math.hypot(x - centre[0], y - centre[1]) < 300;

// 房子和高过车轮的熔岩丘挡车 [东, 北, 半径, 高]。
export function lagoonSolids(ground, x, y, radius) {
  if (Math.abs(x - centre[0]) > 420 || Math.abs(y - centre[1]) > 380) return [];
  const entry = plan(ground);
  while (!entry.data) advance(entry);
  const { houses, mounds } = entry.data, out = [];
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

// 大块冷却熔岩保留断口和扁平的顶面，小块省一次细分。
function lumpy(seed, detail = 1) {
  let g = seed === 14 ? new T.DodecahedronGeometry(1) : new T.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = .78 + .43 * noise(seed * 101 + i, 95), y = p.getY(i);
    const top = y > .74 ? .88 * y + .037 + .21 * noise(seed * 283 + i, 97) : y * k;
    p.setXYZ(i, p.getX(i) * k * (1 - y * .09), top, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

const water = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos;varying vec2 at;varying float edge;
void main(){
 float dist=length(cameraPosition-pos);
 vec3 V=normalize(cameraPosition-pos);
 // 风顺着近岸吹，水面的小波比滞留的硅泥团快。用米坐标避免随世界原点跳动。
 vec2 flow=mat2(.91,-.414,.414,.91)*at;
 vec4 broad=texture(field,at*.009),mid=texture(field,at*.061+broad.ra*.18);
 vec2 drift=vec2(-windTravel*.044,seconds*.026);
 vec2 p=texture(field,(flow+drift)*vec2(.15,.19)).ra-.5;
 vec2 q=texture(field,(flow+drift*.67)*vec2(.57,.61)+p*.21).ra-.5;
 vec2 wave=(p+q*.65)*mix(.071,.156,wind);
 vec3 N=normalize(vec3(wave.x+.37*wave.y,1.,wave.y-.37*wave.x));
 vec3 milk=mix(vec3(.402,.691,.779),vec3(.619,.823,.855),smoothstep(.19,.89,broad.r+.215*(mid.a-.5)));
 float shelf=smoothstep(.83,1.,edge+.071*(mid.r-.5)+.11*(broad.a-.5));
 milk=mix(milk,vec3(.765,.846,.814),shelf*.68);
 vec3 c=milk*(.19+.81*daylight)*mix(.82,1.,castVisibility(pos));
 vec3 ray=reflect(-V,N);ray.y=max(.022,ray.y);
 float fres=.025+.37*pow(1.-clamp(dot(V,N),0.,1.),5.);
 c=mix(c,skyColor(ray,1.),fres);
 c+=vec3(.34,.31,.24)*pow(max(0.,dot(ray,sun)),390.)*(1.-cloud)*daylight;
 c=haze(c,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(c,toScene(milk)*headLight(pos,vec3(0.,1.,0.),.08)*airTransmit),1.);
}`;

const solid = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform float kind;uniform highp sampler2DArray photoGround;
varying vec3 pos,smoothNormal,body;
varying float edge;
float joint(float u,float r){
 float w=clamp(fwidth(u),.002,.47),d=abs(fract(u+.5)-.5);
 return mix(1.-smoothstep(r-w,r+w,d),2.*r,smoothstep(.13,.44,w));
}
void main(){
 vec3 f=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(f,cameraPosition-pos)<0.)f=-f;
 bool stone=kind<.5||kind>4.5;
 vec3 N=stone?normalize(mix(normalize(smoothNormal),f,kind>5.5?.16:.42)):f;
 // 取主投影面。不以平移原点后的坐标贴图，台阶和竖板在远处作面积平均。
 vec3 w=abs(f);
 vec2 st=w.y>.6?body.xz:vec2(w.x>w.z?body.z:body.x,body.y);
 vec4 mid=texture(field,st*.142),fine=texture(field,st*.87);
 vec3 c;
 if(stone){
   float cap=smoothstep(.23,.84,N.y), grain=.36*mid.r+.33*fine.a+.31*mid.a;
   c=mix(vec3(.059,.060,.066),vec3(.256,.243,.221),smoothstep(.15,.85,grain));
   // 岩壁和岸坡共用岛上实拍玄武岩，近处才取细节。
   float near=1.-smoothstep(22.,95.,length(cameraPosition-pos));
   if(near>.001){
     float luma=dot(texture(photoGround,vec3(st*.23,4.)).rgb,vec3(.25,.63,.12));
     c*=mix(1.,.65+1.26*luma,near);
   }
   c*=.78+.38*fine.r;
   if(kind>5.5){
     float silica=1.-smoothstep(.13,1.71,edge+1.85*(mid.a-.5)+.69*(fine.r-.5));
     c=mix(c,vec3(.70,.724,.673)*(.80+.35*fine.a),silica);
   }else{
     float moss=smoothstep(.52,.74,texture(field,body.xz*.045).a*.61+mid.a*.39);
     c=mix(c,vec3(.312,.295,.196)*(.60+.74*fine.r),moss*cap*(kind<.5?.21:.86));
     if(kind<.5)c*=.79;
   }
 }else if(kind<1.5)c=vec3(.070,.062,.054)*(.8+.54*fine.r)*(1.-.48*joint(st.x*2.6,.057));
 else if(kind<2.5)c=mix(vec3(.077,.072,.065),vec3(.168,.154,.134),fine.a)*(1.-.42*joint(st.y*2.8+mid.r*.3,.07));
 else if(kind<3.5){
   c=mix(vec3(.022,.028,.036),horizonColor(reflect(-normalize(cameraPosition-pos),N))*.76,.53);
   c*=1.-.48*joint(st.x*.71,.022);
 }else c=mix(vec3(.040,.040,.038),vec3(.095,.090,.070),mid.r);
 if(!stone)c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.85,N.y));
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),castVisibility(pos)*localSunlight(pos));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

const vertex = `
varying vec3 pos,smoothNormal,body;
varying float edge;
#ifndef USE_INSTANCING
 attribute float bank;
#endif
void main(){vec4 local=vec4(position,1.);vec3 n=normal;
 #ifdef USE_INSTANCING
 edge=0.;
 local=instanceMatrix*local;n=mat3(instanceMatrix)*(n/vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz)));
 #else
 edge=bank;
 #endif
 body=local.xyz;
 smoothNormal=mat3(modelMatrix)*n;
 vec4 w=modelMatrix*local;pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

export function lagoonScene(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const material = (kind) => new T.ShaderMaterial({ uniforms: { ...climate.u, kind: { value: kind } }, vertexShader: vertex, fragmentShader: solid });
  const solids = Array.from({ length: 7 }, (_, k) => material(k));
  const liquid = new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `attribute float rim;varying vec3 pos;varying vec2 at;varying float edge;
void main(){edge=rim;at=position.xz;vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: water, polygonOffset: true, polygonOffsetFactor: -.3, polygonOffsetUnits: -1,
  });
  // 由湖面升起的薄蒸汽，在湖滩和近岸之间随风散开。深度测试保留熔岩和建筑的遮挡。
  const steam = new T.ShaderMaterial({
    uniforms: climate.u, transparent: true, depthWrite: false,
    vertexShader: `
      uniform float windTravel;
      varying vec3 pos;
      varying vec2 st;
      varying float phase;
      void main(){
        vec4 base=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        phase=float(gl_InstanceID)*3.72;
        vec3 side=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
        vec2 breeze=vec2(.91,.414);
        vec2 drift=breeze*(uv.y*uv.y*4.+sin(phase+windTravel*.028)*2.);
        vec3 p=base.xyz+side*position.x*instanceMatrix[0].x;
        p.xz+=drift;
        p.y+=uv.y*instanceMatrix[1].y;
        pos=p;st=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: airGLSL + `
      varying vec3 pos;
      varying vec2 st;
      varying float phase;
      void main(){
        vec3 ray=pos-cameraPosition;
        float d=length(ray);
        ray/=max(.01,d);
        vec2 p=st*vec2(.85,.46)+vec2(phase*.34,-seconds*.026);
        p.x-=windTravel*.006*dot(vec2(.91,.414),vec2(-ray.z,ray.x));
        vec2 eddy=texture(field,p*.38).ra-.5;
        float plume=texture(field,p+.32*eddy).a;
        float spread=smoothstep(0.,.17,st.y)*(1.-smoothstep(.22,1.,st.y+.51*eddy.x));
        float edge=1.-smoothstep(.03,.49,abs(st.x-.5));
        float fade=smoothstep(3.,18.,d)*(1.-smoothstep(270.,550.,d))*(1.-smoothstep(.26,.78,abs(ray.y)));
        float alpha=spread*edge*fade*smoothstep(.25,.75,plume+.61*eddy.y)*(.182+.13*winter);
        vec3 c=vec3(.815,.865,.88)*(.13+.87*daylight);
        gl_FragColor=vec4(finishColor(c,vec3(0.)),alpha);
      }`,
  });
  function* build(site, entry) {
    while (!advance(entry)) yield;
    const { turns, bank, mx, my, houses, mounds } = entry.data;
    const height = (x, y) => ground.height(x, y) - site.position.y;
    // 以轮廓线的实际线段插值。窄水道的内弯也让水、沉积层和碎石共享一条岸线。
    const bankPoint = (s, d) => {
      const j = Math.floor(s), f = s - j, a = bank[j], b = bank[(j + 1) % turns];
      const u = (1 - f) * (a[2] + d), v = f * (b[2] + d);
      return [mx + u * a[0] + v * b[0], my + u * a[1] + v * b[1]];
    };
    const scallop = (s) => {
      const a = s * Math.PI * 2 / turns;
      return -3.35 + 2.1 * Math.sin(a * 13 + .5) + 1.43 * Math.sin(a * 23 + .24) + .94 * Math.sin(a * 37);
    };
    const width = turns * 3, bankPos = [], metres = [], faces = [];
    const margin = j => scallop(j / 3) + .96 * (noise(j, 203) - .5);
    // 水只铺到硅砂脊的正下方。外三圈与岸坡共用折线，中间每三段合并一段。
    const rings = 18, position = [mx - centre[0], height(mx, my) + .5, centre[1] - my], rim = [0], index = [];
    let prev = 0;
    for (let i = 1; i <= rings + 3; i++) {
      const p = rim.length, outer = Math.max(0, (i - rings) / 3), count = outer ? width : turns;
      const k = outer ? .77 + .23 * outer : .77 * i / rings;
      for (let j = 0; j < count; j++) {
        if (j % 128 === 0) yield;
        const [a, b] = outer ? bankPoint(j / 3, (.65 + margin(j)) * outer) : bankPoint(j, 0);
        const x = mx + (a - mx) * k, y = my + (b - my) * k;
        position.push(x - centre[0], height(x, y) + .5, centre[1] - y);
        rim.push(k);
        const n = (j + 1) % count;
        if (i === 1) index.push(0, p + j, p + n);
        else if (i !== rings + 1) index.push(prev + j, p + j, p + n, prev + j, p + n, prev + n);
        else if (j % 3 === 0) {
          const left = prev + j / 3, right = prev + (j / 3 + 1) % turns;
          index.push(left, p + j, p + j + 1, left, p + j + 1, p + j + 2,
            left, p + j + 2, right, right, p + j + 2, p + (j + 3) % count);
        }
      }
      prev = p;
    }
    const pool = new T.BufferGeometry();
    pool.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    pool.setAttribute('rim', new T.Float32BufferAttribute(rim, 1));
    pool.setIndex(index);
    site.add(new T.Mesh(pool, liquid));
    // 潮湿的硅砂台地。内圈潜入乳蓝色湖面，外沿埋入熔岩下。离岸距离以米传给材质。
    const layers = [[-2.7, -.15], [-1.25, .34], [-.28, .57], [.65, .82], [2.2, .64], [6., .34], [12, -.34]];
    for (let i = 0; i < layers.length; i++) {
      const [offset, up] = layers[i];
      for (let j = 0; j < width; j++) {
        if (j % 128 === 0) yield;
        const d = offset + margin(j);
        const [x, y] = bankPoint(j / 3, d), p = i * width, n = (j + 1) % width;
        bankPos.push(x - centre[0], height(x, y) + up + .29 * (noise(j, i + 207) - .5), centre[1] - y);
        metres.push(offset);
        if (i) faces.push(p - width + j, p + j, p + n, p - width + j, p + n, p - width + n);
      }
    }
    const bankGeo = new T.BufferGeometry();
    bankGeo.setAttribute('position', new T.Float32BufferAttribute(bankPos, 3));
    bankGeo.setAttribute('bank', new T.Float32BufferAttribute(metres, 1));
    bankGeo.setIndex(faces);
    bankGeo.computeVertexNormals();
    site.add(new T.Mesh(bankGeo, solids[6]));
    yield;
    const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
    const jets = new T.InstancedMesh(new T.PlaneGeometry(), steam, 42);
    for (let i = 0; i < jets.count; i++) {
      const j = (i * 47) % turns, [dx, dy, reach] = bank[j];
      const r = reach * (.37 + .52 * noise(i, 207));
      const x = mx + dx * r, y = my + dy * r;
      matrix.makeScale(19 + 29 * noise(i, 208), 3 + 5.1 * noise(i, 209), 1);
      matrix.setPosition(x - centre[0], height(x, y) + .29, centre[1] - y);
      jets.setMatrixAt(i, matrix);
    }
    jets.renderOrder = 11;
    site.add(jets);
    // 黑木旅舍：石墙基、竖板墙、长窗、黑顶，各合成一次绘制。
    const batches = [[], [], [], [], []];
    for (const h of houses) {
      const floor = height(h.x, h.y) - .2;
      spin.setFromAxisAngle(at.set(0, 1, 0), h.angle);
      const box = (w, ht, d, up, kind) => {
        at.set(h.x - centre[0], floor + up + ht / 2, centre[1] - h.y);
        batches[kind].push(new T.Matrix4().compose(at, spin, scale.set(w, ht, d)));
      };
      box(h.long + .5, 1.6, h.wide + .5, -.4, 2);
      let up = 1.2;
      for (let f = 0; f < h.floors; f++) {
        box(h.long, 2.8, h.wide, up, 1);
        box(h.long * (.86 - .14 * f), 1.3, h.wide + .08, up + .9, 3);
        up += 2.9;
      }
      box(h.long + 1.4, .26, h.wide + 1.2, up, 4);
    }
    batches.forEach((matrices, kind) => {
      if (!matrices.length) return;
      const m = new T.InstancedMesh(new T.BoxGeometry(), solids[kind], matrices.length);
      matrices.forEach((mat, i) => m.setMatrixAt(i, mat));
      m.castShadow = true;
      site.add(m);
    });
    yield;
    // 较小的熔岩体用二十个面。逐组上传，保留每个有碰撞的丘体和三种轮廓。
    const bins = [[], [], [], [], [], [], [], []];
    for (let i = 0; i < mounds.length; i++) {
      if (i % 384 === 0) yield;
      const [x, y, size, tall, id] = mounds[i];
      const bin = size < 2.6 && tall < 4.3 ? 3 + id % 3 : 6 + id % 2;
      bins[bin].push([x, y, -tall * .035, size, tall, size * (.85 + .42 * noise(id, 96)), id]);
    }
    for (let i = 0; i < 2480; i++) {
      const d = -1.10 + (noise(i, 72) ** 1.27) * 8;
      const s = noise(i, 71) * turns, [x, y] = bankPoint(s, d + scallop(s));
      const r = .15 + .92 * noise(i, 75) ** 2.6, kind = r < .48 ? 2 : i % 2;
      const up = Math.min(.61, .67 - .058 * d);
      bins[kind].push([x, y, Math.max(0, up) + r * .07, r, r * (.5 + .54 * noise(i, 81)), r * (.7 + .6 * noise(i, 82)), i]);
      if (i % 384 === 0) yield;
    }
    for (let b = 0; b < bins.length; b++) {
      const data = bins[b];
      if (!data.length) continue;
      const mesh = new T.InstancedMesh(lumpy(11 + b, b < 2 || b >= 6 ? 1 : 0), solids[b < 3 ? 0 : 5], data.length);
      for (let k = 0; k < data.length; k++) {
        if (k % 128 === 0) yield;
        const [x, y, up, sx, sy, sz, i] = data[k];
        euler.set((noise(i, 78) - .5) * .5, noise(i, 79) * 6.28, (noise(i, 80) - .5) * .5);
        matrix.compose(at.set(x - centre[0], height(x, y) + up, centre[1] - y), spin.setFromEuler(euler), scale.set(sx, sy, sz));
        mesh.setMatrixAt(k, matrix);
      }
      mesh.castShadow = true;
      site.add(mesh);
    }
  }
  function remove(group) {
    if (!group) return;
    root.remove(group);
    for (const mesh of group.children) { mesh.dispose?.(); mesh.geometry.dispose(); }
  }
  let version, samples, current, active, next;
  const tasks = landformJobs(ground, 'lagoon', 4);
  function* replace(group, entry) {
    yield* build(group, entry);
    remove(active);
    active = group;
    active.visible = true;
    next = null;
  }
  return (x, y, ox, oy, on) => {
    const distance = Math.hypot(x - centre[0], y - centre[1]);
    root.visible = on && distance < 1600;
    if (!on || distance >= 1850) return tasks.update(false);
    if (!samples || version !== ground.geo.version) {
      version = ground.geo.version;
      // 细地形到达后重贴湖底；远处改版时保留已建好的批次。
      const entry = plan(ground), heights = [ground.height(...centre)];
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, d = i % 2 ? 180 : 92;
        heights.push(ground.height(centre[0] + d * Math.cos(a), centre[1] + d * Math.sin(a)));
      }
      if (entry !== current || heights.some((v, i) => Math.abs(v - samples[i]) > .01)) {
        current = entry; samples = heights;
        remove(next);
        next = new T.Group();
        next.position.y = heights[0];
        next.visible = !active;
        root.add(next);
        tasks.start(replace(next, entry));
      }
    }
    tasks.update(true);
    root.position.set(centre[0] - ox, 0, oy - centre[1]);
  };
}
