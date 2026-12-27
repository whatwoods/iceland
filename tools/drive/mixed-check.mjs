// 真实驾驶内核、同一固定物理步，路面和设备报告时间可控。--all 扫全部车，--split 做单侧压冰对照。
import assert from 'node:assert/strict';
import { cars, motion, plain, STEP, OX, OY } from './island.mjs';
import { deviceFixture } from './input-fixture.mjs';
import { fresh } from '../../src/settings.js';

const full = { power: 3, tyres: 3, brakes: 3, light: 3, lift: 3, gearbox: 3 };
const all = process.argv.includes('--all');
const ids = all ? Object.keys(cars) : ['D', 'civic', 'rx7', 'wrangler', 'ev', 'turbo', 'raid'];
const coast = { gas: 0, brake: 0, steer: 0 }, deg = 180 / Math.PI;

// 北向直线。让前后轴分别越过第十米处的材质接缝，或让左右车轮分别压住柏油和冰。
function track(road, id = 'D', level = 'easy', setup, speed = 20) {
  const ground = plain(0), contact = ground.contact;
  const ford = y => road === 'ford' && y - OY > 10 && y - OY < 15;
  ground.contact = (x, y, h, out) => {
    const c = contact(x, y, h, out);
    c.gravelFraction = +(road === 'gravel' || road === 'snow' || road === 'pave' && y - OY < 10);
    if (ford(y)) c.hit = null;
    return c;
  };
  ground.geo.waterDepth = (x, y) => ford(y) ? .12 : 0;
  const climate = { winter: () => false, cold: () => true, wet: () => 0 };
  const roadAt = (state, x, y) => {
    state.snow = +(road === 'snow' && y - OY >= 10);
    state.ice = +(road === 'ice' || road === 'right' && x > OX || road === 'left' && x < OX);
  };
  const m = motion(ground, id, { climate, roadAt });
  m.settings.assist = level;
  m.reset(OX, OY, 0);
  if (setup) m.build(setup);
  m.settle(OX, OY, 0, speed);
  return m;
}

function stop(m) {
  let abs = 0, angle = 0, deviation = 0, start, split = false, drag = 0;
  for (let i = 0; i < 18 / STEP; i++) {
    if (i === 21) start = m.y;
    m.step(STEP, i < 21 ? coast : { ...coast, brake: 1 });
    const { tel, wheels } = m.core;
    if (wheels[0].surface !== wheels[2].surface) split = true;
    drag = Math.max(drag, tel.waterDragAccel);
    deviation = Math.max(deviation, Math.abs(m.x - OX));
    abs = Math.max(abs, tel.abs);
    angle = Math.max(angle, Math.abs(m.heading) * deg);
    if (tel.groundSpeed < 1) {
      const distance = m.y - start;
      assert.ok(distance > 0 && Number.isFinite(distance + deviation + angle + abs + drag));
      assert.ok(!m.recoveries && !m.righted && !m.core.controls.reverse);
      return { abs, angle, distance, deviation, split, drag };
    }
  }
  assert.fail(m.id + ' 在 18 秒内未能刹停');
}

let passes = 0;
const fmt = n => +n.toFixed(3);
for (const id of ids) {
  for (const setup of [undefined, full]) {
    const icy = track('ice', id, 'normal', setup);
    const { powertrain: { share }, spec } = icy.core;
    const front = spec.drive === 'rwd' ? 0 : spec.drive === 'fwd' ? 1 : spec.awdFront;
    assert.deepEqual(share, [front / 2, front / 2, (1 - front) / 2, (1 - front) / 2], id + ' 前后轴扭矩分配');
    const abs = stop(icy), locked = stop(track('ice', id, 'raw', setup));
    assert.ok(abs.abs > .1 && !locked.abs && abs.deviation < .03 && locked.deviation < .03, id + ' 冰面 ABS 开关');
    const snow = stop(track('snow', id, 'normal', setup)), pave = stop(track('pave', id, 'normal', setup));
    assert.ok(snow.split && pave.split && snow.distance > pave.distance && snow.deviation < .5 && pave.deviation < .5,
      id + ' 前后轴跨材质 ' + JSON.stringify({ snow, pave }));
    const wet = track('ford', id, 'easy', setup), ford = stop(wet);
    assert.ok(wet.splashes === 1 && Math.abs(wet.depthMax - .12) < .001 && !wet.water && !wet.stall &&
      ford.deviation < .01, id + ' 浅涉水未平稳驶出');
    const right = stop(track('right', id, 'easy', setup)), left = stop(track('left', id, 'easy', setup));
    assert.ok(Math.abs(left.angle - right.angle) < .02 && Math.abs(left.distance - right.distance) < .01,
      id + ' 分离附着左右镜像不一致');
    if (id === 'D' || id === 'wrangler') console.log(id, setup ? '满改' : '原厂', '冰面 ABS 开/关米数', fmt(abs.distance),
      fmt(locked.distance), '砂转雪/柏油米数', fmt(snow.distance), fmt(pave.distance), '单侧冰面最大偏航角', fmt(right.angle));
    passes += 7;
  }
}
console.log(ids.length, '车，原厂与满改共', passes, '次制动');

// 锁止扭矩直接改变轮速，不会写回两边传动轴的输入扭矩。只量承重驱动轴的轮速差。
function differential(id, lock) {
  const m = track('right', id, 'sport', { ...full, tune: { lock } }, 0);
  let angle = 0;
  for (let i = 0; i < 2 / STEP; i++) {
    m.step(STEP, { ...coast, gas: 1 });
    const { wheels, powertrain: { share } } = m.core;
    for (const k of [0, 2]) {
      const a = wheels[k], b = wheels[k + 1];
      if (a.contact && b.contact && a.load > 0 && b.load > 0) {
        angle += Math.abs(a.omega - b.omega) * STEP * (share[k] + share[k + 1]);
      }
    }
  }
  return angle;
}
for (const id of ids) {
  const [open, base, tight] = [-5, 0, 5].map(lock => differential(id, lock));
  assert.ok(Number.isFinite(open) && open > base && base > tight && tight >= 0, id + ' 限滑器调节未改变实际轮速差');
  if (id === 'D' || id === 'rx7') console.log(id, '满改限滑 -5/0/+5 两秒累计相对转角 rad', ...[open, base, tight].map(fmt));
}

// 半冰半柏油，左、右轮附着力悬殊。对照只关掉游戏层的直线刹车修正，内核 ABS、ESC 都保持原样。
if (process.argv.includes('--split')) {
  let trials = 0, maxBefore = 0, maxAfter = 0, before45 = 0, after45 = 0, delta = 0;
  for (const id of ids) for (const setup of [undefined, full]) for (const level of ['easy', 'normal']) {
    for (const speed of [15, 20, 30]) {
      const control = track('right', id, level, setup, speed);
      control.splitBrake = () => {};
      const a = stop(control), b = stop(track('right', id, level, setup, speed));
      maxBefore = Math.max(maxBefore, a.angle); maxAfter = Math.max(maxAfter, b.angle);
      before45 += +(a.angle > 45); after45 += +(b.angle > 45);
      delta += b.distance - a.distance;
      trials++;
      assert.ok(b.distance < a.distance * 1.15 && b.angle < 50, id + ' ' + level + ' ' + speed + ' ' + JSON.stringify({ a, b }));
    }
  }
  assert.ok(maxAfter < maxBefore && !after45 && delta / trials < .05);
  console.log(trials, '次单侧压冰，超过 45° 的组数', before45, after45, '最大偏航角', fmt(maxBefore), fmt(maxAfter), '平均纵向停车距离变化 m', fmt(delta / trials));
}

// 行驶中切换辅助，实际读取控制器与动力总成的实时状态。记录游戏层调用的额外外力。
const driver = track('ice', 'D', 'easy', undefined, 0);
let pushes = 0;
const push = driver.core.push;
driver.core.push = (...args) => { pushes++; push(...args); };
for (const level of ['easy', 'sport', 'normal', 'raw', 'easy']) {
  driver.settings.assist = level;
  driver.reset(OX, OY, 0);
  let tcs = 0;
  pushes = 0;
  for (let i = 0; i < 90; i++) {
    driver.step(STEP, { ...coast, gas: 1 });
    tcs = Math.max(tcs, driver.core.tel.tcs);
  }
  const { assist } = driver.core, stability = level === 'easy' || level === 'normal';
  assert.equal(assist.abs, level !== 'raw');
  assert.equal(assist.tcs, stability);
  assert.equal(assist.esc > 0, stability);
  assert.equal(tcs > 0, stability);
  assert.equal(pushes, 0, '纯冰不能获得松软地面脱困推力');
  const gravel = track('gravel', 'D', level, undefined, 0);
  let help = 0;
  const add = gravel.core.push;
  gravel.core.push = (...args) => { help++; add(...args); };
  for (let i = 0; i < 30; i++) gravel.step(STEP, { ...coast, gas: 1 });
  assert.equal(help > 0, stability, level + ' 脱困推力');
}

// 驾驶辅助和用户的弯前自动减速是两个开关。手动反打、手刹、代驾均交给原控制器。
const straight = track('right');
let calls = 0;
straight.splitBrake = () => { calls++; };
for (const option of [{ pilot: true }, { steer: -.25 }, { hand: 1 }]) straight.step(STEP, { ...coast, brake: 1, ...option });
assert.equal(calls, 0);
for (const level of ['easy', 'normal', 'sport', 'raw']) {
  straight.settings.assist = level;
  straight.step(STEP, { ...coast, brake: 1 });
}
assert.equal(calls, 2);
straight.hit = { s: { dx: 0, dy: 1, len: 1 } };
straight.ground.roads = { ahead: () => [0, 0, 1, 0] };
assert.equal(straight.brakeHelp(), 0);
straight.settings.brakeAssist = true;
assert.ok(straight.brakeHelp() > 0);

// 直道尽头是半径 80 m 的弯，只开到圆弧起点。直道另测偏离车道方向约 22° 的情况。
function approach(road, id, { aid = true, offset = 0, radius = 80, reverse = false } = {}) {
  const m = track(road, id, 'easy', undefined, offset ? 26 : 20), { ground } = m;
  const contact = ground.contact, dir = reverse ? -1 : 1;
  m.settings.brakeAssist = aid;
  m.solids = () => {};
  ground.contact = (x, y, h, out) => {
    const c = contact(x, y, h, out);
    Object.assign(c.hit.s, { dx: dir * Math.sin(offset), dy: dir * Math.cos(offset), len: 1 });
    return c;
  };
  ground.roads = { ahead(hit, sense, at) {
    assert.equal(sense, dir);
    const angle = offset + Math.max(0, (at + m.y - OY - 80) / radius);
    return [0, 0, Math.sin(angle), Math.cos(angle)];
  } };
  let first = 0;
  for (let i = 0; i < 7 / STEP && m.y - OY < 80; i++) {
    m.step(STEP, { ...coast, gas: .12 });
    if (!first && m.core.controls.brake > .01) first = 80 + OY - m.y;
  }
  assert.ok(m.y - OY >= 80);
  return { first, speed: m.speed };
}
for (const id of ['D', 'rx7', 'wrangler', 'turbo']) {
  const dry = approach('dry', id), ice = approach('ice', id), off = approach('ice', id, { aid: false });
  assert.ok(!off.first && ice.first > dry.first + 20 && ice.speed < off.speed - 3, id + ' 低附着要提前减速');
  assert.deepEqual(approach('ice', id, { reverse: true }), ice);
  assert.equal(approach('dry', id, { radius: Infinity, offset: .38 }).first, 0, id + ' 直道误刹');
  console.log(id, '冰弯首次刹车距弯道 m', fmt(ice.first), '关闭和开启弯前辅助的入弯速度 m/s', fmt(off.speed), fmt(ice.speed));
}

// 同一份事件时间表经各设备的真实映射，再进主循环的 60 Hz 采样。
// 相邻变化间隔大于最慢一次轮询周期，不假定手柄能报告轮询间消失的短按。
let now = 1000;
const settings = fresh();
const { input, pads, pad, button, press, release, touch, canvas, deck } = deviceFixture({
  now: () => now, settings, act: () => {}, driving: () => true,
});
function start(kind) {
  input.reset();
  pads.length = 0;
  pad.axes.fill(0);
  button('LT', 0); button('RB', 0);
  if (kind === 'pad') pads.push(pad);
  pad.timestamp = now += 1000;
  input.poll(now);
  return now;
}
function changes(kind, ms, steer, brake) {
  if (kind === 'pad') {
    pad.timestamp = now;
    pad.axes[0] = steer;
    button('LT', brake);
  } else if (kind === 'key' || kind === 'mouse') {
    (steer === 1 ? press : release)('KeyD');
    (steer === -1 ? press : release)('KeyA');
    if (kind === 'key') (brake ? press : release)('KeyS');
    else if (ms === 874 || ms === 1207) deck.emit(brake ? 'pointerdown' : 'pointerup',
      { pointerId: 3, pointerType: 'mouse', clientX: 650, clientY: 280 });
  } else {
    if (ms === 201) touch(canvas, 'down', 1, 190, 300);
    if (steer) touch(canvas, 'move', 1, 190 + 110 * steer, 300);
    if (ms === 631) touch(canvas, 'up', 1, 190, 300);
    if (ms === 874 || ms === 1207) touch(deck, brake ? 'down' : 'up', 2, 650, 280);
  }
}
function replay(kind, hz, road) {
  const car = track(road, 'rx7', 'normal'), base = start(kind);
  const events = [[201, 1, 0], [423, -1, 0], [631, 0, 0], [874, 0, 1], [1207, 0, 0]];
  const trace = [], path = [];
  let previous = base, acc = 0;
  for (let frame = 1; frame <= hz * 2; frame++) {
    const end = base + frame * 1000 / hz;
    while (events.length && events[0][0] + base <= end) {
      now = base + events[0][0];
      changes(kind, ...events.shift());
    }
    now = end;
    input.poll(now);
    acc += (now - previous) / 1000;
    previous = now;
    while (acc >= STEP - 1e-9) {
      const u = input.read(now - (acc - STEP) * 1000);
      trace.push(u.steer, u.brake);
      car.step(STEP, u);
      path.push(car.x, car.y, car.heading, car.speed);
      acc -= STEP;
    }
  }
  assert.equal(trace.length, 240);
  assert.ok(trace.includes(1) && trace.includes(-1) && trace.some((v, i) => i % 2 && v === 1) && car.speed < 20);
  return [trace, path];
}
const rates = [12, 20, 24, 30, 45, 60, 90, 120, 144];
let trials = 0;
for (const road of ['ice', 'pave', 'snow', 'ford']) for (const kind of ['key', 'mouse', 'touch', 'pad']) {
  const reference = replay(kind, 60, road);
  for (const hz of rates) {
    assert.deepEqual(replay(kind, hz, road), reference, road + ' ' + kind + ' ' + hz + ' Hz');
    trials++;
  }
}
console.log(trials, '次冰面、砂转柏油、砂转雪和涉水，键盘、键鼠、触屏、手柄 12–144 Hz 的指令与轨迹逐步核对通过');

for (const kind of ['pad', 'touch']) {
  start(kind);
  const points = [];
  if (kind === 'touch') touch(canvas, 'down', 1, 190, 300);
  for (const n of [-1, -.75, -.5, -.25, 0, .25, .5, .75, 1]) {
    now += 20;
    if (kind === 'touch') touch(canvas, 'move', 1, 190 + n * 110, 300);
    else { pad.axes[0] = n; pad.timestamp = now; }
    input.poll(now);
    points.push(input.read(now).steer);
  }
  assert.ok(points[0] === -1 && points.at(-1) === 1 && points[4] === 0);
  assert.ok(points.every((v, i) => (!i || v > points[i - 1]) && Math.abs(v + points.at(-1 - i)) < 1e-7));
  console.log(kind, '九档转向', points.map(fmt).join(' '));
}
start('pad');
pad.timestamp = now + 69;
button('RB', 1);
button('LT', 1);
input.poll(now += 80);
assert.equal(input.shift(now - 12), 0);
assert.equal(input.read(now - 12).brake, 0);
assert.equal(input.shift(now - 11), 1);
assert.equal(input.read(now - 11).brake, 1);
assert.equal(input.shift(now), 0);
start('pad');
now += 82;
pad.timestamp = now - 1;
button('LT', 1);
input.poll(now - 6);
assert.equal(input.read(now - 23).brake, 0, '帧开始后送达的手柄报告不回填积压步骤');
assert.equal(input.read(now - 6).brake, 1, '帧内新报告在最后一个采样点生效');
for (const stamp of [0, undefined, now - 500, now + 10000]) {
  start('pad');
  pad.timestamp = stamp;
  button('LT', 1);
  input.poll(now += 80);
  assert.equal(input.read(now - 50).brake, 1, '无有效时间戳的老设备仍即时可用');
}
