// 只用真实固定步，复位瞬间与下一物理步分别验收。无需画布、GPU 和外部数据。
import { rewinder } from '../../src/game/rewind.js';
import { cars, events, Race, buildCourse, motion, plain, STEP, OX, OY } from './island.mjs';

let checks = 0, failed = 0;
function check(ok, name) {
  checks++;
  if (ok) return;
  failed++;
  if (failed <= 18) console.error('不过 ' + name);
  process.exitCode = 1;
}
const combo = { points: 0, restore(data) { Object.assign(this, data); } };
const ids = process.argv.includes('--all') ? Object.keys(cars) : ['rx7','civic','raid'];
let maxJump = 0, maxSteer = 0, maxDiff = 0, air = 0, reverse = 0;
for (const id of ids) {
  const car = motion(plain(0), id);
  for (const mode of ['前进', '倒车', '跳台']) {
    const tape = rewinder();
    car.reset(OX, OY, Math.PI - .05);
    car.settle(OX, OY, Math.PI - .05, mode === '倒车' ? 0 : 15);
    const input = mode === '倒车'
      ? { gas: 0, brake: 1, steer: -.15, analog: true }
      : { gas: .38, brake: 0, steer: mode === '跳台' ? 0 : .42, analog: true };
    for (let i = 0; i < 180; i++) {
      if (mode === '跳台' && i === 132) car.vz = 10;
      car.step(STEP, input);
      combo.points = i;
      tape.record(STEP, car, null, combo);
    }
    const label = id + ' ' + mode;
    check(tape.start(car, null, combo), label + ' 可用');
    for (let i = 0; i < 5; i++) tape.play(.04, true, car);
    const { x, y, h, steer, speed, vx, vy, vz, heading } = car;
    const back = tape.back;
    tape.finish(car, null, combo);
    const jump = Math.hypot(x - car.x, y - car.y, h - car.h), error = Math.abs(car.steer - steer);
    const delta = Math.hypot(vx - car.vx, vy - car.vy, vz - car.vz);
    maxJump = Math.max(maxJump, jump);
    maxSteer = Math.max(maxSteer, error);
    maxDiff = Math.max(maxDiff, Math.abs(speed - car.speed));
    check(jump < .015 && Math.abs(Math.sin(car.heading - heading)) < .003, label + ' 松开瞬移 ' + jump.toFixed(3) + ' m');
    check(error < .001 && Math.abs(car.core.controls.steer + steer) < .001, label + ' 方向盘归零 ' + error.toFixed(4));
    check(delta < .02 && Math.abs(car.speed - speed) < .09, label + ' 速度中断 ' + speed.toFixed(2) + ' → ' + car.speed.toFixed(2));
    check(!tape.on && back > .3 && combo.points < 165, label + ' 同步连段');
    if (mode === '倒车') {
      check(car.speed < -.4 && car.core.tel.gear === -1 && car.driver.st.reverse, label + ' 已回到倒挡');
      check(car.core.wheels.every(w => w.omega < 0), label + ' 轮速方向');
    }
    if (mode === '跳台') {
      check(car.air && car.h > 1 && car.core.tel.grounded === 0, label + ' 半空不贴地');
      check(Math.hypot(car.bank[0] - x, car.bank[1] - y) > 1, label + ' 保留最后一处安全落脚点');
    }
    car.step(STEP, input);
    check(Math.hypot(car.x - x, car.y - y, car.h - h) < Math.hypot(vx, vy, vz) * STEP + .06, label + ' 首步位置连续');
    if (mode === '倒车') {
      if (car.speed < -.4 && car.core.tel.gear === -1) reverse++;
      check(car.speed < -.4 && car.core.tel.gear === -1, label + ' 仍能倒车');
    }
    if (mode === '跳台') {
      if (car.air && car.h > 1) air++;
      check(car.air && car.h > 1, label + ' 首步保持抛物线');
    }
  }
}

// 同一段录制在不同显示频率短按倒带，应落在同一位置，无整帧的超调。
const car = motion(plain(0), 'rx7');
car.reset(OX, OY, 0);
const points = [];
for (const hz of [12, 15, 20, 24, 30, 60, 90, 120, 144]) {
  const tape = rewinder();
  const route = { parts: Array.from({ length: 180 }, (_, start) => ({ start })), index: 0, progress: 0 };
  for (let i = 0; i < 360; i++) {
    car.settle(OX, OY + i * .5, 0, 30);
    route.progress = car.y - OY;
    route.index = Math.floor(route.progress);
    tape.record(STEP, car, null, combo, route);
  }
  check(tape.start(car, null, combo, route), hz + ' Hz 倒带开始');
  const from = car.y;
  tape.play(1 / hz, false, car);
  check(Math.abs(from - car.y - 30 * 1.76 / hz) < .001, hz + ' Hz 起始帧没有先跳回上一格');
  check(Math.abs(route.progress - (car.y - OY)) < .001 && route.index === Math.floor(route.progress), hz + ' Hz 导航随车倒退');
  for (let i = 0; i < 2 * hz && !tape.play(1 / hz, false, car); i++) {}
  points.push(car.y);
  check(Math.abs(tape.back - 2.5) < 1e-6, hz + ' Hz 点按倒带 ' + tape.back);
  tape.finish(car, null, combo);
  check(Math.abs(route.progress - (from - OY - 75)) < .001, hz + ' Hz 精确从按下处回退 75 米');
  tape.clear();
  check(!tape.ready && !tape.on && !tape.left && !tape.back && !tape.start(), '清历史不留旧游标');
}
const spread = Math.max(...points) - Math.min(...points);
check(spread < .001, '点按落点差 ' + spread.toFixed(3) + ' m');

// 30 m/s 下改道后继续开 1 秒，再倒回 2.5 秒。旧导航不能随倒带重写，新游标回到改道处。
for (const hz of [12, 60, 144]) for (const mode of ['改道', '取消', '立即改道', '倒放改道', '重新选择']) {
  const make = () => ({ progress: 0, index: 0, parts: Array.from({ length: 200 }, (_, start) => ({ start })) });
  const previous = make(), next = make(), tape = rewinder();
  let active = previous, frozen = 0;
  function change() {
    frozen = previous.progress;
    active = mode === '取消' ? null : next;
    tape.navigate(active);
  }
  car.reset(OX, OY, 0);
  for (let i = 0; i < 300; i++) {
    if (i === 240 && !['立即改道', '倒放改道'].includes(mode)) change();
    car.y = OY + i * .5;
    if (active) {
      active.progress = (i - (active === next ? 240 : 0)) * .5;
      active.index = Math.floor(active.progress);
    }
    tape.record(STEP, car, null, combo, active);
  }
  if (mode === '立即改道') change();
  if (mode === '重新选择') {
    active = previous;
    tape.navigate(active);
  }
  tape.start(car, null, combo, active);
  for (let i = 0; i < 2 * hz; i++) {
    if (i === 2 && mode === '倒放改道') change();
    if (tape.play(1 / hz, false, car)) break;
  }
  tape.finish(car, null, combo);
  const label = hz + ' Hz ' + mode;
  check(previous.progress === frozen, label + ' 旧导航游标被改写');
  check(active !== next || next.progress === 0 && next.index === 0, label + ' 新导航未退到起点');
  check(Math.abs(car.y - OY - 74.5) < .001, label + ' 倒放距离被改道截断');
}

const event = { ...events.events.find(e => e.type === 'road' && !e.rule && !e.special && !e.elite),
  points: [[OX, OY], [OX, OY + 2500]], gateStep: 1 };
// 赛事每两步才推进。录制帧、按键帧都可能落在两次推进之间。
for (const first of [0, 1]) for (const end of [158, 159]) {
  const e = { ...events.events.find(e => e.id === 'duel-01'), points: event.points, gateStep: 1, leg: 1 };
  const r = new Race(e, buildCourse(null, e)), d = r.ai[0], tape = rewinder();
  r.phase = 'running';
  r.strength = 1;
  Object.assign(d, { meters: 50, speed: 40, factor: 40 / 30 });
  car.reset(OX, OY, 0);
  for (let i = 0; i <= end; i++) {
    if (i) r.pendingTime += STEP;
    if (r.pendingTime >= 2 * STEP) {
      r.step(r.pendingTime, car);
      r.pendingTime = 0;
    }
    if (i >= first) tape.record(STEP, car, r, combo);
  }
  const y = r.rivalView(d, null, r.viewOffset(0, STEP)).y;
  r.rivalView(d);
  check(tape.start(car, r, combo), '高速倒带有录制帧');
  tape.play(1 / 240, false, car, r);
  const paused = r.rivalView(d, null, 0).y;
  check(Math.abs(y - paused - 40 * 1.76 / 240) < .01, '240 Hz 按下倒带首帧从画面位置后退');
  // 按 Esc 可以在最短倒带时间前结束。暂停重绘和恢复第一步不能吞掉剩余的半步补偿。
  tape.finish(car, r, combo);
  const frozen = r.viewOffset(0, STEP);
  check(r.rivalView(d, null, frozen).y === paused, 'Esc 中断倒带时对手位置不跳');
  r.step(2 * STEP, car);
  const moved = r.rivalView(d, null, frozen).y - paused;
  check(Math.abs(moved - 40 * STEP) < .01, '提前结束倒带后继续平稳前进');
}

// 六台对手同场。松开时保留预览的计时、路线里程和全部对手的位置。
const race = new Race(event, buildCourse(null, event)), raceTape = rewinder();
race.phase = 'running';
car.reset(OX + 6, OY, 0);
car.settle(OX + 6, OY, 0, 14);
for (let i = 0; i < 360; i++) {
  car.step(STEP, { gas: .44, brake: 0, steer: 0 });
  race.step(STEP, car);
  raceTape.record(STEP, car, race, combo);
}
check(race.ai.length === 6 && raceTape.start(car, race, combo), '六台对手同场');
race.pendingTime = STEP;
raceTape.play(.143, true, car, race);
const elapsed = race.elapsed, progress = race.course.progress;
const ghost = race.ai.map(d => ({ x: d.pose.x, y: d.pose.y, meters: d.meters }));
raceTape.finish(car, race, combo);
check(race.rewound && race.prev == null, '赛事标记倒带且不沿用未来位置');
check(race.pendingTime === 0 && race.ai.every((d, i) => {
  const p = race.rivalView(d, null, race.viewOffset(0, STEP));
  return Math.hypot(p.x - ghost[i].x, p.y - ghost[i].y) < .001;
}), '松开倒带不复用倒带前的半步位移');
const warp = Math.max(...race.ai.map((d, i) => Math.hypot(d.pose.x - ghost[i].x, d.pose.y - ghost[i].y)));
check(Math.abs(elapsed - race.elapsed) < .0001 && Math.abs(progress - race.course.progress) < .001, '计时或路线跳变 ' + (elapsed - race.elapsed));
check(warp < .001 && race.ai.every((d, i) => Math.abs(d.meters - ghost[i].meters) < .001), '松开时对手移位 ' + warp + ' m');
race.pendingTime = STEP;
check(race.ai.every((d, i) => {
  const p = race.rivalView(d, null, race.viewOffset(STEP / 2, STEP));
  return Math.abs(p.y - ghost[i].y - d.speed * STEP / 2) < .001;
}), '倒带松手后第一帧正偏移即跟上车速');
race.pendingTime = 0;
car.step(STEP, { gas: .44, brake: 0, steer: 0 });
race.step(STEP, car);
check(Math.abs(race.elapsed - elapsed - STEP) < .0001 && race.ai.every(d => Number.isFinite(d.pose.x + d.pose.y + d.meters)), '恢复赛事后计时连续');

// 预览和松开倒带时，马群位置、步频、蹄子相位共同回退。
const derby = { ...events.events.find(e=>e.special==='horses'), points:event.points };
const horses = new Race(derby,buildCourse(null,derby)), ride = rewinder();
horses.phase = 'running';
car.reset(OX,OY,0);
car.settle(OX,OY,0,18);
for (let i=0; i<360; i++) {
  car.step(STEP,{ gas:.54,brake:0,steer:0 });
  horses.step(STEP,car);
  ride.record(STEP,car,horses,combo);
}
const gallop = horses.gallop;
check(ride.start(car,horses,combo),'马群赛允许倒带');
ride.play(.15,true,car,horses);
const stride = horses.gallop, paceAt = horses.horseFrequency, position = horses.rival;
check(gallop>stride && stride>0 && paceAt>0,'马群赛倒带预览需要回退蹄相');
ride.finish(car,horses,combo);
check(horses.gallop===stride && horses.horseFrequency===paceAt && horses.rival===position,'倒带松开时马群跳帧');
horses.step(STEP,car);
check(Math.abs(horses.gallop-stride-STEP*horses.horseFrequency)<1e-6,'倒带后步频不连续');

// 连续短门让一次倒带跨过多个检查点。按着倒带时检查点、提示箭头、对手和进度要一致。
const gates = { ...event, points: Array.from({ length: 41 }, (_, i) => [OX, OY + i * 50]) };
const turn = { ...event, points: Array.from({ length: 41 }, (_, i) => [OX + 10 * Math.max(0, i - 1), OY + i * 25]) };
let autoStep = 0, headingStep = 0;
for (const [e, autopilot, label] of [[gates, false, '手动比赛'], [gates, true, '赛事代驾'], [turn, true, '弯中代驾']]) {
  const r = new Race(e, buildCourse(null, e)), tape = rewinder();
  r.phase = 'running';
  car.reset(OX + 6, OY, 0);
  car.settle(OX + 6, OY, 0, 18);
  function advance() {
    if (!autopilot) car.step(STEP, { gas: .6, brake: 0, steer: 0 });
    r.step(STEP, car, { autopilot });
  }
  for (let i = 0; i < 720; i++) {
    advance();
    tape.record(STEP, car, r, combo);
  }
  const past = r.next;
  check(tape.start(car, r, combo), label + ' 能开始倒带');
  tape.play(1.147, true, car, r);
  const { next, gate, course } = r, { x, y, heading } = car;
  check(next < past && Math.abs(gate.y - e.points[next + 1][1]) < .001, label + ' 预览门架和箭头未跟上');
  const part = course.parts[course.index];
  check(part.start <= course.progress && course.progress < part.start + part.len, label + ' 路段游标未跟上');
  check(Math.abs(r.auto.meters - course.progress) < 1, label + ' 车阵中的玩家仍在倒带前');
  tape.finish(car, r, combo);
  headingStep = Math.max(headingStep, Math.abs(car.heading - heading));
  check(headingStep < .001, label + ' 松开时车头转向 ' + headingStep);
  check(r.next === next && r.gate.y === gate.y, label + ' 松开时检查点跳变');
  advance();
  const moved = Math.hypot(car.x - x, car.y - y);
  if (autopilot && e === gates) autoStep = moved;
  check(Math.abs(moved - car.speed * STEP) < .08, label + ' 松开后第一步位移 ' + moved);
}

{
  const r = new Race(event, buildCourse(null, event));
  r.phase = 'running';
  for (let i = 0; i < 600; i++) r.step(2 * STEP, car, { autopilot: true });
  r.rescue(car);
  check(!r.auto.viewStep && [-STEP, 0, STEP].every(offset => {
    const p = r.rivalView(r.auto, null, offset);
    return Math.hypot(p.x - car.x, p.y - car.y) < .001;
  }), '赛事代驾复位后不向旧位置插值');
}

// 触发 250 米脱离赛道救援。在 60 Hz 倒过此刻，不能把车放在两地间从没开过的地方。
const rescued = new Race(gates, buildCourse(null, gates)), rescueTape = rewinder();
rescued.phase = 'running';
car.reset(OX + 248, OY, Math.PI / 2);
car.settle(OX + 248, OY, Math.PI / 2, 10);
for (let i = 0; i < 102; i++) {
  car.step(STEP, { gas: .35, brake: 0, steer: 0 });
  rescued.step(STEP, car);
  rescueTape.record(STEP, car, rescued, combo);
}
check(Math.abs(car.x - OX) < 1 && rescueTape.start(car, rescued, combo), '脱离赛道救援后可倒带');
let across = false;
for (let i = 0; i < 70; i++) {
  rescueTape.play(STEP, true, car, rescued);
  if (car.x - OX > 1) { across = true; break; }
}
rescueTape.finish(car, rescued, combo);
check(across && car.x - OX >= 248 && car.x - OX < 250, '跨越救援时只在真实经过的位置落地');

const rally = { ...event, type: 'rally', medals: [1800, 1500, 1200] };
const long = new Race(rally, buildCourse(null, rally)), longTape = rewinder();
long.elapsed = 958;
long.phase = 'running';
long.trace.points = Array(960).fill(0);
car.reset(OX, OY, 0);
for (let i = 0; i < 180; i++) {
  long.step(STEP, car);
  longTape.record(STEP, car, long, combo);
}
check(long.trace.step === 4 && longTape.start(car, long, combo), '跨过第 960 秒抽稀轨迹');
longTape.play(1, false, car, long);
longTape.finish(car, long, combo);
check(long.elapsed < 960 && long.trace.points.length === 480, '长赛倒带后不保留未来幽灵位置');

// 在离开最后一处干地后再开始倒带，深水熄火应能退回旧岸。
const shore = plain(2), ford = motion(shore, 'raid'), waterTape = rewinder();
ford.reset(OX, OY, 0);
ford.settle(OX, OY, 0, 11);
const waterCommand = { gas: .8, brake: 0, steer: 0 };
let bankY = Infinity, depth = .15;
shore.geo.waterDepth = (x, y) => y > bankY ? depth : 0;
for (let i = 0; i < 180; i++) {
  if (i === 125) bankY = ford.y;
  ford.step(STEP, waterCommand);
  waterTape.record(STEP, ford, null, combo);
}
check(ford.water === depth && waterTape.start(ford, null, combo), '实车进入浅滩');
waterTape.play(.15, true, ford);
waterTape.finish(ford, null, combo);
check(ford.bank[1] <= bankY && ford.terrain.water === depth && ford.water === depth, '回到浅滩时恢复干地脱困点和水深');
depth = 3;
for (let i = 0; i < 90 && !ford.recoveries; i++) ford.step(STEP, waterCommand);
check(ford.recoveries === 1 && ford.y < bankY + 1 && !ford.water, '倒带后深水熄火仍能回岸');

// 手动高挡低速巡航，恢复时不能按自动变速箱规则降到低挡。
const manual = motion(plain(0), 'civic'), gearTape = rewinder();
manual.settings.gears = 'manual';
manual.reset(OX, OY, 0);
manual.settle(OX, OY, 0, 13);
for (let i = 0; i < 180; i++) {
  manual.step(STEP, { gas: .16, brake: 0, steer: 0, shift: i === 8 || i === 47 ? 1 : 0 });
  gearTape.record(STEP, manual, null, combo);
}
const gear = manual.core.tel.gear;
check(gear > 2 && gearTape.start(manual, null, combo), '手动升挡已完成');
gearTape.play(.15, true, manual);
gearTape.finish(manual, null, combo);
check(manual.core.tel.gear === gear && manual.core.powertrain.st.gear === gear, '手动挡保留挡位');
// 倒回到手动换挡的第 4 步或倒挡等待的第 13 步。再开半秒，对照不倒带的原始每一步。
let changing = 0, waiting = 0;
for (const id of ids) {
  const c = motion(plain(0), id);
  for (const up of [true, false]) {
    if (up && c.core.spec.gearbox.ratios.length < 2) continue;
    c.settings.gears = up ? 'manual' : 'auto';
    c.reset(OX, OY, 0);
    c.settle(OX, OY, 0, up ? 9 : 0);
    const tape = rewinder(), trace = [];
    const control = i => ({ steer: 0, gas: up ? .24 : 0, brake: !up && i >= 108 ? 1 : 0, shift: up && i === 117 ? 1 : 0 });
    for (let i = 0; i <= 180; i++) {
      c.step(STEP, control(i));
      tape.record(STEP, c, null, combo);
      if (i >= 120) trace.push(c.core.tel.gear);
    }
    check(tape.start(c, null, combo), id + ' 换挡中可开始倒带');
    tape.play(.6 / 1.76 + .4 / 3.2, true, c);
    tape.finish(c, null, combo);
    if (up && c.core.powertrain.st.shiftT > 0) changing++;
    if (!up && c.driver.st.wait > .2 && !c.driver.st.reverse) waiting++;
    let exact = trace[0] === c.core.tel.gear;
    for (let i = 1; i <= 30; i++) {
      c.step(STEP, control(120 + i));
      exact &&= trace[i] === c.core.tel.gear;
    }
    check(exact && trace[30] === (up ? trace[0] + 1 : -1), id + (up ? ' 途中升挡' : ' 刹停转倒车') + ' 被倒带打断');
  }
}
check(changing && waiting === ids.length, '换挡中或刹停倒挡切入前没有落在目标步');

// 领奖换涂装和实际更换零件共用车库入口。前者保留弯中姿态，后者隔离旧物理记录。
const m3 = motion(plain(0), 'm3'), setup = { tyres: 1, gearbox: 1, tune: { psi: 2 }, color: 2 }, shop = rewinder();
m3.build(setup);
m3.settings.assist = 'raw';
m3.reset(OX, OY, 0);
m3.settle(OX, OY, 0, 23);
for (let i = 0; i < 360; i++) {
  m3.step(STEP, { gas: .71, steer: i < 288 ? 0 : .4, brake: 0, hand: i > 335 ? 1 : 0 });
  shop.record(STEP, m3, null, combo);
}
const before = m3.core, pose = [m3.x, m3.y, m3.steer, m3.core.tel.gear, m3.core.tel.yawRate];
m3.build(Object.assign(setup, { color: 3, finish: 2, stripe: 1 }));
check(before === m3.core && pose.every((v, i) => v === [m3.x, m3.y, m3.steer, m3.core.tel.gear, m3.core.tel.yawRate][i]),
  '只换涂装不应丢挡、丢漂移姿态');
check(shop.start(m3, null, combo), '换色仍可倒带');
shop.play(.1, true, m3);
shop.finish(m3, null, combo);
for (const key of ['tyres', 'gearbox', 'psi']) {
  const owner = m3.core;
  if (key === 'psi') setup.tune.psi = -1;
  else setup[key]++;
  m3.build(setup);
  check(owner !== m3.core && !shop.start(m3, null, combo) && !shop.ready, key + ' 变更不能恢复旧物理');
  for (let i = 0; i < 80; i++) {
    m3.step(STEP, { gas: .33, steer: 0, brake: 0 });
    shop.record(STEP, m3, null, combo);
  }
  check(shop.ready, key + ' 换件后能重新录制');
}
check(!shop.start(m3, new Race(event, buildCourse(null, event)), combo), '赛事和自由驾驶之间不能串带');

console.log(JSON.stringify({ checks, failed, cars: ids.length, air, reverse, maxJump, maxSteer, maxDiff, spread, warp, autoStep, headingStep, changing, waiting }));
