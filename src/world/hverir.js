import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { lampGLSL } from './lamps.js';
import { localSunlightGLSL } from './sunlight.js';
import { stoneShape } from './rocks.js';
import { disc } from './geyser.js';
import { lazyMap } from './lava.js';

// Námaskarð 的泥塘、喷气石锥和大股白汽。
const pots = [
  // [东, 北, 半径]
  [600668, 573482, 5.5], [600681, 573470, 3.0], [600652, 573431, 7.5], [600720, 573449, 2.6],
  [600746, 573408, 6.0], [600633, 573396, 4.2], [600702, 573507, 3.4],
];
export { pots as mudPots };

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
uniform sampler2D rockMap;uniform float rockBlend;
varying vec3 pos,norm,body;
void main(){
 vec3 N=normalize(norm),w=abs(N);
 vec2 st=w.x>max(w.y,w.z)?body.zy:w.y>w.z?body.xz:body.xy;
 vec4 wear=texture(field,st*.23),fine=texture(field,st*.9);
 vec3 rock=mix(vec3(.502),texture(rockMap,st*.42).rgb,rockBlend);
 vec3 c=mix(vec3(.62,.50,.42),vec3(1.05,.85,.66),wear.r)*(dot(rock,vec3(.3,.6,.1))*1.3+.10);
 c=mix(c,vec3(.60,.56,.30),smoothstep(.64,.84,wear.a+.3*(fine.r-.5))*.75);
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
  const puffs = 56, count = vents.length * puffs;
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const centers = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const seeds = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  geometry.setAttribute('vent', centers);
  geometry.setAttribute('phase', seeds);
  geometry.instanceCount = count;
  const steam = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: climate.u, transparent: true, depthWrite: false,
    vertexShader: lampGLSL + `
    uniform float seconds,wind,mist;uniform vec3 sun;attribute vec3 vent;attribute vec2 phase;
    varying vec2 st;varying float age,seed,strength;
    varying float transmittance,beam;varying vec3 lightDir;
    void main(){seed=phase.x;strength=phase.y;age=fract(phase.x*7.31+seconds*.075);
      lightDir=mat3(viewMatrix)*sun;
      float rise=age*(4.+17.*strength)*(.84+.31*fract(seed*45.));
      vec3 p=vent+vec3(sin(seed*91.+age*5.)*(.3+age*2.2),rise,sin(seed*37.+age*3.)*(.3+age*3.));
      // 水汽升起来后才逐渐被近地风带走，方向与降雪、车轮扬尘一致。
      p.xz+=vec2(1.,.45)*age*(.25+age)*(9.+30.*wind+6.*(fract(seed*17.)-.5));
      vec4 eye=modelViewMatrix*vec4(p,1.);
      transmittance=exp(-max(.00004,mist)*length(eye.xyz))*smoothstep(.3,2.4,-eye.z);
      // 每团雾按中心点取一次照度，不让重叠的雾片逐片元重算灯锥。
      beam=0.;
      if(headK.x>.002){
        vec3 ray=(modelMatrix*vec4(p,1.)).xyz-headP;
        float dd=dot(ray,ray);
        if(dd<14400.)beam=min(.16,18.*beamLobe(ray*inversesqrt(.01+dd))*headAtt(dd));
      }
      float size=1.3+2.3*strength+age*(3.+8.*strength);
      eye.xy+=position.xy*size*vec2(.94+.34*age,1.26-.46*age);
      st=uv;gl_Position=projectionMatrix*eye;}`,
    fragmentShader: airGLSL + `varying vec2 st;varying float age,seed,strength;
    varying float transmittance,beam;varying vec3 lightDir;
    void main(){vec2 q=(st-.5)*2.;
      // 噪声只改变雾片内部浓度，四边始终平滑归零。
      float core=max(0.,1.-dot(q,q));
      vec2 drift=vec2(seed*3.,age*.28-seconds*.038);
      vec4 curl=texture2D(field,st*.38+drift);
      float vein=texture2D(field,st*.84+curl.ra*.21+drift*1.62).r;
      float density=smoothstep(.17,.78,.63*curl.r+.37*vein);
      float opacity=core*core*(.048+.32*density)*(.56+.44*strength)
        *smoothstep(0.,.07,age)*(1.-smoothstep(.18,.98,age));
      float dusk=1.-smoothstep(.04,.54,daylight);
      float sky=.095+.19*moon.w+.89*mix(daylight,sqrt(daylight),.67);
      float wrap=dot(lightDir,vec3(q,sqrt(core)));
      float facing=.39+.24*q.y+.20*age+.33*(vein-.5);
      float direct=smoothstep(-.65,.91,wrap+.3*(curl.g-.5))*(1.-cloud);
      vec3 lit=sky*(mix(vec3(.49,.56,.64),vec3(.92,.94,.95),facing)
        +direct*mix(vec3(.28,.26,.22),vec3(.42,.24,.13),gold));
      lit*=mix(vec3(1.),vec3(.78,.93,1.12),dusk*moon.w);
      gl_FragColor=vec4(emitColor(lit+vec3(1.,.95,.85)*beam),opacity*transmittance*(1.-.36*dusk));}`,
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
  const rockMap = lazyMap('lava-rock');
  const big = vents.filter((v) => v[2] >= 5), per = 46;
  // 石堆下面一圈结着硫华和灰泥的矮丘。
  const rings = [[1.9, -.15], [1.35, .10], [.90, .38], [.52, .70], [.22, .78], [0, .66]];
  const slices = 26, mound = new T.LatheGeometry(rings.map(([x, y]) => new T.Vector2(x, y)), slices);
  // 石锥外侧的灰泥被径流冲成几道起伏，沟槽向底部散开。
  const surface = mound.attributes.position;
  for (let i = 0; i < surface.count; i++) {
    const a = Math.floor(i / rings.length) * 2 * Math.PI / slices;
    const radius = rings[i % rings.length][0];
    const channel = Math.sin(a * 3 - radius) + .6 * Math.cos(a * 7 + radius * .7) + .4 * Math.sin(11 * a);
    const factor = 1 + (.065 + .045 * radius) * channel;
    surface.setXYZ(i, surface.getX(i) * factor, surface.getY(i) + .052 * channel * Math.min(1, radius), surface.getZ(i) * factor);
  }
  mound.computeVertexNormals();
  const mounds = new T.InstancedMesh(mound, new T.ShaderMaterial({
    uniforms: climate.u, vertexShader: coneVertex, side: T.DoubleSide,
    fragmentShader: airGLSL + shadowGLSL + localSunlightGLSL + `
varying vec3 pos,norm,body;
void main(){vec3 N=normalize(norm);vec4 wear=texture(field,body.xz*.045+body.y*.02),fine=texture(field,body.xz*.6+body.y*.3);
 vec3 c=mix(vec3(.47,.47,.44),vec3(.60,.53,.38),smoothstep(.35,.70,wear.r));
 c=mix(c,vec3(.62,.57,.27),smoothstep(.55,.82,wear.r+.3*(fine.a-.5))*.85);
 c=mix(c,vec3(.52,.31,.19),smoothstep(.56,.76,wear.b*.25+wear.r*.75+.3*(fine.a-.5))*.8)*(.72+.5*fine.a);
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,max(0.,dot(N,sun)),visibility);
 vec3 V=normalize(cameraPosition-pos);
 gl_FragColor=vec4(finishColor(haze(lit,-V,length(pos-cameraPosition),pos.y),vec3(0.)),1.);}`,
  }), big.length);
  mounds.frustumCulled = false;
  root.add(mounds);
  const cones = new T.InstancedMesh(stoneShape(false, 1, 3), new T.ShaderMaterial({ uniforms: { ...climate.u, rockMap, rockBlend: rockMap.blend }, vertexShader: coneVertex, fragmentShader: coneFragment }), big.length * per);
  cones.frustumCulled = false;
  cones.castShadow = true;
  root.add(cones);
  const rnd = (i, k) => (Math.sin(i * 91.7 + k * 47.3) * 43758.5453 % 1 + 1) % 1;
  const matrix = new T.Matrix4(), spin = new T.Quaternion(), euler = new T.Euler(), at = new T.Vector3(), scale = new T.Vector3();
  let key = '', base = [0, 0];
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - 600737, y - 573370) < 2600;
    if (!root.visible) return;
    rockMap.load();
    const next = String(ground.geo.version);
    if (next !== key) {
      key = next;
      base = [600720, 573440];
      vents.forEach(([px, py, r], i) => {
        const h = ground.height(px, py) + (r >= 5 ? r * .36 : .2);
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
      const corner = new T.Vector3(), boulder = new T.Vector3();
      big.forEach(([px, py, r], i) => {
        const h = ground.height(px, py);
        matrix.compose(at.set(px - base[0], h, base[1] - py), spin.setFromEuler(euler.set(0, i * 2.4, 0)), scale.setScalar(r * .50));
        mounds.setMatrixAt(i, matrix);
        const hill = matrix.clone();
        for (let j = 0; j < per; j++) {
          const k = i * per + j, level = (j / per) ** 1.5;
          const size = .40 + .75 * rnd(k, 2) * (1 - level * .45);
          // 石块的质心落在起伏坡面上。取各层的真实网格，避免顶端石块浮在锥口上方。
          const section = (j * 11 + i * 3) % slices, band = 1 + Math.floor(level * 3);
          const offset = 6 * (section * (rings.length - 1) + band) + (rnd(k, 6) < .5 ? 0 : 3);
          const u = Math.sqrt(rnd(k, 7)), v = rnd(k, 8);
          boulder.fromBufferAttribute(surface, mound.index.getX(offset)).multiplyScalar(1 - u);
          boulder.addScaledVector(corner.fromBufferAttribute(surface, mound.index.getX(offset + 1)), u * (1 - v));
          boulder.addScaledVector(corner.fromBufferAttribute(surface, mound.index.getX(offset + 2)), u * v);
          boulder.applyMatrix4(hill);
          euler.set(rnd(k, 3) * 6, rnd(k, 4) * 6, rnd(k, 5) * 6);
          matrix.compose(boulder, spin.setFromEuler(euler), scale.set(size, size * .75, size));
          cones.setMatrixAt(k, matrix);
        }
      });
      cones.instanceMatrix.needsUpdate = mounds.instanceMatrix.needsUpdate = true;
    }
    steam.position.set(base[0] - ox, 0, oy - base[1]);
    cones.position.copy(steam.position);
    mounds.position.copy(steam.position);
    for (const b of basins) b.position.set(b.userData.px - ox, b.userData.h, oy - b.userData.py);
  };
}
