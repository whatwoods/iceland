// node tools/drive/handoff-check.mjs [--all]
// 同一动作在中途换设备，比较每个固定步。只模拟设备报告，车辆和辅助均为游戏实现。
import assert from 'node:assert/strict';
import { fresh, rebind } from '../../src/settings.js';
import { menuController } from '../../src/input/drive-input.js';
import { deviceFixture } from './input-fixture.mjs';
import { cars, motion, plain, STEP, OX, OY } from './island.mjs';

const settings = fresh(), actions = [];
let now = 1000, driving = true;
const { input, win, canvas, deck, pads, pad, button, press, release, touch } = deviceFixture({
  now: () => now, settings, act: name => actions.push(name), driving: () => driving,
  engage() { actions.push('engage'); return true; },
});
function tick() {
  now += STEP * 1000;
  pad.timestamp = now;
  input.poll(now);
  return input.read(now);
}
function start() {
  driving = true;
  input.reset();
  pads[0] = pad;
  pad.axes.fill(0);
  for (const b of pad.buttons) { b.pressed = false; b.value = 0; }
  actions.length = 0;
  tick();
}
function pause() {
  driving = false; tick();
  driving = true; input.reset(); tick();
}

// 某些控制器的物理零位仍有微小残量。模拟玩家一直扣住、松到底再扣、重新接入三种情况。
for (const [k, field] of [['LT', 'brake'], ['RT', 'gas']]) {
  for (const rest of [.051, .067, .08, .096]) {
    start();
    button(k, rest);
    assert.equal(tick()[field], 0);
    assert.notEqual(input.state.kind, 'pad');
    pause();
    button(k, .8);
    assert.ok(tick()[field] > .8, k + ' 暂停后扳机应能重新工作');
    pause();
    assert.equal(tick()[field], 0, '一直按住的扳机不可在恢复时生效');
    button(k, rest);
    assert.equal(tick()[field], 0);
    button(k, .8);
    assert.ok(tick()[field] > .8);
    win.emit('gamepaddisconnected', { gamepad: pad });
    pads.length = 0; tick();
    pads[0] = pad; tick();
    assert.equal(tick()[field], 0);
    button(k, rest); tick();
    button(k, .8);
    assert.ok(tick()[field] > .8);
  }
}
for (const sign of [-1, 1]) for (const rest of [.094, .105, .119]) {
  start();
  pad.axes[0] = sign * rest;
  assert.equal(tick().steer, 0);
  pause();
  pad.axes[0] = sign * .76;
  assert.ok(sign * tick().steer > .7);
  pause();
  assert.equal(tick().steer, 0);
  pad.axes[0] *= -1;
  assert.ok(sign * tick().steer < -.7, '直接反打也视为摇杆过中点');
}
// 正常驾驶保留原曲线，轻踩时不可跳到零。交替踩键和扣扳机时，回零速率应归到各自的轴。
start();
button('RT', 1); tick();
for (const depth of [.7, .3, .09, .065, .05]) {
  button('RT', depth);
  assert.ok(Math.abs(tick().gas - (depth - .05) / .9) < 1e-8);
}
press('KeyW'); button('LT', .7);
const split = tick();
assert.ok(split.gas === 1 && split.brake > .7 && !split.analogThrottle && split.analogBrake);
release('KeyW'); button('LT', 0);
const lift = tick();
assert.ok(!lift.analogThrottle && lift.analogBrake);
const car = motion(plain(0), 'rx7');
car.reset(OX, OY, 0);
car.settle(OX, OY, 0, 20);
for (let i = 0; i < 15; i++) car.step(STEP, split);
car.step(STEP, lift); car.step(STEP, lift);
assert.ok(car.core.controls.throttle > .4 && !car.core.controls.brake, '数字油门仍在回收，模拟刹车应已松开');
button('RT', .65); press('KeyS');
const other = tick();
assert.ok(other.analogThrottle && !other.analogBrake);
release('KeyS');
touch(deck, 'down', 5, 645, 290);
assert.equal(tick().gas, 0, '触屏制动时切断仍扣着的油门扳机');
touch(deck, 'up', 5);
assert.ok(tick().gas > .6);

// 手刹仍是 A / 空格。十字键上和未被改绑的回车一次只触发一次。菜单按住方向、回到驾驶不触发。
start();
button('UP', 1); tick(); tick();
button('UP', 0); tick();
press('Enter'); win.emit('keydown', { code: 'Enter', repeat: true }); release('Enter');
assert.deepEqual(actions.splice(0), ['engage', 'engage']);
button('UP', 1); pause(); tick();
button('UP', 0); tick();
button('A', 1);
assert.equal(tick().hand, 1);
button('A', 0);
rebind(settings, 'gas', 'Enter');
press('Enter'); assert.equal(tick().gas, 1); release('Enter');
assert.deepEqual(actions, []);
rebind(settings, 'gas', 'KeyW');

const menuActions = {
  start: () => actions.push('start'), confirm: () => actions.push('confirm'),
  move: (x, y) => actions.push([x, y]),
};
for (const [key, action] of [['START', 'start'], ['A', 'confirm']]) {
  start();
  document.activeElement = { matches: selector => selector === '.home-menu .go' };
  const menu = menuController(menuActions);
  menu.poll(null, now, true);
  pad.timestamp = now + 1;
  button(key, 1);
  menu.poll(pad, now + 17, true);
  menu.poll(pad, now + 33, true);
  assert.deepEqual(actions.splice(0), [action], '首页就绪后第一次按键才出现的手柄');
  menu.poll(null, now + 50, true);
  menu.poll(pad, now + 67, true);
  assert.deepEqual(actions, [], '重连时仍按着确认键不能上路');
  menuController(menuActions).poll(pad, now + 84, true);
  assert.deepEqual(actions, [], '打开首页前就在按的键不能上路');
}
for (const axes of [[.9, 0], [-.9, 0], [0, .9], [0, -.9], [.7, -.65]]) {
  start();
  const menu = menuController(menuActions);
  pad.axes.splice(0, 2, ...axes);
  menu.idle(pad);
  menu.poll(null, now, false);
  menu.poll(pad, now + 17, false);
  menu.poll(pad, now + 600, false);
  assert.deepEqual(actions, [], '入弯时暂停，左摇杆不应移动菜单焦点');
  button('DOWN', 1);
  menu.poll(pad, now + 617, false);
  assert.deepEqual(actions.splice(0), [[0, 1]], '十字键仍能独立操作');
  button('DOWN', 0);
  pad.axes.fill(0);
  menu.poll(pad, now + 634, false);
  pad.axes[0] = .8;
  menu.poll(pad, now + 651, false);
  assert.deepEqual(actions.splice(0), [[1, 0]], '摇杆回中再推动即可选择');
}

const levels = ['easy', 'normal', 'sport', 'raw'];
// 用线性摇杆档位生成精确的半舵和四分之一舵。交接时手指移到相同的方向和深度。
settings.padSteer = 'quick';
function commands(task, swap) {
  start();
  const out = [];
  let held = false;
  for (let i = 0; i < (task === 'reverse' ? 280 : 120); i++) {
    let steer = 0, finger = false;
    if (task === 'slide') {
      steer = i < 31 ? .5 : i < 57 ? -.5 : 0;
      button('RT', i < 62 ? .7 : 0);
      button('A', +(i >= 12 && i < 27));
      finger = swap && i >= 9 && i < 49;
    } else if (task === 'reverse') {
      steer = i >= 20 && i < 73 ? -.25 : 0;
      button('LT', +(i < 89));
      finger = swap && i >= 8 && i < 50;
      if (swap && i === 50) touch(deck, 'down', 2, 645, 290);
      if (swap && i === 85) touch(deck, 'up', 2);
      if (i === 91) press('KeyW');
      if (i === 264) release('KeyW');
    } else {
      steer = i >= 9 && i < 54 ? -.5 : 0;
      if (!i) press('KeyW');
      if (i === 36) release('KeyW');
      if (i === 13) swap ? touch(deck, 'down', 4, 850, 290) : press('Space');
      if (i === 30) swap ? touch(deck, 'up', 4) : release('Space');
      button('LT', i >= 57 && i < 81 ? .6 : 0);
    }
    pad.axes[0] = Math.sign(steer) * .92 * (.1 + .9 * Math.abs(steer));
    if (finger && !held) touch(canvas, 'down', 1, 190, 300);
    if (!finger && held) touch(canvas, 'up', 1);
    if (finger) touch(canvas, 'move', 1, 190 + 110 * steer, 300);
    held = finger;
    out.push(tick());
  }
  return out;
}
const ids = process.argv.includes('--all') ? Object.keys(cars) : ['D', 'rx7', 'B', 'turbo'];
for (const task of ['slide', 'reverse', 'toggle']) {
  const ref = commands(task, false), test = commands(task, true);
  for (const [i, u] of ref.entries()) for (const k of ['gas', 'brake', 'hand', 'steer'])
    assert.ok(Math.abs(u[k] - test[i][k]) < 1e-6, [task, i, k].join(' '));
  let maxD = 0, maxV = 0, maxA = 0;
  for (const id of ids) for (const [j, level] of levels.entries()) {
    const road = task === 'reverse' ? 0 : 1;
    const run = cmd => {
      const m = motion(plain(road), id);
      m.settings.assist = level;
      m.reset(OX, OY, 0);
      m.settle(OX, OY, 0, road ? 17 : 0);
      let reverse = 0, forward = 0;
      const path = cmd.map((u, i) => {
        if (task === 'toggle') m.settings.assist = levels[(j + Math.floor(i / 30)) % 4];
        m.step(STEP, u);
        if (m.core.controls.reverse) reverse ||= i;
        else if (reverse) forward ||= i;
        return [m.x, m.y, m.heading, m.speed];
      });
      return { path, reverse, forward };
    };
    const a = run(ref), b = run(test), label = [id, level, task].join(' ');
    if (task === 'reverse') assert.ok(a.reverse && a.forward && a.reverse === b.reverse && a.forward === b.forward, label);
    for (const [i, [x, y, heading, speed]] of a.path.entries()) {
      const [x1, y1, h1, v1] = b.path[i];
      maxD = Math.max(maxD, Math.hypot(x - x1, y - y1));
      maxA = Math.max(maxA, Math.abs(heading - h1));
      maxV = Math.max(maxV, Math.abs(speed - v1));
    }
    assert.ok(maxD < .001 && maxA < 1e-5 && maxV < 1e-5, label);
  }
  console.log(task, levels.length * ids.length, '组，最大位置、朝向、速度误差 m、rad、m/s', maxD.toFixed(4), maxA.toFixed(6), maxV.toFixed(6));
}
