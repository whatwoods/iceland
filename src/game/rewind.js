// 倒带：每 0.1 秒记一格，留最近 30 秒。车、对手、计时和连段一起倒回去。
const EVERY = 0.1, KEEP = 300, RATE = 3.2, SLOW = RATE * .55, LEAST = 2.5;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, k) => a + (b - a) * k;
const carKeys = ['x', 'y', 'h', 'pitch', 'roll', 'steer', 'speed', 'vx', 'vy', 'vz'];
const comboKeys = ['points', 'multiplier', 'timer', 'kind', 'interval', 'epoch', 'saved', 'shield', 'smashes', 'smashTime', 'grazeWait'];
const raceReadings = ['elapsed', 'brightness', 'score', 'rival', 'horseSpeed', 'horseFrequency', 'gallop', 'stormWidth', 'stormDensity', 'sunAltitude', 'lastProgress'];
const raceKeys = [...raceReadings, 'next', 'missed', 'rank', 'barrier', 'closesAt', 'flow', 'lavaFill', 'lavaFront', 'closing', 'cut'];
const rivalKeys = ['meters', 'speed', 'lane', 'targetLane', 'finish', 'stopped', 'loose', 'yield', 'maxStopped', 'blocked', 'out', 'brake', 'brakeHold', 'viewYaw', 'parkedAt'];
const pick = (from, keys) => { const o = {}; for (const k of keys) o[k] = from[k]; return o; };
const orientation = ['qx', 'qy', 'qz', 'qw'];
const rotation = ['wx', 'wy', 'wz'];
const suspension = ['omega', 'shown', 'x', 'xv', 'sK', 'sA', 'load', 'abs', 'absReleaseTime', 'absPulse', 'absPulseTime'];
const wheelKeys = [...suspension, 'surface', 'contact', 'mix', 'other'];
const bodyKeys = [...orientation, ...rotation];
const pedals = ['throttle', 'brake', 'handbrake'];
const readings = ['rpm', 'airTime', 'vLat', 'yawRate', 'beta', 'az', 'ax', 'tail', 'tailRate', 'frontPeak', 'frontGrip', 'slipPeak'];
const gearState = ['nextGear', 'shiftT', 'sinceShift', 'tcs'];
const driverState = ['held', 'steer', 'throttle', 'brake', 'wait', 'push', 'drift', 'calm', 'intent', 'saved'];
function recorded(car) {
  const { body, wheels, controls, tel } = car.core;
  return {
    body: pick(body, bodyKeys), wheels: wheels.map(w => pick(w, wheelKeys)),
    pedals: pick(controls, pedals), gear: tel.gear, tel: pick(tel, readings), slip: car.slip,
    bank: car.bank.slice(), water: car.water, tailValid: tel.tailValid,
    gearbox: pick(car.core.powertrain.st, gearState),
    driver: pick(car.driver.st, driverState), level: car.level, pilot: !car.driver.options.autoReverse,
  };
}
// 倒放时车轮、刹车灯和仪表跟着车走。重新接管时再恢复刚体，避免每帧重建接触。
function show(car, a, b, k) {
  const { wheels, controls, tel } = car.core, sample = k < .5 ? a : b;
  tel.gear = sample.gear;
  for (const key of readings) tel[key] = mix(a.tel[key], b.tel[key], k);
  tel.speed = car.speed;
  tel.groundSpeed = Math.hypot(car.vx, car.vy);
  tel.tailValid = sample.tailValid;
  car.slip = mix(a.slip, b.slip, k);
  controls.steer = -car.steer;
  tel.grounded = 0;
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    w.shown = mix(a.wheels[i].shown, b.wheels[i].shown, k);
    w.omega = mix(a.wheels[i].omega, b.wheels[i].omega, k);
    w.contact = sample.wheels[i].contact;
    w.surface = sample.wheels[i].surface;
    w.other = sample.wheels[i].other;
    w.mix = sample.wheels[i].mix;
    if (w.contact) tel.grounded++;
  }
  car.air = !tel.grounded;
  car.surface = wheels[0].surface;
  car.water = mix(a.water, b.water, k);
  controls.reverse = tel.gear < 0;
  for (const key of pedals) controls[key] = mix(a.pedals[key], b.pedals[key], k);
  if (car.finish) car.finish.brakeLamp.value = controls.reverse ? 0 : Math.min(1, controls.brake * 8);
}
function resume(car, a, b, k) {
  const { x, y, h, heading, speed, vx, vy, vz, steer, core, driver } = car;
  const { body, wheels, controls, tel, powertrain } = core;
  car.set = car.hit = null;
  car.settle(x, y, heading, speed);
  show(car, a, b, k);
  // 四元数两个符号都表示同一姿态。取短弧并归一化，越过正南时不会翻转。
  const sign = orientation.reduce((s, key) => s + a.body[key] * b.body[key], 0) < 0 ? -1 : 1;
  for (const key of orientation) body[key] = mix(a.body[key], b.body[key] * sign, k);
  const length = Math.hypot(body.qx, body.qy, body.qz, body.qw);
  for (const key of orientation) body[key] /= length;
  // 赛事代驾和碰撞可能直接改了车头方向，内核刚体要等下个物理步才跟上。
  // 保留车身横滚和俯仰，只把朝向转到玩家在倒带时看到的位置。
  const { qx, qy, qz, qw } = body;
  const yaw = Math.atan2(2 * (qx * qz + qw * qy), 2 * (qx * qx + qy * qy) - 1);
  const half = wrap(yaw - heading) * .5;
  if (Math.abs(half) > 1e-8) {
    const c = Math.cos(half), s = Math.sin(half);
    body.qx = c * qx + s * qz;
    body.qy = c * qy + s * qw;
    body.qz = c * qz - s * qx;
    body.qw = c * qw - s * qy;
  }
  for (const key of rotation) body[key] = mix(a.body[key], b.body[key], k);
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    for (const key of suspension) w[key] = mix(a.wheels[i][key], b.wheels[i][key], k);
    w.xPrev = w.x;
  }
  // 记录正在执行的换挡和倒挡等待，不重放已经按过的换挡键。
  const sample = k < .5 ? a : b;
  Object.assign(powertrain.st, sample.gearbox);
  powertrain.st.gear = tel.gear;
  powertrain.st.rpm = tel.rpm;
  if (a.gear === b.gear && a.gearbox.nextGear === b.gearbox.nextGear)
    powertrain.st.shiftT = mix(a.gearbox.shiftT, b.gearbox.shiftT, k);
  driver.st.reverse = controls.reverse;
  if (sample.level === car.settings.assist && !sample.pilot) {
    Object.assign(driver.st, sample.driver);
    if (a.gear === b.gear)
      for (const key of ['steer', 'throttle', 'brake', 'wait']) driver.st[key] = mix(a.driver[key], b.driver[key], k);
    controls.steer = -steer;
  } else {
    driver.st.throttle = controls.throttle;
    driver.st.brake = controls.brake;
    driver.adoptSteering(-steer);
  }
  // settle 按车身重心落地，录下的是模型原点。补回两者偏距、离地高度和三轴速度。
  car.pullOut();
  body.x += x - car.x;
  body.y += h - car.h;
  body.z -= y - car.y;
  body.vx = vx;
  body.vy = vz;
  body.vz = -vy;
  core.sync();
  car.pullOut();
  car.mark();
  car.terrain.water = car.water;
  car.bank = a.bank.slice();
  car.impact = car.stall = car.flipTime = 0;
}
function saveDriver(d) {
  return { ...pick(d, rivalKeys), pose: pick(d.pose, ['x', 'y', 'ux', 'uy', 'half', 'index']) };
}
function showDriver(d, p, q, k, finish) {
  d.viewStep = 0;
  if (finish) {
    for (const key of rivalKeys) d[key] = p[key];
    d.previous = null;
  }
  d.meters = mix(p.meters, q.meters, k);
  d.speed = mix(p.speed, q.speed, k);
  d.lane = mix(p.lane, q.lane, k);
  d.finish = p.finish;
  d.out = p.out;
  d.parkedAt = p.parkedAt;
  d.brake = mix(p.brake || 0, q.brake || 0, k);
  d.viewYaw = p.viewYaw == null || q.viewYaw == null ? p.viewYaw : p.viewYaw + k * wrap(q.viewYaw - p.viewYaw);
  // 保留车身碰撞盒，先后两个路段的方向插值后重新归一。
  const pose = d.pose;
  for (const key of ['x', 'y', 'ux', 'uy']) pose[key] = mix(p.pose[key], q.pose[key], k);
  const length = Math.hypot(pose.ux, pose.uy);
  const edge = k < .5 ? p.pose : q.pose;
  pose.ux = length > .001 ? pose.ux / length : edge.ux;
  pose.uy = length > .001 ? pose.uy / length : edge.uy;
  pose.index = edge.index;
  pose.half = edge.half;
}
function cursor(route, from, to, k) {
  route.progress = mix(from[0], to[0], k);
  route.index = Math.min(from[1], to[1]);
  while (route.parts?.[route.index + 1]?.start <= route.progress) route.index++;
}
export function rewinder() {
  let tape = [], clock = 0, at = 0, head = 0, recordedCount = 0, on = false;
  // 只保留玩家当前选的路线，旧录制不再把大段导航、道路索引留在内存中。
  let nav = null, version = 0, origin = null;
  let owner = null, run = null;
  function clear() {
    tape = [];
    owner = run = null;
    clock = at = head = recordedCount = 0;
    on = false;
    navigate(null);
  }
  // 换车、换件、调校和重新发车都不能把旧的轮速、挡位或对手还原进来。
  function bind(car, race) {
    if (owner === car.core && run === race) return;
    clear();
    owner = car.core;
    run = race;
  }
  function navigate(route) {
    if (route === nav) return;
    nav = route;
    origin = nav && [nav.progress, nav.index];
    version++;
  }
  function record(dt, car, race, combo, route) {
    if (on) return;
    bind(car, race);
    navigate(race ? null : route);
    clock += dt;
    if (tape.length && clock - tape[tape.length - 1].t < EVERY - 1e-8) return;
    capture(car, race, combo, route);
    if (tape.length > KEEP) tape.shift();
  }
  function capture(car, race, combo, route) {
    const f = { t: clock, car: pick(car, carKeys), heading: car.heading, combo: pick(combo, comboKeys) };
    f.combo.kinds = { ...combo.kinds };
    f.motion = recorded(car);
    if (!race && combo.challenges) f.challenge = combo.challenges.capture();
    if (race) {
      f.race = pick(race, raceKeys);
      f.pending = race.pendingTime;
      if (race.horseOffsets) f.race.horseOffsets = race.horseOffsets.map(o=>({...o}));
      f.trace = race.trace.points.length;
      f.route = [race.course.progress, race.course.index];
      f.ai = race.ai.map(saveDriver);
      if (race.auto) f.auto = saveDriver(race.auto);
    } else if (route) f.route = [route.progress, route.index, version];
    tape.push(f);
  }
  // 播放头落在哪两格之间。
  function frame() {
    let i = tape.length - 2;
    while (i > 0 && tape[i].t > at) i--;
    const a = tape[Math.max(0, i)], b = tape[Math.max(0, i) + 1] || a;
    if (at >= b.t - 1e-8) return [b, b, 0];
    if (at <= a.t + 1e-8) return [a, a, 0];
    // 漏门救援会把车直接送回检查点。倒带可跨越这次救援，但不能在两地之间放车。
    const u = a.car, v = b.car;
    const range = 4 + (b.t - a.t) * Math.max(Math.abs(u.speed), Math.abs(v.speed), Math.hypot(u.vx, u.vy, u.vz), Math.hypot(v.vx, v.vy, v.vz));
    if (Math.hypot(v.x - u.x, v.y - u.y, v.h - u.h) > range) return [a, a, 0];
    return [a, b, Math.max(0, (at - a.t) / (b.t - a.t))];
  }
  function apply(car, race, finish = false) {
    const [a, b, k] = frame();
    for (const key of carKeys) car[key] = mix(a.car[key], b.car[key], k);
    car.heading = a.heading + wrap(b.heading - a.heading) * k;
    show(car, a.motion, b.motion, k);
    if (race && a.ai) {
      // 检查点和名次沿用已经过的整格。连续量取播放头位置，松手时不再退回上一格。
      const gate = race.next;
      Object.assign(race, a.race);
      // 两格中的车阵可能比玩家早一个物理步。只在画面上补齐，并在可松手前收回。
      const duration = Math.min(LEAST, head - tape[0].t);
      race.rewindLead = mix(a.pending, b.pending, k) * Math.max(0, 1 - (head - at) / duration);
      race.pendingTime = 0;
      race.viewAt = null;
      if (race.event.special==='horses') {
        race.runners = null;
        race.horseOffsets = a.race.horseOffsets?.map((p,i)=>{
          const q = b.race.horseOffsets?.[i] || p;
          return {x:mix(p.x,q.x,k),y:mix(p.y,q.y,k),jump:mix(p.jump,q.jump,k)};
        });
      }
      for (const key of raceReadings) race[key] = mix(a.race[key], b.race[key], k);
      if (a.race.barrier === b.race.barrier) {
        race.lavaFill = mix(a.race.lavaFill, b.race.lavaFill, k);
        race.lavaFront = mix(a.race.lavaFront, b.race.lavaFront, k);
      }
      cursor(race.course, a.route, b.route, k);
      if (gate !== race.next) race.aim();
      race.ai.forEach((d, i) => showDriver(d, a.ai[i], b.ai[i], k, finish));
      // 赛事代驾也用 advanceDriver。漏掉这台车，恢复第一步就会回到倒带前的里程。
      if (a.auto) showDriver(race.auto, a.auto, b.auto, k, finish);
    } else if (nav && !race) {
      // 跨过改道时刻，保留玩家最后选定的目的地，并将游标退到新路线起点。
      const from = a.route?.[2] === version ? a.route : origin;
      const to = b.route?.[2] === version ? b.route : origin;
      cursor(nav, from, to, k);
    }
    return [a, b, k];
  }
  return {
    record, navigate, clear,
    get on() { return on; },
    get ready() { return tape.length >= 8; },
    /** 已经倒回了几秒、还能倒几秒。 */
    get back() { return head - at; },
    get left() { return at - (tape[0]?.t || 0); },
    start(car, race, combo, route = nav) {
      if (on) return false;
      if (car) bind(car, race);
      if (tape.length < 8) return false;
      navigate(race ? null : route);
      // 每秒录十格，按键可能刚好落在下一格之前。只在按下时补上最后这小段，
      // 不让高速和长坡上的第一帧先跳回上一格，也不提高整条带子的采样率。
      recordedCount = tape.length;
      if (car && clock - tape.at(-1).t > 1e-8) capture(car, race, combo, route);
      on = true;
      head = tape[tape.length - 1].t;
      // 画面在相邻物理步间插值。倒放从上一帧实际显示的时刻开始，短按仍从录制头计满 2.5 秒。
      const lag = race?.viewAt == null ? 0 : Math.max(0, race.pendingTime - race.viewAt);
      at = head - lag;
      return true;
    },
    /** 每帧一次。held 松开且至少倒了 2.5 秒就停；返回 true 表示停下来了。 */
    play(dt, held, car, race) {
      // 把跨越慢放边界的帧分成两段。短按停在恰好 2.5 秒，长按松开时不再多退一帧。
      const slow = Math.min(dt, Math.max(0, (.6 - (head - at)) / SLOW));
      const limit = held ? tape[0].t : Math.max(tape[0].t, Math.min(at, head - LEAST));
      at = Math.max(limit, at - slow * SLOW - (dt - slow) * RATE);
      apply(car, race);
      return at <= limit;
    },
    /** 从停下的地方接着开。 */
    finish(car, race, combo) {
      const [a, b, k] = apply(car, race, true);
      on = false;
      tape.length = Math.min(recordedCount, tape.indexOf(a) + 1);
      clock = at;
      resume(car, a.motion, b.motion, k);
      if (race && a.race) {
        // 长拉力赛会把轨迹抽稀。即使中途换过采样间隔，也不能留下播放头之后的点。
        const samples = 1 + Math.floor(race.elapsed / race.trace.step);
        race.trace.points.length = Math.min(race.trace.points.length, a.trace, 2 * samples);
        race.prev = null;
        race.aim();
        race.rewound = true;
      }
      combo.restore(a.combo);
      if (!race && combo.challenges) combo.challenges.restore(car, a.challenge, b.challenge, k);
    },
  };
}
