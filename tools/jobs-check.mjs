// node tools/jobs-check.mjs。用可重复的时钟检查高速生成与切车解码能同时推进。
import assert from 'node:assert/strict';
import { Jobs, foreground, travelBudget } from '../src/world/jobs.js';

const desc = Object.getOwnPropertyDescriptor(performance, 'now');
let time = 0;
Object.defineProperty(performance, 'now', { configurable: true, value: () => time });
try {
  const jobs = new Jobs();
  const counts = {};
  function* busy(name, ticks, cost) {
    for (let i=0; i<ticks; ++i) {
      counts[name] = (counts[name] || 0)+1;
      time += cost;
      yield;
    }
    return name;
  }
  const background = jobs.add(busy('lava0', 1000, .061),1,'lava0');
  const roadbed = jobs.add(busy('roadbed',1000,.023),1,'roadbed');
  const traffic = jobs.add(busy('traffic', 1000, .038),1,'traffic');
  const shrubs = jobs.add(busy('objects', 1000, .035),-1,'objects');
  const surface = jobs.add(busy('pixels',3,.045),3,'pixels');
  jobs.run(.1);
  assert.deepEqual(counts,{pixels:3});
  const car = jobs.add(busy('car',12,.04),foreground,'car');
  jobs.run(1,foreground);
  assert.equal(await car,'car');
  assert.deepEqual(counts,{pixels:3,car:12});
  for (let i=0; i<50; ++i) {
    jobs.run(.65);
    assert(jobs.last<=.712);
  }
  for (const name of ['lava0','roadbed','objects','traffic']) assert(counts[name]>40,name);
  assert.equal(await surface,'pixels');
  assert(counts.roadbed*.023 > counts.lava0*.061);
  assert(Math.abs(counts.lava0*.061-counts.traffic*.038)<.5);
  console.log('50 帧内各项消耗的测试步数',counts);
  jobs.run(1000);
  assert.deepEqual(await Promise.all([background,roadbed,traffic,shrubs]),['lava0','roadbed','traffic','objects']);
  assert.equal(jobs.queue.length,0);

  const owner = {};
  let returned = false;
  function* stale() {
    try { yield* busy('stale', 500, .03); }
    finally { returned = true; }
  }
  const first = jobs.add(stale(),1,'old',owner);
  jobs.run(.34);
  const previous = jobs.queue[0].due;
  const latest = jobs.add(busy('latest',11,.02),1,'latest',owner);
  assert.equal(jobs.queue.length,1);
  assert.equal(jobs.queue[0].due,previous);
  assert(returned);
  jobs.run(1);
  assert.deepEqual(await Promise.all([first,latest]),[undefined,'latest']);

  // 当前任务在最后一步启动更高优先级的新任务，移动队列头也不应误删新任务。
  let child;
  const parent=jobs.add((function*(){
    child=jobs.add(busy('child',2,.03),3,'pixels');
    return 'done';
  })(),0,'starter');
  jobs.run(1);
  assert.deepEqual(await Promise.all([parent,child]),['done','child']);
  assert.equal(jobs.queue.length,0);
  const broken=jobs.add((function*(){throw Error('test');})(),2,'broken');
  const good=jobs.add(busy('still',2,.01));
  jobs.run(.4);
  await assert.rejects(broken,/test/);
  assert.equal(await good,'still');
  assert.equal(jobs.queue.length,0);
  assert.equal(travelBudget(0,.05),.65);
  assert.equal(travelBudget(45,.05),travelBudget(-45,.05));
  assert(travelBudget(50,1/20)<2.8);
  assert(travelBudget(10,1/30)>travelBudget(10,1/60));
  console.log('解码优先、工作轮转、换格、嵌套、异常和高速预算通过');
} finally {
  if(desc)Object.defineProperty(performance,'now',desc);
  else delete performance.now;
}
