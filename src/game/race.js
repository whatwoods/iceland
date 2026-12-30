import garage from '../generated/garage.js';
import { coursePoint } from './course.js';
import { strideLength } from '../world/animal-pose.js';
import { horseStartSpeed } from './animal-path.js';
import { feedback, rivalLevel, rivalTime, rivalView, playerView, vehicleHit } from './rival-motion.js';
import { follow } from '../world/navigation.js';
import { COUNT, crew, cutLine, lead, push, wish } from './elite.js';
import { aim, eligibleRivals, paceOf, pull, rivalModels, tempo } from './rivals.js';
export { entrants } from './rivals.js';

// 碰撞盒取半宽、半长，后视镜不算
export const bounds = {};
for (const [id, c] of Object.entries(garage)) bounds[id] = { width: c.width * .46, length: c.length * .5 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** 极光：跑完就是铜牌，全程平均亮度到这两条线是银牌、金牌。 */
export const GLOW = [0.15, 0.25];
/** 玩家离自己前后几米以内就让出一条道。 */
const ROOM = 8;
const LANE_SPEED = 3.5; // 换道时横向每秒最多走几米
/** 熔岩第一次封路在多少米：新手车要先跑起来。 */
const FIRST = 330;
/** 熔岩封口给的余量，秒：第一道是从静止开过去的，多给一点；再往后水平 0.45 靠右也刚好赶得上。 */
const GRACE = [12, 10];
// 终章八段和名路的底数；普通赛事的对手在 rivals.js。
const pace = { road: 31, circuit: 25, rally: 25, cross: 23, expedition: 23, duel: 30, showcase: 27 };
const difficulty = { easy: 0.79, normal: 0.93, hard: 1.06 };
export function driver(index, grid, speedFactor = 1) {
  return {
    index,
    meters: Math.max(0, grid),
    speed: 0,
    lane: index % 2 ? -1.18 : 1.18,
    targetLane: 0,
    q: {},
    far: {},
    apex: {},
    behind: {},
    ahead: {},
    center: {},
    nextPose: {},
    factor: speedFactor,
    finish: 0,
    pose: null,
    previous: null,
    stopped: 0,
    maxStopped: 0,
    blocked: false,
  };
}
export function bodyOverlap(a, b) {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  if (Math.abs(dx) > 7 || Math.abs(dy) > 7) return false;
  const c = Math.abs(a.ux * b.ux + a.uy * b.uy),
    s = Math.abs(a.ux * b.uy - a.uy * b.ux);
  const bw = b.bounds.width,
    bl = b.bounds.length,
    aw = a.bounds.width,
    al = a.bounds.length;
  return (
    Math.abs(dx * a.uy - dy * a.ux) < aw + bw * c + bl * s &&
    Math.abs(dx * b.uy - dy * b.ux) < bw + aw * c + al * s &&
    Math.abs(dx * a.ux + dy * a.uy) < al + bl * c + bw * s &&
    Math.abs(dx * b.ux + dy * b.uy) < bl + al * c + aw * s
  );
}
function overlapsTraffic(driver, pose, traffic, manualCar) {
  for (const other of traffic)
    if (other !== driver && other !== manualCar && other.pose && !other.finish && bodyOverlap(pose, other.pose)) return other;
  return null;
}
/** 并排到了折角，谁先转都会扫到对方。排在后面的那台倒一点，让前面的先过。 */
const BACK = 2; // 米每秒
const behindOf = (a, b) => (a.meters < b.meters || (a.meters === b.meters && a.index > b.index) ? a : b);
function backOff(d, course, bodies, manualCar, dt) {
  d.yield -= dt;
  d.speed = 0;
  d.stopped += dt;
  d.maxStopped = Math.max(d.maxStopped, d.stopped);
  const meters = Math.max(0, d.meters - BACK * dt), pose = coursePoint(course, meters, d.nextPose);
  pose.bounds = bounds[d.model];
  pose.x += pose.uy * d.lane;
  pose.y -= pose.ux * d.lane;
  const other = overlapsTraffic(d, pose, bodies, manualCar);
  // 后面还有车挡着，就让它也往后倒。
  if (other) return void (behindOf(d, other) === other && (other.yield = 0.5));
  d.meters = meters;
  d.previous = d.pose;
  d.nextPose = d.pose;
  d.pose = pose;
}

function finishView(d, speed, x, y, dt) {
  // 急停后逐渐收回半步偏移，越靠近实体车身收得越慢。倒车时仍按实体车的位移走。
  const excess = Math.max(0, d.viewStart - Math.max(d.meters, d.fromMeters));
  d.viewEnd = d.meters + Math.max(d.speed * dt / 2, excess - Math.min(.15, excess) * dt);
  feedback(d, speed, x, y, dt);
}

export function advanceDriver(d, race, dt, field, traffic, manualCar = null) {
  if (d.finish) return;
  // 几台车在窄弯或交叉口互相让死了：停过四秒的先不排队、不礼让，开出去再说；车身照样不许压到别人。
  const bodies = traffic;
  if (d.stopped > 4) d.loose = 3;
  if (d.loose > 0) {
    d.loose -= dt;
    traffic = traffic.filter((v) => v === manualCar);
  }
  const { course, event } = race;
  const speedBefore = d.speed, xBefore = d.pose?.x, yBefore = d.pose?.y;
  // 赛事 30 Hz，玩家 60 Hz。端点前移半个赛事步，按已完成的两次采样插值。
  race.viewAt = null;
  d.viewStart = d.viewStep ? d.viewEnd : d.meters + d.speed * (dt / 2 + (race.rewindLead || 0));
  d.viewStep = dt;
  d.fromMeters = d.meters;
  d.fromLane = d.lane;
  d.fromYaw = d.viewYaw;
  if (d.yield > 0) {
    backOff(d, course, bodies, manualCar, dt);
    return finishView(d, speedBefore, xBefore, yBefore, dt);
  }
  const q = coursePoint(course, d.meters, d.q),
    far = coursePoint(course, d.meters + Math.max(15, d.speed * 1.25), d.far);
  const angle = Math.acos(clamp(q.ux * far.ux + q.uy * far.uy, -1, 1));
  const width = Math.max(0, Math.min(6, q.half - 1.05));
  let target = Math.min(
    pace[event.type] * race.strength * d.factor,
    Math.sqrt(((16 + d.speed * 0.7) * 5.5) / Math.max(0.055, angle)),
  );
  // 高级赛的对手照这条路的建议车速开，提前刹车；出局的靠边停下。
  if (event.elite) target = d.out ? 0 : wish(d, race);
  else if (!event.leg) target = aim(d, race);
  const sign = d.preference;
  const apex = coursePoint(course, d.meters + Math.max(5, d.speed * 0.34), d.apex);
  const entry = q.uy * far.ux - q.ux * far.uy;
  const turn = q.uy * apex.ux - q.ux * apex.uy;
  const behind = coursePoint(course, d.meters - Math.max(6, d.speed * 0.48), d.behind);
  const exit = behind.uy * q.ux - behind.ux * q.uy;
  const curve = clamp(5 * turn - 2.1 * entry - 1.8 * exit, -1, 1);
  const preferred = width * (sign * (0.64 + 0.07 * (d.index % 4)) * (1 - Math.abs(curve)) + curve);
  const narrowTurn = width < 1.1 || angle > (event.elite ? 0.4 : 0.14);
  let ahead;
  for (const v of traffic) {
    if (v === d || v.finish || v.meters <= d.meters) continue;
    // 直道追上慢车时预留反应和制动距离。速度差达到 30 米/秒时，望到前面 24 米才刹已经来不及。
    const gain = Math.max(0, d.speed - v.speed);
    if (v.meters - d.meters > Math.max(24, 9 + gain * (.45 + gain / 13))) continue;
    if ((narrowTurn || Math.abs(v.lane - d.lane) < 2.15) && (!ahead || v.meters < ahead.meters)) ahead = v;
  }
  let newLane = preferred;
  const gap = d.meters - race.auto.meters;
  if (d !== race.auto && gap > 4 && gap < 22 && race.auto.speed >= d.speed - 0.5) {
    newLane = (d.index % 3 ? -Math.sign(race.auto.lane || sign) : Math.sign(race.auto.lane || sign)) * width;
  }
  if (ahead && !narrowTurn && (d.factor > ahead.factor || ahead.speed < d.speed + 0.5))
    newLane = -Math.sign(ahead.lane || sign) * width;
  if (d.meters < 75 && !narrowTurn) newLane = d.preference * width * 0.84;
  if (event.special === 'lava' && race.closures[race.barrier] - d.meters < 65) newLane = width * 0.9;
  if (d.out) newLane = width;
  // 玩家就在旁边或者正从后面上来：往空的一边靠，别蹭着走。
  const me = race.auto, near = me.meters - d.meters;
  if (d !== me && !event.elite && !event.leg && near > -(ROOM + Math.max(0, me.speed - d.speed)) && near < ROOM && Math.abs(me.lane - newLane) < 2.5)
    newLane = d.lane >= me.lane ? width : -width;
  d.targetLane = newLane;
  for (const other of traffic) {
    if (other === d || other.finish || Math.abs(other.meters - d.meters) >= 8) continue;
    // 直道贴着前车准备超车时，先回到同一条轮迹再向外切。两车纵向还有空隙，
    // 即便横向会先接近，前车也不能把后车锁死在自己身后。旁车照常检查。
    if (other === ahead && !narrowTurn && d.factor > other.factor &&
        other.meters - d.meters > d.pose.bounds.length + other.pose.bounds.length + .12 &&
        Math.abs(other.lane - newLane) >= 2.05) continue;
    const gap = Math.abs(other.lane - d.lane);
    const next = Math.abs(other.lane - d.lane - clamp(newLane - d.lane, -dt * LANE_SPEED, dt * LANE_SPEED));
    if ((next < gap && next < d.pose.bounds.width + other.pose.bounds.width + .22) || Math.abs(other.lane - newLane) < 2.05) {
      d.targetLane = d.lane;
      break;
    }
  }
  if (ahead) {
    const gap = ahead.meters - d.meters - (narrowTurn ? 9.5 : 6.5);
    target = Math.min(target, Math.max(0, ahead.speed + Math.min(gap * 1.55, Math.sqrt(13 * Math.max(0, gap)))));
  }
  if (field && (event.points || q.half < 2.4)) {
    const aheadPoint = coursePoint(course, d.meters + Math.max(7, d.speed * 0.55), d.ahead);
    const usable = (offset) =>
      field(aheadPoint.x + aheadPoint.uy * offset, aheadPoint.y - aheadPoint.ux * offset, q, event);
    if (!usable(d.targetLane)) {
      const choice = [
        -2, 2, -5, 5, -9, 9, -13, 13, -17, 17, -21, 21, -26, 26, -32, 32, -38, 38, -46, 46,
      ].find(usable);
      d.blocked = choice === undefined;
      if (d.blocked) target = 0;
      else {
        d.targetLane = choice;
        target *= 0.8;
      }
    } else d.blocked = false;
  }
  const previousLane = d.lane;
  d.lane += clamp(d.targetLane - d.lane, -dt * LANE_SPEED, dt * LANE_SPEED);
  // 名路的车手仍有各自的跑法，对手的加速和极速也受真车限制。代驾沿用演出节奏。
  const accel = event.elite
    ? (d === race.auto ? push(d, target) : Math.min(push(d, target), pull(d, race)))
    : event.leg ? 5.7 + d.factor : pull(d, race);
  d.speed += clamp(target - d.speed, -dt * 9, dt * accel);
  let delta = d.speed * dt;
  // 弯道留距由上面的目标速度控制。仅在实际车身将重叠时限制位移，避免刚入弯就把并排车刹停。
  if (ahead && ahead.meters > d.meters && Math.abs(ahead.lane - d.lane) < d.pose.bounds.width + ahead.pose.bounds.width + .1) {
    delta = Math.min(delta, Math.max(0, ahead.meters - d.meters - d.pose.bounds.length - ahead.pose.bounds.length - .25));
    d.speed = delta / dt;
  }
  if (d.meters + delta >= course.length)
    d.finish = rivalTime(race) + Math.max(0, (course.length - d.meters) / Math.max(0.01, d.speed));
  d.meters = Math.min(course.length, d.meters + delta);
  const pose = coursePoint(course, d.meters, d.nextPose);
  pose.bounds = bounds[d.model];
  pose.x += pose.uy * d.lane;
  pose.y -= pose.ux * d.lane;
  // 环赛交叉口和窄弯要按车身间距让行，单纯比较赛道里程会漏掉另一圈的车。
  if (d.pose && !d.finish && overlapsTraffic(d, pose, bodies, manualCar)) {
    const center = coursePoint(course, d.meters, d.center);
    let clear = false;
    // 避碰也遵守换道速度。直接试道路另一侧会让车一帧跳过中线，穿过中间的车。
    const move = dt * LANE_SPEED;
    for (const side of [previousLane, Math.max(-width, previousLane - move), Math.min(width, previousLane + move)]) {
      if (Math.abs(side - previousLane) > move + 1e-6) continue;
      pose.x = center.x + pose.uy * side;
      pose.y = center.y - pose.ux * side;
      if (!overlapsTraffic(d, pose, bodies, manualCar)) {
        d.lane = side;
        clear = true;
        break;
      }
    }
    if (!clear) {
      const other = d.stopped > 1 && overlapsTraffic(d, pose, bodies, manualCar);
      if (other) behindOf(d, other).yield = 0.5;
      d.meters -= delta;
      d.speed = 0;
      Object.assign(pose, d.pose);
      d.lane = previousLane;
    }
  }
  d.previous = d.pose;
  d.nextPose = d.pose || {};
  d.pose = pose;
  d.stopped = d.speed < 0.3 ? d.stopped + dt : 0;
  // 停稳就算离场。短暂保留车身渐隐，不挡下一圈的路。
  if (d.out && d.speed < .5) {
    d.finish = Infinity;
    d.parkedAt = rivalTime(race);
  }
  finishView(d, speedBefore, xBefore, yBefore, dt);
  d.maxStopped = Math.max(d.maxStopped, d.stopped);
}

export class Race {
  /** 杯赛限车：不合规矩的对手换成同级里合适的车，不够就再往低一级找，尽量不重样。 */
  only(fits) {
    const pool = eligibleRivals(this.event, fits);
    if (!pool.length) return;
    for (const d of this.ai) {
      if (fits(d.model)) continue;
      const times = (id) => this.grid.filter((o) => o.model === id).length;
      d.model = pool.reduce((a, b) => (times(b) < times(a) ? b : a));
      d.pose.bounds = bounds[d.model];
    }
  }
  /** 普通赛事的对手整体开多快。 */
  get tempo() {
    return tempo(this.strength, this.level, this.event.class) * this.calm;
  }
  /** 极光：到这里为止的平均亮度。 */
  get glow() {
    return this.score / Math.max(1, this.lastProgress);
  }
  /** 倒带之后重新对准下一个检查点。 */
  aim() {
    if (this.next < this.checks.length) this.gate = coursePoint(this.course, this.checks[this.next]);
  }
  playerView(roads, offset) { playerView(this, roads, offset); }
  /** 对手的显示位置，刹车灯和环境反射也看这里。 */
  rivalView(d, roads, offset) { return rivalView(d, this, roads, offset); }
  // 普通赛事每隔一个物理步推进，冲线演出每步推进。位置要对准玩家画面所处的时刻。
  viewOffset(remainder, step) {
    if (this.phase === 'grid') return 0;
    return (this.phase === 'result' ? 0 : this.pendingTime) + remainder - step;
  }
  /** 冲线后的慢镜头里对手接着往前开。 */
  coast(dt) {
    for (const d of this.ai) advanceDriver(d, this, dt, null, this.grid, this.auto);
    this.coastTime += dt;
  }
  /** 追车：自己排在线上，对手按先后已经走了。改了对手强度要重摆一次。 */
  stage() {
    for (const d of this.ai) Object.assign(d, {
      meters: 9, speed: 0, finish: 0, brake: 0, brakeHold: 0, viewYaw: null, viewStep: 0,
      lane: d.preference * Math.min(1.7, d.pose.half * 0.5),
    });
    this.auto.meters = 0;
    Object.assign(this.auto.pose, coursePoint(this.course, 0));
    this.rolled = undefined;
    this.head(-COUNT);
  }
  head(to) {
    lead(this, to, (d, dt) => advanceDriver(d, this, dt, null, []));
    this.rank = 1 + this.ai.filter((d) => d.meters > this.auto.meters).length;
  }
  rescue(car) {
    const route = this.course, meters = this.next ? this.checks[this.next - 1] : 0, safe = coursePoint(route, meters);
    car.reset?.(safe.x, safe.y, Math.atan2(safe.ux, safe.uy));
    this.auto.meters = route.progress = meters;
    this.auto.speed = this.auto.lane = this.missed = 0;
    this.auto.viewStep = 0;
    this.auto.viewYaw = null;
    this.viewAt = this.viewPlayer = null;
    Object.assign(this.auto.pose, safe, { x: car.x, y: car.y });
    route.index = safe.index;
  }
  constructor(
    event,
    course,
    grade = 'D',
    setting = 'normal',
    ghost = null,
    playerModel = { A: 'gt', S: 'super' }[grade] || grade,
  ) {
    const size = event.elite ? event.rivals.length : { road: 6, circuit: 5, cross: 3, duel: 1 }[event.type] || 0;
    this.event = event;
    this.course = course;
    this.elapsed = 0;
    this.coastTime = 0;
    this.pendingTime = 0;
    // 追逐赛的先行车辆从 -COUNT 排到发车时刻，倒计时要和它们使用同一个起点。
    this.count = event.rule === 'catch' ? COUNT : 3;
    // grid：赛前镜头，按下出发才开始倒数。
    this.phase = 'countdown';
    this.rewound = false;
    this.closing = false;
    this.lastProgress = 0;
    this.next = 0;
    this.missed = 0;
    this.rank = 1;
    this.medal = 0;
    this.success = false;
    this.brightness = 0;
    this.ghost = ghost;
    this.trace = { step: 2, points: [0, 0] };
    this.score = 0;
    // 开赛时定下来，途中改设置不算。
    this.hard = setting === 'hard' && size > 0;
    this.level = setting;
    /** 本周天气让对手慢多少（week.js 的 pace）。 */
    this.calm = 1;
    this.strength = event.special ? 1 : { D: 0.73, C: 0.88, B: 1, A: 1.12, S: 1.2 }[grade] || 1;
    const playerSlot = Math.floor((size + 1) * 0.65);
    const grid = (slot) => (Math.floor(size / 2) - Math.floor(slot / 2)) * 8 + (slot % 2 ? 0 : 2);
    const place = (d, slot, model) => {
      d.model = model;
      d.meters = size ? grid(slot) : 0;
      d.pose = coursePoint(course, d.meters);
      d.pose.bounds = bounds[model];
      d.preference = slot % 2 ? 1 : -1;
      d.lane = size ? (slot % 2 ? 1 : -1) * Math.min(2.3, d.pose.half * 0.59) : 0;
      d.pose.x += d.pose.uy * d.lane;
      d.pose.y -= d.pose.ux * d.lane;
      return d;
    };
    const models = rivalModels(event, size, playerModel);
    this.ai = Array.from({ length: size }, (_, i) => {
      const factor = !event.elite && !event.leg ? paceOf(event, i, setting) :
        (0.98 + (i % 2) * 0.008 + Math.floor(i / 2) * 0.024) * (difficulty[setting] || difficulty.normal);
      return place(driver(i, 0, factor), i < playerSlot ? i : i + 1, models[i]);
    });
    this.chase = event.special === 'horses' || event.special === 'plane';
    this.fieldSize = size + (this.chase ? 2 : 1);
    this.rank = size ? playerSlot + 1 : this.fieldSize;
    this.auto = place(driver(7, 0, 1.18 + 0.035 * 'DCBAS'.indexOf(grade)), playerSlot, playerModel);
    this.grid = [...this.ai, this.auto];
    if (event.elite) crew(this);
    if (event.rule === 'catch') this.stage();
    this.checks = [];
    const spacing = event.points ? 0 : Math.max(320, Math.min(1300, course.length / 10));
    if (event.points)
      for (let i = 0; i < course.parts.length; i++) {
        const part = course.parts[i];
        if ((i + 1) % event.gateStep === 0 || i === course.parts.length - 1)
          this.checks.push(part.start + part.len);
      }
    else {
      for (let s = spacing; s < course.length - 70; s += spacing) this.checks.push(s);
      this.checks.push(course.length);
    }
    this.gate = coursePoint(course, this.checks[0]);
    this.limit = event.special === 'sunset' ? 342 : event.medals[0];
    this.horseSpeed = this.horseFrequency = this.gallop = 0;
    this.rival = this.chase ? (event.special === 'plane' ? 99 : 23) : 0;
    this.radius = event.points ? 45 : 17;
    this.barrier = 0;
    this.flow = 14;
    this.closures = [];
    for (let at = FIRST; at < course.length - 15; at += 430) this.closures.push(at);
    this.closesAt = 0;
    this.lavaFill = 0;
    this.lavaFront = 13;
    this.stormWidth = 25;
    this.stormDensity = 0;
    this.sunAltitude = 13;
  }
  horseStep(dt, pace) {
    this.horseSpeed = pace;
    this.horseFrequency = pace / strideLength(true, pace);
    this.gallop += dt * this.horseFrequency;
  }
  step(dt, car, { autopilot = false, field, combo = 0 } = {}) {
    if (this.phase === 'result' || this.phase === 'grid') return;
    if (this.phase === 'countdown') {
      this.count -= dt;
      if (this.event.rule === 'catch') this.head(-Math.max(0, this.count));
      if (this.count > 0) {
        if (this.event.special === 'horses' && this.count < 1) this.horseStep(dt,horseStartSpeed*(1-this.count));
        return;
      }
      this.phase = 'running';
    }
    const route = this.course,
      e = this.event;
    // 手动玩家的姿态会在 Motion.beginView() 中插值，显示时与对手取同一帧。
    this.viewer = autopilot ? null : car;
    if (!autopilot) {
      this.auto.viewStep = 0;
      const center = coursePoint(route, route.progress, this.auto.center);
      this.auto.meters = route.progress;
      this.auto.lane = (car.x - center.x) * center.uy - (car.y - center.y) * center.ux;
      this.auto.speed = Math.abs(car.speed);
      Object.assign(this.auto.pose, {
        x: car.x,
        y: car.y,
        ux: Math.sin(car.heading),
        uy: Math.cos(car.heading),
      });
    }
    // 手动车已进入对手占据的空间时，由接触响应推离，避免对手横跳到另一条车道。
    for (const rival of this.ai) advanceDriver(rival, this, dt, field, this.grid, autopilot ? null : this.auto);
    if (autopilot) {
      advanceDriver(this.auto, this, dt, field, this.ai);
      const { pose, speed } = this.auto;
      if (pose) {
        car.x = pose.x;
        car.y = pose.y;
        car.heading = Math.atan2(pose.ux, pose.uy);
        car.speed = speed;
        car.vx = pose.ux * speed;
        car.vy = pose.uy * speed;
        if (e.special === 'aurora') {
          // 自动驾驶在冰面交替摆尾，连段与手动车共用侧滑角判定。
          const yaw = Math.sin(this.elapsed * 0.85) * 0.36 * Math.min(1, speed / 18);
          car.heading += yaw;
          car.slip = Math.abs(Math.sin(yaw));
        } else car.slip = 0;
      }
    }
    // Esc 提前结束倒带时保留暂停位置，恢复行驶后每秒收回最多一个赛事步。
    if (this.rewindLead) {
      this.rewindLead = Math.max(0, this.rewindLead - dt / 30);
      for (const d of this.grid) if (d.viewStep && !d.finish) d.viewEnd += d.speed * this.rewindLead;
    }
    this.elapsed += dt;
    const offset = follow(route, car.x, car.y);
    const progress = route.progress;
    if (!this.closing && route.length - progress < Math.min(800, route.length * 0.2)) this.closing = true;
    this.rank = 1;
    for (const d of this.ai) if ((d.finish && !d.out) || d.meters > progress + 1) this.rank++;
    if (e.type === 'rally' && this.trace.points.length / 2 <= this.elapsed / this.trace.step) {
      if (this.trace.points.length >= 960) {
        this.trace.points = this.trace.points.filter((_, i) => i % 4 < 2);
        this.trace.step *= 2;
      }
      const q = coursePoint(route, progress);
      this.trace.points.push(
        Math.round(progress),
        Math.round(((car.x - q.x) * q.uy - (car.y - q.y) * q.ux) * 10),
      );
    }
    const distance = Math.hypot(car.x - this.gate.x, car.y - this.gate.y);
    if (!autopilot) {
      for (const d of this.ai) {
        if (d.finish || !bodyOverlap(this.auto.pose, d.pose)) continue;
        if (car.ground && route.parts[d.pose.index]?.s.otherLevel) {
          const level = rivalLevel(route, d.pose.index, d.meters, car.ground);
          if (car.h > level + garage[d.model].height || level > car.h + garage[this.auto.model].height) continue;
        }
        const dx = car.x - d.pose.x,
          dy = car.y - d.pose.y;
        const side = dx * d.pose.uy - dy * d.pose.ux,
          front = dx * d.pose.ux + dy * d.pose.uy;
        const a = Math.abs(this.auto.pose.ux * d.pose.uy - this.auto.pose.uy * d.pose.ux);
        const b = Math.abs(this.auto.pose.ux * d.pose.ux + this.auto.pose.uy * d.pose.uy);
        const across =
          d.pose.bounds.width +
          this.auto.pose.bounds.width * b +
          this.auto.pose.bounds.length * a -
          Math.abs(side);
        const along =
          d.pose.bounds.length +
          this.auto.pose.bounds.length * b +
          this.auto.pose.bounds.width * a -
          Math.abs(front);
        const lateral = across < along;
        const push = lateral
          ? Math.sign(side || 1) * (across + 0.01)
          : Math.sign(front || -1) * (along + 0.01);
        // 和路遇一样，按碰撞面法线方向的相对速度算冲击。轻擦仍算碰车，但不断连段。
        const nx = lateral ? d.pose.uy : d.pose.ux, ny = lateral ? -d.pose.ux : d.pose.uy;
        const slide = lateral && d.previous && dt > 0
          ? ((d.pose.x - d.previous.x) * nx + (d.pose.y - d.previous.y) * ny) / dt : 0;
        const closing = Math.sign(push) * ((lateral ? clamp(slide, -LANE_SPEED, LANE_SPEED) : d.speed) - car.vx * nx - car.vy * ny);
        vehicleHit(car, d.pose, closing);
        car.x += push * nx;
        car.y += push * ny;
        this.auto.pose.x = car.x;
        this.auto.pose.y = car.y;
        const drag = 0.94 ** (dt * 90);
        car.vx *= drag;
        car.vy *= drag;
        car.impact = Math.max(car.impact || 0, clamp(closing / 9, 0.2, 1));
        d.speed *= 0.98 ** (dt * 90);
      }
    }
    const previous = this.next ? this.checks[this.next - 1] : 0;
    const finish = this.next === this.checks.length - 1;
    const plane = (car.x - this.gate.x) * this.gate.ux + (car.y - this.gate.y) * this.gate.uy;
    if (
      distance < this.radius &&
      (!finish || plane >= -0.001) &&
      (e.points || progress > this.checks[this.next] - this.radius - 8)
    ) {
      this.next++;
      this.missed = 0;
      if (this.next < this.checks.length) this.gate = coursePoint(route, this.checks[this.next]);
    } else if (progress > this.checks[this.next] + this.radius || offset > (e.points ? 110 : 23))
      this.missed += dt;
    else this.missed = 0;
    if (this.missed > 7 || offset > (e.points ? 250 : 95)) {
      this.rescue(car);
    }
    const t = this.elapsed / this.limit;
    if (this.chase) {
      const lead = this.rival - progress;
      const cruise = e.special === 'horses' ? 20 : 24;
      const desired =
        e.special === 'horses'
          ? 28 + 6 * Math.sin(this.elapsed * 0.09)
          : 72 + 78 * Math.cos(this.elapsed * 0.085);
      const speed = clamp(
        this.auto.speed + (desired - lead) * 0.5,
        e.special === 'horses' ? horseStartSpeed : cruise * 0.62,
        e.special === 'horses' ? 40 : cruise * 1.65,
      );
      const sprint = e.special === 'horses' ? 0.955 : 0.85;
      const finishRun = clamp((progress / route.length - sprint) / 0.025, 0, 1);
      const pace = speed + (cruise - speed) * finishRun;
      this.rival = Math.min(route.length, this.rival + dt * pace);
      if (e.special === 'horses') this.horseStep(dt,pace);
      this.rank = progress < this.rival ? 2 : 1;
    }
    if (e.special === 'aurora') {
      this.brightness = clamp(0.095 + Math.pow(Math.max(0, combo - 1), 1.35) * 0.42, 0.055, 1);
      this.score += this.brightness * Math.max(0, progress - (this.lastProgress || 0));
      this.lastProgress = progress;
    }
    if (e.special === 'lava' && this.barrier < this.closures.length) {
      const gap = this.closures[this.barrier] - progress;
      if (!this.closesAt && gap < 175) this.closesAt = this.elapsed + (this.flow = GRACE[Math.min(this.barrier, 1)] + Math.max(0, gap) / 19);
      this.lavaFill = this.closesAt ? clamp(1 - (this.closesAt - this.elapsed) / this.flow, 0, 1) : 0;
      this.lavaFront = 13 - this.lavaFill * 20;
      if (gap < -6) {
        this.barrier++;
        this.closesAt = 0;
      }
    }
    if (e.special === 'storm') {
      this.stormDensity = clamp(Math.max(t, progress / route.length), 0, 1);
      this.stormWidth = 25 - 18 * this.stormDensity;
    }
    if (e.special === 'sunset') this.sunAltitude = 13 * Math.max(0, 1 - this.elapsed / this.limit);
    const lost =
      (e.rule === 'out' && cutLine(this, progress)) ||
      (['plane', 'horses'].includes(e.special) &&
        this.rival >= route.length &&
        this.next < this.checks.length) ||
      (e.special === 'lava' &&
        this.barrier < this.closures.length &&
        ((this.closesAt > 0 && this.elapsed > this.closesAt) ||
          (Math.abs(this.closures[this.barrier] - progress) < 2.8 &&
            -this.auto.lane > this.lavaFront + 0.4))) ||
      (e.special === 'sunset' && this.elapsed >= this.limit) ||
      (e.special === 'storm' && (t >= 1 || offset > this.stormWidth));
    if (lost || this.next === this.checks.length) {
      // 成绩精确到过线瞬间，车阵已经走完这一整步，继续滑行要从步尾接上。
      this.coastStart = this.elapsed;
      if (!lost && autopilot && this.auto.finish) this.elapsed = this.auto.finish;
      if (!lost && !autopilot && this.prev && plane >= 0) {
        const oldPlane =
          (this.prev.x - this.gate.x) * this.gate.ux + (this.prev.y - this.gate.y) * this.gate.uy;
        if (oldPlane < 0) this.elapsed -= (dt * plane) / (plane - oldPlane);
      }
      if (!lost) this.rank = 1 + this.ai.filter((d) => d.finish && d.finish < this.elapsed).length;
      this.phase = 'result';
      this.dropout = lost && e.rule === 'out';
      this.success = !lost;
      if (e.intro && this.rank > 1) this.success = false;
      this.medal = !this.success ? 0
        : e.special === 'aurora' ? 1 + GLOW.filter((n) => this.glow >= n).length
        : e.medals.filter((n) => this.elapsed <= n).length;
    }
    this.prev = { x: car.x, y: car.y };
  }
  ghostPoint(offset = 0) {
    if (!this.ghost) return null;
    const { step, points } = this.ghost,
      t = Math.max(0, this.elapsed + (this.phase === 'running' ? offset : 0)) / step,
      i = Math.floor(t) * 2;
    if (!points || i + 3 >= points.length) return null;
    const f = t % 1,
      q = coursePoint(this.course, points[i] + (points[i + 2] - points[i]) * f);
    const side = (points[i + 1] + (points[i + 3] - points[i + 1]) * f) * 0.1;
    q.x += q.uy * side;
    q.y -= q.ux * side;
    return q;
  }
}
