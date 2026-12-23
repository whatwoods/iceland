import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';
import { stoneShape } from './rocks.js';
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

const huts = [[-92, 46, 22, 9, .5], [-64, 70, 16, 8, .2], [-108, 14, 12, 7, 1.1]];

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
varying vec3 pos;
void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 vec3 w=abs(N);
 vec2 st=w.y>.6?pos.xz:vec2(pos.x+pos.z,pos.y);
 vec4 mid=texture2D(field,st*.21),fine=texture2D(field,st*1.3);
 vec3 c;
 if(kind<.5){
   // 水边的黑熔岩。
   c=mix(vec3(.045,.040,.036),vec3(.175,.150,.122),mid.r)*(.5+1.1*fine.a);
   c=mix(c,vec3(.30,.31,.27),smoothstep(.62,.82,mid.a)*smoothstep(.4,.8,N.y)*.7);
 }else if(kind<1.5){
   // 竖向黑木板。
   float board=fract((pos.x+pos.z)*2.6);
   c=vec3(.050,.043,.036)*(.7+.6*fine.r)*(1.-.45*step(.88,board));
 }else if(kind<2.5){
   float course=fract(pos.y*2.8+mid.r*.3);
   c=mix(vec3(.075,.068,.060),vec3(.17,.155,.135),fine.a)*(1.-.4*step(.86,course));
 }else if(kind<3.5){
   c=vec3(.022,.028,.036);
   c=mix(c,horizonColor(reflect(-normalize(cameraPosition-pos),N))*.5,.35);
 }else c=mix(vec3(.040,.040,.038),vec3(.095,.090,.070),mid.r);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.85,N.y));
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),castVisibility(pos)*localSunlight(pos));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

const vertex = `
varying vec3 pos;
void main(){vec4 local=vec4(position,1.);
 #ifdef USE_INSTANCING
 local=instanceMatrix*local;
 #endif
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
    const turns = 128, rings = 34, position = [], rim = [], index = [];
    const mx = centre[0] + 34, my = centre[1] - 4;
    const bank = [];
    for (let j = 0; j < turns; j++) {
      const a = j / turns * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      let r = 20;
      // 地类里的水面比椭圆大的地方跟着地类走，岸石不落在水中央。
      while (r < 230 && (shore(mx + dx * r, my + dy * r) < 1 || ground.geo.type(mx + dx * r, my + dy * r) === 1)) r += 1.5;
      bank.push([dx, dy, r]);
    }
    for (let i = 0; i <= rings; i++)
      bank.forEach(([dx, dy, r], j) => {
        const k = i / rings, x = mx + dx * r * k, y = my + dy * r * k;
        position.push(x - centre[0], height(x, y) + .3, centre[1] - y);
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
    // 岸上和水里的黑熔岩块。
    const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
    const count = 1500, rocks = [0, 1].map((i) => new T.InstancedMesh(stoneShape(false, 1, 11 + i), material(0), count / 2));
    for (let i = 0; i < count; i++) {
      let x, y, r;
      if (i < 1320) {
        const [dx, dy, far] = bank[Math.floor(noise(i, 71) * turns)];
        const out = far + (noise(i, 72) - .3) * 7;
        x = mx + dx * out + (noise(i, 73) - .5) * 3;
        y = my + dy * out + (noise(i, 74) - .5) * 3;
        r = .25 + 1.9 * noise(i, 75) ** 3;
      } else {
        // 水里几小簇露头。
        const c = Math.floor(noise(i, 71) * 9), a = noise(c, 76) * 6.28, d = .25 + .6 * noise(c, 77);
        const [, , far] = bank[Math.floor(a / 6.2832 * turns) % turns];
        x = mx + Math.cos(a) * far * d + (noise(i, 73) - .5) * 7;
        y = my + Math.sin(a) * far * d + (noise(i, 74) - .5) * 4;
        r = .15 + .9 * noise(i, 75) ** 3;
      }
      euler.set((noise(i, 78) - .5) * .9, noise(i, 79) * 6.28, (noise(i, 80) - .5) * .9);
      matrix.compose(at.set(x - centre[0], height(x, y) + r * .18, centre[1] - y), spin.setFromEuler(euler), scale.set(r, r * (.6 + .5 * noise(i, 81)), r));
      rocks[i % 2].setMatrixAt(i >> 1, matrix);
    }
    for (const m of rocks) { m.computeBoundingSphere(); m.castShadow = true; root.add(m); }
    // 黑色木石房子：石墙基、竖板墙、长条窗、缓坡黑顶。
    for (const [dx, dy, long, wide, angle] of huts) {
      const x = centre[0] + dx, y = centre[1] + dy, floor = height(x, y) - .2;
      const house = new T.Group();
      const box = (w, h, d, up, kind) => {
        const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material(kind));
        mesh.position.y = up + h / 2;
        mesh.castShadow = true;
        house.add(mesh);
      };
      box(long + .5, 1.2, wide + .5, -.4, 2);
      box(long, 2.4, wide, .8, 1);
      box(long * .72, 1.1, wide + .08, 1.4, 3);
      box(long + 1.4, .22, wide + 1.2, 3.2, 4);
      house.position.set(x - centre[0], floor, centre[1] - y);
      house.rotation.y = angle;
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
