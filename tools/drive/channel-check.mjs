// 真路网、车轮和地形共用的河岸距离。换区只补边，重访同一桥不能改变水线。
import assert from 'node:assert/strict';
import { world, motion, project, run } from './island.mjs';

const { geo, roads, ground, focus } = await world();
const { near, far } = geo.channels;
for (const [lat, lon, ford] of [
  [63.521408, -19.523082], [63.939555, -17.366225],
  [65.551366, -19.36195], [65.668608, -18.057229],
  [63.994383, -19.06001, true], [63.986114, -18.909476, true],
]) {
  const [x,y] = project(lat,lon);
  await focus(x,y);
  const { s } = roads.nearest(x,y,12);
  assert.equal(!!s.edge.attr[4], !ford);
  const m = motion(ground, 'box');
  m.reset(x,y,Math.atan2(s.dx,s.dy));
  run(m,.25,()=>({}));
  if (ford) assert(m.water>.12 && m.water<=.14);
  else assert.equal(m.water,0);
  let wet=0, dry=0;
  for (let j=-100; j<100; j+=2) for (let i=-150; i<150; i+=2) {
    const edge = near.distance(x+i,y+j);
    if (edge == null || geo.cellType(x+i,y+j) === 0) continue;
    const depth = geo.waterDepth(x+i,y+j);
    if (edge<-.5) { assert(depth>0); wet++; }
    if (edge>.5) { assert.equal(depth,0); dry++; }
  }
  assert(wet && dry);
  console.log(lat,lon, {wet,dry,water:m.water});
  far.move(x,y);
  const before = geo.fine.codes.slice();
  const initial = near.distance(x,y);
  for (const [dx, dy] of [[300,0],[-300,300],[0,0]]) {
    while (!near.move(x+dx,y+dy)) { assert(Math.abs(near.distance(x,y)-initial)<1e-8); }
    while (!far.move(x+dx*6,y+dy*6)) {}
  }
  assert.equal(Buffer.compare(geo.fine.codes,before),0);
}

// 干地捷径也要覆盖图心在岸上、图内仍有河道的换区时刻。
const [sx,sy] = project(63.523132,-19.538381);
await focus(sx,sy);
let samples = 0;
for (let step=0; step<7; step++) {
  while (!near.move(sx+300*step,sy)) {}
  const { x,y,z } = near.origin;
  const edge = Math.floor(z/1.5)*1.5;
  for (let j=-edge; j<z; j+=1.5) for (let i=-edge; i<z; i+=1.5) {
    const d = near.distance(x+i,y+j);
    assert(d == null || d>7);
    samples++;
  }
}
assert(samples>0);
console.log('无水区复核', samples);
