import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Scene } from 'three';
import { cars } from '../src/drivetrain.js';
import { convoyVehicles } from '../src/convoy-vehicles.js';
import { Jobs } from '../src/world/jobs.js';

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
