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
const CELL = 13, REACH = 170, LIMIT = 420;

function clump(seed, fine) {
  const position = [], tone = [], index = [];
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
  // 草叶：细长、向外散开、尖端下垂。
  const blades = fine ? 150 : 60;
  for (let b = 0; b < blades; b++) {
    const a = hash(b, seed, 3) * 6.283, d = hash(b, seed, 5) ** .7 * .55;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, y = .38 * (1 - d * d);
    const out = d * 1.1 + .15 + .3 * hash(b, seed, 7), high = .55 + .75 * hash(b, seed, 9);
    const dx = Math.cos(a), dz = Math.sin(a), w = fine ? .011 : .024, t = hash(b, seed, 11);
    const low = vertex(x - dz * w, y, z + dx * w, t * .3), low2 = vertex(x + dz * w, y, z - dx * w, t * .3);
    const mid = vertex(x + dx * out * .35 - dz * w, y + high * .75, z + dz * out * .35 + dx * w, .45 + t * .3);
    const mid2 = vertex(x + dx * out * .35 + dz * w, y + high * .75, z + dz * out * .35 - dx * w, .45 + t * .3);
    const tip = vertex(x + dx * out, y + high * (.75 + .25 * hash(b, seed, 13)), z + dz * out, .7 + t * .3);
    index.push(low, low2, mid2, low, mid2, mid, mid, mid2, tip);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('tone', new T.Float32BufferAttribute(tone, 1));
  g.setIndex(index);
  return g;
}

const vertexShader = `
attribute float tone;uniform float seconds,wind;
varying vec3 pos;varying float shade;
void main(){
 vec3 p=position;
 float sway=sin(seconds*2.1+instanceMatrix[3].x*.7+instanceMatrix[3].z)*(.03+.10*wind);
 p.x+=sway*max(0.,tone)*max(0.,tone);
 vec4 w=modelMatrix*(instanceMatrix*vec4(p,1.));pos=w.xyz;shade=tone;
 gl_Position=projectionMatrix*viewMatrix*w;}`;

const fragmentShader = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos;varying float shade;
void main(){
 vec3 N=vec3(0.,1.,0.),c;
 float grain=texture2D(field,pos.xz*.9+pos.y).b;
 if(shade<0.){
   // 边缘按噪声镂空，和地面咬在一起。
   float edge=-shade-1.;
   if(smoothstep(.30,1.,edge)>texture2D(field,pos.xz*.83).b*.55+texture2D(field,pos.xz*.19).a*.45)discard;
   N=normalize(cross(dFdx(pos),dFdy(pos)));if(N.y<0.)N=-N;
   N=normalize(mix(N,vec3(0.,1.,0.),.35+.65*edge));
   float ripple=texture2D(field,vec2(pos.x*.35+pos.z*.1,pos.z*1.7)).a;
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
attribute float tone;varying vec3 pos;varying float shade;
void main(){vec4 w=modelMatrix*(instanceMatrix*vec4(position,1.));pos=w.xyz;shade=instanceMatrix[0].y;
 shade=fract(instanceMatrix[3].x*7.31+instanceMatrix[3].z*3.17);
 gl_Position=projectionMatrix*viewMatrix*w;}`;
const gravelFragment = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos;varying float shade;
void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 vec4 fine=texture2D(field,pos.xz*1.9+pos.y);
 vec3 c=mix(vec3(.055,.053,.050),vec3(.215,.198,.172),shade*shade)*(.6+.8*fine.a);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.45,.85,N.y));
 vec3 V=normalize(cameraPosition-pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun))*.75+.25,castVisibility(pos)*localSunlight(pos));
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

export function hummocks(scene, ground, climate) {
  const material = new T.ShaderMaterial({ uniforms: climate.u, vertexShader, fragmentShader, side: T.DoubleSide });
  const root = new T.Group();
  scene.add(root);
  const meshes = [clump(1, true), clump(2, true), clump(3, false), clump(4, false)].map((g) => {
    const mesh = new T.InstancedMesh(g, material, LIMIT);
    mesh.count = 0;
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  });
  let ax = 1e9, ay = 1e9, version = '';
  const normal = new T.Vector3(), turned = new T.Quaternion(), matrix = new T.Matrix4(), spin = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), scale = new T.Vector3();
  // 黑沙，或高地中部的裸地。
  const barren = (px, py) => {
    const type = ground.geo.type(px, py);
    // 水线以下、西角的潮滩上没有散石。
    if (type === 4 && (ground.geo.base(px, py) < .45 || tideFlat(px, py) && ground.geo.base(px, py) < 9)) return false;
    return type === 4 || (type >= 3 && type <= 7 && type !== 5 && Math.hypot(px - highland[0], py - highland[1]) < 45000);
  };
  function refill(x, y, level) {
    const counts = [0, 0, 0, 0], reach = REACH * [.55, .75, 1][level] || REACH;
    const n = Math.ceil(reach / CELL), ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      const px = (i + hash(i, j, 601)) * CELL, py = (j + hash(i, j, 602)) * CELL;
      const d = Math.hypot(px - x, py - y);
      if (d > reach) continue;
      // 成片出现：大尺度的斑块里才有。
      const patch = .5 + .3 * Math.sin(px * .021 + 1.7 * Math.sin(py * .013)) + .2 * Math.sin(py * .037 - px * .017);
      if (hash(i, j, 603) > (patch - .40) * 1.5) continue;
      if (!barren(px, py)) continue;
      const q = ground.roads.nearest(px, py, 14, {});
      if ((q && q.d < q.s.half + 3) || inParking(px, py) || raced(px, py, 1)) continue;
      const h = ground.geo.base(px, py);
      if (h < 2.5 || Math.abs(ground.geo.base(px + 6, py) - h) > 2) continue;
      const size = .45 + 1.1 * hash(i, j, 604) ** 2, kind = (d < 45 ? 0 : 2) + (hash(i, j, 605) < .5 ? 0 : 1);
      if (counts[kind] >= LIMIT) continue;
      const h0 = ground.height(px, py);
      normal.set(ground.height(px - 2, py) - ground.height(px + 2, py), 4, ground.height(px, py + 2) - ground.height(px, py - 2)).normalize();
      // 风向一致（沙尾朝东南），各丛只差一点。
      spin.setFromUnitVectors(up, normal).multiply(turned.setFromAxisAngle(up, -.6 + .5 * (hash(i, j, 606) - .5)));
      matrix.compose(at.set(px - x, h0 - .02, y - py), spin, scale.set(size * 1.15, size * (.7 + .4 * hash(i, j, 607)), size));
      meshes[kind].setMatrixAt(counts[kind]++, matrix);
    }
    meshes.forEach((m, k) => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; });
  }
  const pebble = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.ShaderMaterial({ uniforms: climate.u, vertexShader: gravelVertex, fragmentShader: gravelFragment }), GRAVEL);
  pebble.count = 0;
  pebble.frustumCulled = false;
  const stones = new T.Group();
  stones.add(pebble);
  scene.add(stones);
  const euler = new T.Euler();
  let gx = 1e9, gy = 1e9, gv = '';
  function strew(x, y, level) {
    let count = 0;
    const reach = [22, 34, 42][level] || 34, n = Math.ceil(reach / STEP), ci = Math.floor(x / STEP), cj = Math.floor(y / STEP);
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      const px = (i + hash(i, j, 621)) * STEP, py = (j + hash(i, j, 622)) * STEP, d = Math.hypot(px - x, py - y);
      if (d > reach) continue;
      const band = .5 + .5 * Math.sin(px * .19 + 2.2 * Math.sin(py * .047)) * Math.sin(py * .11 - px * .031 + 1.3 * Math.sin(px * .023));
      if (hash(i, j, 623) > .25 + .7 * band) continue;
      if (!barren(px, py)) continue;
      // 远处只留大些的；圈边渐小，不跳。
      const r = (.035 + .06 * band + .30 * hash(i, j, 624) ** (9 - 5 * band)) * Math.min(1, (reach - d) / 8);
      if (r < .03 || (d > reach * .6 && r < .07)) continue;
      const q = ground.roads.nearest(px, py, 14, {});
      if ((q && q.d < q.s.half + 1) || inParking(px, py)) continue;
      euler.set(hash(i, j, 625) * .7, hash(i, j, 626) * 6.28, hash(i, j, 627) * .7);
      matrix.compose(at.set(px - x, ground.height(px, py) + r * .18, y - py), spin.setFromEuler(euler), scale.set(r, r * .55, r * (.7 + .5 * hash(i, j, 628))));
      pebble.setMatrixAt(count++, matrix);
      if (count >= GRAVEL) break;
    }
    pebble.count = count;
    pebble.instanceMatrix.needsUpdate = true;
  }
  return (x, y, ox, oy, level, on) => {
    stones.visible = on;
    if (on) {
      const v = String(ground.geo.version);
      if (v !== gv || Math.hypot(x - gx, y - gy) > 6) { gv = v; gx = x; gy = y; strew(x, y, level); }
      stones.position.set(gx - ox, 0, oy - gy);
    }
    root.visible = on;
    if (!on) return;
    const next = String(ground.geo.version);
    if (next !== version || Math.hypot(x - ax, y - ay) > 12) {
      version = next;
      ax = x;
      ay = y;
      refill(x, y, level);
    }
    root.position.set(ax - ox, 0, oy - ay);
  };
}
