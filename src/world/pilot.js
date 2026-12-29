import { singleLane } from './directions.js';
import { laneCount } from './road-markings.js';
import { aheadOnRoute, follow } from './navigation.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
function turnSpeed(route, distance, dir) {
  const [, , ux, uy] = aheadOnRoute(route, distance);
  return Math.sqrt(80 / Math.max(.04, Math.abs(angle(Math.atan2(ux, uy) - dir)))) + 3;
}
// 车道变化时，按预瞄点前后一段行程的占比并线，不能跨过一个节点就横移整条车道。
function laneAim(route, look) {
  const { parts, index, progress } = route;
  const reach = 2 * look;
  let sum = 0, d = 0;
  for (let i = index; d < reach; i++) {
    const p = parts[i], { edge, half } = p.s, lanes = edge.attr[3] > 2 ? laneCount(edge) : 2;
    const end = i === parts.length - 1 ? reach : clamp(p.start + p.len - progress, d, reach);
    // 车道数为奇数时居中的车道可能为转向预留，代驾沿右侧第一条完整车道走。
    const center = lanes > 2 ? half / lanes * (1 + lanes % 2) : Math.min(2, half - 1.25);
    // 高地的双向土路只有一对车辙，仍需给对向车辆留出会车位置。窄桥才居中驶过。
    const lane = singleLane(edge) || (edge.attr[4] && half < 2.5) ? 0 : .94 * (lanes > 2 ? Math.min(center, half - 1.85) : center);
    sum += lane * (end - d);
    d = end;
  }
  return sum / reach;
}
// 玩家关掉牵引力控制时，代驾先按功率质量比起步，
// 再根据驱动轮空转、车尾滑移和转向收油。玩家接管后不走这里。
function command(car, steer, gas, brake, loose) {
  const core = car.core;
  if (core && !core.assist.tcs) {
    const { drive } = core.spec;
    let spin = 0;
    for (let i = drive === 'rwd' ? 2 : 0, n = drive === 'fwd' ? 2 : 4; i < n; i++) {
      const w = core.wheels[i];
      spin = Math.max(spin, w.omega * w.rollingRadius - car.speed);
    }
    const launch = clamp(.155 * core.spec.mass / core.spec.engine.power, .43, loose ? .65 : .85 - .16 * car.wetGrip);
    const limit = launch - .9 * Math.abs(core.tel.tail) - .04 * spin - .35 * Math.abs(steer);
    // 满舵坡起先保留离合接合所需的油门，1 至 2 m/s 间逐渐交回常规限幅。
    const creep = .32 * clamp(2 - car.speed, 0, 1);
    gas = Math.min(gas, Math.max(.06, creep, limit));
    // 关掉 ABS 后限制代驾制动力，给转向留余量。前车紧急制动仍由车流模块接管。
    if (!core.assist.abs) brake = Math.min(loose ? .18 : clamp(.56 * (1 - .16 * car.wetGrip) / core.spec.brakes.maxG, .25, .55), brake);
  }
  return { pilot: true, steer, gas, brake };
}
export function pilot(car, route) {
  const offset = follow(route, car.x, car.y);
  const current = route.parts[route.index],
    next = route.parts[route.index + 1];
  if (
    next &&
    current.s === next.s &&
    current.dir !== next.dir &&
    current.start + current.len - route.progress < 7
  ) {
    route.index++;
    route.progress = next.start;
    route.turn = true;
  }
  if (route.turn) {
    const p = route.parts[route.index],
      aim = Math.atan2(p.s.dx * p.dir, p.s.dy * p.dir);
    if (Math.abs(angle(aim - car.heading)) > 0.38)
      return command(car, 1, clamp((3.2 - car.speed) / 2, 0, 1), clamp((car.speed - 3.2) / 3, 0, 1), p.s.edge.attr[2]);
    route.turn = false;
  }
  const speed = Math.abs(car.speed),
    look = clamp(3 + speed * 0.52, 3, 20);
  const [x, y, ux, uy] = aheadOnRoute(route, look);
  const lane = laneAim(route, look);
  const err = angle(Math.atan2(x + uy * lane - car.x, y - ux * lane - car.y) - car.heading);
  const dir = Math.atan2(ux, uy),
    bend = Math.abs(angle(dir - car.heading));
  const seg = route.parts[route.index].s;
  let target = Math.min(seg.edge.attr[2] ? 19 : 31, Math.sqrt((4.0 * look) / Math.max(0.04, bend)));
  target = Math.min(target, turnSpeed(route, look + 26, dir));
  // 关掉 ABS 后较早观察弯道，为较轻的制动预留刹车距离。
  if (car.core && !car.core.assist.abs && !seg.edge.attr[2] && speed > 18) {
    const distance = speed * speed / 10 + 5;
    if (distance > look + 26) target = Math.min(target, turnSpeed(route, distance, dir));
  }
  if (offset > Math.max(4, current.s.half) || Math.abs(err) > 1) target = Math.min(target, 4);
  const steer = clamp(
    Math.atan2(5.5 * Math.sin(err), look) / 0.53 + (Math.abs(err) > 2 ? Math.sign(err) : 0),
    -1,
    1,
  );
  return command(car, steer, clamp((target - car.speed) / 2, 0, 1), clamp((car.speed - target) / 3, 0, 1), seg.edge.attr[2]);
}
