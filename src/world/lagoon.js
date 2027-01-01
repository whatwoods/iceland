import { scannedRocks } from './lava.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';
import { landformJobs } from './landform-jobs.js';
import { bankPoint, centre, lagoonArea, lagoonGeometry, lagoonInset } from './lagoon-bank.js';

export const inLagoon = (x, y, r) => lagoonArea(x, y) && lagoonInset(x, y) > -r;

const lookout = (x, y, r) => (x - 330582.2) ** 2 + (y - 379673.5) ** 2 < (5 + r) ** 2 ||
  (x - 330720) ** 2 + (y - 379744) ** 2 < (6 + r) ** 2;

// 木屋平行于最近的岸段，屋基向陆侧退八米。
const huts = [[330590,379645,34,11,2], [330581,379664,18,9,1], [330657,379636,14,8,1], [330638,379779,20,9,1]];
function* layout(ground) {
  const { edges } = lagoonGeometry();
  const houses = huts.map(([east, north, long, wide, floors]) => {
    const dist = e => (e.x + centre[0] - east) ** 2 + (e.y + centre[1] - north) ** 2;
    const e = edges.reduce((a, b) => dist(a) < dist(b) ? a : b);
    const angle = Math.atan2(e.dy, e.dx);
    const [x, y] = bankPoint((edges.indexOf(e) + .5) / edges.length, wide / 2 + 8);
    return { x, y, long, wide, floors, angle };
  });
  // 熔岩带：离岸越远丘越高，让开公路和房子。[东, 北, 半径, 高, 种子]
  const mounds = [], hit = {};
  for (let i = 0; i < 5600; i++) {
    if (i % 96 === 0) yield;
    const out = 2 + noise(i, 92) ** 1.3 * 140;
    const [x, y] = bankPoint(noise(i, 91), out);
    const rise = Math.min(1, Math.max(0, (out - 8) / 45));
    const swell = .5 + .5 * Math.sin(x * .061 + 2 * Math.sin(y * .043)) * Math.sin(y * .074);
    const size = (1.4 + 3.4 * noise(i, 93) ** 2) * (.4 + .6 * Math.min(1, out / 30));
    if (lookout(x, y, size) || inLagoon(x, y, size)) continue;
    const tall = .7 + size * (.45 + 1.9 * rise * (.3 + swell) * noise(i, 94));
    const q = ground.roads.nearest(x, y, 24, hit);
    if (q && q.d - q.s.half < size + 5) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.y - y) < h.long * .6 + size + 3)) continue;
    mounds.push([x, y, size, tall, i]);
  }
  return { houses, mounds };
}

const layouts = new WeakMap();
function plan(ground) {
  if (!layouts.has(ground)) layouts.set(ground, { task: layout(ground) });
  return layouts.get(ground);
}
function advance(entry) {
  if (!entry.data) entry.data = entry.task.next().value;
  return entry.data;
}

// 湖区的岩石全由这里摆，苔垫和散石让开。
export const nearLagoon = (x, y) => Math.abs(x - 330700) < 315 && Math.abs(y - 379730) < 310;

// 房子和高过车轮的熔岩丘挡车 [东, 北, 半径, 高]。
export function lagoonSolids(ground, x, y, radius) {
  if (Math.abs(x - centre[0]) > 650 + radius || Math.abs(y - centre[1]) > 475 + radius) return [];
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

const water = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos;varying vec2 at;varying float edge;
void main(){
 float dist=length(cameraPosition-pos);
 vec3 V=normalize(cameraPosition-pos);
 // 风顺着近岸吹，水面的小波比滞留的硅泥团快。用米坐标避免随世界原点跳动。
 vec2 flow=mat2(.91,-.414,.414,.91)*at;
 float broad=texture(field,at*.0023).r;
 vec2 drift=vec2(-windTravel*.044,seconds*.026);
 vec2 p=texture(field,(flow+drift)*vec2(.15,.19)).ra-.5;
 vec2 q=texture(field,(flow+drift*.67)*vec2(.57,.61)+p*.21).ra-.5;
 vec2 wave=(p+q*.65)*mix(.045,.108,wind);
 vec3 N=normalize(vec3(wave.x+.37*wave.y,1.,wave.y-.37*wave.x));
 // 乳浊层随水深变色。浅台的硅泥沿水波向池心拖出浅色絮带。
 float shoal=max(0.,edge+.35*wave.y);
 float depth=smoothstep(0.,27.,shoal);
 vec3 milk=mix(vec3(.54,.79,.86),vec3(.26,.57,.72),depth)+.055*(broad-.5);
 milk=mix(vec3(.87,.91,.91),milk,smoothstep(0.,4.5,shoal));
 vec3 c=milk*(.18+.82*daylight)*mix(.73,1.,castVisibility(pos));
 vec3 ray=reflect(-V,N);ray.y=max(.022,ray.y);
 float fres=.082+.49*pow(1.-clamp(dot(V,N),0.,1.),3.);
 vec3 sky=skyColor(ray,1.);
 // 掠射角的近岸倒影会被黑色熔岩截断。
 float reflected=(1.-smoothstep(0.,4.,shoal+1.5*wave.x))*(1.-smoothstep(.16,.42,ray.y));
 c=mix(c,mix(sky,vec3(.083,.105,.114)*daylight,reflected),fres);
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
     float moss=smoothstep(.38,.64,texture(field,body.xz*.045).a*.61+mid.a*.39);
     c=mix(c,vec3(.276,.312,.183)*(.60+.74*fine.r),moss*cap*(kind<.5?.21:.86));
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
        vec2 drift=breeze*(uv.y*uv.y*10.+sin(phase+windTravel*.028)*2.);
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
        float alpha=spread*edge*fade*(.32+.68*smoothstep(.22,.72,plume+.61*eddy.y))*(.38+.15*winter);
        vec3 c=vec3(.815,.865,.88)*(.13+.87*daylight);
        gl_FragColor=vec4(finishColor(c,vec3(0.)),alpha);
      }`,
  });
  function* build(site, entry) {
    while (!advance(entry)) yield;
    const { houses, mounds } = entry.data;
    const height = (x, y) => ground.height(x, y) - site.position.y;
    const { vertices, water, bank } = lagoonGeometry();
    const position = [], metres = [], wet = new Uint8Array(vertices.length / 3);
    for (const i of water) wet[i] = 1;
    // 水岸共用约束边和顶点。岸外硅砂先抬高，再埋入熔岩地面。
    for (let i = 0; i < wet.length; i++) {
      if (i % 128 === 0) yield;
      const x = vertices[i * 3] / 50, y = vertices[i * 3 + 1] / 50, d = vertices[i * 3 + 2] / 50;
      const up = wet[i] ? .5 : .5 + Math.min(.28 * d, .76 - .42 * d) + .13 * (noise(i, 207) - .5);
      position.push(x, height(centre[0] + x, centre[1] + y) + up, -y);
      metres.push(d);
    }
    for (const [faces, name, mat] of [[water, 'rim', liquid], [bank, 'bank', solids[6]]]) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(position, 3));
      geo.setAttribute(name, new T.Float32BufferAttribute(metres, 1));
      geo.setIndex(new T.BufferAttribute(faces, 1));
      if (faces === bank) geo.computeVertexNormals();
      site.add(new T.Mesh(geo, mat));
    }
    yield;
    const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
    const jets = new T.InstancedMesh(new T.PlaneGeometry(), steam, 42);
    for (let i = 0; i < jets.count; i++) {
      const j = water[Math.floor(noise(i, 207) * water.length)] * 3;
      const x = centre[0] + vertices[j] / 50, y = centre[1] + vertices[j + 1] / 50;
      matrix.makeScale(34 + 36 * noise(i, 208), 3.5 + 7.2 * noise(i, 209), 1);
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
    // 沿用碰撞数据给出的中心、半径和高度，近岸与外围按体量选择扫描层级。
    const bins = [[], [], [], [], [], [], [], []];
    for (let i = 0; i < mounds.length; i++) {
      if (i % 384 === 0) yield;
      const [x, y, size, tall, id] = mounds[i];
      const bin = size < 2.6 && tall < 4.3 ? 3 + id % 3 : 6 + id % 2;
      bins[bin].push([x, y, -tall * .035, size, tall, size * (.85 + .42 * noise(id, 96)), id]);
    }
    for (let i = 0; i < 3700; i++) {
      const d = -.35 + noise(i, 72) ** 1.27 * 5;
      const [x, y] = bankPoint(noise(i, 71), d);
      const r = .15 + .92 * noise(i, 75) ** 2.6, kind = r < .48 ? 2 : i % 2;
      if (lookout(x, y, r) || lagoonInset(x, y) > .5) continue;
      const up = Math.min(.57, 1.18 - .42 * d);
      bins[kind].push([x, y, Math.max(0, up) + r * .07, r, r * (.5 + .54 * noise(i, 81)), r * (.7 + .6 * noise(i, 82)), i]);
      if (i % 384 === 0) yield;
    }
    const basalt = scannedRocks();
    for (let b = 0; b < bins.length; b++) {
      const data = bins[b];
      if (!data.length) continue;
      const rock = basalt(b, b < 2 || b >= 6 ? 2 : 3);
      const mesh = new T.InstancedMesh(rock, solids[b < 3 ? 0 : 5], data.length);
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
