// 贴地的飞石、湿泥块和雪粒。雾尘、水花另由 world/wake 绘制。
// 每颗只写出生位置、切平面初速和尺寸。抛物线在轮下斜面内求落点，离地高度单独积分。
import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OctahedronGeometry, ShaderMaterial, DynamicDrawUsage } from 'three';
import { linearOutput, outputGLSL } from '../render/scene-color.js';

const COUNT = 112;
const rock = [.41, .385, .34], sand = [.24, .22, .20], earth = [.325, .26, .20], lava = [.255, .23, .22];
const snow = [.86, .90, .94], slush = [.56, .58, .59];

export function tyreDebris(u) {
  const grain = new OctahedronGeometry(1);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', grain.attributes.position);
  g.setAttribute('normal', grain.attributes.normal);
  g.instanceCount = COUNT;
  function attribute(name) {
    const a = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage);
    g.setAttribute(name, a);
    return a;
  }
  const born = attribute('born'), velocity = attribute('velocity'), tone = attribute('tone');
  const clock = { value: 0 };
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: { clock, linearOutput, daylight: u.daylight, keyDir: u.keyDir },
    vertexShader: `
    uniform float clock,daylight;
    uniform vec3 keyDir;
    attribute vec4 born,velocity,tone;
    varying vec4 tint;
    void main(){
      float t=clock-born.w,life=velocity.w;
      if(t<0. || t>=life) {gl_Position=vec4(2.,2.,2.,1.);return;}
      vec3 p=born.xyz+velocity.xyz*t;
      p.y+=4.905*t*(life-t);
      float turn=t*(17.+420.*tone.w)+born.w;
      mat2 rot=mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
      vec3 v=position*vec3(1.05,.54,.73),n=normal;
      v.xy=rot*v.xy;v.yz=rot*v.yz;n.xy=rot*n.xy;n.yz=rot*n.yz;
      vec4 eye=modelViewMatrix*vec4(p+v*tone.w,1.);
      float fade=smoothstep(.45,1.7,-eye.z)*(1.-smoothstep(.76,1.,t/life));
      tint=vec4(tone.rgb*(.6+.51*max(0.,dot(n,keyDir)))*(.18+.82*daylight),fade);
      gl_Position=projectionMatrix*eye;
    }`,
    fragmentShader: outputGLSL + `
    varying vec4 tint;
    void main(){gl_FragColor=vec4(emitColor(tint.rgb),tint.a);}`,
    transparent: true, depthWrite: false,
  }));
  mesh.renderOrder = 3;
  mesh.visible = mesh.frustumCulled = false;
  let head = 0, until = 0, seed = 5163;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  function eject(p, wet, slip, speed, direction, other) {
    const surface = other && random() < other ? p.other : p.surface;
    const icy = surface === 5, mud = !icy && wet > .4;
    const color = icy ? wet > .4 ? slush : snow : surface === 1 ? rock : surface === 2 ? sand : surface === 3 ? earth : lava;
    const rate = Math.min(1, speed / 20) * (.76 + .36 * slip);
    const size = (.012 + .028 * random()) * (icy ? 1.25 : mud ? 1.1 : 1);
    const scatter = (random() - .5) * p.width * .93;
    const lag = direction * (.24 * p.radius + .055 * random());
    const x = p.x - p.fx * lag + p.fz * scatter;
    const z = p.z - p.fz * lag - p.fx * scatter;
    const sky = 1 / Math.max(.55, p.ny);
    const y = p.y + size - ((x - p.x) * p.nx + (z - p.z) * p.nz) * sky;
    const back = -direction * (.55 + random() * (1.7 + 3.1 * rate));
    const side = (random() - .5) * (1.4 + rate * 2.7) - Math.max(-1.7, Math.min(1.7, p.vLat * .2));
    const vx = p.fx * back + p.fz * side, vz = p.fz * back - p.fx * side;
    const vy = -(vx * p.nx + vz * p.nz) * sky;
    const span = (.19 + random() * .37) * (.6 + .65 * rate) * (mud ? .82 : 1);
    const light = (.72 + random() * .54) * (mud ? .62 : 1);
    born.setXYZW(head, x, y, z, clock.value);
    velocity.setXYZW(head, vx, vy, vz, span);
    tone.setXYZW(head, color[0] * light, color[1] * light, color[2] * light, size);
    head = (head + 1) % COUNT;
    until = Math.max(until, clock.value + span);
    mesh.visible = true;
  }
  return {
    mesh, eject,
    shift(dx, dz) {
      for (let j = 0; j < born.array.length; j += 4) { born.array[j] += dx; born.array[j + 2] += dz; }
      born.needsUpdate = true;
    },
    begin(dt, reset) {
      if (reset) {
        velocity.array.fill(0);
        velocity.needsUpdate = true;
        until = head = clock.value = 0;
      } else if (clock.value > 900) {
        // 长途行驶保留浮点精度，不打断在空中的抛物线。
        for (let j = 3; j < born.array.length; j += 4) born.array[j] -= 900;
        born.needsUpdate = true;
        clock.value -= 900;
        until -= 900;
      }
      clock.value += dt;
      mesh.visible = clock.value < until;
      return head;
    },
    finish(start) {
      if (start === head) return;
      born.needsUpdate = velocity.needsUpdate = tone.needsUpdate = true;
    },
  };
}
