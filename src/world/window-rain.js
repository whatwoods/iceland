import * as T from 'three';
import { wipeClock, advanceSweep, wiperPair } from './wipers.js';
import { outputGLSL } from '../render/scene-color.js';

// 沿车窗真实三角面分布水珠。车内暂时收起玻璃，直接读几何可保留前柱、天窗和敞篷的空隙。
const count = 720;
function scatter(geometry, eye, point, face) {
  const { position } = geometry.attributes, index = geometry.index.array;
  const weight = new Float32Array(index.length / 3);
  const a = new T.Vector3(), b = a.clone(), c = a.clone(), n = a.clone(), q = a.clone();
  const triangle = (j) => {
    a.fromBufferAttribute(position, index[j * 3]);
    b.fromBufferAttribute(position, index[j * 3 + 1]).sub(a);
    c.fromBufferAttribute(position, index[j * 3 + 2]).sub(a);
    n.crossVectors(b, c);
  };
  let total = 0;
  for (let i = 0; i < weight.length; i++) {
    triangle(i);
    q.copy(a).addScaledVector(b, 1 / 3).addScaledVector(c, 1 / 3).sub(eye);
    // 迎风的前窗多，后窗少。保留侧窗，回头时水珠仍留在玻璃上。
    const area = n.length();
    // 同为玻璃的仪表罩位于眼睛以下，向前看时法面朝下，应从车窗中排除。
    if (n.dot(q) < 0) n.negate();
    if (q.z > .12 && q.y < -.06 && n.y < -.05 * area) { weight[i] = total; continue; }
    if (area > .000001 && Math.abs(n.y) < .97 * area) {
      total += area * (.14 + .86 * Math.abs(n.z) / area * T.MathUtils.smoothstep(q.z, -.12, .48));
    }
    weight[i] = total;
  }
  if (!total) return false;
  let seed = 1201;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < point.count; i++) {
    let l = 0, r = weight.length - 1;
    const value = random() * total;
    while (l < r) {
      const j = (l + r) >> 1;
      if (value < weight[j]) r = j;
      else l = j + 1;
    }
    triangle(l);
    const x = Math.sqrt(random()), y = random();
    q.copy(a).addScaledVector(b, 1 - x).addScaledVector(c, x * y);
    n.normalize();
    if (n.dot(a.sub(eye)) < 0) n.negate();
    point.setXYZW(i, q.x, q.y, q.z, random());
    face.setXYZW(i, n.x, n.y, n.z, random());
  }
  point.needsUpdate = face.needsUpdate = true;
  return true;
}

export function windowRain(scene, rain) {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  g.setIndex([0,1,2, 0,2,3]);
  const point = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const face = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  g.setAttribute('point', point);
  g.setAttribute('face', face);
  const contact = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  g.setAttribute('sweptAt', contact);
  const force = new T.Vector3(), speedAt = new T.Vector3(), previous = new T.Vector3(), inertia = new T.Vector3();
  const u = {
    ...rain, seat: { value: new T.Vector3() }, film: { value: new T.Vector2() },
    wipe: { value: new T.Vector4() },
    dropForce: { value: force }, cabinDepth: { value: 0 },
  };
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: u, side: T.DoubleSide, forceSinglePass: true, depthWrite: false, transparent: true,
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor,
    vertexShader: `
      attribute vec4 point,face,sweptAt;
      uniform vec4 wipe;uniform vec2 film;
      // 正程与回程分别算最后一次扫过的秒数，清扫结束后由当下的降雨重新积水。
      float cleared(vec2 sweep) {
        float outTime=sweep.x, backTime=2.-sweep.x;
        float last=wipe.x<outTime ? backTime-wipe.y : wipe.x<backTime ? outTime : backTime;
        float since=max(0.,(wipe.x-last)*wipe.z);
        float fresh=smoothstep(.095,.33+.65*(1.-film.y)+.25*point.w,since);
        if (wipe.w < 1. || (wipe.w < 2. && wipe.x < outTime)) return 0.;
        return (1.-fresh)*sweep.y;
      }
      uniform vec3 seat;
      uniform float cabinDepth;
      uniform vec3 dropForce;
      uniform vec4 lampP[4],lampC[4];uniform float lampN;
      varying vec3 radiance;
      varying vec2 lens,glint;
      varying float opacity;
      void main(){
        vec3 n=face.xyz;
        vec3 right=normalize(vec3(-n.z,0.,n.x)), up=cross(right,n);
        // 频率是 1/256 的整数倍，长途计时回绕时相位仍连续。
        float age=fract(point.w+film.x*(floor(159.+187.*face.w)/256.));
        float size=face.w*face.w;
        float slide=smoothstep(.31,1.,age)*size;
        float radius=(.0015+size*.0049)*mix(.52,1.,smoothstep(.0,.18,age));
        radius=min(radius,.008*length(point.xyz-seat));
        // 把世界坐标中的合力投到每块玻璃的切平面，侧窗向后流，坡道上重力仍竖直向下。
        vec3 drive=dropForce*mat3(modelMatrix);
        vec2 flow=clamp(vec2(dot(drive,right),dot(drive,up)),vec2(-1.4),vec2(1.4))*slide*.014;
        // 沿玻璃上的实际流向拉长水珠，静止的小滴仍保持圆润。
        vec2 streak=flow*inversesqrt(.000025+dot(flow,flow));
        vec2 blade=position.xy*vec2(1.,1.12)+.83*slide*streak*dot(position.xy,streak);
        blade=blade*radius+flow;
        vec3 p=point.xyz+right*blade.x+up*blade.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        // 车外网格的前挡有时穿过另建的镜架。保持真实窗面的投影，只把深度退到镜片后，
        // 由座舱里实际的后视镜、遮阳板和仪表台挡住水珠。
        if(point.z>seat.z+.10&&gl_Position.w>0.&&gl_Position.w<cabinDepth){
          gl_Position.z=gl_Position.w*(-projectionMatrix[2][2]+projectionMatrix[3][2]/cabinDepth);
        }
        vec3 dir=normalize(point.xyz-seat);
        // 驾驶员正前方的水迹更薄，转头看侧窗能看到迎风的水珠。
        float clear=smoothstep(.10,.39,length(dir.xy*vec2(.56,1.)));
        opacity=mix(.20,.78,clear)*film.y*smoothstep(.0,.12,age)*(1.-smoothstep(.76,1.,age));
        opacity*=1.-.98*max(cleared(sweptAt.xy),cleared(sweptAt.zw));
        opacity*=smoothstep(-.23,-.15,dir.y)*(1.-smoothstep(.16,.27,dir.y));
        if(opacity<.001){gl_Position=vec4(3.,0.,0.,1.);return;}
        lens=position.xy;
        glint=vec2(.28,.43);
        radiance=vec3(0.);
        if(lampN<.5)return;
        vec3 at=(modelMatrix*vec4(point.xyz,1.)).xyz;
        vec3 viewRay=mat3(modelMatrix)*dir,lightDir=vec3(0.);
        for(int i=0;i<4;i++){
          if(float(i)>=lampN)break;
          vec3 L=lampP[i].xyz-at;
          float d2=dot(L,L);
          float edge=max(0.,1.-lampP[i].w*d2);
          L*=inversesqrt(d2+.001);
          float aim=max(0.,dot(L,viewRay));
          vec3 light=lampC[i].rgb*(edge*edge*(.22+2.2*aim*aim)/(d2+9.));
          radiance+=light;
          lightDir+=L*light.g;
        }
        // 按灯光强度合并方向，再投到这一块玻璃的切面。无灯时只留天光。
        lightDir*=mat3(modelMatrix);
        vec2 tilt=vec2(dot(lightDir,right),dot(lightDir,up))+.1*glint;
        glint=tilt*(.58*inversesqrt(.000731+dot(tilt,tilt)));
      }`,
    fragmentShader: outputGLSL + `
      uniform float daylight;
      varying vec3 radiance;
      varying vec2 lens,glint;
      varying float opacity;
      void main(){
        float d=dot(lens,lens);
        if(d>1.)discard;
        float rim=smoothstep(.34,.74,d);
        float highlight=1.-smoothstep(.01,.16,dot(lens-glint,lens-glint));
        float reflection=(.38-.28*lens.y)+rim*(.52*lens.y-.20)+.81*highlight;
        float a=opacity*(1.-smoothstep(.59,1.,d))*clamp(.31+.54*rim+highlight+.43*abs(lens.y),0.,1.);
        vec3 c=vec3(.86,.93,1.)*max(.035,reflection)*(.43+.57*daylight);
        float arc=rim*max(0.,-dot(lens,glint));
        gl_FragColor=vec4(finishColor(c,min(radiance,vec3(.72))*(.04+1.45*highlight+.72*arc)),pow(a,mix(1.,1.34,linearOutput)));
      }`,
  }));
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 12;
  scene.add(mesh);
  const blades=wiperPair(scene,u);
  let clock, hasBlades;
  let owner, valid, following = false, time = 0, amount = 0;
  return (car, tier, on, dt, snap) => {
    const panel = car.panels?.glass;
    mesh.visible = blades.mesh.visible = false;
    car.wiperSound = null;
    if (!on || !tier || !car.inside || !car.body.visible || !panel) { amount = 0; following = false; clock=null; return; }
    const target = car.hit?.s.edge.attr[5] ? 0 : u.rain.value;
    const speed = T.MathUtils.smoothstep(Math.abs(car.speed), 4, 39);
    amount = snap || owner !== panel.geometry.id ? target :
      T.MathUtils.lerp(amount, target, 1 - Math.exp(-dt * (target > amount ? 2.4 : .49 + speed)));
    if (amount < .015 && (!clock || clock.phase<0)) { following = false; clock=null; return; }
    if (owner !== panel.geometry.id) {
      owner = panel.geometry.id;
      following = false;
      valid = scatter(panel.geometry, u.seat.value.fromArray(car.eye), point, face);
      // 座舱和玻璃都以车身为基准。镜片半对角线与驾驶时头部移动合计约二十厘米。
      hasBlades=blades.fit(car.id,u.seat.value,point,face,contact);
      clock=null;
      const mirror = car.cockpit?.mirror;
      u.cabinDepth.value = mirror ? mirror.position.distanceTo(u.seat.value) + .20 : 0;
    }
    if (!valid) return;
    // 玻璃跟随车身。转头不改变气流，急加速时水珠惯性向后，制动时反向。
    // 行驶坐标是东、北、上，场景中是东、上、南。
    const moving = Number.isFinite(car.vx + car.vy + car.vz);
    if (moving) speedAt.set(car.vx, car.vz, -car.vy);
    else speedAt.copy(u.eyeVelocity.value);
    if (moving && following && !snap && dt > .001 && dt < .2) {
      force.subVectors(speedAt, previous).multiplyScalar(1 / dt).clampLength(0, 14);
      inertia.lerp(force, 1 - Math.exp(-dt * 8));
    } else inertia.set(0, 0, 0);
    following = moving;
    previous.copy(speedAt);
    force.subVectors(u.gust.value, speedAt).multiplyScalar(.058).addScaledVector(inertia, -.76 / 9.81);
    force.y -= .76;
    time = (time + dt * (.42 + .44 * speed)) % 256;
    u.film.value.set(time, amount);
    mesh.position.copy(panel.position).applyQuaternion(car.body.quaternion).add(car.body.position);
    mesh.quaternion.copy(car.body.quaternion);
    g.instanceCount = tier === 2 ? count : 360;
    if (hasBlades) {
      if(!clock || snap)clock=wipeClock();
      advanceSweep(clock,dt,amount,speed);
      u.wipe.value.set(clock.phase,clock.last,clock.period,clock.count>1 && (clock.phase<0 || clock.count>2) ? 2 : +!!clock.count);
      blades.update(clock.moved,mesh);
      car.wiperSound=clock;
    }
    mesh.visible = true;
  };
}
