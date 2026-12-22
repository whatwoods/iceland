import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';

// 米湖南岸 Skútustaðagígar 假火山口：一圈圈隆起的环形丘，丘顶和外坡露黑红火山渣，口内外是矮草。
const centre = [590974, 565134];

const fragment = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos,norm,body;varying float ring,height;
void main(){
 vec3 N=normalize(norm);
 vec2 at=body.xz;
 vec4 wide=texture(field,at*.019),mid=texture(field,at*.081+wide.ra*.5),fine=texture(field,at*.43);
 float dist=length(cameraPosition-pos);
 vec3 grass=mix(vec3(.205,.265,.060),vec3(.385,.345,.125),smoothstep(.3,.75,wide.r+.5*(mid.a-.5)));
 grass=mix(grass,vec3(.215,.135,.065),smoothstep(.62,.84,mid.a+.3*(wide.r-.5))*.7);
 grass*=.74+.46*fine.a+.12*fine.b;
 grass*=mix(vec3(1.),vec3(1.30,.90,.55),autumn*.7);
 vec3 cinder=mix(vec3(.110,.096,.082),vec3(.200,.150,.108),smoothstep(.4,.75,mid.r+wide.a-.5))*(.55+1.0*fine.a);
 // 火山渣：丘顶一圈和外坡上部成片，往下被草爬回。
 float bare=smoothstep(.52,.86,(1.-smoothstep(.10,.52,abs(ring-1.14)))*.86+height*.10+(mid.r-.5)*.30+(wide.a-.5)*.22+(fine.a-.5)*.3);
 // 口内同心的踩踏和沉积纹。
 grass*=1.-.22*(1.-smoothstep(.55,.85,ring))*smoothstep(.55,.9,sin(ring*31.+wide.r*5.)*.5+.5);
 vec3 c=mix(grass,cinder,bare);
 float path=(1.-smoothstep(.018,.042,abs(ring-.97+.05*(wide.b-.5))))*smoothstep(.42,.55,wide.a);
 c=mix(c,vec3(.255,.200,.140)*(.75+.5*fine.r),path);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.90,N.y+.3*(mid.r-.5)));
 float relief=fine.a*.10+mid.a*.16;
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 N=normalize(N-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.4),vec3(.4))*(1.-smoothstep(30.,140.,dist)));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility);
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.08)*airTransmit),1.);
}`;

function crater(ground, x, y, radius, high, seed) {
  const turns = 64, profile = [];
  for (let i = 0; i <= 24; i++) profile.push(i / 24 * 1.7);
  const position = [], info = [], index = [];
  const base = ground.height(x, y);
  profile.forEach((u, i) => {
    for (let j = 0; j < turns; j++) {
      const a = j / turns * Math.PI * 2;
      const wobble = 1 + .09 * Math.sin(a * 3 + seed) + .06 * Math.sin(a * 7 + seed * 2.3);
      const px = radius * u * Math.cos(a) * wobble, pz = radius * u * Math.sin(a) * wobble;
      // 环形丘：口底略高于原地面，外坡缓缓落回。
      const rim = u < 1 ? .10 + .90 * T.MathUtils.smoothstep(u, .28, 1) ** 1.3 : 1 - T.MathUtils.smoothstep(u, 1.02, 1.62);
      const crest = 1 + .22 * Math.sin(a * 2 + seed * 3) + .10 * Math.sin(a * 5 - seed);
      const h = high * rim * crest - (u > 1.6 ? .5 : 0);
      position.push(px, ground.height(x + px, y - pz) + h - base + .05, pz);
      info.push(u, rim);
      if (i) {
        const k = (i - 1) * turns, n = (j + 1) % turns;
        index.push(k + j, k + turns + n, k + turns + j, k + j, k + n, k + turns + n);
      }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('profile', new T.Float32BufferAttribute(info, 2));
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
    vertexShader: `attribute vec2 profile;varying vec3 pos,norm,body;varying float ring,height;
void main(){ring=profile.x;height=profile.y;norm=normal;body=position;
vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: fragment, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const spots = [];
  for (let i = 0; i < 7; i++) spots.push([(noise(i) - .5) * 340, (noise(i, 2) - .5) * 210, 16 + noise(i, 3) * 30]);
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
      const [g, base] = crater(ground, px, py, radius, radius * .32 + 1.4, next * 1.9);
      mesh.geometry = g;
      mesh.userData = { px, py, base };
      mesh.visible = !water;
      next++;
    }
    for (const m of meshes) if (m.userData.px) m.position.set(m.userData.px - ox, m.userData.base, oy - m.userData.py);
  };
}
