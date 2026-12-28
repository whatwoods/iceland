// 路遇的画面：车和双闪、羊和羊圈、终点旗、极光、天光、彩虹、风墙。第一次用到才建，没有路遇时整组不画。
import * as T from 'three';
import { SiteMesh } from '../world/site-mesh.js';
import { fadeScenery } from '../world/camera-fade.js';
import { sunlitMaterial } from '../world/sunlit-material.js';
import { airGLSL } from '../world/climate.js';
import { farGeometry, loadCar } from '../fleet.js';
import { finishBatch, releaseBatch, dropBatch } from '../render/instance-batch.js';
import { eventFixtures } from './event-fixtures.js';
import { coursePoint } from './course.js';
import { rivalMaterial, signalGeometry, signals } from './rival-material.js';
import { sizeOf } from './roam-road.js';

const wool = [0xf3ecdb, 0x6a5648, 0xe2d6bf], tau = Math.PI * 2;

// ===== 羊 =====
/** 毛茸茸的身子：椭球上起一层小疙瘩，肚子暗一点。 */
function fleece() {
  const m = new SiteMesh();
  m.grid(18, 11, (u, v) => {
    const a = u * tau, b = (v - 0.5) * Math.PI, k = 1 + 0.07 * Math.sin(a * 5 + v * 9) * Math.cos(b) + 0.05 * Math.sin(a * 9 - v * 21) * Math.cos(b);
    const back = 1 + 0.12 * Math.sin(b); // 臀部比肩宽
    return [0.33 * k * back * Math.cos(b) * Math.cos(a), 0.66 + 0.30 * k * Math.cos(b) * Math.sin(a), -0.62 * Math.sin(b) * k];
  }, (u, v) => {
    const up = Math.sin(u * tau), s = 0.80 + 0.18 * up + 0.07 * Math.sin(u * 31 + v * 23);
    return [s, s * 0.985, s * 0.95];
  });
  m.ellipsoid(0, 0.70, -0.63, 0.075, 0.13, 0.06, 0xe9e2d2, 0, 7);
  return m.geometry();
}
/** 头以脖子根为原点，朝 +z。羊毛脖子、长脸、耳朵、弯角。 */
function face() {
  const m = new SiteMesh();
  m.ellipsoid(0, 0.06, 0.05, 0.15, 0.17, 0.19, 0xeee7d8, 0, 9);
  m.ellipsoid(0, 0.15, 0.21, 0.095, 0.105, 0.13, 0xd9cdb8, 0, 9);
  m.ellipsoid(0, 0.09, 0.34, 0.062, 0.062, 0.115, 0xc9b9a2, 0, 8);
  m.ellipsoid(0, 0.075, 0.435, 0.045, 0.035, 0.028, 0x5a4a44, 0, 6);
  for (const s of [-1, 1]) {
    m.ellipsoid(s * 0.155, 0.17, 0.15, 0.085, 0.03, 0.045, 0xcbb9a4, 0, 6);
    m.ellipsoid(s * 0.083, 0.17, 0.27, 0.016, 0.02, 0.022, 0x1d1916, 0, 5);
    m.grid(5, 7, (u, v) => {
      const a = v * 3.6, r = 0.085 + v * 0.02, w = 0.026 * (1 - 0.75 * v), c = u * tau;
      return [s * (0.055 + v * 0.085 + Math.cos(c) * w), 0.235 + Math.sin(a) * r * 0.75 + Math.sin(c) * w, 0.16 - (1 - Math.cos(a)) * r + Math.cos(c) * w * 0.5];
    }, 0x9c8b70);
  }
  return m.geometry();
}
function shank() {
  const m = new SiteMesh();
  m.box(0, -0.44, 0, 0.058, 0.46, 0.066, 0x9c8c78);
  m.box(0, -0.45, 0.008, 0.066, 0.06, 0.088, 0x2d2723);
  return m.geometry();
}
/** 一片木栏杆，长一米，按要的长度拉；第二根桩在另一头的下一片上。 */
function hurdle() {
  const m = new SiteMesh();
  m.box(-0.5, -0.5, 0, 0.055, 1.72, 0.13, 0x7d6a55);
  for (const [y, c] of [[0.28, 0x9a866b], [0.6, 0xa99579], [0.94, 0xb8a486]]) m.box(0, y, 0.05, 1, 0.13, 0.035, c);
  return m.geometry();
}
function pennant() {
  const m = new SiteMesh();
  m.box(0, -0.3, 0, 0.07, 4.9, 0.07, 0xd9d6cc);
  m.box(0, -0.1, 0, 0.3, 0.16, 0.3, 0x3a3f41);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) m.grid(2, 1, (u, v) => {
    const a = (x + u) / 6, b = (y + v) / 4;
    return [0.04 + a * 1.55, 3.25 + b * 1.2 - 0.12 * a, 0.14 * Math.sin(6.5 * a + 0.5 * b) * a];
  }, (x + y) % 2 ? 0x1f2628 : 0xf6f4ea);
  return m.geometry();
}
function triangle() {
  const m = new SiteMesh(), at = (i, r) => [Math.sin((i * tau) / 3) * r, 0.24 + Math.cos((i * tau) / 3) * r];
  for (let i = 0; i < 3; i++) for (const [a, b, c, z] of [[0.27, 0.19, 0xd8301c, 0], [0.19, 0.15, 0xf2efe6, 0.004]]) m.grid(1, 1, (u, v) => {
    const q = at(i, 1), r = at(i + 1, 1), k = v ? b : a;
    return [(q[0] + (r[0] - q[0]) * u) * k, 0.24 + (q[1] - 0.24 + (r[1] - q[1]) * u) * k, z];
  }, c);
  m.box(0, 0, -0.06, 0.42, 0.02, 0.14, 0x33302c);
  return m.geometry();
}

// ===== 光斑：双闪 =====
function lamps(group) {
  const max = 28, g = new T.BufferGeometry(), pixels = { value: 405 };
  for (const [name, size] of [['position', 3], ['color', 4]]) g.setAttribute(name, new T.BufferAttribute(new Float32Array(max * size), size).setUsage(T.DynamicDrawUsage));
  const mesh = new T.Points(g, new T.ShaderMaterial({
    uniforms: { pixels }, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 color;uniform float pixels;varying vec4 tint;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);v.xyz*=1.-.28/max(1.,-v.z);gl_Position=projectionMatrix*v;
      float d=max(.5,-v.z),px=1.15*pixels*projectionMatrix[1][1]/d;
      gl_PointSize=clamp(px,5.,170.);tint=color*vec4(1.,1.,1.,min(1.,px*px/20.+.45));}`,
    // 白天也看得见：芯子盖住底色，外圈才是加色的光晕。
    fragmentShader: `varying vec4 tint;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;
      float core=1.-smoothstep(.012,.05,r),glow=pow(1.-r,4.);
      gl_FragColor=vec4((tint.rgb*(core*1.25+glow*tint.a*.62)+vec3(.5,.38,.12)*(1.-smoothstep(.0,.02,r)))*step(.01,tint.r),core*.92);}`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  mesh.layers.enable(6);
  mesh.onBeforeRender = (r) => { pixels.value = r.domElement.height; };
  group.add(mesh);
  let n = 0;
  return {
    start() { n = 0; },
    add(x, y, z, glow) {
      if (n >= max) return;
      g.attributes.position.setXYZ(n, x, y, z);
      g.attributes.color.setXYZW(n++, 1, 0.52, 0.05, glow);
    },
    end() {
      mesh.visible = n > 0;
      g.setDrawRange(0, n);
      if (n) g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    },
  };
}

// ===== 天上的 =====
const soft = { transparent: true, depthWrite: false, side: T.DoubleSide };
const adding = { ...soft, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor };
function auroraMesh(env) {
  const g = new T.PlaneGeometry(1, 1, 90, 1), u = { ...env.u, glow: { value: 0 }, bloom: { value: 0 }, red: { value: 0 } };
  const m = new T.Mesh(g, new T.ShaderMaterial({
    ...adding, uniforms: u,
    vertexShader: `uniform float seconds,bloom;varying vec2 st;varying float far;
      void main(){st=uv;float x=(uv.x-.5)*(6400.+3600.*bloom),a=uv.x*17.;
      vec3 p=vec3(x,520.+uv.y*(1500.+1100.*bloom)+90.*sin(a*.37+seconds*.05),420.*sin(a*.62+seconds*.045)+170.*sin(a*1.71-seconds*.07));
      vec4 v=modelViewMatrix*vec4(p,1.);far=-v.z;gl_Position=projectionMatrix*v;}`,
    fragmentShader: airGLSL + `uniform float glow,bloom,red;varying vec2 st;varying float far;
      void main(){
        float x=st.x*7.,edge=smoothstep(0.,.16,st.x)*smoothstep(1.,.84,st.x);
        float ray=texture2D(field,vec2(x*.115+seconds*.0021,.31)).a,fine=texture2D(field,vec2(x*.52-seconds*.0034,.77)).a;
        float body=texture2D(field,vec2(x*.021+seconds*.0007,.12)).a;
        ray=.20+1.35*ray*ray+.55*fine*ray;
        float low=.05+.05*sin(x*1.3+seconds*.11),h=max(0.,st.y-low);
        float up=smoothstep(0.,.045,h)*(exp(-h*mix(5.2,3.4,ray))+.10*exp(-h*1.5))*smoothstep(1.,.72,st.y);
        vec3 tint=mix(vec3(.13,1.,.46),vec3(.46,.24,.86),smoothstep(.16,.62,h));
        vec3 blood=mix(mix(vec3(.30,.95,.42),vec3(1.,.17,.24),smoothstep(.01,.09,h)),vec3(.74,.10,.42),smoothstep(.30,.80,h));
        tint=mix(tint,blood,red);
        float k=glow*edge*ray*up*(.35+1.1*smoothstep(.25,.62,body))*(1.15+.55*bloom+1.1*red);
        gl_FragColor=vec4(emitColor(1.-exp(-tint*k)),0.);
      }`,
  }));
  return { mesh: m, u };
}
function shaftMesh(env) {
  const g = new T.BufferGeometry(), pos = [], uv = [], index = [];
  // 每束：脚下的东西偏移、南北偏移、宽。
  const beams = [[0, 0, 74], [-70, 40, 46], [62, -30, 38], [130, 70, 88], [-150, -20, 60], [18, 96, 30], [-34, -88, 34],
    [540, -320, 130], [-620, 260, 96], [260, 780, 110], [-320, -860, 150], [980, 520, 170], [-1050, -260, 140]];
  beams.forEach(([x, z, w], i) => {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      pos.push(x, w, z);
      uv.push(a, b + i * 2);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
  });
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  const u = { ...env.u, glow: { value: 0 } };
  const m = new T.Mesh(g, new T.ShaderMaterial({
    ...adding, uniforms: u,
    vertexShader: `uniform vec3 sun;varying vec2 st;varying float seed,near;varying vec3 at;
      void main(){float i=floor(uv.y*.5);st=vec2(uv.x,uv.y-i*2.);seed=i;
      vec3 base=(modelMatrix*vec4(position.x,0.,position.z,1.)).xyz,axis=normalize(vec3(sun.x,max(.22,sun.y),sun.z));
      vec3 side=normalize(cross(axis,cameraPosition-base)+vec3(1e-4));
      at=base-axis*30.+axis*(st.y*1150./max(.45,axis.y))+side*(st.x-.5)*position.y*(1.5-.35*st.y);
      near=distance(at,cameraPosition);gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);}`,
    fragmentShader: airGLSL + `uniform float glow;varying vec2 st;varying float seed,near;varying vec3 at;
      void main(){float q=st.x*2.-1.,across=pow(max(0.,1.-q*q),1.6);
        float dust=.72+.5*texture2D(field,vec2(st.x*.05+seed*.31,st.y*.16-seconds*.0012)).a;
        float live=.72+.28*sin(seconds*(.13+.03*seed)+seed*2.1);
        float k=glow*across*dust*live*(.13+.10*exp(-st.y*4.))*smoothstep(1.,.55,st.y)*smoothstep(24.,260.,near);
        vec3 c=beamTint*vec3(1.,.95,.82)*k*exp(-near*.00006);
        gl_FragColor=vec4(emitColor(c),0.);}`,
  }));
  return { mesh: m, u };
}
/** 彩虹跟着人走：以背着太阳的方向为轴，主虹四十二度，副虹五十一度、颜色倒过来。 */
function bowMesh(env) {
  const g = new T.PlaneGeometry(1, 1, 120, 1), u = { ...env.u, glow: { value: 0 } };
  const m = new T.Mesh(g, new T.ShaderMaterial({
    ...adding, uniforms: u,
    vertexShader: `uniform vec3 sun;varying float v,rise;
      void main(){v=uv.y;vec3 k=-normalize(sun),e=normalize(cross(k,vec3(0.,1.,0.))),f=cross(e,k);
      float a=uv.x*6.28318,r=radians(mix(37.,56.,uv.y));vec3 d=k*cos(r)+(e*cos(a)+f*sin(a))*sin(r);rise=d.y;
      gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+d*640.,1.);}`,
    fragmentShader: airGLSL + `uniform float glow;varying float v,rise;
      vec3 band(float t){return max(vec3(0.),1.-abs(t*vec3(1.)-vec3(.80,.52,.24))*vec3(3.1,3.2,3.4));}
      void main(){float r=mix(37.,56.,v);
        vec3 c=band((r-40.3)/2.3)*.29+band((53.3-r)/3.1)*.085;
        c+=vec3(.045)*smoothstep(41.,37.,r); // 虹里面比外面亮
        gl_FragColor=vec4(emitColor(c*glow*smoothstep(-.03,.06,rise)*daylight),0.);}`,
  }));
  return { mesh: m, u };
}
/** 风墙的一个面：几层竖着的尘幕前后错开，顶上翻卷。 */
function wallMesh(env) {
  const g = new T.InstancedBufferGeometry(), plane = new T.PlaneGeometry(1, 1, 40, 1);
  g.index = plane.index;
  for (const k of ['position', 'uv']) g.setAttribute(k, plane.attributes[k]);
  // [往里错开多少米, 种子]，两个面各四层
  g.setAttribute('layer', new T.InstancedBufferAttribute(new Float32Array([0, 0, 1, 70, 1, 1, 150, 2, 1, 250, 3, 1, 0, 4, 0, 70, 5, 0, 150, 6, 0, 250, 7, 0]), 3));
  const u = { ...env.u, shape: { value: new T.Vector4() }, snowy: { value: 0 }, show: { value: 0 }, thick: { value: 1000 } };
  const m = new T.Mesh(g, new T.ShaderMaterial({
    ...soft, premultipliedAlpha: false, uniforms: u,
    vertexShader: `attribute vec3 layer;uniform vec4 shape;uniform float thick,seconds;varying vec2 st;varying vec3 at;varying float seed;
      void main(){seed=layer.y;float z=layer.z>.5?-layer.x:-thick+layer.x,x=(uv.x-.5)*shape.x,h=shape.y*(1.+.07*seed*(1.-layer.z));
      z+=60.*sin(x*.0031+seed*1.7)+34.*sin(x*.0083-seed);st=vec2(x,uv.y);
      at=(modelMatrix*vec4(x,-90.+uv.y*(h+90.),z,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);}`,
    fragmentShader: airGLSL + `uniform vec4 shape;uniform float snowy,show;varying vec2 st;varying vec3 at;varying float seed;
      void main(){
        // 尘团：大团套小团，边上翻卷。取模糊一点的层级，不让细纹拉成布褶。
        vec2 p=vec2(st.x,st.y*shape.y)*.001+seed*vec2(.37,.61);float t=seconds;
        float a=textureLod(field,p*vec2(.30,.36)+vec2(t*.0012,-t*.0016),3.).r;
        vec2 q=p*vec2(.74,.86)+(a-.5)*.05+vec2(-t*.0016,-t*.0030);
        float b=textureLod(field,q,3.).r,up=textureLod(field,q+vec2(.010,.030),3.).r;
        vec2 r=p*vec2(1.9,2.1)+(b-.5)*.05+vec2(t*.0022,-t*.0052);
        float c=1.-abs(2.*textureLod(field,r,2.5).r-1.),rim=c-(1.-abs(2.*textureLod(field,r+vec2(.012,.032),2.5).r-1.));
        float puff=a*.5+b*.36+c*.14,top=.34+.86*a+.30*(b-.5)+.10*(c-.6);
        float body=smoothstep(top,top-.26,st.y);
        float ends=smoothstep(.5,.30,abs(st.x)/shape.x),near=distance(at,cameraPosition);
        float k=body*ends*show*smoothstep(26.,210.,near)*(.74+.26*b);
        if(k<.004)discard;
        vec3 V=normalize(at-cameraPosition),base=mix(vec3(.66,.55,.39),vec3(.82,.86,.90),snowy);
        float lit=.66+.34*puff+.75*(b-up)+.35*rim+.16*st.y-.20*exp(-st.y*6.);
        // 迎着太阳的边透亮，背着的那面发暗。
        float glowing=pow(max(0.,dot(V,sun)),6.)*.35*(1.-body*.6);
        vec3 light=daylight*(fillTint*.85+beamTint*(.42+glowing)*(1.-.45*smoothstep(.4,.9,cloud)))+vec3(.05,.065,.09)*(1.-daylight);
        // 雪墙是冷的：冬天太阳低，照着沙的那份橙色收掉大半，免得像沙。
        float grey=dot(light,vec3(.30,.55,.15));light=mix(light,grey*vec3(.93,1.,1.08),snowy*.8);
        vec3 col=base*light*lit;
        vec3 air=mix(horizonColor(V),base*light*.95,.55);
        col=mix(col,air,1.-exp(-near*(.00016+mist*.9)));
        gl_FragColor=vec4(emitColor(clamp(col,0.,1.)),k);
      }`,
  }));
  m.renderOrder = 9;
  return { mesh: m, u };
}

export function roamWorld(scene, ground, jobs, env, renderer) {
  const fixtures = eventFixtures(ground, 'roamProps', env.u.seconds);
  const root = new T.Group(), fleet = new Map(), touch = { nearest: {} };
  root.visible = false;
  scene.add(root);
  let mat = null, paint = null, glow = null, props = null, sky = {}, blink = 0, seen = null, penSpot = null;
  const at = new T.Object3D(), part = new T.Object3D(), matrix = new T.Matrix4(), tint = new T.Color(), all = [];
  function batch(geo, max, material) {
    const mesh = new T.InstancedMesh(geo, material, max);
    mesh.setColorAt(0, tint.setHex(0xffffff));
    mesh.count = 0;
    mesh.frustumCulled = false;
    root.add(mesh);
    all.push(mesh);
    return mesh;
  }
  function car(id) {
    let f = fleet.get(id);
    if (f) return f;
    paint ||= sunlitMaterial(rivalMaterial(env), env);
    f = { mesh: batch(new T.BufferGeometry(), 4, paint), lamp: null };
    f.mesh.castShadow = true;
    f.mesh.layers.enable(6);
    fleet.set(id, f);
    loadCar(id, '-far').then(async (file) => {
      const { geometry } = await jobs.add(farGeometry(file), 2, 'roamFleet');
      f.mesh.geometry.dispose();
      f.mesh.geometry = signalGeometry(geometry, file, f.mesh.instanceMatrix.count);
      f.lamp = corners(geometry, sizeOf(id));
    }).catch((e) => {
      fleet.delete(id);
      dropBatch(f.mesh, all);
      console.error(e);
    });
    return f;
  }
  // 双闪的位置：尾灯在哪，转向灯就在它旁边；前面取车头两角。
  function corners(g, size) {
    const p = g.attributes.position, c = g.attributes.color;
    let y = 0, z = 0, x = 0, n = 0, front = 0;
    for (let i = 0; i < p.count; i++) {
      front = Math.max(front, p.getZ(i));
      if (Math.abs(c.getX(i) * 255 - 120) > 2 || c.getY(i) * 255 > 9 || c.getZ(i) * 255 > 7 || p.getZ(i) > 0 || Math.abs(p.getX(i)) < size.width * 0.45) continue;
      x += Math.abs(p.getX(i));
      y += p.getY(i);
      z += p.getZ(i);
      n++;
    }
    return { back: n > 5 ? [x / n, y / n, z / n - 0.06] : [size.width * 0.8, 0.78, -size.length * 0.98], front: [size.width * 0.78, n > 5 ? Math.min(0.8, y / n) : 0.7, front * 0.95] };
  }
  function stuff() {
    if (props) return props;
    mat = sunlitMaterial(fadeScenery(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })), env);
    props = { body: batch(fleece(), 16, mat), head: batch(face(), 16, mat), leg: batch(shank(), 64, mat), fence: batch(hurdle(), 24, mat), flag: batch(pennant(), 2, mat), sign: batch(triangle(), 1, mat) };
    props.body.castShadow = true;
    return props;
  }
  function stamp(mesh, transform, color = 0xffffff) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(mesh.count, transform);
    mesh.setColorAt(mesh.count++, tint.setHex(color));
  }
  function child(mesh, x, y, z, rx, ry = 0, color) {
    part.position.set(x, y, z);
    part.rotation.set(rx, ry, 0);
    part.updateMatrix();
    stamp(mesh, matrix.multiplyMatrices(at.matrix, part.matrix), color);
  }
  const height = (x, y) => ground.contact(x, y, Infinity, touch).h;
  /** 用到才建；先在后台编译，编好了再露面。 */
  function heaven(kind, make, camera) {
    let s = sky[kind];
    if (!s) {
      s = sky[kind] = make(env);
      s.mesh.frustumCulled = false;
      s.mesh.visible = false;
      root.add(s.mesh);
      renderer.compileAsync(s.mesh, camera, scene).catch(() => {}).then(() => (s.ready = true));
    }
    s.used = true;
    s.mesh.visible = !!s.ready;
    return s;
  }
  function fence(pen) {
    // 圈是十四片栏杆围的，朝路的一片空着当门，两边各撇一片把羊往里引。
    const n = 14, w = 2 * pen.R * Math.tan(Math.PI / n), face = Math.atan2(-pen.ux, -pen.uy), list = [];
    const add = (x, y, bx, by) => {
      const h = height(x, y), bh = height(bx, by);
      list.push({ x, y, h, bx, by, bh, r: .075, bottom: Math.min(h, bh) - .62, top: Math.max(h, bh) + 1.1 });
    };
    const spot = (a) => [pen.x + Math.sin(a) * pen.R / Math.cos(Math.PI / n), pen.y + Math.cos(a) * pen.R / Math.cos(Math.PI / n)];
    for (let i = 1; i < n; i++) add(...spot(face + ((i - 0.5) / n) * tau), ...spot(face + ((i + 0.5) / n) * tau));
    for (const s of [-1, 1]) {
      const [x, y] = spot(face + (s * 0.5 * tau) / n), out = pen.off * pen.side - pen.R - pen.road - 0.4, ox = -pen.ux * out, oy = -pen.uy * out, k = s * w * 0.55;
      add(x, y, x + ox - pen.uy * k, y + oy + pen.ux * k);
    }
    return list;
  }
  return function draw(event, eye, ox, oy, dt, camera, active) {
    fixtures.begin(event);
    if (!event) {
      fixtures.commit();
      if (root.visible || seen) {
        root.visible = false;
        seen = penSpot = null;
        // 路遇结束后保留车的解码数据和羊。天上道具很少复现，整组回收。
        for (const { mesh } of fleet.values()) releaseBatch(mesh);
        for (const [k, s] of Object.entries(sky)) {
          root.remove(s.mesh);
          s.mesh.geometry.dispose();
          s.mesh.material.dispose();
          delete sky[k];
        }
      }
      return;
    }
    root.visible = active;
    for (const m of all) m.count = 0;
    for (const s of Object.values(sky)) s.used = false;
    blink = (blink + dt) % 1000;
    glow ||= lamps(root);
    glow.start();
    if (seen !== event) {
      seen = event;
      penSpot = null;
    }
    const s = event.s, day = env.u.daylight.value;
    for (const a of event.actors) {
      const f = car(a.model);
      // 首次下载时玩家可能已经追上。和普通车流一样，车身、灯光和接触必须同时出现。
      if (!f.lamp) { a.cover = 0; continue; }
      const away = Math.hypot(a.x - eye.x, a.y - eye.y);
      // 搭把手允许在 17 米内停车。已停稳且隔着两台车长时，可让迟到的求助车渐入。
      if (a.cover === 0 && away < 32 && !(a.parked && away > 10 && Math.abs(eye.speed) < 1.2)) continue;
      // 进区路在 430 米外会换下一件路遇，先让已结束的车队驶远、逐渐退场。
      const target = s.after ? 1 - smooth(310, 420, away) : 1;
      const cover = a.cover ?? 0;
      a.cover = dt ? Math.max(cover - dt * 3.6, Math.min(cover + dt * 3.6, target)) : target;
      if (!a.cover) continue;
      at.position.set(a.x - ox, a.h, oy - a.y);
      at.rotation.set(0, Math.PI - Math.atan2(a.ux, a.uy), 0);
      at.rotateX(-a.pitch);
      at.rotateZ(a.roll);
      at.updateMatrix();
      signals(f.mesh, 0, a.cover);
      stamp(f.mesh, at.matrix, a.tint);
      // 双闪一分钟八十多下；打招呼时闪得快。
      const lit = a.flash > 0 ? (a.flash % 0.4) > 0.2 : a.hazard && blink % 0.72 < 0.4;
      if (!lit || a.cover < .5) continue;
      const face = ((eye.x - a.x) * a.ux + (eye.y - a.y) * a.uy) / Math.max(1, away);
      for (const [x, y, z] of [face < 0.15 ? f.lamp.back : null, face > -0.15 ? f.lamp.front : null].filter(Boolean)) for (const k of [-1, 1]) {
        part.position.set(x * k, y, z).applyMatrix4(at.matrix);
        glow.add(part.position.x, part.position.y, part.position.z, 0.55 + 0.45 * (1 - day));
      }
    }
    if (event.kind === 'help' && s.phase !== 'after') {
      const m = stuff(), q = coursePoint(event.way, event.actors[0].meters - 32), off = event.actors[0].lane - 0.35, x = q.x + q.uy * off, y = q.y - q.ux * off;
      at.position.set(x - ox, height(x, y) + 0.01, oy - y);
      at.rotation.set(0, -Math.atan2(q.ux, q.uy), 0);
      at.updateMatrix();
      fixtures.light(at, ox, oy, .22, .51, 2, 'plastic');
      stamp(m.sign, at.matrix);
    }
    if (event.flags) {
      const m = stuff(), q = coursePoint(event.way, event.flags);
      for (const k of [-1, 1]) {
        const off = k * (q.half + 1.2), x = q.x + q.uy * off, y = q.y - q.ux * off;
        at.position.set(x - ox, height(x, y), oy - y);
        at.rotation.set(0, Math.PI - Math.atan2(q.ux, q.uy) + (k > 0 ? Math.PI : 0) + 0.12 * Math.sin(blink * 1.7 + k), 0);
        at.updateMatrix();
        fixtures.light(at, ox, oy, .044, 4.6, 5, 'metal');
        stamp(m.flag, at.matrix);
      }
    }
    if (event.sheep) {
      const m = stuff();
      if (!penSpot) penSpot = fence(event.pen);
      for (const rail of penSpot) {
        const { x: x0, y: y0, h: h0, bx: x1, by: y1, bh: h1 } = rail;
        fixtures.add(rail);
        const len = Math.hypot(x1 - x0, y1 - y0);
        at.position.set((x0 + x1) / 2 - ox, (h0 + h1) / 2 - 0.12, oy - (y0 + y1) / 2);
        at.rotation.set(0, Math.atan2(y1 - y0, x1 - x0), Math.atan2(h1 - h0, len), 'YZX');
        at.scale.set(len, 1, 1);
        at.updateMatrix();
        stamp(m.fence, at.matrix);
      }
      at.scale.set(1, 1, 1);
      at.rotation.order = 'XYZ';
      event.sheep.forEach((a, i) => {
        const go = Math.min(1, a.gait / 1.2), run = Math.max(0, Math.min(1, (a.gait - 2.6) / 2.5)), beat = a.phase * 1.9;
        const h0 = height(a.x + Math.sin(a.angle) * 0.4, a.y + Math.cos(a.angle) * 0.4), h1 = height(a.x - Math.sin(a.angle) * 0.4, a.y - Math.cos(a.angle) * 0.4);
        at.position.set(a.x - ox, (h0 + h1) / 2 + 0.02 * go * Math.abs(Math.sin(beat)) + 0.10 * run * Math.max(0, Math.sin(beat)), oy - a.y);
        at.rotation.set(0, Math.PI - a.angle, 0);
        at.rotateX(-Math.atan2(h0 - h1, 0.8) + 0.10 * run * Math.cos(beat));
        const size = (a.tone === 1 ? 1.12 : 0.94 + ((i * 7) % 5) * 0.03);
        at.scale.setScalar(size);
        at.updateMatrix();
        const coat = wool[a.tone];
        stamp(m.body, at.matrix, coat);
        // 走路时头跟着点，站住了低头吃草。
        const still = 1 - go, graze = still * smooth(0.1, 0.9, Math.sin(blink * 0.33 + i * 2.4)) * 1.05;
        child(m.head, 0, 0.80 - graze * 0.16, 0.52, graze - 0.10 * go + 0.06 * go * Math.sin(beat * 2), 0.35 * still * Math.sin(blink * 0.5 + i), coat);
        for (const f of [1, -1]) for (const k of [-1, 1]) child(m.leg, k * 0.17, 0.45, f * 0.36, (0.16 + 0.34 * go * 0.8 + 0.3 * run) * go * Math.sin(beat + (f * k > 0 ? 0 : Math.PI)), 0, coat);
        at.scale.setScalar(1);
      });
    }
    if (event.kind === 'light') {
      const p = event.at;
      if (event.night) {
        const a = heaven('aurora', auroraMesh, camera);
        a.mesh.position.set(p.x - ox, 0, oy - p.y);
        a.mesh.rotation.y = -Math.atan2(p.ux, p.uy);
        a.u.glow.value = s.glow * 0.95;
        a.u.bloom.value = smooth(0, 1, s.bloom);
        a.u.red.value = +event.rare;
      } else {
        const b = heaven('shaft', shaftMesh, camera);
        b.mesh.position.set(p.x - ox, ground.geo.base(p.x, p.y), oy - p.y);
        b.u.glow.value = s.glow * (1 - 0.15 * s.clear);
        if (event.rare) heaven('bow', bowMesh, camera).u.glow.value = s.glow * (0.4 + 0.6 * Math.max(s.clear, s.bloom)) * (env.u.sun.value.y < 0.6 ? 1 : 0);
      }
    }
    if (event.kind === 'front') {
      const w = heaven('wall', wallMesh, camera), x = event.ox + event.ux * s.at, y = event.oy + event.uy * s.at;
      w.mesh.position.set(x - ox, ground.geo.base(event.ox, event.oy), oy - y);
      w.mesh.rotation.y = Math.PI - Math.atan2(event.ux, event.uy);
      w.u.shape.value.set(event.wide, (event.rare ? 700 : 400) * (0.25 + 0.75 * s.rise), 0, 0);
      w.u.thick.value = event.thick;
      w.u.snowy.value = +event.snow;
      w.u.show.value = s.rise * s.fade * (1 - 0.8 * s.dense);
    }
    for (const s of Object.values(sky)) if (!s.used) s.mesh.visible = false;
    if (active) fixtures.commit();
    else ground.roamProps = null;
    glow.end();
    for (const m of all) finishBatch(m, m.material === paint);
  };
}
function smooth(a, b, v) {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
