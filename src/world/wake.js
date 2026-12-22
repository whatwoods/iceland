import * as T from 'three';
import { airGLSL } from './climate.js';

// 车后的扬起物：雨雾、砂尘、雪粉和涉水水花共用一个环形缓冲。CPU 只写出生那一刻，之后的运动在顶点着色器里按闭式积分。
// 每类：[初始半径, 膨胀, 寿命, 透明度, 阻力, 重力, 随风]
const kinds = {
  mist: [.16, 1.05, .95, .15, 2.6, .5, .75],
  dust: [.22, 1.75, 2.9, .24, 1.5, -.10, .95],
  snow: [.20, 1.35, 1.9, .30, 1.9, .35, .90],
  sheet: [.09, .62, .72, .42, .9, 8.6, .15],
  drop: [.022, .02, .85, .85, .25, 9.8, .05],
  smoke: [.20, 1.5, 1.5, .26, 2.0, -.35, .9],
};
const tones = [[.30, .29, .28], [.51, .47, .39], [.29, .27, .24], [.41, .40, .31], [.42, .38, .31], [.84, .89, .93], [.84, .89, .93]];
const water = [.72, .79, .82], dustiness = [0, 1, .57, .16, .40, .75, .1];
export function wake(scene, climate) {
  const N = 640, quad = new T.PlaneGeometry(2, 2), g = new T.InstancedBufferGeometry();
  g.index = quad.index; g.setAttribute('position', quad.attributes.position);
  const born = attribute('born', 4), speed = attribute('speed', 4), shape = attribute('shape', 4), force = attribute('force', 4), tone = attribute('tone', 4);
  function attribute(name, size) {
    const a = new T.InstancedBufferAttribute(new Float32Array(N * size), size).setUsage(T.DynamicDrawUsage);
    g.setAttribute(name, a);
    return a;
  }
  born.array.fill(-99);
  const u = { ...climate.u, clock: { value: 0 }, shift: { value: new T.Vector2() }, gust: { value: new T.Vector3() } };
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 born,speed,shape,force,tone;uniform float clock;uniform vec2 shift;uniform vec3 gust;
      varying vec2 st;varying vec3 tint,at;varying float alpha,seed,solid;
      void main(){
        float t=clock-born.w,life=speed.w,age=t/life;
        if(age<0.||age>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 wind=gust*force.z;float k=force.x,slow=(1.-exp(-k*t))/k;
        vec3 c=born.xyz+vec3(shift.x,0.,shift.y)+(speed.xyz-wind)*slow+wind*t;
        c.y-=.5*force.y*t*t;
        float r=shape.x+shape.y*sqrt(age);solid=step(shape.x,.03);
        // 底边留在路面以上，贴图和路面不会切出一条直线。
        c.y=max(c.y,born.y+r*.72*(1.-solid));
        float near=distance(c,cameraPosition);
        alpha=shape.z*(1.-age)*sqrt(1.-age)*smoothstep(0.,.09,t)*mix(.18,1.,smoothstep(2.,8.5,near));
        vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec2 q=position.xy;st=q;seed=shape.w;
        if(solid>.5){ // 水珠沿弹道拉长
          vec3 v=(speed.xyz-wind)*exp(-k*t)+wind-vec3(0.,force.y*t,0.);
          vec2 s=vec2(dot(v,right),dot(v,up));float len=length(s);
          vec2 d=len>.01?s/len:vec2(0.,1.);
          q=d*q.y*(1.+min(len*.35,5.))+vec2(-d.y,d.x)*q.x;
        }else{float a=seed*6.283+age*(seed-.5)*1.6;q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;}
        at=c+(right*q.x+up*q.y)*r;tint=tone.rgb;
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader: airGLSL + `varying vec2 st;varying vec3 tint,at;varying float alpha,seed,solid;
      uniform vec4 wetLamp[6];uniform vec3 wetTint[6];
      void main(){
        float d=dot(st,st);if(d>=1.)discard;
        vec4 n=texture2D(field,st*.115+vec2(seed*7.3,seed*3.1));
        float body=mix((1.-d)*smoothstep(-.15,.75,1.-d+1.5*(n.r-.55)),1.-d,solid);
        float a=alpha*body;if(a<.004)discard;
        vec3 V=normalize(cameraPosition-at);
        float mu=dot(-V,sun),phase=.62+.95*pow(max(0.,mu),6.)*(1.-.75*cloud);
        vec3 c=illuminate(tint,phase,.86);
        vec3 glow=vec3(0.);
        for(int i=0;i<6;i++){if(wetLamp[i].w<=0.)break;vec3 L=wetLamp[i].xyz-at;float d2=dot(L,L);
          glow+=tint*wetTint[i]*wetLamp[i].w*.34/(1.+1.9*d2);}
        a=min(a,.85);gl_FragColor=vec4(finishColor(haze(c,-V,length(cameraPosition-at),at.y),glow),pow(a,mix(1.,1.2,linearOutput)));
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.visible = false;
  scene.add(mesh);
  let head = 0, from = 0, count = 0, until = 0, ax = NaN, ay = NaN, clock = 0, splashes = 0;
  const budget = new Map();
  function put(kind, x, y, h, vx, vy, vz, color, gain = 1, grow = 1) {
    const [r, spread, life, alpha, drag, gravity, wind] = kinds[kind], i = head;
    const span = life * (.7 + .6 * Math.random());
    head = (head + 1) % N; count++;
    born.setXYZW(i, x - ax, h, ay - y, clock); speed.setXYZW(i, vx, vz, -vy, span);
    shape.setXYZW(i, r * grow, spread * grow * (.7 + .6 * Math.random()), Math.min(.9, alpha * gain), Math.random());
    force.setXYZW(i, drag, gravity, wind, 0); tone.setXYZW(i, ...color, 0);
    until = Math.max(until, clock + span);
  }
  // 一辆车的两只后轮。c：x y h ux uy speed half axle surface water wet cold slip
  function trail(key, c, dt, density) {
    const v = Math.abs(c.speed), ford = c.water > .02;
    const kind = ford ? 'sheet' : c.cold ? 'snow' : c.wet > .24 && c.surface < 2 ? 'mist' : 'dust';
    let rate = kind === 'sheet' ? 5.2 * v : kind === 'mist' ? c.wet * Math.max(0, v - 9) * 2.9 : kind === 'snow' ? 2.2 * (v - 3) : dustiness[c.surface] * 2.1 * (v - 3) * (1 - .9 * c.wet);
    rate = Math.min(ford ? 120 : 84, Math.max(0, rate)) * density;
    let left = (budget.get(key) || 0) + rate * dt;
    while (left >= 1) {
      left--;
      const s = head & 1 ? 1 : -1, back = c.axle * (ford && head % 3 ? -1 : 1), lag = Math.random() * dt * c.speed;
      const px = c.x + c.uy * c.half * s - c.ux * (back + lag), py = c.y - c.ux * c.half * s - c.uy * (back + lag);
      const out = s * (ford ? 1.2 + Math.random() * v * .34 : .15 + Math.random() * (kind === 'dust' ? .8 : 1.5));
      const carry = ford ? .55 : kind === 'dust' ? .22 : .42;
      const lift = ford ? 1.3 + Math.random() * Math.min(5, v * .32) : kind === 'dust' ? .35 + Math.random() * .8 : .7 + Math.random() * 1.5;
      const color = ford || kind === 'mist' ? water : tones[c.cold ? 5 : c.surface];
      put(ford && Math.random() < .35 ? 'drop' : kind, px, py, c.h + .06, c.ux * v * carry + c.uy * out, c.uy * v * carry - c.ux * out, lift, color,
        kind === 'mist' ? c.wet * Math.min(1.5, v / 24) : Math.min(1.25, .5 + v / 26), Math.min(1.5, .7 + v / 38));
    }
    budget.set(key, left);
  }
  return (car, others, ox, oy, dt, visible, tier, snap) => {
    if (snap || !visible) { born.array.fill(-99); born.needsUpdate = true; budget.clear(); until = 0; splashes = car.splashes; }
    clock += dt;
    if (clock > 900) { for (let i = 0; i < N; i++) born.array[i * 4 + 3] -= clock; until -= clock; clock = 0; born.clearUpdateRanges(); born.needsUpdate = true; }
    if (!(Math.hypot(car.x - ax, car.y - ay) < 3000)) {
      const dx = (ax || car.x) - car.x, dy = car.y - (ay || car.y);
      ax = car.x; ay = car.y;
      for (let i = 0; i < N; i++) { born.array[i * 4] += dx; born.array[i * 4 + 2] += dy; }
      from = 0; count = N;
    }
    if (visible && dt > 0) {
      const wet = climate.u.wetness.value, cold = climate.u.winter.value > .5, density = [.45, .75, 1][tier];
      const roof = car.hit?.s.edge.attr[5] ? 0 : 1, w = car.wheels[2];
      const self = { x: car.x, y: car.y, h: car.h, ux: Math.sin(car.heading), uy: Math.cos(car.heading), speed: car.speed, half: Math.abs(w.x), axle: Math.abs(w.z), surface: car.surface, water: car.water, wet: wet * roof, cold: cold && roof };
      if (!car.air) trail(0, self, dt, density);
      if (car.splashes !== splashes) {
        splashes = car.splashes;
        const v = Math.abs(car.speed), n = Math.round(Math.min(60, 10 + v * 3.4) * density);
        for (let i = 0; i < n; i++) {
          const a = (i / n - .5) * 2.7, p = (.35 + .65 * Math.random()) * Math.min(8, 1.5 + v * .42), dx = self.ux * Math.cos(a) + self.uy * Math.sin(a), dy = self.uy * Math.cos(a) - self.ux * Math.sin(a);
          put(i % 3 ? 'sheet' : 'drop', car.x + self.ux * 1.7 + dx * .5, car.y + self.uy * 1.7 + dy * .5, car.h + .1, dx * p + car.vx * .35, dy * p + car.vy * .35, 1.2 + Math.random() * p * .8, water, 1.1, 1.2);
        }
      }
      if (tier) for (const v of others) {
        if (Math.hypot(v.x - car.x, v.y - car.y) > 110) continue;
        trail(v.id, { x: v.x, y: v.y, h: v.h, ux: v.ux, uy: v.uy, speed: v.speed, half: .82, axle: 1.6, surface: v.s?.edge.attr[2] ? 1 : 0, water: 0, wet, cold }, dt, density * .55);
      }
    }
    if (count) {
      for (const a of [born, speed, shape, force, tone]) {
        a.clearUpdateRanges();
        if (count >= N) a.addUpdateRange(0, a.array.length);
        else { const size = a.itemSize, end = from + count; a.addUpdateRange(from * size, Math.min(count, N - from) * size); if (end > N) a.addUpdateRange(0, (end - N) * size); }
        a.needsUpdate = true;
      }
      from = head; count = 0;
    }
    u.clock.value = clock; u.shift.value.set(ax - ox, oy - ay);
    const wind = climate.u.wind.value; u.gust.value.set(1.1 + 2.5 * wind, 0, .5);
    mesh.visible = visible && clock < until;
    mesh.geometry.instanceCount = N;
  };
}
