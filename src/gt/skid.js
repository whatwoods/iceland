// 每只轮胎独立接续，世界原点变化时整体平移。只上传新铺的一段或跨环的两段。
import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage,
  Mesh, ShaderMaterial, SrcColorFactor, ZeroFactor,
} from 'three';
import { linearOutput } from '../render/scene-color.js';
import { tyreContact } from './tyre-contact.js';
import { tyreDebris } from './tyre-debris.js';

const SEGMENTS = 1440, MIN_STEP = .19;
// 柏油、砂石、沙地、苔原、熔岩、雪、冰的可抛料份额。
const THROW = [0, 1, .76, .25, .48, .92, 0];
const unit = (v) => Math.max(0, Math.min(1, v));
const share = (p, s) => (p.surface === s ? 1 - p.mix : 0) + (p.other === s ? p.mix : 0);

export function createSkid(u) {
  const g = new BufferGeometry(), index = new Uint16Array(SEGMENTS * 6);
  for (let i = 0; i < SEGMENTS; i++) {
    const v = i * 4;
    index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  g.setIndex(new BufferAttribute(index, 1));
  g.setDrawRange(0, 0);
  function stream(name, size) {
    const attr = new BufferAttribute(new Float32Array(SEGMENTS * 4 * size), size).setUsage(DynamicDrawUsage);
    g.setAttribute(name, attr);
    return attr;
  }
  const pos = stream('position', 3), stripe = stream('stripe', 4), age = stream('age', 3);
  const streams = [pos, stripe, age], clock = { value: 0 };
  const marks = new Mesh(g, new ShaderMaterial({
    uniforms: { linearOutput, clock },
    vertexShader: `
    attribute vec4 stripe;
    attribute vec3 age;
    uniform float clock;
    varying vec4 printData;
    varying float snow;
    void main(){
      vec4 eye=modelViewMatrix*vec4(position,1.);
      float fade=1.-smoothstep(age.y*.63,age.y,clock-age.x);
      printData=vec4(stripe.xy,stripe.z*fade*(1.-smoothstep(48.,96.,-eye.z)),stripe.w);
      snow=age.z;
      gl_Position=projectionMatrix*eye;
    }`,
    fragmentShader: `
    uniform float linearOutput;
    varying vec4 printData;
    varying float snow;
    void main(){
      // 胎面纵槽和胎肩八字块。小于像素时退回平均值，远处不闪烁。
      float q=abs(printData.x),t=printData.y;
      float aa=max(.018,fwidth(q)),closeUp=1.-smoothstep(.25,.74,fwidth(t));
      float rib=1.-smoothstep(.032,.032+aa,min(abs(q-.27),abs(q-.62)));
      float chevron=abs(fract(t-1.38*q)-.5);
      float tread=1.-smoothstep(.21,.25+fwidth(t)*.42,chevron);
      float edge=1.-smoothstep(.72,1.,q);
      float depth=mix(1.-.34*rib,.71+.39*tread-.22*rib,printData.w);
      float occlusion=printData.z*edge*mix(.89,depth,closeUp);
      vec3 absorb=mix(vec3(1.,.99,.97),vec3(1.,.85,.68),snow);
      gl_FragColor=vec4(pow(max(vec3(.15),1.-occlusion*absorb),vec3(1.+1.2*linearOutput)),1.);
    }`,
    side: DoubleSide, transparent: true, forceSinglePass: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: ZeroFactor, blendDst: SrcColorFactor,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -5,
  }));
  marks.frustumCulled = false;
  marks.material.visible = false;
  marks.renderOrder = 1;
  const chips = tyreDebris(u);
  marks.add(chips.mesh);
  const last = Array.from({ length: 4 }, () => ({ active: false, budget: 0 }));
  const p = {}, sample = { nearest: {} }, mid = [0, 0, 0];
  let head = 0, count = 0, owner = null, until = 0;

  function edge(i, x, y, z, rx, ry, rz, distance, darkness, softness, snow, life) {
    pos.setXYZ(i, x + rx, y + ry, z + rz);
    pos.setXYZ(i + 1, x - rx, y - ry, z - rz);
    stripe.setXYZW(i, -1, distance, darkness, softness);
    stripe.setXYZW(i + 1, 1, distance, darkness, softness);
    age.setXYZ(i, clock.value, life, snow);
    age.setXYZ(i + 1, clock.value, life, snow);
  }
  function lay(car, ox, oy, prev, dir, darkness, softness, snow, life, dt) {
    const dx = p.x - prev.x, dz = p.z - prev.z;
    const d = prev.active ? Math.hypot(dx, dz) : 0;
    if (prev.active && (prev.dir !== dir || d > Math.max(2.6, dt * Math.abs(car.speed) * 1.55 + .6))) prev.active = false;
    if (prev.active && d < MIN_STEP) return;
    // 取显示帧的地面高度，去掉悬挂阻尼和细碎路噪造成的厘米级高低差。桥下、隧道口不借错层。
    const road = car.ground.contact(p.x + ox, oy - p.z, car.h, sample);
    const y = (Math.abs(road.h - p.y) < .28 ? road.h : p.y) + .006;
    if (prev.active && Math.abs(y - prev.y) > .16 + d * .7) prev.active = false;
    // 高速或显示掉帧时，长直线横跨路拱会穿进地面。最多补两个地面点，不跨层续写。
    const n = prev.active ? Math.min(3, Math.ceil(d / 1.18)) : 1;
    for (let k = 1; k < n; k++) {
      const h = car.ground.contact(prev.x + ox + dx * k / n, oy - prev.z - dz * k / n, car.h, sample).h;
      if (Math.abs(h + .006 - (prev.y + (y - prev.y) * k / n)) > .28) { prev.active = false; break; }
      mid[k] = h + .006;
    }
    const width = p.width * .5;
    let rx = width * p.fz, rz = -width * p.fx;
    if (prev.active) {
      // 横甩时用行迹切线定宽，不让横着滑行的轮胎把带子压成一条线。
      rx = width * dz / d; rz = -width * dx / d;
      if (rx * prev.rx + rz * prev.rz < 0) { rx = -rx; rz = -rz; }
    }
    const ry = -(p.nx * rx + p.nz * rz) / Math.max(.55, p.ny);
    if (prev.active) {
      // 与 car-looks 的胎面节数相同。倒车时倒着走同一条纹路。
      const blocks = car.spec.discipline === 'offroad' ? 31 : 61;
      const delta = dir * d * blocks / (2 * Math.PI * p.radius);
      for (let k = 1; k <= n; k++) {
        const i = head * 4, t = k / n;
        edge(i, prev.x, prev.y, prev.z, prev.rx, prev.ry, prev.rz, prev.distance, prev.dark, prev.soft, prev.snow, prev.life);
        const x = p.x - dx * (1 - t), z = p.z - dz * (1 - t), h = k === n ? y : mid[k];
        const distance = prev.distance + delta / n;
        edge(i + 2, x, h, z, rx, ry, rz, distance, darkness, softness, snow, life);
        head = (head + 1) % SEGMENTS;
        if (k < n) {
          prev.x = x; prev.y = h; prev.z = z;
          prev.rx = rx; prev.ry = ry; prev.rz = rz;
          prev.soft = softness; prev.snow = snow; prev.life = life;
        }
        prev.distance = distance % 1;
        prev.dark = darkness;
      }
      count = Math.min(count + n, SEGMENTS);
      until = Math.max(until, clock.value + life);
    } else {
      prev.distance = prev.dark = 0;
      prev.active = true;
    }
    prev.x = p.x; prev.y = y; prev.z = p.z;
    prev.rx = rx; prev.ry = ry; prev.rz = rz;
    prev.dir = dir; prev.soft = softness; prev.snow = snow; prev.life = life;
  }

  function shift(dx, dz) {
    for (let j = 0; j < count * 12; j += 3) { pos.array[j] += dx; pos.array[j + 2] += dz; }
    for (const a of last) if (a.active) { a.x += dx; a.z += dz; }
    if (count) {
      pos.clearUpdateRanges();
      pos.addUpdateRange(0, count * 12);
      pos.needsUpdate = true;
    }
    chips.shift(dx, dz);
  }

  function update(car, ox, oy, dt, visible, tier, snap) {
    const jump = owner !== car.core || snap || visible !== marks.visible;
    owner = car.core;
    marks.visible = visible;
    if (jump) for (const a of last) { a.active = false; a.budget = 0; }
    const start = chips.begin(dt, jump);
    clock.value += dt;
    if (clock.value > until) {
      if (count) for (const a of last) a.active = false;
      count = head = clock.value = until = 0;
      g.setDrawRange(0, 0);
      marks.material.visible = false;
    }
    if (!visible || dt <= 0) return;
    const first = head, controls = car.core.controls;
    const wet = car.hit?.s.edge.attr[5] ? 0 : u.wetness.value;
    for (let i = 0; i < 4; i++) {
      const a = last[i];
      if (!tyreContact(car, i, ox, oy, p) || p.depth > .018) { a.active = false; a.budget = 0; continue; }
      const speed = Math.hypot(p.vLong, p.vLat);
      if (speed < .38) { a.active = false; a.budget = 0; continue; }
      const dir = p.vLong < 0 ? -1 : 1;
      const skid = unit((Math.max(Math.abs(p.spin) * .69, Math.abs(p.vLat)) - .95) / (1.5 + speed * .17));
      const brake = Math.max(unit((controls.brake - .37) * .92), i >= 2 ? controls.handbrake : 0);
      const stress = Math.max(skid, brake * unit(speed / 16));
      const road = share(p, 0), ice = share(p, 6), snow = share(p, 5), gravel = share(p, 1);
      const loose = Math.max(0, 1 - road - ice - snow);
      const rubber = unit((stress - .14) * 1.19) * .53 * (1 - .61 * wet);
      const earth = .22 * gravel + .28 * share(p, 2) + .10 * (share(p, 3) + share(p, 4));
      const dark = Math.sqrt(Math.min(1, p.load)) * (rubber * road + earth * (.85 + .68 * stress + .34 * wet) + snow * (.25 + .11 * stress) + ice * stress * .12);
      // 锁死和空转会抹掉胎块的形状。
      const tread = (loose + snow) * (1 - unit((Math.abs(p.spin) / Math.max(speed, 3) - .16) * 1.25));
      if (dark > .023) lay(car, ox, oy, a, dir, dark, tread, snow, 35 - 13 * loose - 18 * wet, dt);
      else a.active = false;
      const other = p.mix ? p.mix * THROW[p.other] : 0;
      const soil = (1 - p.mix) * THROW[p.surface] + other;
      const rate = soil * unit((speed - 2.4) / 15);
      a.budget += dt * (12 + 22 * stress) * rate * (.45 + tier * .275) * unit(p.load);
      while (a.budget >= 1) {
        a.budget--;
        chips.eject(p, wet, stress, speed, dir, other / soil);
      }
    }
    chips.finish(start);
    if (head !== first) {
      for (const attr of streams) {
        const size = 4 * attr.itemSize;
        attr.addUpdateRange(first * size, ((head > first ? head : SEGMENTS) - first) * size);
        if (head && head < first) attr.addUpdateRange(0, head * size);
        attr.needsUpdate = true;
      }
      g.setDrawRange(0, count * 6);
      marks.material.visible = true;
    }
  }
  return { marks, shift, update };
}
