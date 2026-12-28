import * as T from 'three';
import { sunlitMaterial } from './world/sunlit-material.js';
import { farGeometry, loadCar } from './fleet.js';
import { rivalMaterial, signalGeometry, signals } from './game/rival-material.js';
import { finishBatch, dropBatch } from './render/instance-batch.js';

const transform = new T.Object3D(), color = new T.Color();

export function convoyVehicles(scene, jobs, env) {
  const peers = [];
  let paint;
  async function load(p) {
    const mesh = p.mesh = new T.InstancedMesh(new T.BufferGeometry(), paint ||= sunlitMaterial(rivalMaterial(env), env), 1);
    mesh.count = 0;
    mesh.visible = mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.layers.enable(6);
    scene.add(mesh);
    try {
      const file = await loadCar(p.model, '-far');
      const { geometry } = await jobs.add(farGeometry(file), 2, 'convoy');
      if (!mesh.parent) return geometry.dispose();
      mesh.geometry.dispose();
      mesh.geometry = signalGeometry(geometry, file, 1);
    } catch (err) {
      dropBatch(mesh);
      p.mesh = null;
      p.retry = performance.now() + 5000;
      console.error(err);
    }
  }
  function update(list) {
    const now = performance.now();
    for (const p of peers) {
      if (!list.some(q => q.slot === p.slot && q.model === p.model) && p.mesh) dropBatch(p.mesh);
    }
    const next = list.map(q => {
      const p = peers.find(o => o.slot === q.slot && o.model === q.model);
      if (!p) return { ...q, target:q, since:now, duration:0 };
      if (p.target.seen === q.seen) return p;
      const snap = !q.active || !p.active || Math.hypot(q.x-p.x, q.y-p.y, q.h-p.h) > 80;
      const duration = snap ? 0 : Math.min(360, Math.max(80, q.seen - p.target.seen));
      return { ...p, ...q, target:q, from:{x:p.x, y:p.y, h:p.h, heading:p.heading, pitch:p.pitch, roll:p.roll}, since:now, duration };
    });
    peers.splice(0,peers.length,...next);
  }
  function draw(ox, oy, car, enabled) {
    const now = performance.now();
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
      const distance = Math.hypot(p.x-car.x,p.y-car.y);
      const fade = Math.min(1,(1200-distance)/200,(5200-age)/1000,Math.max(0,(distance-.8)/2));
      if (!p.visible || fade <= 0) {
        if (p.mesh) p.mesh.visible = false;
        continue;
      }
      if (!p.mesh && (!p.retry || now >= p.retry)) load(p);
      const mesh = p.mesh;
      if (!mesh?.geometry.attributes.position) continue;
      transform.position.set(p.x-ox,p.h,oy-p.y);
      transform.rotation.set(-p.pitch,Math.PI-p.heading,p.roll,'YXZ');
      transform.updateMatrix();
      mesh.count = 0;
      signals(mesh,p.brake,fade);
      mesh.setMatrixAt(0,transform.matrix);
      mesh.setColorAt(0,color.setHex(p.paint));
      mesh.count = 1;
      finishBatch(mesh,true);
    }
  }
  return { peers, draw, update };
}
