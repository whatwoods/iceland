import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Scene } from 'three';
import { cars } from '../src/drivetrain.js';
import { convoyVehicles } from '../src/convoy-vehicles.js';
import { Jobs } from '../src/world/jobs.js';
import { roadCars } from '../src/world/road-cars.js';

test('32 台队友车辆都能挂入驾驶场景、同步刹车灯并在离队后移除',async t=>{
  t.mock.method(globalThis,'fetch',async path => new Response(await readFile(new URL('../public/'+path,import.meta.url))));
  const jobs = new Jobs(), scene = new Scene(), fleet = convoyVehicles(scene,jobs,{});
  const car = {x:450000,y:391000};
  const draw = () => fleet.draw(car.x,car.y,car,true);
  for (const model of Object.keys(cars)) {
    fleet.update([{model,active:true,slot:2,x:car.x+10,y:car.y+2,h:5,pitch:0,roll:0,heading:0,speed:0,paint:0x556677,brake:1,seen:1}]);
    draw();
    const until = performance.now() + 2000;
    while (!scene.children[0]?.visible && performance.now()<until) {
      await new Promise(resolve=>setTimeout(resolve,2));
      jobs.run(20);
      draw();
    }
    assert.equal(scene.children.length,1,model);
    const mesh = scene.children[0];
    assert(mesh.visible,model);
    assert.equal(mesh.geometry.attributes.roadSignal.getX(0),1);
    assert.deepEqual([...mesh.instanceMatrix.array.slice(12,15)],[10,5,-2]);
  }
  fleet.update([]);
  assert.equal(scene.children.length,0);
});

test('跨过正负 180 度时沿短弧转向，传送不穿过中间地形，收不到更新时隐藏', t=>{
  let now = 100;
  t.mock.method(performance,'now',()=>now);
  const fleet = convoyVehicles(new Scene(),new Jobs(),{});
  const p = {slot:1,model:'D',active:true,heading:3.1,x:300000,y:400000,h:10,seen:10,pitch:0,roll:0,speed:0};
  const draw = () => fleet.draw(0,0,{x:0,y:0},true);
  fleet.update([p]);
  fleet.update([{...p,heading:-3.1,x:p.x+8,seen:210}]);
  now += 100;
  draw();
  assert.equal(fleet.peers[0].x,p.x+4);
  assert(Math.abs(fleet.peers[0].heading-Math.PI)<.01);
  fleet.update([{...p,x:500000,seen:410}]);
  draw();
  assert.equal(fleet.peers[0].x,500000);
  now += 6000;
  draw();
  assert(!fleet.peers[0].visible);
});

test('近模到达前保留远模，最近一车独享近模，倒影、接地与刹车灯保持连续',async t=>{
  let unlock, requested = false;
  const gate = new Promise(resolve => { unlock = resolve; });
  t.mock.method(globalThis,'fetch',async path => {
    if (path === './cars/D.bin') { requested = true; await gate; }
    return new Response(await readFile(new URL('../public/'+path,import.meta.url)));
  });
  const u = {daylight:{value:0},wetness:{value:1}}, jobs = new Jobs(), scene = new Scene();
  const mark = roadCars(u), fleet = convoyVehicles(scene,jobs,{u});
  const car = {x:0,y:0,h:0,heading:0,id:'D'};
  const draw = (tier=2) => {
    fleet.draw(0,0,car,true,1/60,tier);
    assert(fleet.peers.filter(p=>p.near).length<=1);
  };
  const waitFor = async condition => {
    const until = performance.now()+5000;
    while (!condition() && performance.now()<until) {
      await new Promise(resolve=>setTimeout(resolve,2));
      jobs.run(40);
      draw();
    }
    assert(condition());
  };
  const list = ['D','r8','f150'].map((model,i)=>({
    model,slot:i+2,active:true,x:0,y:[5,15,40][i],h:0,pitch:0,roll:0,heading:0,speed:8,paint:0x556677,brake:1,seen:1
  }));
  fleet.update(list);
  await waitFor(()=>fleet.visibleCars.length===3 && requested);
  const [a,b] = fleet.peers;
  assert(a.mesh.visible && a.pending && !a.near);
  mark(car,fleet.visibleCars,0,0,{x:0,z:6},false);
  assert(u.nearCar.value[1].w>0 && u.wetLamp.value[0].w>0);
  assert(u.wetTint.value[0].x>u.wetTint.value[0].y);
  unlock();
  await waitFor(()=>a.detail>0);
  assert(a.detail<1);
  await waitFor(()=>a.detail===1);
  assert.equal(a.near.group.userData.lamps.brake.value,1);
  for (const layer of [4,6]) {
    assert(a.mesh.layers.isEnabled(layer));
    a.near.group.traverse(o=>assert(!o.layers.isEnabled(layer)));
  }
  const hub = a.near.group.children[1], spin = hub.children[0].rotation.x;
  fleet.update([{...list[0],seen:251,heading:.1,brake:0},...list.slice(1)]);
  draw();
  assert(hub.rotation.y<0 && hub.children[0].rotation.x>spin);
  assert.equal(a.near.group.userData.lamps.brake.value,0);
  car.y=22;
  await waitFor(()=>b.detail===1);
  assert(!a.near && a.mesh.visible);
  for (let i=0;i<18;i++) draw(1);
  assert(!b.near && b.mesh.visible);
  fleet.update([]);
  assert.equal(fleet.visibleCars.length,0);
  assert.equal(scene.children.length,0);
});
