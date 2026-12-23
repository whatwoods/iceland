import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';

// 米湖南岸 Skútustaðagígar 假火山口：一圈圈隆起的环形丘，丘顶和外坡露黑红火山渣，口内外是矮草。
const centre = [590974, 565134];

const fragment = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos,norm,body;varying float ring,height,around;
void main(){
 vec3 N=normalize(norm);
 vec2 at=body.xz;
 vec4 wide=texture(field,at*.019),mid=texture(field,at*.081),fine=texture(field,at*.43);
 float dist=length(cameraPosition-pos);
 vec3 grass=mix(vec3(.350,.355,.160),vec3(.450,.395,.205),smoothstep(.1,.9,wide.r*.6+mid.r*.4));
 grass*=.74+.46*fine.a+.12*fine.b;
 grass*=mix(vec3(1.),vec3(1.30,.90,.55),autumn*.7);
 // 火山渣：深灰褐，带顺坡往下的冲沟条纹。
 float gully=texture(field,vec2(around*5.+mid.r*.04,ring*.35)).a*.6+texture(field,vec2(around*13.,ring*.8)).a*.4;
 vec3 cinder=mix(vec3(.225,.190,.150),vec3(.320,.260,.190),smoothstep(.3,.7,gully))*(.6+.85*fine.a);
 // 外坡上部整圈露渣，往下草顺着沟爬回来；口内背风坡也露一半。
 float outer=smoothstep(.98,1.06,ring)*(1.-smoothstep(1.12,1.30,ring+(gully-.5)*.16+(mid.r-.5)*.3));
 float inner=smoothstep(.62,.80,ring+(wide.r-.5)*.24)*(1.-smoothstep(.88,.95,ring));
 float bare=clamp(outer*.93+inner*.8+(mid.r-.5)*.25*(outer+inner),0.,1.);
 vec3 c=mix(grass,cinder,bare);
 // 口沿一圈踩出来的浅色土路，紧里侧是草檐。
 float crest=1.-smoothstep(.012,.028,abs(ring-.975+.012*(wide.a-.5)));
 c=mix(c,vec3(.430,.360,.260)*(.75+.5*fine.r),crest);
 c*=1.-.30*(1.-smoothstep(.02,.07,abs(ring-.90)));
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.90,N.y+.3*(mid.r-.5)));
 float relief=fine.a*.10+mid.a*.08+gully*.25*bare;
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 N=normalize(N-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.4),vec3(.4))*(1.-smoothstep(30.,140.,dist)));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility);
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.08)*airTransmit),1.);
}`;

// 从西南岸边上到大口口沿的土路，贴着丘面铺。
function trail(ground, x, y, radius, high) {
  const steps = 90, position = [], info = [], index = [];
  const base = ground.height(x, y);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 2.9 - 1.93 * t, a = Math.PI * .72 + .55 * Math.sin(t * 5.2) * (1 - t);
    const rim = u < 1.02 ? 1 : 1 - T.MathUtils.clamp((u - 1.02) / .46, 0, 1) ** .9;
    const dx = Math.cos(a), dz = Math.sin(a);
    for (const side of [-1, 1]) {
      const px = radius * u * dx - dz * side * 1.3, pz = radius * u * dz + dx * side * 1.3;
      position.push(px, ground.height(x + px, y - pz) + high * rim + .45 - base, pz);
      info.push(.975, rim, 0);
    }
    if (i) { const k = (i - 1) * 2; index.push(k, k + 3, k + 2, k, k + 1, k + 3); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('profile', new T.Float32BufferAttribute(info, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function crater(ground, x, y, radius, high, seed) {
  const turns = 96, profile = [];
  for (let i = 0; i <= 34; i++) profile.push(i / 34 * 1.7);
  const position = [], info = [], index = [];
  const base = ground.height(x, y);
  profile.forEach((u, i) => {
    for (let j = 0; j < turns; j++) {
      const a = j / turns * Math.PI * 2;
      const wobble = 1 + .06 * Math.sin(a * 3 + seed) + .03 * Math.sin(a * 7 + seed * 2.3);
      const px = radius * u * Math.cos(a) * wobble, pz = radius * u * Math.sin(a) * wobble;
      // 环形丘：口底略高于原地面，外坡缓缓落回。
      // 口底平、内坡陡、沿上一圈窄平台，外坡近似直线落下。
      const rim = u < .93 ? .30 + .70 * T.MathUtils.smoothstep(u, .48, .93) : u < 1.02 ? 1
        : 1 - T.MathUtils.clamp((u - 1.02) / .46, 0, 1) ** .9;
      const crest = 1 + .12 * Math.sin(a * 2 + seed * 3) + .05 * Math.sin(a * 5 - seed);
      const h = high * rim * crest - (u > 1.6 ? .5 : 0);
      position.push(px, ground.height(x + px, y - pz) + h - base + .05, pz);
      info.push(u, rim, j / turns);
      if (i) {
        const k = (i - 1) * turns, n = (j + 1) % turns;
        index.push(k + j, k + turns + n, k + turns + j, k + j, k + n, k + turns + n);
      }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('profile', new T.Float32BufferAttribute(info, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return [g, base];
}

export function craters(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const material = new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `attribute vec3 profile;varying vec3 pos,norm,body;varying float ring,height,around;
void main(){ring=profile.x;height=profile.y;around=profile.z;norm=normal;body=position;
vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: fragment, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const spots = [];
  for (let i = 0; i < 7; i++) spots.push([(noise(i) - .5) * 340, (noise(i, 2) - .5) * 210, 16 + noise(i, 3) * 30]);
  // 南岸最显眼的那一口。
  spots[4][2] = 58;
  // 大口之间还散着许多小丘。
  for (let i = 7; i < 22; i++) spots.push([(noise(i) - .5) * 520, (noise(i, 2) - .5) * 360, 6 + noise(i, 3) * 9]);
  const meshes = spots.map(() => {
    const mesh = new T.Mesh(new T.BufferGeometry(), material);
    mesh.visible = false;
    root.add(mesh);
    return mesh;
  });
  let key = '', next = 0;
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - centre[0], y - centre[1]) < 2400;
    if (!root.visible) return;
    const version = String(ground.geo.version);
    if (version !== key) { key = version; next = 0; }
    // 一帧建一个，不卡。
    if (next < spots.length) {
      const [u, v, radius] = spots[next], px = centre[0] + u, py = centre[1] - v;
      const water = ground.geo.type(px, py) < 2;
      const mesh = meshes[next];
      mesh.geometry.dispose();
      const [g, base] = crater(ground, px, py, radius, radius * .26 + 1.6, next * 1.9);
      mesh.geometry = g;
      mesh.userData = { px, py, base };
      mesh.visible = !water;
      if (next === 4) {
        mesh.clear();
        mesh.add(new T.Mesh(trail(ground, px, py, radius, radius * .26 + 1.6), material));
      }
      next++;
    }
    for (const m of meshes) if (m.userData.px) m.position.set(m.userData.px - ox, m.userData.base, oy - m.userData.py);
  };
}
