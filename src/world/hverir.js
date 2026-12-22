import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { stoneShape } from './rocks.js';
import { disc } from './geyser.js';

// Námaskarð 的泥塘、喷气石锥和大股白汽。
const pots = [
  // [东, 北, 半径]
  [600668, 573482, 5.5], [600681, 573470, 3.0], [600652, 573431, 7.5], [600720, 573449, 2.6],
  [600746, 573408, 6.0], [600633, 573396, 4.2], [600702, 573507, 3.4],
];

const potFragment = airGLSL + shadowGLSL + localSunlightGLSL + `
uniform float size;
varying vec3 pos;varying vec2 at;
void main(){
 float r=length(at),a=atan(at.y,at.x);
 vec4 wear=texture(field,at*.07+size),fine=texture(field,at*.29+wear.ra*.3);
 float edge=size*(1.+.22*(wear.g-.5)*2.+.07*sin(a*4.+size*7.));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 V=normalize(cameraPosition-pos);
 // 外圈干裂的浅壳和硫黄边，里面是青灰泥浆。
 vec3 crust=mix(vec3(.52,.47,.38),vec3(.66,.56,.27),smoothstep(.55,.75,wear.b+.25*(fine.r-.5))*(1.-smoothstep(edge+.4,edge+2.,r)));
 crust*=.75+.45*fine.a;
 vec3 col=illuminate(crust,max(0.,sun.y),visibility);
 if(r<edge){
   vec3 mud=mix(vec3(.215,.220,.215),vec3(.330,.325,.300),smoothstep(.3,.75,wear.r));
   float bubble=0.;
   vec2 cell=floor(at*.9),p=fract(at*.9)-.5;
   float seed=texture(field,cell*.137+.31).a,age=fract(seconds*(.35+seed*.5)+seed*11.);
   float d=length(p-(texture(field,cell*.091).rg-.5)*.6);
   bubble=(1.-smoothstep(.015,.05,abs(d-age*.34)))*(1.-age)*step(.45,seed);
   vec3 N=normalize(vec3(bubble*p.x*2.,1.,bubble*p.y*2.));
   vec3 ray=reflect(-V,N);ray.y=max(.03,ray.y);
   vec3 m=illuminate(mud*(1.+bubble*.5),max(0.,dot(N,sun)),visibility);
   m=mix(m,horizonColor(ray),.06+.55*pow(1.-max(0.,V.y),4.));
   col=mix(col,m,smoothstep(edge,edge-.25,r));
 }
 float alpha=1.-smoothstep(edge+.8,edge+2.6,r+(fine.g-.5)*1.6);
 col=haze(col,-V,length(pos-cameraPosition),pos.y);
 gl_FragColor=vec4(finishColor(col,vec3(0.)),alpha);
}`;

// 喷气口的石堆：黑褐的渣石，向内一面结着硫黄。
const coneVertex = `varying vec3 pos,norm,body;
void main(){mat3 m=mat3(instanceMatrix);body=m*position+instanceMatrix[3].xyz;
 norm=m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const coneFragment = airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos,norm,body;
void main(){
 vec3 N=normalize(norm),w=abs(N);
 vec2 st=w.x>max(w.y,w.z)?body.zy:w.y>w.z?body.xz:body.xy;
 vec4 wear=texture(field,st*.23),fine=texture(field,st*.9);
 vec3 c=mix(vec3(.175,.135,.105),vec3(.340,.270,.195),wear.r)*(.6+.8*fine.a);
 c=mix(c,vec3(.68,.62,.30),smoothstep(.55,.75,wear.g+.25*(fine.r-.5))*(1.-smoothstep(.3,2.6,body.y)*.6));
 c=mix(c,vec3(.62,.62,.56),smoothstep(.68,.82,wear.b+.2*(fine.g-.5))*.7);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.55,.85,N.y)*.5);
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility)*mix(.6,1.,clamp(N.y*.6+.6,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(pos-cameraPosition),pos.y);
 gl_FragColor=vec4(finishColor(lit,vec3(0.)),1.);
}`;

export function hverir(scene, ground, climate, vents) {
  const root = new T.Group();
  scene.add(root);
  const puffs = 26, count = vents.length * puffs;
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const centers = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const seeds = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  geometry.setAttribute('vent', centers);
  geometry.setAttribute('phase', seeds);
  geometry.instanceCount = count;
  const steam = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: climate.u, transparent: true, depthWrite: false,
    vertexShader: `
    uniform float seconds,wind;attribute vec3 vent;attribute vec2 phase;
    varying vec2 st;varying float age,seed,strength;
    void main(){seed=phase.x;strength=phase.y;age=fract(phase.x*7.31+seconds*.075);
      float rise=pow(age,.8)*(8.+22.*strength);
      vec3 p=vent+vec3(age*age*(5.+26.*wind)+sin(seed*91.+age*5.)*age*2.,rise,sin(seed*37.)*age*3.5);
      vec4 eye=viewMatrix*vec4(p,1.);eye.xy+=position.xy*(.8+age*(5.+9.*strength));
      st=uv;gl_Position=projectionMatrix*eye;}`,
    fragmentShader: airGLSL + `varying vec2 st;varying float age,seed,strength;
    void main(){vec2 q=(st-.5)*2.;
      float grain=texture2D(field,st*.55+vec2(seed*3.,age*.6-seconds*.03)).r;
      float fine=texture2D(field,st*1.7+vec2(seed*7.,-seconds*.09)).g;
      float puff=1.-smoothstep(.2,1.,length(q)+(.5-grain)*.9+(.5-fine)*.5);
      float opacity=puff*smoothstep(0.,.08,age)*(1.-smoothstep(.35,1.,age))*(.34+.38*strength);
      vec3 lit=mix(vec3(.50,.54,.60),vec3(1.0,.99,.96),clamp(.55+q.y*.45+(grain-.5),0.,1.))*(.12+.88*daylight);
      gl_FragColor=vec4(emitColor(lit),opacity);}`,
  }));
  steam.frustumCulled = false;
  steam.renderOrder = 10;
  root.add(steam);
  const potMaterial = (size) => new T.ShaderMaterial({
    uniforms: { ...climate.u, size: { value: size } },
    vertexShader: 'varying vec3 pos;varying vec2 at;void main(){at=position.xz;vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: potFragment, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
  });
  const basins = pots.map(([, , r]) => {
    const mesh = new T.Mesh(new T.BufferGeometry(), potMaterial(r));
    mesh.renderOrder = 1;
    root.add(mesh);
    return mesh;
  });
  // 半径较小的喷口没有石锥，只冒汽。
  const big = vents.filter((v) => v[2] >= 5), per = 34;
  const cones = new T.InstancedMesh(stoneShape(false, 1, 3), new T.ShaderMaterial({ uniforms: climate.u, vertexShader: coneVertex, fragmentShader: coneFragment }), big.length * per);
  cones.frustumCulled = false;
  cones.castShadow = true;
  root.add(cones);
  const rnd = (i, k) => (Math.sin(i * 91.7 + k * 47.3) * 43758.5453 % 1 + 1) % 1;
  const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
  let key = '', base = [0, 0];
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - 600737, y - 573370) < 2600;
    if (!root.visible) return;
    const next = String(ground.geo.version);
    if (next !== key) {
      key = next;
      base = [600720, 573440];
      vents.forEach(([px, py, r], i) => {
        const h = ground.height(px, py) + (r >= 5 ? 2.2 : .2);
        for (let j = 0; j < puffs; j++) {
          const k = i * puffs + j;
          seeds.setXY(k, rnd(k, 1), r >= 5 ? 1 : .3);
          centers.setXYZ(k, px - base[0], h, base[1] - py);
        }
      });
      centers.needsUpdate = seeds.needsUpdate = true;
      pots.forEach(([px, py, r], i) => {
        const [g, h] = disc(ground, px, py, r + 3);
        basins[i].geometry.dispose();
        basins[i].geometry = g;
        basins[i].userData = { h, px, py };
      });
      big.forEach(([px, py, r], i) => {
        const h = ground.height(px, py);
        for (let j = 0; j < per; j++) {
          const k = i * per + j, level = (j / per) ** 1.5, a = j * 2.4;
          const reach = (1 - level) * r * .55 + .45, size = .35 + .75 * rnd(k, 2) * (1 - level * .5);
          euler.set(rnd(k, 3) * 6, rnd(k, 4) * 6, rnd(k, 5) * 6);
          matrix.compose(at.set(px - base[0] + Math.cos(a) * reach, h + level * r * .42, base[1] - py + Math.sin(a) * reach),
            spin.setFromEuler(euler), scale.set(size, size * .75, size));
          cones.setMatrixAt(k, matrix);
        }
      });
      cones.instanceMatrix.needsUpdate = true;
    }
    steam.position.set(base[0] - ox, 0, oy - base[1]);
    cones.position.copy(steam.position);
    for (const b of basins) b.position.set(b.userData.px - ox, b.userData.h, oy - b.userData.py);
  };
}
