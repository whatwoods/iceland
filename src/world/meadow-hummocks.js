import { atDetail } from '../quality.js';
import { rockWindow } from './rock-window.js';
import { uploadInstances } from './planting-window.js';
import { tideFlat } from './stokksnes.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { hash } from './meadow-plants.js';
import { project } from './projection.js';
import { inParking } from './reynis-parking.js';
import { raced } from './rocks.js';

// 黑沙和砾石荒原上零星的滨草丘：一个积沙的小丘，上面一丛直立的草叶，都是实体。
const highland = project(64.6, -18.0);
const columns = project(63.4028, -19.0435);
const CELL = 13, REACH = 170, LIMIT = 420;

function clump(seed, fine) {
  const position = [], tone = [], index = [], blade = [];
  const vertex = (x, y, z, t) => { position.push(x, y, z); tone.push(t); return position.length / 3 - 1; };
  // 积沙：草丛下一个低丘，顺风向拖出长尾。t<0 表示沙，-1 是丘心，越靠边越接近 -2。
  const turns = 22, rings = 6;
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < turns; j++) {
      const a = j / turns * 6.283, k = i / rings, lee = Math.max(0, Math.cos(a)) ** 5;
      const r = k * (.95 + .22 * Math.sin(a * 3 + seed) + .14 * Math.sin(a * 5 - seed) + 2.4 * lee);
      const high = .36 * Math.pow(Math.max(0, 1 - k * k), 1.6) * (1 - .25 * lee) + .14 * lee * (1 - k) * k * 4;
      vertex(Math.cos(a) * r, high - (i === rings ? .05 : 0), Math.sin(a) * r * (1 - .25 * lee * k), -1 - k);
      if (i) {
        const p = (i - 1) * turns, n = (j + 1) % turns;
        index.push(p + j, p + turns + n, p + turns + j, p + j, p + n, p + turns + n);
      }
    }
  for (let i = 0; i < tone.length; ++i) blade.push(0,0);
  // 草叶：细长、向外散开、尖端下垂。
  const blades = fine ? 150 : 60;
  for (let b = 0; b < blades; b++) {
    const a = hash(b, seed, 3) * 6.283, d = hash(b, seed, 5) ** .7 * .55;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, y = .38 * (1 - d * d);
    const out = d * 1.1 + .15 + .3 * hash(b, seed, 7), high = .55 + .75 * hash(b, seed, 9);
    const dx = Math.cos(a), dz = Math.sin(a), w = .011, t = hash(b, seed, 11);
    const low = vertex(x - dz * w, y, z + dx * w, t * .3), low2 = vertex(x + dz * w, y, z - dx * w, t * .3);
    const mid = vertex(x + dx * out * .35 - dz * w, y + high * .75, z + dz * out * .35 + dx * w, .45 + t * .3);
    const mid2 = vertex(x + dx * out * .35 + dz * w, y + high * .75, z + dz * out * .35 - dx * w, .45 + t * .3);
    const tip = vertex(x + dx * out, y + high * (.75 + .25 * hash(b, seed, 13)), z + dz * out, .7 + t * .3);
    const k = b < 60 ? 1.5 : -1;
    const u = dz*w*k, v = -dx*w*k;
    blade.push(-u,-v,u,v,-u,-v,u,v,0,0);
    index.push(low, low2, mid2, low, mid2, mid, mid, mid2, tip);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('tone', new T.Float32BufferAttribute(tone, 1));
  g.setAttribute('bladeWidth', new T.Float32BufferAttribute(blade, 2));
  g.setIndex(index);
  return g;
}

const vertexShader = `
attribute float tone;
attribute vec2 phase;
attribute vec2 bladeWidth;
uniform float seconds,wind,duneRange;
uniform vec2 gravelEye;
varying vec3 pos;varying float shade;
void main(){
 vec3 p=position;
 float d=length(instanceMatrix[3].xz-gravelEye);
 // 前六十片叶与远模共用，剩余的逐渐收窄到零宽，保持风相位与总叶面积。
 p.xz+=smoothstep(27.,46.,d)*bladeWidth;
 float sway=sin(seconds*2.1+phase.x)*(.03+.10*wind);
 p.x+=sway*max(0.,tone)*max(0.,tone);
 p*=min(phase.y,1.-smoothstep(duneRange*.65,duneRange,d));
 vec4 w=modelMatrix*(instanceMatrix*vec4(p,1.));pos=w.xyz;shade=tone;
 gl_Position=projectionMatrix*viewMatrix*w;}`;

const fragmentShader = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform vec2 groundCycle;
varying vec3 pos;varying float shade;
void main(){
 vec3 N=vec3(0.,1.,0.),c;
 vec2 st=pos.xz+groundCycle;
 float grain=texture2D(field,st*.9+pos.y).b;
 if(shade<0.){
   // 边缘按噪声镂空，和地面咬在一起。
   float edge=-shade-1.;
   if(smoothstep(.30,1.,edge)>texture2D(field,st*.83).b*.55+texture2D(field,st*.19).a*.45)discard;
   N=normalize(cross(dFdx(pos),dFdy(pos)));if(N.y<0.)N=-N;
   N=normalize(mix(N,vec3(0.,1.,0.),.35+.65*edge));
   float ripple=texture2D(field,vec2(st.x*.35+st.y*.1,st.y*1.7)).a;
   c=mix(vec3(.095,.088,.076),vec3(.250,.225,.180),grain*.5+ripple*.5)*(1.12-.12*edge);
 }else{
   c=mix(vec3(.17,.17,.07),vec3(.58,.52,.27),smoothstep(0.,1.,shade))*(.8+.35*grain);
   c=mix(c,vec3(.50,.38,.20),autumn*.6);
 }
 c=mix(c,vec3(.80,.84,.88),winter*(shade<0.?.9:.35*shade));
 vec3 V=normalize(cameraPosition-pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun))*.8+.15,castVisibility(pos)*localSunlight(pos));
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.1)*airTransmit),1.);
}`;

// 砾石分层：风水分选出一道道粗砾带和细砾带，大石稀、碎石密。
const GRAVEL = 6000, STEP = 1.35;
const gravelVertex = `
attribute vec2 gravelSeed;
uniform float gravelRange;
uniform vec2 gravelEye;
varying vec3 pos;varying float shade;
void main(){
 float d=length(instanceMatrix[3].xz-gravelEye);
 float f=min(gravelSeed.y,1.-smoothstep(gravelRange*.57,gravelRange,d));
 vec4 w=modelMatrix*(instanceMatrix*vec4(position*f,1.));
 // 连支点一起沉入沙地，避免小石子悬空。
 w.y-=(1.-f)*(.18*length(instanceMatrix[0].xyz)+.03);
 pos=w.xyz;shade=gravelSeed.x;
 gl_Position=projectionMatrix*viewMatrix*w;}`;
const gravelFragment = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform vec2 groundCycle;
varying vec3 pos;varying float shade;
void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 vec4 fine=texture2D(field,(pos.xz+groundCycle)*1.9+pos.y);
 vec3 c=mix(vec3(.055,.053,.050),vec3(.215,.198,.172),shade*shade)*(.6+.8*fine.a);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.45,.85,N.y));
 vec3 V=normalize(cameraPosition-pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun))*.75+.25,castVisibility(pos)*localSunlight(pos));
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;


export function hummocks(scene, ground, climate, jobs) {
  const uniforms = { ...climate.u, groundCycle: { value: new T.Vector2() }, gravelEye: { value: new T.Vector2() },
    gravelRange: { value: 52 }, duneRange: { value: REACH } };
  const material = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: T.DoubleSide });
  const root = new T.Group();
  scene.add(root);
  const meshes = [clump(1,true), clump(2,true), clump(1,false), clump(2,false)].map(g => {
    g.setAttribute('phase', new T.InstancedBufferAttribute(new Float32Array(LIMIT*2),2));
    const m = new T.InstancedMesh(g, material, LIMIT);
    m.count = 0;
    m.frustumCulled = false;
    root.add(m);
    return m;
  });
  const g = new T.IcosahedronGeometry(1, 0);
  const seeds = new T.InstancedBufferAttribute(new Float32Array(GRAVEL*2), 2);
  g.setAttribute('gravelSeed', seeds);
  const pebble = new T.InstancedMesh(g, new T.ShaderMaterial({ uniforms, vertexShader: gravelVertex, fragmentShader: gravelFragment }), GRAVEL);
  pebble.count = 0;
  pebble.frustumCulled = false;
  root.add(pebble);
  const normal = new T.Vector3(), turned = new T.Quaternion(), spin = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), scale = new T.Vector3();
  // 黑沙，或高地中部的裸地。
  const barren = (px, py) => {
    const type = ground.geo.type(px, py);
    // 水线以下、西角的潮滩上没有散石。
    if (type === 4 && (ground.geo.base(px, py) < .45 || tideFlat(px, py) && ground.geo.base(px, py) < 9)) return false;
    return type === 4 || (type >= 3 && type <= 7 && type !== 5 && Math.hypot(px - highland[0], py - highland[1]) < 45000);
  };
  const dunes = rockWindow(CELL, 3, 'dunes', 0, (i,j) => {
    const px = (i + hash(i,j,601))*CELL, py = (j + hash(i,j,602))*CELL;
    // 成片出现：大尺度的斑块里才有。
    const patch = .5 + .3 * Math.sin(px * .021 + 1.7 * Math.sin(py * .013)) + .2 * Math.sin(py * .037 - px * .017);
    if (hash(i, j, 603) > (patch - .40) * 1.5) return;
    if (!barren(px, py)) return;
    const q = ground.roads.nearest(px, py, 14, {});
    if ((q && q.d < q.s.half + 3) || inParking(px, py) || raced(px, py, 1)) return;
    const h = ground.geo.base(px, py);
    // 雷尼斯柱脚是潮浪反复冲刷的黑砂，保留卵石，滨草留在高滩。
    if (h < 2.5 || h < 7 && (px - columns[0]) ** 2 + (py - columns[1]) ** 2 < 520 ** 2 ||
        Math.abs(ground.geo.base(px + 6, py) - h) > 2) return;
    const size = .45 + 1.1 * hash(i, j, 604) ** 2, kind = (hash(i, j, 605) < .5 ? 0 : 1);
    const h0 = ground.height(px, py);
    normal.set(ground.height(px - 2, py) - ground.height(px + 2, py), 4, ground.height(px, py + 2) - ground.height(px, py - 2)).normalize();
    // 风向一致（沙尾朝东南），各丛只差一点。
    spin.setFromUnitVectors(up, normal).multiply(turned.setFromAxisAngle(up, -.6 + .5 * (hash(i, j, 606) - .5)));
    const matrix = new T.Matrix4().compose(at.set(0,h0-.02,0), spin, scale.set(size*1.15,size*(.7+.4*hash(i,j,607)),size));
    return { px, py, matrix, kind, size, phase: (px*.7 - py) % (Math.PI*2) };
  });
  const euler = new T.Euler();
  // 砂砾在格内随机偏移。整块包围球还要覆盖坡面的高差和最大单颗半径。
  function gravelBounds(tile, items) {
    let low = Infinity, high = -Infinity, radius = 0;
    for (const s of items) {
      const y = s.matrix.elements[13];
      low = Math.min(low,y); high = Math.max(high,y);
      radius = Math.max(radius,1.5*s.r);
    }
    tile.height = (low+high)/2;
    tile.radius = Math.hypot(tile.halfDiagonal,(high-low)/2) + radius + .001;
    return items;
  }
  const gravel = rockWindow(STEP, 8, 'gravel', .5, (i,j) => {
    const px = (i + hash(i,j,621))*STEP, py = (j + hash(i,j,622))*STEP;
    if (!barren(px, py)) return;
    const band = .5 + .5 * Math.sin(px*.19 + 2.2*Math.sin(py*.047))*Math.sin(py*.11 - px*.031 + 1.3*Math.sin(px*.023));
    if (hash(i,j,623) > .25 + .7*band) return;
    const r = .035 + .06*band + .30*hash(i,j,624)**(9-5*band);
    const q = ground.roads.nearest(px,py,14,{});
    if ((q && q.d < q.s.half + 1) || inParking(px,py)) return;
    euler.set(hash(i,j,625)*.7,hash(i,j,626)*6.28,hash(i,j,627)*.7);
    const matrix = new T.Matrix4().compose(at.set(0,ground.height(px,py)+r*.18,0),spin.setFromEuler(euler),scale.set(r,r*.55,r*(.7+.5*hash(i,j,628))));
    // 颜色、根位、尺寸和角度只随世界格变化，移动原点不再让整片黑沙重新染色。
    return { px, py, matrix, r, seed: hash(i,j,629) };
  }, gravelBounds);
  const sphere = new T.Sphere();
  let ox, oy;
  function fill(tiles, reach, small, frustum) {
    const eye = uniforms.gravelEye.value;
    tileLoop: for (const tile of tiles.visible) {
      if (!tile.items.length) continue;
      const growth = T.MathUtils.smoothstep(tiles.opening(tile),0,small ? 16 : 27);
      let mask = 0;
      if (small) {
        const x = tile.x-ox, z = oy-tile.y;
        if ((x-eye.x)**2+(z-eye.y)**2 > (reach+tile.halfDiagonal+.001)**2) continue;
        for (let j = 0; j < 6; j++) {
          const p = frustum.planes[j], v = p.normal;
          const gap = v.x*x + v.y*tile.height + v.z*z + p.constant;
          if (gap < -tile.radius) continue tileLoop;
          if (gap < tile.radius) mask |= 1<<j;
        }
      }
      stoneLoop: for (const s of tile.items) {
        const x = s.px - ox, z = oy - s.py;
        const d2 = (x-eye.x)**2 + (z-eye.y)**2;
        if (d2 > reach*reach) continue;
        sphere.center.set(x,s.matrix.elements[13],z);
        sphere.radius = small ? 1.5*s.r : 4.5*s.size;
        if (!small && !frustum.intersectsSphere(sphere)) continue;
        for (let bits = mask; bits; bits &= bits-1) {
          const plane = frustum.planes[31-Math.clz32(bits & -bits)];
          if (plane.distanceToPoint(sphere.center) < -sphere.radius) continue stoneLoop;
        }
        const m = small ? pebble : meshes[s.kind + (d2 > 46*46 ? 2 : 0)];
        if (m.count >= m.instanceMatrix.count) continue;
        m.setMatrixAt(m.count, s.matrix.setPosition(sphere.center));
        if (small) seeds.setXY(m.count,s.seed,growth);
        else m.geometry.attributes.phase.setXY(m.count,s.phase,growth);
        m.count++;
      }
    }
  }
  return {
    update(x,y,originX,originY,level,on) {
      root.visible = on;
      if (!on) return;
      ox = originX; oy = originY;
      uniforms.gravelEye.value.set(x-ox,oy-y);
      // 纹理最小频率步长为 .01。保留一百米的周期余数，避免大坐标丢精度。
      uniforms.groundCycle.value.set(ox % 100, -oy % 100);
      const quality = climate.u.sceneryLevel?.value ?? level;
      const preload = Math.ceil(Math.max(level,quality));
      uniforms.duneRange.value = REACH*atDetail(quality,.55,.75,1);
      uniforms.gravelRange.value = atDetail(quality,30,43,52);
      dunes.update(x,y,REACH*atDetail(preload,.55,.75,1),ground.geo,jobs,climate.u.seconds?.value);
      gravel.update(x,y,atDetail(preload,30,43,52),ground.geo,jobs,climate.u.seconds?.value);
    },
    cull(frustum) {
      if (!root.visible) return;
      for (const mesh of meshes) mesh.count = 0;
      pebble.count = 0;
      fill(dunes,uniforms.duneRange.value,false,frustum);
      fill(gravel,uniforms.gravelRange.value,true,frustum);
      for (const m of meshes) {
        m.visible = m.count > 0;
        uploadInstances(m.instanceMatrix, m.count);
        uploadInstances(m.geometry.attributes.phase, m.count);
      }
      pebble.visible = pebble.count > 0;
      uploadInstances(pebble.instanceMatrix, pebble.count);
      uploadInstances(seeds, pebble.count);
    },
  };
}
