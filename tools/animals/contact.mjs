import assert from 'node:assert/strict';
import garage from '../../src/generated/garage.js';
import { clearVehicle, escape } from '../../src/world/animal-contact.js';
import { world, motion, plain, OX, OY, STEP } from '../drive/island.mjs';

let swept = 0, driven = 0;
for (const [id,model] of Object.entries(garage)) {
  for (const angle of [0,.73,Math.PI/2]) for (const dir of [-1,1]) {
    for (const kind of ['horse','sheep','fox','deer']) {
      const car = {id,x:0,y:6*dir,h:0,heading:0,vx:0,vy:90*dir};
      const a = { x:0,y:0,angle,seed:.1,kind,size:1,horse:kind==='horse'||kind==='deer' };
      const from = {x:0,y:-6*dir};
      assert(!clearVehicle(a,car,from,()=>5));
      assert(!clearVehicle({...a,x:6},car,from,()=>0));
      assert(clearVehicle(a,car,from,()=>0));
      assert(Math.abs(a.x)>model.width*.5 && a.jump>0);
      assert.equal(car.vy,90*dir*.86);
      assert(!clearVehicle(a,car,from,()=>0));
      swept++;
    }
  }
  const car = motion(plain(0),id);
  for (const kmh of [120,240,320]) {
    car.reset(OX,OY,.46);
    car.settle(OX,OY,.46,kmh/3.6);
    const a = {x:car.x+Math.sin(.46)*11,y:car.y+Math.cos(.46)*11,angle:2.03,horse:true,size:1.06,seed:.7};
    let hits = 0;
    assert(escape(a,car));
    for (let frame=0; frame<45; frame++) {
      car.mark();
      car.step(STEP,{gas:0,brake:0,steer:0});
      if (clearVehicle(a,car,car.last,()=>0)) hits++;
      const dx = a.x-car.x, dy = a.y-car.y, sn = Math.sin(car.heading), cs = Math.cos(car.heading);
      assert(Math.abs(dx*cs-dy*sn)>model.width/2+1.5 || Math.abs(dx*sn+dy*cs)>model.length/2+.41,id);
    }
    assert.equal(hits,1,id+' '+kmh);
    driven++;
  }
}
// 南岸密集马群。固定车速斜穿牧场，检查同伴阻挡时是否穿车或瞬移到另一侧。
const { pasture } = await import('../../src/world/pasture.js');
const { ground,focus } = await world();
const field = pasture(ground), x = 498233.756, y = 327160.098;
await focus(x,y);
let maxMove = 0;
for (let i=0; i<20; i++) {
  const heading = i*Math.PI/10, sn = Math.sin(heading), cs = Math.cos(heading);
  const car = { id:'raid', x:x-sn*126, y:y-cs*126, heading, speed:90, vx:90*sn, vy:90*cs };
  field.clear();
  const herd = new Set();
  for (let j=0; j<120; j++) {
    const from = {x:car.x, y:car.y};
    car.x += 90*sn*STEP;
    car.y += 90*cs*STEP;
    car.h = ground.height(car.x,car.y);
    field.update(car,'summer',STEP,from);
    for (const a of field.herd) {
      if (!a.horse || Math.hypot(a.homeX-x,a.homeY-y)>18 || a.previousX===undefined) continue;
      herd.add(a);
      const dx = a.x-car.x, dy = a.y-car.y;
      maxMove = Math.max(maxMove,Math.hypot(a.x-a.previousX,a.y-a.previousY));
      assert(Math.abs(dx*sn+dy*cs)>=2.5 || Math.abs(dx*cs-dy*sn)>=1.12);
    }
  }
  assert(herd.size>=3);
}
assert(maxMove<1);
console.log({swept,driven,maxMove});
