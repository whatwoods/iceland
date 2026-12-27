// 地图目的地与遗车隐私。node tools/trail-check.mjs [--drive]，加 --drive 用原厂 Jimny 复跑两个方向及两处熔岩海岸。
import assert from 'node:assert/strict';
import records from '../docs/data/landmarks.json' with { type: 'json' };
import { world, motion, STEP, project, nav, events } from './drive/island.mjs';
import { arrived, place } from '../src/game/arrive.js';
import { landmarkPosition } from '../src/game/discovery-models.js';
import { trailGuide } from '../src/game/trails.js';
import { trails, tracks } from '../src/world/wild-trails.js';
const { roam } = await import('../src/game/roam.js');
const { newProgress } = await import('../src/game/progress.js');
const { roads, ground, focus } = await world();
const { rockGround } = await import('../src/world/rocks.js');
// 与 play-lib 相同，不给地标额外的清障半径，保守检查整条路上的实体石块。
rockGround(ground, () => false);
const sites = records.map(s => place(roads, { ...s, start: landmarkPosition(s), view: project(s.camera.lat, s.camera.lon) }));
const relics = sites.filter(s => s.kind === 'relic');
const clip = (x, a, b) => Math.max(a, Math.min(b, x));

function selected(s) {
  const i = relics.indexOf(s);
  const x = s.start[0] + (i < 0 ? 0 : 180 * Math.sin(i * 2.1));
  const y = s.start[1] + (i < 0 ? 0 : 180 * Math.cos(i * 2.1));
  const from = events.camps.find(c => c.id === s.region);
  const hit = nav.snapRoad(roads, x, y);
  const route = nav.trip(roads, [nav.snapRoad(roads, ...from.start), hit]);
  route.outing = { id: s.id, x, y };
  route.progress = route.length;
  return { hit, route };
}


// 遗车测试只提供地图上公开的 id、种类及搜索圈。任何读取真实藏车点的尝试直接报错。
const publicSites = sites.map(s => s.kind !== 'relic' ? s : new Proxy({ id: s.id, kind: s.kind }, {
  get(record, name) {
    assert(['id', 'kind'].includes(name), '读到了非公开字段 ' + String(name));
    return record[name];
  },
}));
const step = 1 / 30;
function rig(s) {
  const { hit, route } = selected(s), p = newProgress();
  p.intro = 5;
  const car = { x: hit.x, y: hit.y, heading: 0, id: 'D', speed: 0, bank: [] };
  const t = { p, car, route, nav: route, busy: false, away: false, staged: false, tour: false, guideLine: true };
  const g = roam({
    roads, ground, car: () => car, progress: () => p, settings: () => ({ guideLine: t.guideLine }),
    sites: publicSites, route: () => t.nav, staged: () => t.staged, tour: () => t.tour, sign: () => t.sign, chip: c => t.chip = c,
  });
  t.next = (dt = step) => {
    g.step(dt, t.away, t.busy);
    g.draw();
    assert(!g.scene && !g.engaged && !g.onstage, '新导航抢占路遇');
    return t.chip;
  };
  t.arrive = () => {
    t.nav = route;
    assert.equal(t.next(), null, '仍在导航时出现野外提示');
    t.nav = null;
    return t.next();
  };
  t.g = g;
  return t;
}

const far = sites.filter(s => s.far), springs = sites.filter(s => s.kind === 'hotspring');
assert.deepEqual([sites.length, far.length, springs.length, relics.length], [72, 7, 20, 12]);
let checks = 0;
for (const s of [...springs, ...relics]) {
  const t = rig(s);
  const { p, route, car } = t, { x, y } = route.outing;
  const { money, xp } = p;
  assert(route.parts.length && route.length);
  assert(t.arrive(), s.id);
  t.sign = true;
  assert.equal(t.next(), null, '路牌未收起');
  t.sign = false;
  t.busy = true;
  assert.equal(t.next(), null, '挑战或通知时应让开');
  t.busy = false;
  car.speed = 30;
  assert.equal(t.next(), null, '高速经过不占屏幕');
  car.speed = 0;
  assert(t.next());
  if (s.kind === 'relic') {
    // 直接测纯引导模块，以免外层的传送判定掩盖结果。
    const guide = trailGuide({ route: () => t.nav, settings: () => ({}), progress: () => p, car: () => car, sites: publicSites });
    t.nav = route;
    guide.step(step, false);
    t.nav = null;
    for (const [dx, dy] of [[0, 0], [220, 0], [-170, 0], [0, 100], [0, -178]]) {
      car.x = x + dx;
      car.y = y + dy;
      car.heading += Math.PI * .57;
      guide.step(step, false);
      assert.deepEqual(guide.chip, { name: '遗车', value: '圈内慢找', k: 1 });
      checks++;
    }
  } else if (s.far) {
    assert(!arrived(s, car.x, car.y), '停在公路上不应算发现');
    assert(arrived(s, ...s.start));
    assert(arrived(s, ...trails[s.id].at(-1)), s.id);
  } else assert.equal(t.next().value, '停稳两秒', s.id);
  assert.deepEqual([p.money, p.xp, p.discoveries.length], [money, xp, 0], '向导不能发奖');
  p.discoveries.push(s.id);
  assert.equal(t.next(), null);
  assert.equal(t.arrive(), null, '已发现的不再提示');
}

for (const s of [far[0], relics[0]]) {
  const t = rig(s);
  t.car.x += 32;
  assert.equal(t.arrive(), null, '未到最后十五米就取消');
  t.car.x -= 32;
  t.guideLine = false;
  assert.equal(t.arrive(), null);
  t.guideLine = true;
  for (const flag of ['away', 'staged', 'tour']) {
    assert(t.arrive());
    t[flag] = true;
    assert.equal(t.next(), null);
    t[flag] = false;
    assert.equal(t.next(), null, flag);
  }
  assert(t.arrive());
  t.nav = { parts: [] };
  assert.equal(t.next(), null);
  t.nav = null;
  assert.equal(t.next(), null);
  assert(t.arrive());
  t.car.bank = [];
  assert.equal(t.next(), null, '就近重生');
  assert(t.arrive());
  t.car.x += 140;
  assert.equal(t.next(), null, '传送');
  t.car.x -= 140;
  assert(t.arrive());
  t.g.scrub(2, true);
  assert.equal(t.next(), null, '倒带退出');
  assert(t.arrive());
  assert.equal(t.next(80), null, '超时没有收起');
}
console.log('野外导航 ' + springs.length + ' 处温泉、' + relics.length + ' 个搜索区，' + checks + ' 个圈内位置不报方向和距离。中止、重生、竞赛、挑战、倒带、关闭辅助均通过。');

async function drive(s, sign) {
  const { hit, route } = selected(s), search = s.kind === 'relic';
  const { x, y } = route.outing, heading = Math.atan2(hit.s.dx * sign, hit.s.dy * sign);
  const car = motion(ground, 'D'), p = newProgress();
  p.intro = 5;
  let way = route, zone = [hit.x, hit.y];
  const guide = trailGuide({ route: () => way, progress: () => p, settings: () => ({}), car: () => car, sites: publicSites });
  // 与主循环相同，最后十五米接手。模拟两个来车方向，车身在右侧车道。
  const a = hit.x - Math.sin(heading) * 13.6 + Math.cos(heading) * 1.5;
  const b = hit.y - Math.cos(heading) * 13.6 - Math.sin(heading) * 1.5;
  await focus(a, b);
  car.reset(a, b, heading);
  car.settle(a, b, heading, 2);
  guide.step(STEP, false);
  way = null;
  const limit = Math.hypot(x - a, y - b) / 5 + 65;
  let time = 0, meters = 0, still = 0, done = false, next = 0, target = 0, steer = 0;
  while (time < limit && !car.recoveries && !done) {
    if (Math.hypot(car.x - zone[0], car.y - zone[1]) > 850) {
      await focus(car.x, car.y);
      zone = [car.x, car.y];
    }
    guide.step(STEP, false);
    const h = guide.chip;
    if (!h) break;
    if (search && h.value === '圈内慢找') {
      done = Math.hypot(car.x - x, car.y - y) <= 275;
      break;
    }
    // 只读游戏显示，每 0.2 秒修正一次，距离取整至十米。
    if (time >= next) {
      next = time + .2;
      const d = Math.round((h.side || 0) / 10) * 10;
      const angle = (parseInt(h.value.slice(2)) || 0) * (h.value.startsWith('左') ? -1 : 1) * Math.PI / 180;
      steer = clip(angle * 2.2, -1, 1);
      target = h.value === '停稳两秒' ? 0 : Math.min(clip(d / 5, 5, 10), Math.max(3, 10 - Math.abs(angle) * 9));
    }
    const gas = clip((target - car.speed) / 2, 0, 1), brake = target ? clip((car.speed - target) / 4, 0, 1) : 1;
    const bx = car.x, by = car.y;
    if (h.value === '倒出桥头') car.step(STEP, { steer: 0, gas: 0, brake: car.speed > -2.5 ? .55 : .05, analogPedals: true });
    else car.step(STEP, { pilot: true, steer, gas, brake });
    meters += Math.hypot(car.x - bx, car.y - by);
    time += STEP;
    still = !search && arrived(s, car.x, car.y) && Math.abs(car.speed) < .12 ? still + STEP : 0;
    done = still >= 2.12;
  }
  assert(done && !car.recoveries && !car.collisions && car.depthMax < car.spec.wade,
    s.id + ' 方向 ' + sign + '，' + Math.round(car.x) + ' / ' + Math.round(car.y) + '，碰撞 ' + car.collisions);
  return { meters, water: car.depthMax };
}

// 确认两片熔岩里的隐藏车辆也能找到。进入公开圈以后由测试车自行认路，不再读取方向条。
// 塞拉坦加沿环线绕行，桑德维克下到沙岸后朝海湾开，停在可观察的旧渔站前。
async function coast(index) {
  const line = tracks[index].slice();
  if (index === 1) line.push([318914, 377932], [318868, 377913]);
  const [x, y] = line[0], [tx, ty] = relics[index].start;
  const heading = Math.atan2(line[1][0] - x, line[1][1] - y);
  await focus(x, y);
  const car = motion(ground, 'D');
  car.reset(x, y, heading);
  let nearest = Infinity, elapsed = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i];
    for (let time = 0; time < 75; time += STEP) {
      const d = Math.hypot(car.x - a, car.y - b);
      nearest = Math.min(nearest, Math.hypot(car.x - tx, car.y - ty));
      if (d < 4 || nearest < 28) break;
      const angle = Math.atan2(a - car.x, b - car.y) - car.heading;
      const steer = clip(Math.atan2(Math.sin(angle), Math.cos(angle)) * 2.5, -1, 1);
      const speed = Math.min(6, Math.max(2.5, d / 4), 6 - 3 * Math.abs(steer));
      const gas = clip((speed - car.speed) / 2, 0, 1), brake = clip((car.speed - speed) / 3, 0, 1);
      car.step(STEP, { pilot: true, steer, gas, brake });
      elapsed += STEP;
    }
    if (nearest < 28 || Math.hypot(car.x - a, car.y - b) > 6) break;
  }
  console.log(relics[index].id, Math.round(elapsed) + ' 秒', Math.round(nearest) + ' 米', '碰撞 ' + car.collisions);
  return nearest < 30 && !car.recoveries && !car.collisions;
}

if (process.argv.includes('--drive')) {
  for (const sign of [1, -1]) {
    let distance = 0, water = 0;
    for (const s of [...far, ...relics]) {
      const result = await drive(s, sign);
      distance += result.meters;
      water = Math.max(water, result.water);
    }
    console.log('方向 ' + sign + '，7 处温泉停稳两秒，12 处隐车进入搜索圈，' + Math.round(distance) + ' 米，最深 ' + water.toFixed(2) + ' 米，碰撞和重生均为零');
  }
  for (const i of [0, 1]) assert(await coast(i), relics[i].id);
}
