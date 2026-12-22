import { outputGLSL } from '../render/scene-color.js';
import * as T from 'three';

const vents = [
  [600737, 573491, 4.2],
  [600689, 573468, 6.2],
  [600610, 573459, 5.1],
  [600771, 573421, 3.8],
  [600818, 573234, 8.4],
  [600843, 573180, 5.1],
  [600713, 573319, 6.4],
];

export const mineralPools = `
float ventRange(vec2 xy){
 float nearest=1.e5;
 ${vents.map(([x, y, r]) => `nearest=min(nearest,length((xy-vec2(${x}.,${y}.))*vec2(.78,1.13))/${r.toFixed(1)});`).join('\n')}
 return nearest;
}`;

export function geothermal(scene, ground, climate) {
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const count = vents.length * 10;
  const centers = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const seeds = new Float32Array(count);
  geometry.setAttribute('vent', centers);
  geometry.setAttribute('phase', new T.InstancedBufferAttribute(seeds, 1));
  geometry.instanceCount = count;
  const material = new T.ShaderMaterial({
    uniforms: climate.u,
    transparent: true,
    depthWrite: false,
    vertexShader: `
    uniform float seconds,wind;attribute vec3 vent;attribute float phase;
    varying vec2 st;varying float age,seed;
    void main(){seed=phase;age=fract(phase+seconds*.093);
      vec3 p=vent+vec3(age*age*(6.+13.*wind),age*(12.+4.*sin(phase*17.)),age*sin(phase*37.)*2.);
      vec4 eye=viewMatrix*vec4(p,1.);eye.xy+=position.xy*(2.+age*9.);
      st=uv;gl_Position=projectionMatrix*eye;}`,
    fragmentShader: `
    ${outputGLSL}uniform sampler2D field;uniform float daylight,seconds;varying vec2 st;varying float age,seed;
    void main(){vec2 q=(st-.5)*2.;
      float grain=texture2D(field,st*.59+vec2(seed,age*.23)).r;
      float puff=1.-smoothstep(.19,.99,length(q)+(.51-grain)*.68);
      float opacity=puff*sin(age*3.14159)*.31;
      gl_FragColor=vec4(emitColor(mix(vec3(.095,.11,.13),vec3(.80,.81,.79),daylight)),pow(opacity,mix(1.,1.35,linearOutput)));}`,
  });
  const m = new T.Mesh(geometry, material);
  m.frustumCulled = false;
  m.renderOrder = 10;
  scene.add(m);
  let key = '';
  return (x, y, ox, oy, on) => {
    m.visible = on && Math.hypot(x - 600737, y - 573370) < 2600;
    if (!m.visible) return;
    const next = ox + ',' + oy + ',' + ground.geo.version;
    if (next === key) return;
    key = next;
    vents.forEach(([px, py], i) => {
      const h = ground.height(px, py);
      for (let j = 0; j < 10; j++) {
        const k = i * 10 + j;
        seeds[k] = (j * 0.1 + i * 0.343) % 1;
        centers.setXYZ(k, px - ox, h + 0.2, oy - py);
      }
    });
    centers.needsUpdate = true;
    geometry.attributes.phase.needsUpdate = true;
  };
}
