// 用游戏 60 Hz 的真车验证离线 120 Hz 的限速表。直道后接 45 米半径右弯，量建议开始减速到入弯的实际距离。
// 末尾可以跟车号。--corners 另量两种速度下缓打方向、稳住车尾时能持续的横向加速度。
// --weather 把湿地、斑驳积雪、冰面和冰面钉胎扩展到全部选中车辆和辅助档位。
import { cars, motion, OX, OY, plain, run } from './island.mjs';
import { buildCourse } from '../../src/game/course.js';
import { advice, nextBend } from '../../src/world/advice.js';
import { driverGuide, turnSpeed, weatherScale } from '../../src/drive/guide.js';
import limits from '../../src/generated/drive-limits.js';

const only = process.argv.slice(2).filter((v) => !v.startsWith('-')), ids = only.length ? only : Object.keys(cars);
const levels = ['easy', 'normal', 'sport', 'raw'], allWeather = process.argv.includes('--weather');
const radius = 45, entry = 320, approach = 90;
function circuit(surface) {
  const points = [[0, 0], [0, entry]];
  for (let i = 1; i <= 32; i++) {
    const a = i * Math.PI / 64;
    points.push([radius * (1 - Math.cos(a)), entry + radius * Math.sin(a)]);
  }
  points.push([400, entry + radius]);
  const route = buildCourse(null, { points });
  for (const p of route.parts) p.s.edge.attr[2] = surface;
  return route;
}
let total = 0, oldLate = 0, late = 0, failures = 0, worst = 0;
let turns = 0, over = 0, oldOver = 0, maxUse = 0;
function check(ok, info) {
  if (ok) return;
  console.log('不过', info);
  failures++;
}
function meters(m, v0, v1) {
  m.settle(OX, OY, 0, v0);
  run(m, 18, () => m.speed > v1 && { brake: 1 });
  return m.y - OY;
}
// 和内核的扫角试验分开：改用游戏的路面参数、平缓的油门和转向。只计最后一秒全程没有漂移的弯。
function corner(m, surface, fixed, label) {
  for (const v of [20, 31]) {
    let best = 0;
    for (const steer of [.05, .09, .14, .2, .28, .4, .55, .75, 1]) {
      m.settle(OX, OY, 0, v);
      let sum = 0, n = 0, stable = true;
      run(m, 3, (t) => {
        const { groundSpeed, tail, yawRate } = m.core.tel;
        if (t > 2) {
          if (Math.abs(tail) >= .2 || Math.abs(groundSpeed - v) >= .3 * v) stable = false;
          sum += Math.abs(yawRate) * groundSpeed;
          n++;
        }
        return { steer: steer * Math.min(1, t / 1.1), gas: Math.max(0, Math.min(.7, .17 + .09 * (v - groundSpeed))), analog: true, analogPedals: true };
      });
      if (stable) best = Math.max(best, sum / n);
    }
    // 在该车用 75% 的侧向极限就能以 v 通过的弯上，建议车速所需的侧向力不能超过实测能力。
    const k = .75 * best / v ** 2, use = turnSpeed(driverGuide(m), surface, k) ** 2 * k / best;
    turns++;
    if (fixed.speed ** 2 / fixed.radius > best) oldOver++;
    if (use > 1) over++;
    maxUse = Math.max(maxUse, use);
    check(best > 0 && use <= 1, label + ' ' + v + ' m/s 建议占实测 ' + use.toFixed(2));
  }
}
function test(m, route, label) {
  const from = entry - approach, fixed = advice(route, from), fixedBend = nextBend(route, from, 40);
  const guide = driverGuide(m), bend = nextBend(route, from, 40, m);
  const v = advice(route, from, guide) * weatherScale(m, guide);
  check(guide?.level === m.level && bend?.dir === 1 && bend.speed > 4 && bend.speed < v && bend.brake > 0, label + ' 弯道');
  const need = meters(m, v, bend.speed);
  if (meters(m, fixed, fixedBend.speed) > approach) oldLate++;
  if (need > approach) late++;
  worst = Math.max(worst, need / approach);
  total++;
  check(need > 0 && need <= approach, label + ' 刹车 ' + need.toFixed(1) + ' m');
  check(advice(route, from) === fixed && nextBend(route, from, 40).speed === fixedBend.speed, label + ' 对手配速独立');
}
for (const surface of [0, 1]) {
  const route = circuit(surface);
  for (const id of ids) {
    if (!limits[id]) throw Error(id + ' 缺导航台架表');
    const m = motion(plain(surface), id);
    m.reset(OX, OY, 0);
    for (const level of levels) {
      m.settings.assist = level;
      m.weather();
      const label = [id, level, surface].join(' ');
      test(m, route, label);
      if (process.argv.includes('--corners')) corner(m, surface, nextBend(route, entry - approach, 40), label);
    }
  }
}
const route = circuit(0), wet = { value: 0 }, state = { snow: 0, ice: 0 };
const m = motion(plain(0), 'D', { climate: { winter: () => true, cold: () => true, wet: () => wet.value }, roadAt: (out) => Object.assign(out, state) });
m.reset(OX, OY, 0);
function factor() {
  m.settle(OX, OY, 0, 12);
  run(m, .3);
  return weatherScale(m, driverGuide(m));
}
const dry = factor();
wet.value = 1;
const rain = factor();
if (!allWeather) test(m, route, '湿地');
state.snow = .8;
const snow = factor();
if (!allWeather) test(m, route, '雪地');
state.snow = 0; state.ice = 1;
const ice = factor();
check(nextBend(route, 0, 40, m) !== null, '结冰提前预告');
if (!allWeather) test(m, route, '冰面');
m.build({ tyres: 2 });
const studs = factor();
if (!allWeather) test(m, route, '冰面钉胎');
check(dry === 1 && rain < dry && snow < rain && ice < snow && studs > ice, '雨、雪、冰、钉胎 ' + [dry, rain, snow, ice, studs]);
const brake = driverGuide(m).road.brake.lowDecel;
m.build({ brakes: 3, tyres: 2 });
check(driverGuide(m).road.brake.lowDecel > brake, '改装刹车');
if (allWeather) for (const id of ids) {
  const car = motion(plain(0), id, { climate: m.climate, roadAt: (out) => Object.assign(out, state) });
  car.reset(OX, OY, 0);
  for (const [name, snow, ice, tyres] of [['湿地', 0, 0, 0], ['斑驳积雪', .65, .05, 0], ['冰面', 0, 1, 0], ['冰面钉胎', 0, 1, 2]]) {
    Object.assign(state, { snow, ice });
    car.build({ tyres });
    for (const level of levels) {
      car.settings.assist = level;
      car.settle(OX, OY, 0, 12);
      run(car, .3);
      test(car, route, [id, level, name].join(' '));
    }
  }
}
console.log(total + ' 组，入弯前未降到建议车速：固定表 ' + oldLate + '，按车 ' + late + '。最远用去 ' + (100 * worst).toFixed(1) + '%');
if (turns) console.log(turns + ' 组，建议超过过弯极限：固定表 ' + oldOver + '，按车 ' + over + '。最多用去 ' + (100 * maxUse).toFixed(1) + '%');
if (failures) process.exitCode = 1;
