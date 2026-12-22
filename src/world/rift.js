import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { convergence, project } from './projection.js';
import { noise } from './site-mesh.js';
import { lazyMap } from './lava.js';

// Almannagjá：两道节理分明的玄武岩直墙夹一条碎石步道。西墙高，东墙矮。
const centre = project(64.2585, -21.1247);
const angle = Math.PI - (34 - convergence(-21.1247)) * Math.PI / 180;
const cs = Math.cos(angle), sn = Math.sin(angle);
const span = 520;
const meander = (z) => 3 * Math.sin(z * .035) + 1.4 * Math.sin(z * .093);

const vertex = `
varying vec3 pos,norm,body;
void main(){
 mat4 m=modelMatrix;mat3 n=mat3(m);vec4 local=vec4(position,1.);vec3 ln=normal;
 #ifdef USE_INSTANCING
 local=instanceMatrix*local;mat3 im=mat3(instanceMatrix);
 ln=im*(normal/vec3(dot(im[0],im[0]),dot(im[1],im[1]),dot(im[2],im[2])));
 #endif
 body=local.xyz;norm=n*ln;vec4 w=m*local;pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

const fragment = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform float kind;uniform sampler2D rockMap;
varying vec3 pos,norm,body;
void main(){
 vec3 N=normalize(mix(normalize(cross(dFdx(pos),dFdy(pos))),normalize(norm),.25)),w=abs(N);
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 vec2 st=w.x>max(w.y,w.z)?body.zy:w.y>w.z?body.xz:body.xy;
 vec4 wide=texture(field,st*.031),mid=texture(field,st*.13+wide.ra*.4),fine=texture(field,st*.71);
 vec3 c;
 float dist=length(cameraPosition-pos);
 if(kind<.5){
   vec3 rock=texture(rockMap,st*.19).rgb,grit=texture(rockMap,st*.83+.37).rgb;
   c=mix(vec3(.235,.205,.170),vec3(.355,.320,.265),smoothstep(.30,.75,wide.r));
   c*=.35+1.9*dot(rock,vec3(.3,.6,.1))+.9*dot(grit,vec3(.3,.6,.1));
   c=mix(c,vec3(.43,.42,.36)*(.75+.5*fine.r),smoothstep(.66,.84,mid.a*.7+wide.g*.5)*.6);
   float top=smoothstep(.45,.80,N.y+.5*(mid.r-.5));
   vec3 moss=mix(vec3(.175,.180,.055),vec3(.330,.305,.160),mid.g)*(.6+.8*fine.a);
   c=mix(c,moss,max(top,smoothstep(.72,.86,wide.a+.4*(mid.g-.5))*.6));
 }else{
   // 步道：压实的碎石。
   c=mix(vec3(.215,.175,.135),vec3(.345,.300,.240),mid.r)*(.55+.9*fine.a);
 }
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.85,N.y));
 c*=1.-wetness*.3*(1.-winter);
 float relief=(dot(texture(rockMap,st*.19).rgb,vec3(1.))*.35+mid.g*.10+fine.a*.04)*(1.-kind*.75);
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 N=normalize(N-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.5),vec3(.5))*(1.-smoothstep(25.,110.,dist)));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility)*mix(.72,1.,clamp(N.y*.5+.75,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
}`;

// 方柱状的碎块：细分一次的盒子，顶点错位。
function block(seed) {
  const g = new T.BoxGeometry(1, 1, 1, 2, 2, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = (k) => Math.sin(x * 17.3 + y * 29.1 + z * 41.7 + seed * 5.1 + k * 2.7);
    const round = 1 - .16 * (Math.abs(x * z) * 2 + Math.abs(x * y) + Math.abs(z * y));
    p.setXYZ(i, x * round + .11 * h(1), y * round + .08 * h(2), z * round + .11 * h(3));
  }
  g.computeVertexNormals();
  return g;
}

export function rift(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const rockMap = lazyMap('lava-rock');
  const material = (kind) => new T.ShaderMaterial({ uniforms: { ...climate.u, rockMap, kind: { value: kind } }, vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide });
  const stone = material(0);
  const height = (u, v) => ground.height(centre[0] + cs * u + sn * v, centre[1] + sn * u - cs * v);
  let key = '', base = 0;
  function build() {
    for (const m of root.children.splice(0)) m.geometry.dispose();
    base = height(0, 0);
    const shapes = [0, 1, 2].map(block), lists = [[], [], []];
    const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
    let n = 0;
    const put = (x, y, z, sx, sy, sz, yaw, roll) => {
      euler.set(roll * (noise(n, 61) - .5), yaw, roll * (noise(n, 62) - .5));
      matrix.compose(at.set(x, y - base, z), spin.setFromEuler(euler), scale.set(sx, sy, sz));
      lists[n % 3].push(matrix.clone());
      n++;
    };
    for (const side of [-1, 1]) {
      const tall = side > 0 ? 17 : 8, step = 2.6;
      for (let z = -span / 2; z < span / 2; z += step) {
        const k = Math.round(z / step) + side * 1000;
        const ends = Math.min(1, (span / 2 - Math.abs(z)) / 70);
        const crest = (tall * (.72 + .28 * Math.sin(z * .047 + side) + .16 * Math.sin(z * .19)) + 3.2 * (noise(k, 3) - .5)) * ends;
        if (crest < 1) continue;
        const face = meander(z) + side * (10 + 2.2 * Math.sin(z * .19) + 1.2 * Math.cos(z * .58));
        const foot = height(face, z);
        let y = foot - 1;
        for (let j = 0; y < foot + crest; j++) {
          const h = 2.6 + 3.8 * noise(k + j * 57, 5), up = (y - foot) / Math.max(1, crest);
          const depth = 3.4 + 2 * noise(k + j * 31, 6);
          put(face + side * (depth * .5 + up * 2.2 + 1.3 * (noise(k + j * 13, 7) - .5)), y + h / 2, z + (noise(k + j, 8) - .5),
            depth, h * 1.08, step * (1.05 + .5 * noise(k + j * 7, 9)), (noise(k + j, 10) - .5) * .5, .10);
          y += h;
        }
        // 墙后第二排补缝，并把墙顶接回地面。
        const back = face + side * 6.5, top = foot + crest * .82, behind = Math.min(height(back, z), height(face + side * 13, z));
        put(back, (behind + top) / 2 - .5, z, 5, Math.max(1.5, top - behind + 1), step * 1.6, 0, .03);
        const slope = face + side * 11.5, land = height(slope, z);
        put(slope, (land + Math.max(land, top - 3)) / 2 - .4, z, 7, Math.max(1.2, (top - land) * .55), step * 1.8, noise(k, 11), .12);
        // 墙脚崩落的碎石。
        for (let j = 0; j < 2; j++) {
          const r = .35 + 1.7 * noise(k + j * 101, 12) ** 3, x = face - side * (.4 + 2.6 * noise(k + j, 13));
          put(x, height(x, z) + r * .2, z + 1.3 * (noise(k + j, 14) - .5), r, r * .75, r, noise(k + j, 15) * 6, 1.4);
        }
      }
    }
    lists.forEach((list, i) => {
      const mesh = new T.InstancedMesh(shapes[i], stone, list.length);
      list.forEach((m, j) => mesh.setMatrixAt(j, m));
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      root.add(mesh);
    });
    const position = [], index = [], count = 180;
    for (let i = 0; i <= count; i++) {
      const z = (i / count - .5) * span;
      for (let j = 0; j < 4; j++) {
        const x = meander(z) * 1.6 + [-2.1, -.8, .8, 2.1][j] + .25 * Math.sin(z * .7 + j);
        position.push(x, height(x, z) - base + (j === 0 || j === 3 ? .02 : .12), z);
        if (i && j < 3) { const a = (i - 1) * 4 + j; index.push(a, a + 4, a + 5, a, a + 5, a + 1); }
      }
    }
    const path = new T.BufferGeometry();
    path.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    path.setIndex(index);
    path.computeVertexNormals();
    root.add(new T.Mesh(path, material(1)));
  }
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - centre[0], y - centre[1]) < 2200;
    if (!root.visible) return;
    const version = String(ground.geo.version);
    rockMap.load();
    if (version !== key) { key = version; build(); }
    root.position.set(centre[0] - ox, base, oy - centre[1]);
    root.rotation.y = angle;
  };
}
