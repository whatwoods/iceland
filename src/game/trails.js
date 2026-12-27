// 在地图主动选择野温泉或遗车后，公路导航结束，给出最后一段的方向。
// 不替车打方向，不写入存档，不新建导航。遗车只读地图传来的搜索圈，完全不读藏车点。
import { trails } from '../world/wild-trails.js';
import { arrived } from './arrive.js';

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const distance = (c, a) => Math.hypot(c.x - a[0], c.y - a[1]);
const SEARCH = 275;
function direction(c, x, y) {
  const a = Math.atan2(x - c.x, y - c.y) - c.heading;
  const b = Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 180 / Math.PI);
  return Math.abs(b) < 2 ? '直行' : (b < 0 ? '左 ' : '右 ') + Math.abs(b) + '°';
}

function begin(s, target, car) {
  const search = s.kind === 'relic';
  const line = trails[s.id];
  const marks = line ? line.slice(1) : [];
  if (search) marks.push([target.x, target.y]);
  else if (!line) marks.push(s.stop);
  // 导航到桥头，若从同侧进来，已经过了岔口，不要先开上护栏再掉头。
  const bridge = s.id === 'laugavallalaug';
  const passed = bridge && distance(car, marks[0]) < gap(line[0], marks[0]);
  const join = line && !passed && distance(car, line[0]) > 5;
  if (join) marks.unshift(line[0]);
  const left = Array(marks.length).fill(0);
  for (let i = marks.length - 2; i >= 0; i--) left[i] = left[i + 1] + gap(marks[i], marks[i + 1]);
  const total = Math.max(1, left[0] + distance(car, marks[0]) - (search ? SEARCH : 0));
  return { s, search, marks, left, total, best: total, bridge, base: !join && line ? line[0] : [car.x, car.y], i: 0, idle: 0, hint: 0, bank: car.bank };
}

export function trailGuide(api) {
  let run = null, chip = null;
  function clear() {
    run = chip = null;
  }
  function step(dt, busy) {
    const nav = api.route();
    if (!run && !nav?.outing) return;
    const car = api.car(), p = api.progress();
    chip = null;
    if (api.settings().guideLine === false || p.intro < 5) return clear();
    if (nav) {
      clear();
      // 与主循环相同的收线条件。主动取消、换路线或仅在附近经过都不触发。
      const end = nav.parts.at(-1);
      if (!nav.outing || end && Math.hypot(car.x - end.s.x - end.b * end.s.dx, car.y - end.s.y - end.b * end.s.dy) >= 15) return;
      const target = nav.outing, s = api.sites.find(o => o.id === target.id);
      if (!s || p.discoveries.includes(s.id)) return;
      if (s.kind === 'hotspring' || (s.kind === 'relic' && Number.isFinite(target.x) && Number.isFinite(target.y))) run = begin(s, target, car);
      return;
    }
    const { s, marks, search } = run;
    if (p.discoveries.includes(s.id) || car.bank !== run.bank) return clear();
    const quiet = busy || Math.abs(car.speed) > 80 / 3.6;
    if (search && distance(car, marks.at(-1)) <= SEARCH) {
      // 入圈只提醒慢找。没有远近读数、指向或根据真实位置变化的进度条。
      if (!quiet) chip = { name: '遗车', value: '圈内慢找', k: 1 };
      if ((run.hint += dt) > 8) clear();
      return;
    }
    if (!search && arrived(s, car.x, car.y)) {
      if (!quiet) chip = { name: '野温泉', value: '停稳两秒', k: 1 };
      if ((run.hint += dt) > 30) clear();
      return;
    }
    while (run.i < marks.length - 1) {
      const [x, y] = marks[run.i], [a, b] = run.base, d = distance(car, marks[run.i]);
      // 错开一两辆车宽但已经过弯时，不要回头追上一处转折。
      if (d > 36 || d > 4.8 && (car.x - x) * (x - a) + (car.y - y) * (y - b) < 0) break;
      run.base = marks[run.i++];
    }
    const at = marks[run.i], d = distance(car, at), left = d + run.left[run.i] - (search ? SEARCH : 0);
    if (left < run.best - 5) {
      run.best = left;
      run.idle = 0;
    }
    if (left > run.best + 250 || (run.idle += dt) > 75) return clear();
    if (quiet) return;
    if (run.bridge) {
      const [start, exit] = trails[s.id];
      // 玩家恰停在劳加瓦拉的窄桥头、车头朝桥里时，原地掉头会擦到护栏。
      if (distance(car, start) < 11 && (exit[0] - start[0]) * Math.sin(car.heading) + (exit[1] - start[1]) * Math.cos(car.heading) < 0) {
        chip = { name: '野温泉', value: '倒出桥头', k: 0 };
        return;
      }
      run.bridge = false;
    }
    let [x, y] = at;
    // 山地看前方约十六米，稍微偏离时逐渐带回路线，避免直指终点把人引进湖里。
    if (trails[s.id] && d > 16) {
      const [a, b] = run.base, span = gap(at, run.base);
      const k = Math.min(1, Math.max(0, ((car.x - a) * (x - a) + (car.y - b) * (y - b)) / (span * span)) + 16 / span);
      x = a + (x - a) * k;
      y = b + (y - b) * k;
    }
    const name = run.i === marks.length - 1 ? (search ? '遗车圈' : '野温泉') : (search ? '寻车路点' : '温泉路点');
    chip = { name, value: direction(car, x, y), side: Math.max(10, Math.min(d, left)), k: Math.max(0, 1 - left / run.total) };
  }
  return { clear, step, get active() { return !!run; }, get chip() { return chip; } };
}
