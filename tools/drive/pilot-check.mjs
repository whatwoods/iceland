// node tools/drive/pilot-check.mjs [--all] [--verbose]
// 代驾自己踩油门，不能趁玩家关掉辅助又把 TCS 打开。用三段真实赛道作测试路段，
// 不运行对手或更改玩家计时。砂石赛段的冬季设置只影响路肩，柏油湿度仅影响柏油。
import assert from 'node:assert/strict';
import { cars, world, motion, events, buildCourse, coursePoint, nav, pilot, STEP } from './island.mjs';

const island = await world(), { roads, ground } = island;
const modified = {
  power: 3, tyres: 3, lift: 3, gearbox: 3, brakes: 3, light: 3,
  tune: { psi: -5, bias: 5, lock: -5, stiff: -5, ratio: -5, tail: 5 },
};
const presets = [
  ['sport', true, 0], ['raw', false, 0], ['raw', true, 1], ['sport', false, 1],
];
const all = Object.keys(cars);
const rear = all.filter(id => motion(ground, id).core.spec.drive === 'rwd');
assert(rear.includes('D') && rear.includes('m3') && rear.includes('camper'));
const sample = ['m3', 'super', 'rx7', 'D', 'camper', 'baja', 'giulia', 'C', 'buggy', 'awd', 'p959'];
const failed = [];
for (const tag of ['road-08', 'road-06', 'rally-07']) {
  const template = buildCourse(roads, events.events.find(e => e.id === tag));
  const start = coursePoint(template, 0), focus = coursePoint(template, 200);
  await island.focus(focus.x, focus.y);
  const fleet = process.argv.includes('--all') ? all : tag === 'road-08' ? [...new Set([...rear, ...sample])] : sample;
  let runs = 0, clean = 0, off = 0, slip = 0, slowest = 0, total = 0, collisions = 0, rescues = 0;
  for (const id of fleet) for (const [assist, full, wet] of presets) {
    const route = { ...template };
    const car = motion(ground, id, { climate: { wet: () => wet, winter: () => tag === 'rally-07' } });
    car.settings.assist = assist;
    car.build(full ? modified : {});
    car.reset(start.x, start.y, Math.atan2(start.ux, start.uy));
    const before = { ...car.core.assist };
    let frames = 0, beta = 0, outside = 0, offset = 0;
    while (frames < 45 / STEP && route.progress < 450) {
      const input = pilot(car, route);
      if (!frames) assert.deepEqual(car.core.assist, before, '代驾不能改辅助设置');
      assert(input.pilot && input.gas >= 0 && input.gas <= 1 && input.brake >= 0 && input.brake <= 1);
      car.step(STEP, input);
      assert(!car.core.assist.tcs && car.core.assist.abs === (assist === 'sport'));
      offset = Math.max(offset, nav.follow(route, car.x, car.y));
      if (!car.hit) outside++;
      beta = Math.max(beta, Math.abs(car.core.tel.beta));
      frames++;
    }
    const seconds = frames * STEP;
    const result = { tag, id, assist, full, wet, meters: Math.round(route.progress), seconds: +seconds.toFixed(2),
      outside, beta: +beta.toFixed(3), offset: +offset.toFixed(2), collisions: car.collisions, rescues: car.recoveries };
    if (process.argv.includes('--verbose')) console.log(JSON.stringify(result));
    runs++;
    off += outside; collisions += car.collisions; rescues += car.recoveries;
    slip = Math.max(slip, beta); slowest = Math.max(slowest, seconds); total += seconds;
    if (route.progress >= 450 && !car.collisions && !car.recoveries && !outside && beta < 1) clean++;
    else failed.push(result);
  }
  console.log(tag, JSON.stringify({ runs, clean, off, collisions, rescues, maxSlip: +slip.toFixed(3),
    mean: +(total / runs).toFixed(2), slowest: +slowest.toFixed(2) }));
}

// 反过来把六个滑块推到另一端，测试代驾向路边车道靠拢时的满舵起步。先前 A45 会停在 road-02。
const opposite = { ...modified, tune: Object.fromEntries(Object.entries(modified.tune).map(([k, v]) => [k, -v])) };
for (const tag of ['road-02', 'rally-07']) {
  const course = buildCourse(roads, events.events.find(e => e.id === tag));
  const start = coursePoint(course, 0);
  await island.focus(start.x, start.y);
  const fleet = process.argv.includes('--all') ? all : ['a45', 'p959', 'camper', 'D', 'm3', 'super'];
  let min = Infinity;
  for (const id of fleet) {
    const car = motion(ground, id, { climate: { wet: () => 1, winter: () => false } });
    const route = { ...course };
    car.settings.assist = 'raw';
    car.build(opposite);
    car.reset(start.x, start.y, Math.atan2(start.ux, start.uy));
    let outside = 0, beta = 0;
    for (let i = 0; i < 7 / STEP; i++) {
      car.step(STEP, pilot(car, route));
      nav.follow(route, car.x, car.y);
      if (!car.hit) outside++;
      beta = Math.max(beta, Math.abs(car.core.tel.beta));
    }
    assert(!car.core.assist.tcs && !car.core.assist.abs);
    const meters = +route.progress.toFixed(2);
    if (meters <= 4 || outside || car.collisions || car.recoveries || beta >= 1)
      failed.push({ tag, id, meters, outside, collisions: car.collisions, rescues: car.recoveries, beta });
    min = Math.min(min, meters);
  }
  console.log('start', tag, fleet.length, '台，7 秒最短', min, '米');
}
assert.deepEqual(failed, [], '代驾未通过 450 米循迹或 7 秒起步检查');
