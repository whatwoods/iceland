// 在真实的道路、地形和动物二进制上验收。node tools/animals/check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { world, events, buildCourse, coursePoint, Race } from '../drive/island.mjs';
import { hoofTarget, strideLength, stockPose, birdPose, boneCount } from '../../src/world/animal-pose.js';
import { raceHorse, horseContacts, horseStartSpeed } from '../../src/game/animal-path.js';
import { wildlife } from '../../src/audio/wildlife.js';
import { animalSteps } from '../../src/audio/animal-steps.js';
const { animalDetail, animalDraw } = await import('../../src/world/animal-draw.js');
const { pasture } = await import('../../src/world/pasture.js');
const { birds } = await import('../../src/world/birds.js');

const metrics = { vertices:0, lowest:1, grazing:0, horseGap:100, turn:0, lifted:0, landed:0 };
const v = new Vector3(), w = new Vector3();
for (const name of ['horse','sheep','gull','puffin','plover','deer','fox','swan','whale','seal']) {
  const bytes = readFileSync(new URL('../../public/animals/'+name+'.bin',import.meta.url));
  const job = animalDetail(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  let step;
  do step = job.next(); while (!step.done);
  const [high, medium] = step.value;
  assert(high.index.count>medium.index.count);
  for (const g of step.value) {
    const skin = g.attributes.animalSkin, n = g.attributes.position.count;
    assert.equal(skin.count,n);
    assert(g.index.array.every(index=>index<n));
    for (let i=0; i<n; i++) assert(skin.getX(i)<boneCount && skin.getY(i)<boneCount);
    metrics.vertices += n;
  }
  if (['deer','fox','swan','whale','seal'].includes(name)) continue;
  const horse = name==='horse', bird = !horse && name!=='sheep';
  const { position, animalSkin:skin } = high.attributes;
  const a = { horse, bird:name, time:0, seed:.17, gait:0, cycle:0, watch:0, look:0, horns:1, size:1, fly:0, bank:0, fold:1 };
  // 直接蒙皮网格顶点，包括下颌、蹄尖和脚趾，骨点本身的高度不能代表地面穿插。
  for (const speed of bird ? [0] : [0,1.2,horse ? 20 : 5.5]) {
    a.gait = speed;
    a.graze = speed ? 0 : name==='gull' ? .54 : name==='puffin' ? .32 : 1;
    for (let j=0; j<40; j++) {
      a.time = j/7;
      a.cycle = j/40;
      const bones = bird ? birdPose(a) : stockPose(a);
      let lowest = Infinity, mouth = Infinity;
      for (let i=0; i<position.count; i++) {
        v.fromBufferAttribute(position,i);
        w.copy(v);
        const u = skin.getX(i);
        v.applyMatrix4(bones[u]).lerp(w.applyMatrix4(bones[skin.getY(i)]),skin.getZ(i)/255);
        lowest = Math.min(lowest,v.y);
        if (u===8) mouth = Math.min(mouth,v.y);
      }
      assert(lowest>-.006 && Number.isFinite(lowest),name+' 触地 '+lowest);
      if (!bird && !speed) assert(mouth<.065,name+' 吃不到草 '+mouth);
      metrics.lowest = Math.min(metrics.lowest,lowest);
      if (!bird && !speed) metrics.grazing = Math.max(metrics.grazing,mouth);
    }
  }
}

// 支撑中段脚掌的世界位置恒定，不能只在一种步态下成立。
for (const speed of [1.1,3,9,20,40]) {
  const length = strideLength(true,speed);
  const start = hoofTarget(true,2,speed,.01).z;
  assert(Math.abs(hoofTarget(true,2,speed,.06).z+.05*length-start)<1e-6);
}
const clock = { currentTime:1 }, hits = [];
const listen = animalSteps(clock,()=>{},(name,gain,rate,pan)=>hits.push([name,Math.sign(pan)]));
const mare = { horse:true, gait:1.4, size:1, seed:.1, x:-5, y:2, watch:0, cycle:.23, time:0 };
const gull = { bird:'gull', x:7, y:5, airborne:false, time:0 };
const ear = { x:0, y:0, heading:0, animals:[mare,gull] };
listen(ear,1);
clock.currentTime += .1;
mare.cycle = .26;
mare.watch = .7;
mare.time = .1;
gull.airborne = true;
listen(ear,1);
listen(ear,1);
assert.deepEqual(hits,[['snort',-1],['wings',1],['hoof',-1]]);
clock.currentTime += .14;
mare.cycle = 1.26;
mare.time = 0;
listen(ear,1);
assert.equal(hits.length,3,'倒带不能补播落蹄声');

// 同一群受惊只响一次，新的呼叫要从当前动物所在一侧传来。
{
  const calls = [], clock = {
    currentTime:0, createBuffer:()=>({getChannelData:()=>new Float32Array(5760)}),
    createBufferSource:()=>({playbackRate:{},connect(){},stop(){},start(){calls.push([this.buffer.name,Math.sign(pan.value)]);}}),
    createGain:()=>({gain:{setTargetAtTime(){}},connect(){}}),createStereoPanner:()=>({pan,connect(){}}),
  }, pan = {};
  const speak = wildlife(clock,{},name=>({name,duration:1}));
  const animal = {kind:'deer',horse:true,x:-12,y:0,fear:1};
  const f = {mode:'drive',heading:0,x:0,y:0,animals:[animal,{...animal,x:15}]};
  speak(f,1);
  clock.currentTime=.1;
  speak(f,1);
  assert(animal.call>0);
  clock.currentTime=4;
  speak(f,1);
  assert.deepEqual(calls,[['stag',-1]]);
  f.animals=[{x:4,y:0,lamb:true,fear:1}];
  speak(f,1);
  assert.deepEqual(calls.at(-1),['lamb',1]);
  clock.currentTime=30;
  f.animals=[{x:180,y:0,kind:'whale',swim:true,dive:.7}];
  speak(f,1);
  assert.equal(calls.length,2);
  f.animals[0].dive=.1;
  speak(f,1);
  assert.deepEqual(calls.at(-1),['whale',1]);
  clock.currentTime+=.1;
  speak(f,1);
  assert(f.animals[0].call>0);
  f.animals[0].dive=.6;
  speak(f,1);
  assert.equal(f.animals[0].call,0);
  // 母羊左侧先叫，右侧幼羊应答。鸣笛时只触发一次警戒。
  f.animals=[{x:-4,y:0},{x:6,y:0,lamb:true}];
  const random = Math.random;
  try {
    Math.random=()=>.23;
    clock.currentTime=60;
    speak(f,1);
    clock.currentTime=61.8;
    speak(f,1);
    assert.deepEqual(calls.slice(-2),[['ewe',-1],['lamb',1]]);
    f.horn=.4;
    speak(f,1);
    clock.currentTime+=.1;
    speak(f,1);
    assert.deepEqual(calls.at(-1),['baa',-1]);
    assert.equal(calls.filter(([name])=>name==='baa').length,1);
  } finally {
    Math.random=random;
  }
}
{
  const whale = {kind:'whale',swim:true,x:170,y:0,dive:0,seed:.7,time:0};
  const sounds = [], clock = {currentTime:0};
  const listen = animalSteps(clock,()=>{},name=>sounds.push(name));
  for (let i=0;i<36;i++) {
    clock.currentTime=whale.time=i/10;
    whale.dive=i>=3 && i<32 ? .6 : 0;
    listen({x:0,y:0,heading:0,animals:[whale]},1);
  }
  assert.deepEqual(sounds,['slap','spout']);
}

const {ground,roads,focus,geo} = await world();
const event = events.events.find(e=>e.special==='horses');
const course = buildCourse(roads,event);
const start = new Race(event,course), origin = coursePoint(course,0), lead = {};
raceHorse(start,0,origin,lead);
while (start.phase==='countdown') {
  const { x, y, cycle, gait } = lead;
  start.step(1/120,{ ...origin, speed:0, heading:Math.atan2(origin.ux,origin.uy) });
  raceHorse(start,0,origin,lead);
  if (start.phase==='countdown') assert.equal(start.rival,23);
  assert(Math.hypot(x-lead.x,y-lead.y)<.14 && Math.abs(lead.cycle-cycle)<.04);
  assert(Math.abs(lead.gait-gait)<.13);
}
assert.equal(lead.gait,horseStartSpeed);
const race = { course, count:0, horseSpeed:20, horseFrequency:20/strideLength(true,20) };
const team = Array.from({length:7},()=>({}));
for (let m=23; m<course.length; m+=1/3) {
  race.rival = m;
  race.elapsed = (m-23)/race.horseSpeed;
  race.gallop = race.elapsed*race.horseFrequency;
  const car = coursePoint(course,m);
  for (const [i,a] of team.entries()) {
    const { x,y,angle } = a;
    raceHorse(race,i,car,a);
    if (x!==undefined) {
      assert(Math.hypot(a.x-x,a.y-y)<.42,'马群赛位移突变');
      const turn = Math.atan2(Math.sin(a.angle-angle),Math.cos(a.angle-angle));
      metrics.turn = Math.max(metrics.turn,Math.abs(turn));
    }
    for (let j=0; j<i; j++)
      metrics.horseGap = Math.min(metrics.horseGap,Math.hypot(team[j].x-a.x,team[j].y-a.y));
  }
}
assert(metrics.horseGap>2 && metrics.turn<.01);

{
  const runner = raceHorse(race,0,coursePoint(course,race.rival),{});
  const car = { x:runner.x, y:runner.y, heading:runner.angle, vx:0, vy:80, h:0 };
  car.last = {x:car.x-6*Math.sin(car.heading),y:car.y-6*Math.cos(car.heading)};
  // 初次闪避后从外侧追上领头马。
  for (let i=0;i<8;i++) {
    const a = raceHorse(race,0,car,{});
    car.x = a.x; car.y = a.y;
  }
  horseContacts(race,car,{height:()=>0},1/60);
  assert(race.horseOffsets[0].jump>0 && car.vy===80*.86);
  const a = raceHorse(race,0,car,{});
  assert(Math.hypot(a.x-car.x,a.y-car.y)>1.3);
}

// 强制模拟近距离下载延迟。相同网格只下载一次，过渡期各档覆盖率之和为一。
{
  const original = globalThis.fetch;
  const file = readFileSync(new URL('../../public/animals/horse.bin',import.meta.url));
  let count = 0;
  globalThis.fetch = async url => {
    assert.equal(url,'./animals/horse.bin');
    count++;
    return new Response(file);
  };
  try {
    const nearShadow = { value:0 };
    const draw = animalDraw(new Scene(),{ height:()=>0,geo:{relief:{}} }, { u:{nearShadow} },
      { add:job=>{ let r; do r = job.next(); while (!r.done); return r.value; } });
    const rider = { ...lead, x:0, y:0 };
    const camera = new PerspectiveCamera(60,1,.2,1000);
    camera.position.set(-220,2,-350);
    function view(group, inside=false) {
      draw.start({x:0,y:50,inside},220,-300,2);
      for (const a of group) draw.draw(a);
      const shadow = draw.finish(camera);
      const active = draw.root.children.filter(m=>m.visible && m.name==='horse');
      assert.equal(shadow,active.some(m=>m.castShadow));
      return active;
    }
    // 背后起跳也需预载、发声、扬尘。
    const jump = {...rider,jump:.4};
    assert.equal(view([jump]).length,0);
    assert.equal(jump.footH,0);
    assert.equal(draw.nearby[0],jump);
    assert.equal(count,1);
    const frame = (d) => {
      draw.start({x:d,y:0},0,0,2,1/32);
      draw.draw(rider);
      draw.finish();
      const active = draw.root.children.filter(m=>m.visible && m.name==='horse');
      let total = 0;
      for (const mesh of active) {
        const tex = mesh.userData.poses.image;
        total += Math.abs(tex.data[(boneCount*4+2)*4-1]);
      }
      assert(Math.abs(total-1)<1e-5 && active.length<=2);
      return active.reduce((sum,m)=>sum+m.geometry.index.count,0);
    };
    const far = frame(5);
    await new Promise(resolve=>setImmediate(resolve));
    for (let i=0; i<7; i++) frame(5);
    const high = frame(5), mid = frame(59);
    assert(high>mid && mid>far && far===frame(155));
    for (let i=0; i<150; i++) frame(i);
    assert.equal(count,1);
    assert.equal(view([rider],true).length,1);
    camera.rotation.y = Math.PI;
    assert.equal(view([rider]).length,1);
    camera.rotation.y = 0;
    nearShadow.value = 1;
    assert(view([{...rider,y:38}])[0].castShadow);
    assert(draw.root.getObjectByName('animalContact').visible);
    assert.equal(view([rider]).length,0);
    // 16:9 出图时可见，窄屏预览时不可见。
    assert.equal(view([{...rider,x:90,y:150}]).length,1);
    const herd = Array.from({length:18},(_,i)=>({...rider,x:i-9,y:130}));
    for (const n of [18,2]) {
      const [mesh] = view(herd.slice(0,n));
      const texture = mesh.userData.poses, width = texture.image.width*4;
      let end = 0;
      for (const range of texture.updateRanges) {
        assert.equal(range.start,end);
        assert(range.start%width+range.count<=width);
        end += range.count;
      }
      assert.equal(end,n*(boneCount*4+2)*4);
    }
    const idle = {...rider,homeX:0,time:0,y:240};
    const snapshot = () => view([idle])[0].userData.poses.image.data.slice(0,(boneCount*4+2)*4);
    const initial = snapshot();
    idle.y += 5;
    const closerToLimit = snapshot();
    assert.deepEqual(initial.slice(0,-1),closerToLimit.slice(0,-1));
    assert(initial.at(-1)>closerToLimit.at(-1));
    idle.time = 1;
    assert.notDeepEqual(snapshot().slice(0,-1),initial.slice(0,-1));
  } finally {
    globalThis.fetch = original;
  }
}

// 穿过分区边界时，正在镜头范围内的个体必须保持身份。直接用渲染器判断另一侧是否还看得见。
{
  const fields = pasture(ground), sky = birds(ground,{u:{}});
  const draw = animalDraw(new Scene(),ground,{u:{}});
  const checkHidden = (actors, others, car) => {
    draw.start(car,car.x,car.y,2);
    for (const a of actors) if (!others.has(a)) draw.draw(a);
    draw.finish();
    for (const mesh of draw.root.children)
      assert(!mesh.count,mesh.name+' 在分区交界处跳变 '+car.x+','+car.y);
  };
  metrics.crossings = 0;
  for (const event of events.events) {
    const route = buildCourse(roads,event);
    let previous, last, key;
    for (let m=0; m<route.length; m+=17) {
      const car = coursePoint(route,m);
      const next = [300,188].flatMap(n=>[Math.floor(car.x/n),Math.floor(car.y/n)]).join(',');
      if (next!==key) {
        fields.update(car,'summer',0);
        sky.update(car,'summer',0);
        const actors = new Set([...fields.herd,...sky.list]);
        if (previous) {
          last.h = ground.height(last.x,last.y);
          car.h = ground.height(car.x,car.y);
          checkHidden(previous,actors,car);
          checkHidden(actors,previous,last);
          metrics.crossings++;
        }
        previous = actors;
        key = next;
      }
      last = car;
    }
  }
}

const field = pasture(ground);
for (const [horse,x,y] of [[false,325042,392248],[true,290994,489620]]) {
  await focus(x,y);
  const q = roads.nearest(x,y,125), car = { x:q.x, y:q.y, speed:0 };
  field.update(car,'summer',0);
  const a = field.herd.find(a=>a.horse===horse && Math.hypot(a.x-x,a.y-y)<13);
  assert(a,'牧场空了');
  car.x = a.x+1;
  car.y = a.y;
  for (let i=0; i<60; i++) field.update(car,'summer',1/30);
  assert(a.fear>.1 || a.watch>.3);
  car.x = q.x; car.y = q.y;
  for (let i=0; i<420; i++) {
    field.update(car,'summer',1/30);
    const near = roads.nearest(a.x,a.y,25);
    assert(!near || near.d>near.s.half+1);
    assert(geo.waterDepth(a.x,a.y)<=.03);
  }
  assert(a.watch<.4 && !a.fear);
  const before = [a.x,a.y,a.time,a.cycle];
  field.update(car,'summer',0);
  assert.deepEqual([a.x,a.y,a.time,a.cycle],before);
  field.update(car,'winter',0);
  assert(field.herd.every(a=>a.horse || a.kind==='fox'));
}

const sky = birds(ground,{u:{wind:{value:.55}}});
for (const [kind,x,y] of [['gull',497712,322098],['puffin',498201,321946],['plover',483102,421509]]) {
  await focus(x,y);
  sky.update({x,y},'summer',0);
  const a = sky.list.find(b=>b.bird===kind && !b.soaring && Math.hypot(b.x-x,b.y-y)<165);
  assert(a,kind+' 没有栖点');
  const near = { x:a.x0, y:a.y0 }, far = { x:a.x0+35, y:a.y0 };
  let aborted = false;
  for (let i=0; i<30*65; i++) {
    // 复飞必须连续，不能瞬间切到巡航高度，也不能降落在刚开来的车上。
    const danger = i<40 || (!aborted && a.approach && a.phase>.971);
    const { x,y,h } = a;
    sky.update(danger ? near : far,'summer',1/30);
    assert(sky.list.includes(a));
    assert(Math.hypot(x-a.x,y-a.y)<.8 && Math.abs(h-a.h)<.52);
    assert(a.h>=ground.height(a.x,a.y)-.002);
    if (danger) assert(a.airborne);
    if (!i) metrics.lifted++;
    if (danger && i>=40) {
      aborted = true;
      assert(!a.approach);
    }
    if (!a.airborne) {
      assert(aborted && a.fold===1 && Math.hypot(a.x-a.x0,a.y-a.y0)<.01);
      metrics.landed++;
      break;
    }
  }
  sky.update(near,'winter',0);
  assert(sky.list.every(b=>b.bird==='gull'));
}
assert.equal(metrics.landed,3);

const { waterAnimals } = await import('../../src/world/water-animals.js');
const sea = waterAnimals(ground);
for (const [x,y,kind] of [[548743,368220,'swan'],[296628,498650,'seal'],[361430,450958,'whale']]) {
  await focus(x,y);
  for (let i=0; i<450; i++) {
    sea.update({x,y},'summer',.2);
    const group = sea.list.filter(a=>a.kind===kind);
    assert(group.length);
    for (const a of group) {
      assert.equal(geo.type(a.x,a.y),kind==='swan'?1:0);
      assert(geo.waterDepth(a.x,a.y)>.1);
    }
  }
}
{
  const car = {x:498216,y:327133,speed:0,vx:0,vy:0,heading:0,horn:.45};
  await focus(car.x,car.y);
  field.update(car,'summer',1/60,car);
  assert(field.herd.filter(a=>a.horse && a.fear>.9).length>=3);
  Object.assign(car,{x:468544,y:337664,horn:0});
  await focus(car.x,car.y);
  for (let i=0; i<35*60; i++) field.update(car,'summer',1/60,car);
  assert(field.herd.some(a=>a.cross?.side===-1 && !a.cross.go));
}
console.log(metrics);
