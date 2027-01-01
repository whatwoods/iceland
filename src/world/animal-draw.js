import * as T from 'three';
import codec from '../car-codec.js';
import { inflateSteps } from '../fleet.js';
import silhouettes from '../generated/animals.js';
import { finishBatch } from '../render/instance-batch.js';
import { fadeScenery } from './camera-fade.js';
import { sunlitMaterial } from './sunlit-material.js';
import { plantingHeight } from './near-ground.js';
import { groundFrustum } from './terrain-grid.js';
import { boneCount, stockPose, birdPose, swimPose } from './animal-pose.js';

// 数据按 position / index / normal / color / skin 排列。三个精度的绑定坐标完全相同。
function geometry(data, at) {
  const header = new Uint16Array(data.buffer, data.byteOffset + at, 2);
  const vertices = header[0], faces = header[1];
  const g = new T.BufferGeometry();
  at += 4;
  const p = new Int16Array(data.buffer, data.byteOffset + at, vertices * 3);
  const positions = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) positions[i] = p[i] * .0001;
  g.setAttribute('position', new T.BufferAttribute(positions, 3));
  at += p.byteLength;
  g.setIndex(new T.BufferAttribute(new Uint16Array(data.buffer, data.byteOffset + at, faces * 3), 1));
  at += faces * 6;
  g.setAttribute('normal', new T.BufferAttribute(new Int8Array(data.buffer, data.byteOffset + at, vertices * 3), 3, true));
  at += vertices * 3;
  g.setAttribute('color', new T.BufferAttribute(data.subarray(at, at + vertices * 3), 3, true));
  at += vertices * 3;
  g.setAttribute('animalSkin', new T.BufferAttribute(data.subarray(at, at + vertices * 4), 4));
  return { g, next: at + vertices * 4 };
}

export function* animalDetail(file) {
  const data = yield* inflateSteps(new Uint8Array(file, 4), new DataView(file).getUint32(0, true));
  const high = geometry(data, 0);
  yield;
  const medium = geometry(data, high.next);
  if (medium.next !== data.length) throw Error('动物网格长度不一致');
  return [high.g, medium.g];
}

// Three 的局部纹理更新不能跨行。每行容纳 16 只，常见的整群只需传一次。
const stride = boneCount * 4 + 2, perRow = 16;
const skinning = `
  attribute vec4 animalSkin;
  uniform highp sampler2D poses;
  ivec2 poseAt(int i){
    return ivec2((gl_InstanceID%${perRow})*${stride}+i, gl_InstanceID/${perRow});
  }
  mat4 pose(int bone){
    int i=bone*4;
    return mat4(texelFetch(poses,poseAt(i),0),texelFetch(poses,poseAt(i+1),0),
                texelFetch(poses,poseAt(i+2),0),texelFetch(poses,poseAt(i+3),0));
  }`;
const albedo = `
  vec4 markings=texelFetch(poses,poseAt(${boneCount*4}),0);
  vec4 mane=texelFetch(poses,poseAt(${boneCount*4+1}),0);
  visibility=mane.w;
  vec3 base=pow(color,vec3(2.2));
  vec3 dye=instanceColor;
  int region=int(animalSkin.w);
  if(region==0)dye=vec3(1.);
  if(region==2)dye=mix(dye,vec3(.064,.046,.037),smoothstep(1.31,1.47,position.z));
  if(region==3){
    float sock=1.-smoothstep(markings.a-.052,markings.a+.061,position.y);
    dye=mix(mix(markings.rgb,vec3(.94),sock),dye,smoothstep(.245,.402,position.y));
  }
  if(region==4)dye=mix(dye,vec3(.98),step(.01,markings.a));
  if(region==5)dye=markings.rgb;
  if(region==6)dye=mane.rgb;
  vColor=vec4(base*dye,1.);
  coat=vec4(position,region==1||region==6?1.:0.);`;
const fur = `
  if(visibility<1.){
    float threshold=fract(dot(floor(gl_FragCoord.xy),vec2(.7548777,.5698403)));
    if(visibility>=0. ? threshold>=visibility : threshold<1.+visibility)discard;
  }
  float closeUp=coat.w*smoothstep(.062,.47,gl_FragCoord.w);
  if(closeUp>.001){
    vec3 f=coat.xyz;
    float fiber=sin(773.*f.x+429.*f.z+24.*sin(f.y*9.+f.z*8.));
    float patches=sin(f.y*103.+f.z*23.)*sin(f.x*113.-f.z*157.+fiber);
    diffuseColor.rgb*=1.+closeUp*(.028*fiber+.049*patches);
  }`;

function skin(material, texture, shadow, horse = false) {
  material.customProgramCacheKey = () => 'wildlife' + shadow + horse;
  material.onBeforeCompile = shader => {
    shader.uniforms.poses = { value: texture };
    shader.vertexShader = skinning + '\n' + shader.vertexShader
      .replace('void main() {', 'void main() { mat4 deform=pose(int(animalSkin.x))*(1.-animalSkin.z/255.)+pose(int(animalSkin.y))*(animalSkin.z/255.);')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=mat3(deform)*normal;')
      .replace('#include <begin_vertex>', 'vec3 transformed=(deform*vec4(position,1.)).xyz;');
    if (horse) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        // 低太阳的直射光保留色温，但别把浅毛压到同一片高光里。
        float heightK=smoothstep(.18,1.55,coat.y);
        float nap=.94+.06*sin(coat.z*14.+coat.y*6.)*sin(coat.x*11.+coat.z*5.);
        vec3 coatLight=outgoingLight*nap*(.49+.41*heightK);
        coatLight=mix(coatLight,vec3(dot(coatLight,vec3(.27,.58,.15))),.24);
        outgoingLight=coatLight/(1.+.53*coatLight);
        #include <opaque_fragment>`);
    }
    if (!shadow) {
      shader.vertexShader = 'varying vec4 coat;varying float visibility;\n' + shader.vertexShader.replace('#include <color_vertex>', albedo);
      shader.fragmentShader = 'varying vec4 coat;varying float visibility;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + fur);
    }
  };
  return material;
}

const coats = [
  [0xbfad98,0x443028,0x261f1b,.267], [0x744e3c,0x48261c,0x34211b,0],
  [0x593b30,0x271f1f,0x211a19,0], [0xc6bdb2,0x71635c,0x52463d,.205],
  [0x996046,0x915139,0xf3d6ac,.16], [0x38302d,0x292224,0x1f1b1a,0],
  [0xbdbbb6,0xb3a287,0xe8d5bb,0],
];
const fleeces = [
  [0xf0e9d7,0xd5c6af], [0x705143,0x392d27], [0xe8deca,0x58443a],
  [0xd7c4ae,0xb49a80], [0x534e48,0x332f2d], [0xf8f1e2,0xc9b49c],
];
const colors = [fleeces, coats].map(set => set.map(([wool, mask, hair = mask, socks = 0]) =>
  ({ wool: new T.Color(wool), mask: new T.Color(mask), hair: new T.Color(hair), socks })));

// 日影贴图跟随玩家，拍照时动物可能在贴图之外。所有身体和蹄下的接触暗部合成一个批次。
function contactShadows(root) {
  const g = new T.PlaneGeometry(2,2).rotateX(-Math.PI/2);
  const material = new T.MeshBasicMaterial({
    transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-2,
  });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      vec2 q=2.*vUv-1.;
      diffuseColor=vec4(0.,0.,0.,vColor.r*(1.-smoothstep(.025,1.,dot(q,q))));
    `);
  };
  const mesh = new T.InstancedMesh(g,fadeScenery(material),768);
  const dark = new T.Color(), local = new T.Matrix4();
  mesh.name = 'animalContact';
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(768*3),3);
  mesh.frustumCulled = false;
  mesh.visible = false;
  root.add(mesh);
  function add(frame,x,y,z,w,d,k) {
    if (k<=.004 || mesh.count>=mesh.instanceMatrix.count) return;
    local.makeScale(w,1,d).setPosition(x,y+.009,z).premultiply(frame);
    mesh.setMatrixAt(mesh.count,local);
    mesh.setColorAt(mesh.count++,dark.setRGB(k,0,0));
  }
  return { mesh, add };
}

export function animalDraw(scene, ground, climate, jobs) {
  const batches = new Map(), models = new Map(), nearby = [];
  const root = new T.Group(), frame = new T.Object3D(), up = new T.Vector3(), touch = { nearest: {} };
  const contact = contactShadows(root);
  const cone = new T.Vector4();
  root.name = 'wildlife';
  scene.add(root);
  let car, ox, oy, tier, eyeX, eyeY, eyeH;
  const stock = [], onRoad = [];
  function start(eye, offsetX, offsetY, quality, dt = 0) {
    nearby.length = stock.length = onRoad.length = contact.mesh.count = 0;
    car = eye; ox = offsetX; oy = offsetY; tier = quality;
    for (const mesh of batches.values()) mesh.count = 0;
    for (const level of models.values()) {
      if (level.near && level.arrival < 1) level.arrival = dt ? Math.min(1,level.arrival+dt*4) : 1;
    }
  }

  function needsDetail(levels, d) {
    if (d >= 155 || !jobs?.add) return false;
    return !levels || (!levels.near && !levels.pending && performance.now() >= levels.retryAfter);
  }
  function model(name, d) {
    let levels = models.get(name);
    if (!levels) {
      const data = codec.inflateSync(Uint8Array.from(atob(silhouettes[name]), c => c.charCodeAt(0)));
      levels = { far: geometry(data, 0).g, arrival:0, retryAfter:0 };
      models.set(name, levels);
    }
    if (needsDetail(levels, d)) {
      levels.pending = fetch('./animals/' + name + '.bin').then(r => {
        if (!r.ok) throw Error('动物网格 ' + r.status);
        return r.arrayBuffer();
      }).then(file => jobs.add(animalDetail(file), 1, 'animals')).then(data => {
        levels.near = data;
      }).catch(error => {
        levels.retryAfter = performance.now()+30000;
        levels.pending = null;
        console.error(error);
      });
    }
    return levels;
  }

  function batch(name, lod, geometry) {
    const key = name + lod;
    if (batches.has(key)) return batches.get(key);
    const cap = name==='gull' || name==='puffin' ? 9*24
      : name==='horse' || name==='sheep' ? 128 : name==='deer' ? 108 : 36;
    const rows = Math.ceil(cap/perRow);
    const data = new Float32Array(rows * perRow * stride * 4);
    const poses = new T.DataTexture(data, stride*perRow, rows, T.RGBAFormat, T.FloatType);
    const material = skin(new T.MeshLambertMaterial({ vertexColors: true }), poses, false, name === 'horse');
    const mesh = new T.InstancedMesh(geometry, sunlitMaterial(fadeScenery(material), climate), cap);
    mesh.customDepthMaterial = skin(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), poses, true);
    mesh.castShadow = mesh.receiveShadow = lod === 0;
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.layers.enable(6);
    mesh.name = name;
    mesh.userData.poses = poses;
    if (lod===2) mesh.userData.still = [];
    root.add(mesh);
    batches.set(key, mesh);
    return mesh;
  }

  function draw(a, road = false) {
    const dx = a.x-car.x, dy = a.y-car.y, range = a.kind==='whale' ? 400 : 116;
    if (dx*dx + dy*dy < range*range) nearby.push(a);
    (road ? onRoad : stock).push(a);
  }
  function stamp(a, road) {
    const dx = a.x-eyeX, dz = eyeY-a.y;
    const limit = a.kind==='whale' ? 420 : a.bird ? 168 : road || a.pen || (a.horse && a.homeX===undefined) ? 335 : 218;
    const distance2 = dx*dx + dz*dz;
    if (distance2 >= limit*limit) return;
    const horizontal = Math.sqrt(distance2);
    const scale = a.kind==='whale' ? 4 : a.bird ? .57 : a.horse ? 1.42 : 1;
    const name = a.kind || a.bird || (a.horse ? 'horse' : 'sheep');
    // 近模在画外也能投下日影。保留起跳的脚底高度和转头前的近模预载。
    const outside = Math.min(cone.x*dx+cone.y*dz, cone.z*dx+cone.w*dz) < -3*scale-.01*horizontal
      && !(climate.u.nearShadow?.value && horizontal<24*scale);
    if (outside && !a.jump && !needsDetail(models.get(name),horizontal)) return;
    const size = a.size, yaw = Math.PI - a.angle;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let h, pitch = 0, roll = 0;
    const height = (x, y) => road ? ground.contact(x, y, Infinity, touch).h
      : plantingHeight(ground, x, y, car.x, car.y, tier ? 32 : 12, up);
    if (a.swim || (a.bird && a.airborne)) {
      h = a.h;
      pitch = a.pitch;
      roll = a.bank;
    } else if (road) {
      h = height(a.x, a.y);
      const dx = sin * .35, dy = -cos * .35;
      pitch = Math.atan2(height(a.x-dx,a.y-dy) - height(a.x+dx,a.y+dy), .7);
      roll = Math.atan2(height(a.x-dy,a.y+dx) - height(a.x+dy,a.y-dx), .7);
    } else if (horizontal < 105*scale) {
      h = height(a.x, a.y);
      pitch = Math.atan2(sin*up.x + cos*up.z, up.y);
      roll = Math.atan2(sin*up.z - cos*up.x, up.y);
    } else h = ground.height(a.x, a.y);
    const d = Math.sqrt(distance2 + (eyeH-h)**2);
    if (d >= limit) return;
    if (a.jump) a.footH = h;
    const levels = model(name, d);
    if (outside) return;
    const range = d/scale;
    // 贴近时才加载完也要依次交接远、中、近模。每种动物共用一次计时，不受同屏数量影响。
    const near = Math.max(1-T.MathUtils.smoothstep(levels.arrival,.5,1), T.MathUtils.smoothstep(range,tier ? 16 : 10,tier ? 24 : 15));
    const far = Math.max(1-T.MathUtils.smoothstep(levels.arrival,0,.5), T.MathUtils.smoothstep(range,tier ? 67 : 40,tier ? 88 : 55));
    const hop = a.jump ? .22*Math.sin(Math.PI*a.jump/.46) : 0;
    const shade = (1-T.MathUtils.smoothstep(range,a.horse?42:19,a.horse?72:36)) * (1-hop*2);
    function terrain(x,z,lift) {
      const dy = near===1 ? 0 : (height(a.x+(sin*z+cos*x)*size,a.y+(sin*x-cos*z)*size)-h)/size
        + Math.sin(pitch)*z-Math.sin(roll)*x;
      const r = a.horse ? .146+.055*near : .082;
      contact.add(frame.matrix,x,dy-hop/size,z,r,r*1.28,.51*shade*(a.horse?1:1-near)*Math.max(0,1-lift/r));
      return dy;
    }
    frame.position.set(a.x - ox, h + hop, oy - a.y);
    frame.rotation.set(pitch, yaw, roll, 'YXZ');
    frame.scale.setScalar(size);
    frame.updateMatrix();
    if (!a.airborne && !a.swim && shade) {
      const radius = a.bird ? (a.bird==='gull' ? .125 : .092) : a.horse ? .75 : .37;
      contact.add(frame.matrix,0,-hop/size,0,radius,radius*1.96,shade*(a.bird ? .46 : a.horse ? .59 : .29));
    }
    // 远处尚未开始模拟的牧场个体停在初始姿态，复用同一实例槽里的骨骼，接地和渐隐仍逐帧更新。
    const still = far===1 && a.homeX!==undefined && a.time===0 && !a.call;
    const bones = still ? null : a.swim ? swimPose(a) : a.bird ? birdPose(a) : stockPose(a, near < 1 || (a.horse && shade) ? terrain : null);
    // 同一次骨骼求解交给两个网格，交接像素取互补的抖动区域。
    if (near < 1) write(batch(name,0,levels.near[0]),a,bones,1-near);
    if (near > 0 && far < 1) write(batch(name,1,levels.near[1]),a,bones,near < 1 ? -near : 1-far);
    if (far > 0) write(batch(name,2,levels.far),a,bones,far < 1 ? -far : 1-T.MathUtils.smoothstep(d,limit*.79,limit));
  }

  function write(mesh,a,bones,cover) {
    const i = mesh.count++;
    mesh.setMatrixAt(i, frame.matrix);
    const { still, poses } = mesh.userData;
    const data = poses.image.data;
    let at = i * stride * 4;
    data[at + stride*4 - 1] = cover;
    if (still) {
      if (!bones && still[i]===a) return;
      still[i] = bones ? null : a;
      if (!bones) bones = stockPose(a);
    }
    const palette = a.bird || a.kind ? colors[0][0] : colors[+a.horse][a.tone];
    mesh.setColorAt(i, palette.wool);
    for (let j = 0; j < boneCount; j++, at += 16) bones[j].toArray(data, at);
    palette.mask.toArray(data, at);
    data[at + 3] = palette.socks;
    palette.hair.toArray(data, at + 4);
  }

  function finish(camera) {
    // 拍照模式允许相机离开车辆。按镜头位置选择精度，动物行为和声音仍然以车为准。
    eyeX = camera ? ox+camera.position.x : car.x;
    eyeY = camera ? oy-camera.position.z : car.y;
    eyeH = camera ? camera.position.y : car.h || 0;
    // 驾驶舱的后视镜也画动物。导出照片时会临时换成 16:9，复用本帧实例。
    if (camera?.isPerspectiveCamera && !car.inside && (stock.length || onRoad.length)) {
      camera.updateMatrixWorld();
      groundFrustum(camera, cone, 16/9);
    } else cone.set(0,0,0,0);
    for (const a of stock) stamp(a,false);
    for (const a of onRoad) stamp(a,true);
    finishBatch(contact.mesh);
    let castsShadow = false;
    for (const mesh of batches.values()) {
      finishBatch(mesh);
      if (!mesh.count) continue;
      const poses = mesh.userData.poses;
      poses.clearUpdateRanges();
      for (let i=0; i<mesh.count; i+=perRow)
        poses.addUpdateRange(i*stride*4, Math.min(perRow,mesh.count-i)*stride*4);
      poses.needsUpdate = true;
      if (mesh.castShadow) castsShadow = true;
    }
    return castsShadow;
  }
  const warm = name => batch(name, 2, model(name, Infinity).far);
  return { start, draw, finish, root, nearby, warm };
}
