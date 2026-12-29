// 夏季赛事路线每百米采样，重叠路线只统计首次进入的百米格。
import assert from 'node:assert/strict';
import { world,events,buildCourse,coursePoint } from '../drive/island.mjs';
const { pasture } = await import('../../src/world/pasture.js');
const { birds } = await import('../../src/world/birds.js');
const { waterAnimals } = await import('../../src/world/water-animals.js');
const { ground,roads } = await world();
const field = pasture(ground), sky = birds(ground,{u:{}}), sea = waterAnimals(ground);
const seen = new Set(), regions = {}, total = {};
for (const e of events.events) {
  const route = buildCourse(roads,e);
  for (let m=0; m<route.length; m+=100) {
    const p = coursePoint(route,m), key = Math.floor(p.x/100)+','+Math.floor(p.y/100);
    if (seen.has(key)) continue;
    seen.add(key);
    field.update(p,'summer',0);
    sky.update(p,'summer',0);
    sea.update(p,'summer',0);
    const present = new Set(['points']);
    for (const a of [...field.herd,...sky.list,...sea.list]) {
      const distance = Math.hypot(a.x-p.x,a.y-p.y);
      if (a.kind==='whale' && distance<420) present.add('whale420');
      if (distance<100) present.add(a.kind || a.bird || (a.horse?'horse':'sheep'));
    }
    for (const r of [regions[e.region]??={},total])
      for (const k of present) r[k]=(r[k]||0)+1;
  }
}
console.table(regions);
console.log(total);
for (const k of ['north','golden','south']) assert(regions[k].horse>regions[k].points*.05,k);
assert(total.whale420>0);
assert(total.horse>total.points*.04 && total.horse<total.sheep);
