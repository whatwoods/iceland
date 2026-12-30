import * as T from 'three';
import { airGLSL, surfaceWind } from './climate.js';
import { lampGLSL } from './lamps.js';
import { snowLightGLSL } from './frozen-ground.js';
import { dustiness, tones, water, tyrePlumes } from './wake-trail.js';
import { wakeContact } from './wake-contact.js';

// 车后的扬起物：雨雾、砂尘、雪粉和涉水水花共用一个环形缓冲。CPU 只写出生那一刻，之后的运动在顶点着色器里按闭式积分。
// 每类：[初始半径, 膨胀, 寿命, 透明度, 阻力, 重力, 随风]
const kinds = {
  mist: [.16, 1.05, .95, .225, 2.6, .5, .75],
  dust: [.22, 1.75, 2.9, .31, 1.5, -.10, .95],
  snow: [.20, 1.35, 1.9, .25, 1.9, .35, .90],
  sheet: [.085, .39, .62, .57, .9, 8.6, .15],
  drop: [.018, .012, .85, .90, .25, 9.8, .05],
  smoke: [.20, 1.5, 1.5, .26, 2.0, -.35, .9],
};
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
    // 与雨雪一样只累加覆盖率。普通混合会缩放底下的对手车编号，取错上一帧的位置。
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor,
    vertexShader: lampGLSL + `attribute vec4 born,speed,shape,force,tone;uniform float clock;uniform vec2 shift;uniform vec3 gust;
      varying vec2 st;varying vec4 cloudLife;varying vec3 tint,at;varying float alpha,seed,solid;
      void main(){
        float t=clock-born.w,life=speed.w,age=t/life;
        if(age<0.||age>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 wind=gust*force.z;float k=force.x,slow=(1.-exp(-k*t))/k;
        vec3 c=born.xyz+vec3(shift.x,0.,shift.y)+(speed.xyz-wind)*slow+wind*t;
        c.y-=.5*force.y*t*t;
        float r=shape.x+shape.y*sqrt(age);solid=force.w;
        // 烟尘离地，水帘和水珠按弹道回落，触水后消失。
        float splash=abs(force.w);
        if(splash<.5)c.y=max(c.y,born.y+r*(.47+.28*age));
        else if(c.y<born.y-r){gl_Position=vec4(2.,2.,2.,1.);return;}
        float near=distance(c,cameraPosition);
        alpha=shape.z*(1.-age)*sqrt(1.-age)*smoothstep(0.,mix(.09,.032,splash),t)
          *mix(mix(.18,.66,splash),1.,smoothstep(2.,8.5,near));
        vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec2 q=position.xy;st=q;seed=shape.w;
        if(splash>.5){ // 水珠拉出细线，水帘沿速度方向展开
          vec3 v=(speed.xyz-wind)*exp(-k*t)+wind-vec3(0.,force.y*t,0.);
          vec2 s=vec2(dot(v,right),dot(v,up));float len=length(s);
          vec2 d=len>.01?s/len:vec2(0.,1.);
          vec2 axes=mix(vec2(1.55,.64),vec2(1.+min(len*.29,4.),1.),max(solid,0.));
          // q 的两轴必须保留正绕序，否则背面剔除会让水珠整片消失。
          q=d*q.y*axes.x+vec2(d.y,-d.x)*q.x*axes.y;
        }else{
          float a=seed*6.283+age*(seed-.5)*(tone.w>2.5?3.7:1.6);
          q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
          // 刚离开胎面的水雾和粉雪贴地散开，滚热的胎烟沿热流上升。
          q.y*=mix(tone.w>2.5?1.07:.62,1.,smoothstep(.0,.68,age));
        }
        at=c+(right*q.x+up*q.y)*r;tint=tone.rgb;
        // 底缘在胎印处渐隐。光束只按每团的中心计算，前车卷起的水雾才会在灯前亮起来。
        vec3 ray=c-headP;float d2=dot(ray,ray);
        float lit=headK.x>.002&&d2<4900.&&dot(headF,ray)>.1?
          min(.56,beamLobe(ray*inversesqrt(d2+.01))*headAtt(d2)*76.):0.;
        cloudLife=vec4(tone.w,age,(at.y-born.y)/r,lit);
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader: airGLSL + snowLightGLSL + `varying vec2 st;varying vec4 cloudLife;varying vec3 tint,at;varying float alpha,seed,solid;
      uniform vec4 wetLamp[6];uniform vec3 wetTint[6];
      void main(){
        float d=dot(st,st);if(d>=1.)discard;
        vec2 curl=cloudLife.y*(1.-abs(solid))*vec2(seed-.5,-.69)*.16;
        vec4 n=texture2D(field,st*.115+vec2(seed*7.3,seed*3.1)+curl);
        float body=(1.-d)*smoothstep(-.15,.75,1.-d+1.18*(n.r-.51))*smoothstep(.0,.49,cloudLife.z);
        if(solid<-.5){
          // 飞溅水帘在中心连成筋，外缘碎裂成泡沫，复用同一次噪声采样。
          float torn=smoothstep(.37,.55,dot(n.rab,vec3(.42,.35,.23))-.13*d+.06);
          body=sqrt(1.-d)*torn*(1.-.68*smoothstep(.04,.31,n.g));
        }else if(solid>.5)body=smoothstep(0.,.54,1.-d);
        else if(cloudLife.x>2.5)body*=.61+.88*smoothstep(.22,.82,.55*n.a+.45*n.r);
        else if(cloudLife.x>1.5)body*=.59+.87*smoothstep(.29,.72,dot(n.ab,vec2(.82,.18)));
        else if(cloudLife.x>.5)body*=.48+.69*n.a;
        float a=alpha*body;if(a<.004)discard;
        vec3 V=normalize(cameraPosition-at);
        float mu=dot(-V,sun),phase=.62+.95*pow(max(0.,mu),6.)*(1.-.75*cloud);
        vec3 c=illuminate(tint,phase,.86);
        c+=vec3(.23,.20,.16)*daylight*(1.-.42*cloud)*abs(solid)*(solid>.5?1.:.43);
        if(abs(cloudLife.x-2.)<.5)c=snowLight(tint,c,vec3(0.,1.,0.),.86,.97);
        vec3 glow=vec3(1.,.95,.88)*tint*cloudLife.w;
        for(int i=0;i<6;i++){if(wetLamp[i].w<=0.)break;vec3 L=wetLamp[i].xyz-at;float d2=dot(L,L);
          glow+=tint*wetTint[i]*wetLamp[i].w*.34/(1.+1.9*d2);}
        a=min(a,.85);gl_FragColor=vec4(finishColor(haze(c,-V,length(cameraPosition-at),at.y),glow),pow(a,mix(1.,1.2,linearOutput)));
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.visible = false;
  scene.add(mesh);
  let head = 0, from = 0, count = 0, until = 0, ax = NaN, ay = NaN, clock = 0, splashes = 0;
  let budget;
  function put(kind, x, y, h, vx, vy, vz, color, gain = 1, grow = 1, lag = 0) {
    const [r, spread, life, alpha, drag, gravity, wind] = kinds[kind], i = head;
    const span = life * (.7 + .6 * Math.random());
    head = (head + 1) % N; count++;
    born.setXYZW(i, x - ax, h, ay - y, clock - lag); speed.setXYZW(i, vx, vz, -vy, span);
    shape.setXYZW(i, r * grow, spread * grow * (.7 + .6 * Math.random()), Math.min(.9, alpha * gain), Math.random());
    force.setXYZW(i, drag, gravity, wind, kind === 'drop' ? 1 : kind === 'sheet' ? -1 : 0);
    tone.setXYZW(i, ...color, kind === 'smoke' ? 3 : kind === 'snow' ? 2 : kind === 'mist' ? 1 : 0);
    until = Math.max(until, clock + span);
  }
  // 轮胎切入水面。入水时短促抛起一道扇面，随后按行进距离补充两侧的水帘。
  // 水珠与烟尘共用原有缓冲，成对生成，避免低帧率或低画质时只剩单侧。
  const contact = {}, plumes = tyrePlumes(put);
  let owner, pairsLeft = 0, paused = true;
  function spray(car, dt, density, entering) {
    const strength = wakeContact(car, contact);
    if (!strength) return;
    const { ux, uy, half, lead, rear, speed } = contact;
    const pressure = Math.sqrt(strength), kick = Math.min(13, speed) * pressure;
    const pairs = pairsLeft + Math.min(96, speed * 8) * (.36 + .64 * pressure) * dt * density;
    const burst = entering ? Math.round(28 * pressure * density) : 0;
    const count = burst + Math.floor(pairs);
    pairsLeft = pairs - Math.floor(pairs);
    for (let i = 0; i < count; i++) {
      const first = i < burst, front = first || Math.random() < .74;
      const along = (front ? lead + .22 : -rear) - Math.random() * dt * speed;
      const reach = first ? .2 + .9 * (i + .5) / burst : 1;
      for (let s = -1; s <= 1; s += 2) {
        const drop = Math.random() < (first ? .48 : .39);
        const side = s * (half * reach + .14 * Math.random());
        const x = car.x + ux * along + uy * side, y = car.y + uy * along - ux * side;
        const out = s * kick * (.13 + .32 * Math.random()) * reach;
        const carry = speed * (first ? .94 + .24 * Math.random() : (front ? .54 : .26) + .26 * Math.random());
        const lift = .43 + kick * (.10 + .21 * Math.random()) * (first ? 1.4 : front ? 1 : .67);
        put(drop ? 'drop' : 'sheet', x, y, car.h + Math.min(.55, car.water) * .85,
          ux * carry + uy * out, uy * carry - ux * out, lift, water, .45 + .94 * pressure, .37 + .72 * pressure);
      }
    }
  }
  // 交通车与对手没有逐轮物理数据，按车宽、车长和路段估算。对手可能没有 id，逐车记发射余量和左右轮。
  function trail(c, dt, density, wet, cold) {
    const v = Math.abs(c.speed);
    const attr = c.s?.edge.attr, surface = attr?.[2] ? 1 : 0;
    if (attr?.[5]) { wet = 0; cold = false; }
    const kind = cold ? 'snow' : wet > .24 ? 'mist' : 'dust';
    let rate = kind === 'mist' ? wet * Math.max(0, v - 9) * 2.9 : cold ? 2.2 * (v - 3) : dustiness[surface] * 2.1 * (v - 3) * (1 - .9 * wet);
    rate = Math.min(84, rate) * density * (c.fade ?? 1);
    if (!(rate > 0)) return;
    let state = budget.get(c);
    if (!state) budget.set(c, state = { left: 0, side: 1 });
    const dir = c.speed < 0 ? -1 : 1;
    const half = (c.width || 2) * .41, back = (c.length || 5) * .32 * dir;
    state.left += rate * dt;
    while (state.left >= 1 - 1e-9) {
      state.left = Math.max(0, state.left - 1);
      const s = state.side, lag = state.left / rate;
      state.side = -s;
      const px = c.x + c.uy * half * s - c.ux * (back + lag * c.speed);
      const py = c.y - c.ux * half * s - c.uy * (back + lag * c.speed);
      const out = s * (.15 + Math.random() * (kind === 'dust' ? .8 : 1.5));
      const carry = kind === 'dust' ? .22 : .42;
      const lift = kind === 'dust' ? .35 + Math.random() * .8 : .7 + Math.random() * 1.5;
      const color = kind === 'mist' ? water : tones[cold ? 5 : surface];
      put(kind, px, py, c.h + .06, c.ux * c.speed * carry + c.uy * out, c.uy * c.speed * carry - c.ux * out, lift, color,
        kind === 'mist' ? wet * Math.min(1.5, v / 24) : Math.min(1.25, .5 + v / 26), Math.min(1.5, .7 + v / 38), lag);
    }
  }
  return (car, others, ox, oy, dt, visible, tier, snap, animals = []) => {
    if (!visible) { mesh.visible = false; paused = true; return; }
    if (snap || paused || owner !== car.core) {
      paused = false;
      owner = car.core;
      born.array.fill(-99); born.clearUpdateRanges(); born.needsUpdate = true;
      budget = new WeakMap(); plumes.reset(); pairsLeft = 0; until = 0; splashes = car.splashes;
      from = 0; count = N;
    }
    clock += dt;
    if (clock > 900) {
      for (let i = 0; i < N; i++) born.array[i * 4 + 3] -= clock;
      until -= clock; clock = 0; from = 0; count = N;
    }
    if (!(Math.hypot(car.x - ax, car.y - ay) < 3000)) {
      const dx = (ax || car.x) - car.x, dy = car.y - (ay || car.y);
      ax = car.x; ay = car.y;
      for (let i = 0; i < N; i++) { born.array[i * 4] += dx; born.array[i * 4 + 2] += dy; }
      from = 0; count = N;
    }
    if (dt > 0) {
      const wet = climate.u.wetness.value, cold = climate.u.winter.value > .5, density = [.45, .75, 1][tier];
      for (const a of animals) {
        if (a.jump>.35 && !a.lastPuff && wet<.4 && Number.isFinite(a.footH)) {
          for (let j=0; j<5; j++) put(cold?'snow':'dust',a.x,a.y,a.footH+.05,
            Math.sin(j*5),Math.cos(j*5),.72,tones[cold?5:3],.56,.49);
          a.lastPuff = true;
        } else if (!a.jump) a.lastPuff = false;
      }
      const roof = car.hit?.s.edge.attr[5];
      if (car.water > .02 || car.air) plumes.reset();
      if (car.water > .02) spray(car, dt, density, car.splashes !== splashes);
      else {
        pairsLeft = 0;
        if (!car.air) plumes.update(car, ox, oy, dt, density, roof ? 0 : wet);
      }
      splashes = car.splashes;
      if (tier) for (const v of others) {
        if (Math.hypot(v.x - car.x, v.y - car.y) > 110) continue;
        trail(v, dt, density * .55, wet, cold);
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
    surfaceWind(climate.u.wind.value, u.gust.value);
    mesh.visible = visible && clock < until;
    mesh.geometry.instanceCount = N;
  };
}
