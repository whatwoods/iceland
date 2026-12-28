import * as T from 'three';
import { sunlitMaterial } from './world/sunlit-material.js';
import { carGeometry, farGeometry, loadCar } from './fleet.js';
import { rivalMaterial, signalGeometry, signals } from './game/rival-material.js';
import { finishBatch, dropBatch } from './render/instance-batch.js';
import { convoyDetail } from './convoy-detail.js';
import garage from './generated/garage.js';

const transform = new T.Object3D(), color = new T.Color();

export function convoyVehicles(scene, jobs, env) {
  const peers = [], visibleCars = [];
  let closest;
  async function load(p) {
    const detail = {value:0};
    const mesh = p.mesh = new T.InstancedMesh(new T.BufferGeometry(), sunlitMaterial(rivalMaterial(env,detail), env), 1);
    mesh.count = 0;
    mesh.visible = mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.layers.enable(4);
    mesh.layers.enable(6);
    // 倒影和后视镜只画远模，主镜头的换档不该在镜子里留下缺口。
    mesh.onBeforeRender = (renderer, scene, camera) => { detail.value = camera.layers.isEnabled(0) ? p.detail : 0; };
    scene.add(mesh);
    try {
      const file = await loadCar(p.model, '-far');
      const { geometry } = await jobs.add(farGeometry(file), 2, 'convoy');
      if (!mesh.parent) return geometry.dispose();
      mesh.geometry.dispose();
      mesh.geometry = signalGeometry(geometry, file, 1);
    } catch (err) {
      dropBatch(mesh);
      mesh.material.dispose();
      p.mesh = null;
      p.retry = performance.now() + 5000;
      console.error(err);
    }
  }
  async function loadDetail(p) {
    p.pending = true;
    try {
      const file = await loadCar(p.model);
      if (closest !== p) return;
      const model = await jobs.add(carGeometry(file), 1, 'convoyDetail');
      if (closest !== p) return;
      p.near = convoyDetail(p.model,model,env);
      p.near.group.visible = false;
      scene.add(p.near.group);
    } catch (err) {
      p.retryDetail = performance.now() + 5000;
      console.error(err);
    } finally { p.pending = false; }
  }
  function release(p) {
    p.near?.dispose();
    p.near = null;
    p.detail = 0;
    closest = null;
  }
  function update(list) {
    const now = performance.now();
    for (const p of peers) {
      if (list.some(q => q.slot === p.slot && q.model === p.model)) continue;
      if (p === closest) release(p);
      if (p.mesh) {
        dropBatch(p.mesh);
        p.mesh.material.dispose();
      }
      const i = visibleCars.indexOf(p.light);
      if (i >= 0) visibleCars.splice(i,1);
    }
    const next = list.map(q => {
      const p = peers.find(o => o.slot === q.slot && o.model === q.model);
      if (!p) {
        const { width, length } = garage[q.model];
        return { ...q, target:q, since:now, duration:0, detail:0, turn:0, steer:0, light:{width:width*.92,length} };
      }
      if (p.target.seen === q.seen) return p;
      const snap = !q.active || !p.active || Math.hypot(q.x-p.x, q.y-p.y, q.h-p.h) > 80;
      const duration = snap ? 0 : Math.min(360, Math.max(80, q.seen - p.target.seen));
      const from = {x:p.x, y:p.y, h:p.h, heading:p.heading, pitch:p.pitch, roll:p.roll};
      // 联机包只传朝向和车速，按轴距和带符号的弧长估算前轮转角。
      const yaw = q.heading-p.target.heading, ds = (q.speed+p.target.speed)*(q.seen-p.target.seen)/2000;
      const { hubs } = garage[p.model], wheelbase = hubs[0][2]-hubs[2][2];
      const steer = snap || Math.abs(ds)<.2 ? 0 :
        T.MathUtils.clamp(-Math.atan(wheelbase * Math.atan2(Math.sin(yaw),Math.cos(yaw)) / ds),-.53,.53);
      return Object.assign(p,q,{target:q,from,since:now,duration,steer});
    });
    peers.splice(0,peers.length,...next);
  }
  function draw(ox, oy, car, enabled, dt=0, tier=0) {
    const now = performance.now();
    visibleCars.length = 0;
    let candidate;
    for (const p of peers) {
      const q = p.target, a = p.from;
      const age = now - p.since;
      p.visible = enabled && q.active && age < 5200;
      if (p.duration) {
        const t = Math.min(1,age/p.duration), d = q.heading - a.heading;
        const advance = Math.min(.2, Math.max(0, age-p.duration)/1000) * q.speed;
        p.x = a.x + (q.x-a.x)*t + Math.sin(q.heading)*advance;
        p.y = a.y + (q.y-a.y)*t + Math.cos(q.heading)*advance;
        p.h = a.h + (q.h-a.h)*t;
        p.pitch = a.pitch + (q.pitch-a.pitch)*t;
        p.roll = a.roll + (q.roll-a.roll)*t;
        p.heading = a.heading + Math.atan2(Math.sin(d),Math.cos(d))*t;
      }
      const distance = p.distance = Math.hypot(p.x-car.x,p.y-car.y);
      const fade = p.fade = Math.min(1,(1200-distance)/200,(5200-age)/1000,Math.max(0,(distance-.8)/2));
      if (!p.visible || fade <= 0) {
        if (p.mesh) p.mesh.visible = false;
        if (p === closest) release(p);
        continue;
      }
      if (!p.mesh && (!p.retry || now >= p.retry)) load(p);
      if (!p.mesh?.geometry.attributes.position) continue;
      if (tier===2 && distance < 30 && distance < (candidate?.distance ?? Infinity)) candidate = p;
      const lamp = p.light;
      lamp.x=p.x; lamp.y=p.y; lamp.h=p.h; lamp.brake=p.brake; lamp.fade=fade;
      lamp.heading=p.heading; lamp.ux=Math.sin(p.heading); lamp.uy=Math.cos(p.heading);
      lamp.pitch=-p.pitch;
      visibleCars.push(lamp);
    }
    // 只给最近一台车开近模。并排行驶时留两米余量，等旧车退完才把名额交给新车。
    if (candidate && closest && closest.distance < 30 && closest.distance < candidate.distance+2) candidate=closest;
    if (closest && closest!==candidate) {
      closest.detail = Math.max(0,closest.detail-dt*4);
      if (!closest.detail) release(closest);
    }
    if (!closest) closest = candidate;
    if (closest && closest===candidate) {
      const p = closest;
      if (!p.near && !p.pending && !(now < p.retryDetail)) loadDetail(p);
      if (p.near) {
        const target = 1-T.MathUtils.smoothstep(p.distance,18,28);
        p.detail += T.MathUtils.clamp(target - p.detail,-dt*4,dt*4);
      }
    }
    for (const p of peers) {
      const mesh=p.mesh;
      if (!p.visible || p.fade<=0 || !mesh?.geometry.attributes.position) continue;
      transform.position.set(p.x-ox,p.h,oy-p.y);
      transform.rotation.set(-p.pitch,Math.PI-p.heading,p.roll,'YXZ');
      transform.updateMatrix();
      mesh.count = 0;
      signals(mesh,p.brake,p.fade);
      mesh.setMatrixAt(0,transform.matrix);
      mesh.setColorAt(0,color.setHex(p.paint));
      mesh.count = 1;
      finishBatch(mesh,true);
      if (p.near) {
        p.near.group.visible = p.detail > 0;
        p.turn += (p.steer-p.turn)*(1-Math.exp(-dt*12));
        p.near.draw(p,transform,now-p.since < p.duration+200 ? dt : 0);
      }
    }
  }
  return { peers, visibleCars, draw, update };
}
