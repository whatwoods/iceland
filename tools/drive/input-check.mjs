// Node 输入回归。只模拟设备事件，执行的是游戏的 controls、映射和内核手柄曲线。
import { deviceFixture } from './input-fixture.mjs';
import { fresh, rebind } from '../../src/settings.js';
import { createHapticOutput } from '../../src/core/kit/haptics.js';
import { cars, motion, plain, run, OX, OY } from './island.mjs';

let now = 1000, driving = true, count = 0;
const settings = fresh(), actions = [];
const { input, win, doc, steer, canvas, deck, undo, pedals, shifts, pads, pad, button, press, release, touch } = deviceFixture({
  now: () => now, settings, act: (name) => actions.push(name), driving: () => driving,
});
function check(ok, name) {
  if (!ok) { console.error('不过 ' + name); process.exitCode = 1; }
  count++;
}
const tick = (ms = 17) => { now += ms; input.poll(now); return input.read(); };
const neutral = () => ['steer', 'gas', 'hand', 'brake'].every((k) => !input.read()[k]);
press('KeyW'); press('ArrowRight');
const full = tick();
check(full.gas === 1 && full.steer === 1 && !full.analog, '键盘油门与转向');
press('ArrowUp'); release('KeyW');
check(tick().gas === 1, 'W 和方向键同按，松开一个不丢油门');
win.emit('blur');
check(neutral(), '失焦清键'); win.emit('focus');
rebind(settings, 'gas', 'KeyF'); press('KeyF');
check(tick().gas === 1 && !actions.includes('photo'), '自定义键位');
release('KeyF'); press('KeyE');
check(input.shift() === 1 && input.shift() === 0, '换挡沿仅一次');
press('KeyT'); tick(650); release('KeyT');
check(actions.splice(0).join() === 'restart', '长按重开不误触回正');
press('KeyT'); tick(120); release('KeyT');
check(actions.splice(0).join() === 'recover', '短按只回正一次');

touch(canvas, 'down', 1, 190, 320); touch(canvas, 'move', 1, 245, 320);
touch(deck, 'down', 2, 740, 350);
const half = tick();
check(Math.abs(half.steer - .5) < 1e-6 && half.analog && half.analogPedals && half.gas > .4 && half.gas < .7, '双指半舵半油门');
touch(deck, 'down', 3, 740, 280);
check(tick().gas === 1, '同踏板取更深的手指');
touch(deck, 'cancel', 3);
check(tick().gas === half.gas && half.steer === input.read().steer, '取消第二指不清第一指');
touch(deck, 'up', 2);
check(!tick().gas && input.read().steer === half.steer, '直接抬指立即松踏板');
touch(deck, 'down', 8, 650, 270);
touch(deck, 'down', 9, 850, 300);
check(tick().brake === 1 && input.read().hand === 1 && input.read().steer === half.steer, '三指同时转向、刹车和拉手刹');
doc.hidden = true; doc.emit('visibilitychange');
check(neutral() && steer.hidden, '切到后台松开全部手指');
doc.hidden = false; doc.emit('visibilitychange');
touch(shifts[1], 'down', 3);
check(input.shift() === -1 && input.shift() === 0, '点按减挡只取一次');
settings.lefty = true;
touch(canvas, 'down', 4, 875, 200); touch(canvas, 'move', 4, 765, 200);
check(tick().steer === -1, '左手布局');
canvas.emit('lostpointercapture', { pointerId: 4 });
check(neutral(), '失去指针捕获');
touch(undo, 'down', 5); win.emit('blur');
check(!input.rewinding, '倒带时失焦不粘键');
touch(undo, 'up', 5); win.emit('focus');
actions.length = 0;

pads[0] = pad; tick(1600);
pad.axes[0] = .05; button('RT', .04);
check(!tick().gas && !input.read().steer, '手柄死区与扳机残量');
button('RT', .5); pad.axes[0] = .45;
const mid = tick();
check(Math.abs(mid.gas - .5) < 1e-6 && mid.analogPedals && mid.analog, '手柄模拟输入');
settings.padSteer = 'gentle'; const slow = tick().steer;
settings.padSteer = 'quick'; const quick = tick().steer;
check(slow < mid.steer && mid.steer < quick, '手柄三档曲线');
pad.axes[0] = pad.axes[1] = Math.SQRT1_2;
check(tick().steer === 1, '斜推到边也能满舵');
button('RT', 0); button('RB', 1); tick(); tick();
check(input.shift() === 1 && input.shift() === 0, '拨片沿仅一次');
button('RB', 0); button('Y', 1); button('A', 1);
check(tick().hand && input.state.rear, '手刹和后视可同时用');
button('Y', 0); button('A', 0);
button('LT', .5); const brake = tick();
check(Math.abs(brake.brake - .5) < 1e-6 && brake.analogPedals && !brake.gas, '左扳机独立控制刹车');
button('LT', 0);
pad.axes[0] = pad.axes[1] = 0; tick(); press('ArrowLeft');
check(tick().steer === -1 && input.state.kind === 'key', '手柄空闲时键盘拿回提示');
release('ArrowLeft');
pad.axes[2] = .7; button('BACK', 1); tick();
check(input.state.orbit > 0, '右摇杆看侧面');
pads.length = 0;
tick();
check(neutral() && input.state.orbit === 0 && input.state.tilt === 0, '拔手柄恢复视线');
check(!actions.includes('recover'), '拔手柄不误触回正');
settings.padDead = 1;
pad.axes = [.17, 0, 0, 0]; button('BACK', 0);
pads[0] = pad; tick();
pads[1] = { ...pad, index: 1, axes: [.8, 0, 0, 0] };
check(tick().steer > 0 && input.pad.index === 1, '失准手柄在死区内不抢另一只手柄');
touch(canvas, 'down', 7, 900, 200); touch(canvas, 'move', 7, 845, 200);
check(tick(2000).steer < 0 && input.state.kind === 'touch', '手指持续转向时不切回手柄');
touch(canvas, 'up', 7); pads.length = 0;
driving = false; input.reset();
press('ArrowUp');
check(!tick().gas, '菜单不接收驾驶键');
button('A', 1); pads[0] = pad; tick();
driving = true;
check(!tick().hand, '手柄确认菜单后还没松开 A，不应拉手刹');
button('A', 0); tick(); button('A', 1);
check(tick().hand === 1, '重新按下 A 可以拉手刹');

// 同一台车带入上面读到的半油门、半刹和半舵，确保游戏到内核的模拟量没有变成开关。
const car = motion(plain(0), 'rx7');
car.reset(OX, OY, 0);
function replay(command) {
  car.settle(OX, OY, 0, 10);
  run(car, .6, () => command);
  return { speed: car.speed, heading: car.heading };
}
const keySpeed = replay({ ...full, steer: 0 }).speed;
const padSpeed = replay({ ...mid, steer: 0 }).speed;
const touchSpeed = replay({ ...half, steer: 0 }).speed;
check(keySpeed > touchSpeed && touchSpeed > padSpeed && padSpeed > 10, 'RX-7 实际车速区分油门深度');
check(replay({ ...brake, steer: 0 }).speed < 10, '左扳机让实车减速');
const turn = (state) => replay({ ...state, gas: 0 }).heading;
check(turn(full) > turn(half) && turn(half) > turn(mid) && turn(mid) > 0, '三种输入的右舵大小与车辆转角对应');

// 记录振动接口收到的参数，不代替真机手感测试。
globalThis.window = win;
doc.hasFocus = () => true;
const effects = [], buzzes = [];
let paused = 0;
const transport = createHapticOutput(true, () => paused++, { buzz: (kind) => buzzes.push(kind) });
const effect = (type, data) => effects.push({ type, ...data });
const output = (device, gain = 1) => {
  now += 50;
  transport.selectGamepad(device);
  transport.capture({ strong: .2, weak: .1, leftTrigger: .6, rightTrigger: .8 });
  transport.flush(now, device, gain);
  return effects.at(-1);
};
pad.vibrationActuator = { effects: ['trigger-rumble', 'dual-rumble'], playEffect: effect };
const four = output(pad, .5);
check(four?.type === 'trigger-rumble' && four.strongMagnitude === .1 && four.weakMagnitude === .05 && four.leftTrigger === .3 && four.rightTrigger === .4, '四通道按设置缩放');
pad.vibrationActuator = {
  effects: ['trigger-rumble', 'dual-rumble'],
  playEffect(type, data) {
    if (type === 'trigger-rumble') throw Error('不支持独立扳机');
    effect(type, data);
  },
};
const two = output(pad);
check(two?.type === 'dual-rumble' && two.strongMagnitude === .6 && two.weakMagnitude === .8, '扳机不支持时退回双马达');
output(pad, 0);
check(effects.length === 2, '手柄强度归零后不输出');
output(null); output(null);
check(buzzes.join() === 'heavy', '手机宿主短震限频');
win.emit('blur'); output(pad);
check(!transport.listening && paused === 1 && effects.length === 2, '失焦后停止震动');
win.emit('focus'); output(pad);
check(transport.listening && effects.length === 3, '重新聚焦恢复震动');
// 模拟时钟只统计输入轮询和 60 Hz 内核步数，不含设备和显示屏延迟。
Object.assign(settings, fresh());
function start(gamepad = false) {
  input.reset(); win.emit('focus');
  pads.length = 0;
  pad.axes.fill(0);
  for (const b of pad.buttons) { b.pressed = false; b.value = 0; }
  if (gamepad) pads.push(pad);
  actions.length = 0;
  tick(2000);
}
start();
press('KeyD'); tick(); press('KeyA');
const overlap = tick().steer;
check(overlap === -1, '反打先按左键，旧右键不应抵消');
release('KeyA'); check(tick().steer === 1, '松开新键恢复旧方向');
release('KeyD');
press('KeyW'); rebind(settings, 'gas', 'KeyF'); release('KeyW');
check(!tick().gas, '改绑后原实体键仍能松开');
Object.assign(settings, fresh());
start();
press('KeyW'); win.emit('blur'); win.emit('focus');
win.emit('keydown', { code: 'KeyW', repeat: true });
check(!tick().gas, '失焦恢复后的键盘自动重复不偷踩油门');
release('KeyW'); press('KeyT'); now += 710; release('KeyT');
check(actions.splice(0).join() === 'restart', '慢帧间按住并松手仍算长按');
start();
press('ArrowRight'); touch(deck, 'down', 56, 740, 285); tick();
driving = false;
check(tick().enabled === false && neutral(), 'HUD 弹窗屏蔽已有输入');
touch(deck, 'down', 57, 650, 285); touch(undo, 'down', 58);
touch(shifts[0], 'down', 59);
check(neutral() && !input.shift() && !input.rewinding && !actions.length, '菜单不响应驾驶触点');
driving = true; tick(); check(neutral(), '菜单关闭无残留踏板和方向');
start(true);
button('RT', .46); pad.axes[0] = .58; tick();
win.emit('blur'); const lost = tick();
check(lost.enabled === false && !input.pad && neutral(), '焦点外不读手柄命令');
win.emit('focus'); const regained = tick();
check(!regained.gas && !regained.steer, '恢复焦点不继承半扳机和摇杆');
button('LT', 1);
check(tick().brake === 1 && !input.read().gas, '未松油门也能单独启用新按的刹车');
button('RT', 0); button('LT', 0); pad.axes[0] = 0; tick();
button('RT', 1); check(tick().gas === 1, '回中后再次推满');
start(true);
button('A', 1); button('Y', 1); button('LB', 1);
driving = false; tick(); driving = true; tick();
check(!input.rewinding && !input.state.rear && !input.read().hand, '菜单按钮不误触倒带、后视和手刹');
button('LT', 1);
check(tick().brake === 1, '菜单确认键不锁住独立扳机');
start(true);
driving = false; button('A', 1); tick();
driving = true; input.reset(); button('RT', .68); button('RB', 1);
const returned = tick();
check(returned.gas > .6 && !returned.hand && input.shift() === 1, '回到驾驶首帧新踩的油门与拨片立即响应');
start(true);
touch(canvas, 'down', 63, 180, 250);
button('RT', .68); tick();
touch(canvas, 'up', 63, 180, 250);
check(tick().gas > .6, '触屏和手柄交接有重叠时也不丢油门');
start();
const capture = deck.setPointerCapture;
deck.setPointerCapture = () => { throw Error('宿主不支持捕获'); };
touch(deck, 'down', 64, 740, 280);
check(tick().gas === 1, '无法捕获指针仍可踩踏板');
win.emit('pointerup', { pointerId: 64 });
check(neutral(), '无法捕获指针时窗口抬指仍能复原');
deck.setPointerCapture = capture;
start(true);
button('X', 1); button('RB', 1); button('START', 1); tick();
check(actions.splice(0).join() === 'pause' && !input.shift(), '同帧暂停优先，不换镜头和挡位');
start(true);
button('BACK', 1); tick(); button('BACK', 0); tick(720);
check(actions.splice(0).join() === 'restart', '手柄跨慢帧长按只重开');
start(true);
button('RB', 1); button('RT', .45); pad.axes[2] = .8; tick();
pads.length = 0; win.emit('gamepaddisconnected', { gamepad: pad });
check(neutral() && !input.shift() && input.state.orbit === 0, '热拔出立即清除当前手柄及未取换挡');
tick(); pads.push(pad); tick();
check(neutral() && !input.shift() && input.state.orbit === 0, '同槽重连不继承旧扳机、拨片和视角');
button('RT', 0); button('RB', 0); pad.axes[2] = 0; tick();
button('RB', 1); button('RT', .45);
check(tick().gas > .4 && input.shift() === 1, '重连回中再操作');
start();
touch(deck, 'down', 61, 740, 280); win.emit('pagehide');
check(neutral() && tick().enabled === false, '进入页面缓存时取消触点');
win.emit('pageshow'); check(neutral(), '页面返回无旧输入');
start();
touch(undo, 'down', 81); touch(undo, 'down', 82); touch(undo, 'up', 82);
check(input.rewinding && actions.splice(0).join() === 'rewind', '双指倒带只触发一次');
touch(undo, 'cancel', 81); check(!input.rewinding, '最后一指取消时退出倒带');
start();
const layout = () => pedals.reduce((sum, el) => sum + (el.reads || 0), 0);
const reads = layout();
touch(deck, 'down', 65, 740, 363);
for (let i = 0; i < 60; i++) touch(deck, 'move', 65, 740, 362 - i);
const layouts = layout() - reads;
check(layouts <= pedals.length && tick().gas > .9, '连续踩踏板避免逐次布局读取');
win.emit('resize'); check(neutral(), '屏幕尺寸改变终止旧坐标的踏板');
touch(deck, 'down', 71, 740, 290); touch(deck, 'move', 71, 697, 290);
check(tick().gas === 1 && !input.read().brake, '边缘抖动不切踏板');
touch(deck, 'move', 71, 650, 290);
check(tick().brake === 1 && !input.read().gas, '拇指移入刹车同一采样切断油门');
touch(deck, 'down', 72, 650, 350); touch(deck, 'move', 71, 740, 290);
check(tick().gas === 1 && input.read().brake === half.gas, '滑回油门保留另一指的刹车');
touch(deck, 'up', 72); touch(deck, 'move', 71, 850, 290);
check(!tick().hand && !input.read().brake, '滑过手刹不意外锁后轮');
touch(deck, 'up', 71);
const lag = [];
for (const hz of [30, 60, 120]) {
  start(true);
  touch(canvas, 'down', 62, 160, 250); touch(canvas, 'up', 62, 160, 250);
  button('RT', .48); pad.axes[0] = -.7;
  let n = 0, c;
  do { c = tick(1000 / hz); n++; } while ((!c.gas || !c.steer) && n < 250);
  lag.push(n);
  check(n === 1, hz + ' Hz 触屏抬手后新扳机和方向第一个采样生效');
}
function coast(held, off, name) {
  car.reset(OX, OY, 0);
  car.settle(OX, OY, 0, 22);
  for (let i = 0; i < 12; i++) car.step(1 / 60, held);
  let frames = 0;
  while (car.core.controls[name] > .001 && frames < 20) { car.step(1 / 60, off); frames++; }
  return frames;
}
start(true);
button('RT', 1); const upGas = tick(); button('RT', 0); const noGas = tick();
button('LT', 1); const upBrake = tick(); button('LT', 0); const noBrake = tick();
const releaseGas = coast(upGas, noGas, 'throttle'), releaseBrake = coast(upBrake, noBrake, 'brake');
check(releaseGas === 2 && releaseBrake === 2, '模拟扳机回零依然走模拟输入速率');
start();
touch(deck, 'down', 66, 740, 275); const gasFoot = tick();
touch(deck, 'up', 66, 740, 275);
const footRelease = coast(gasFoot, tick(), 'throttle');
check(footRelease === 2, '触摸踏板抬指保留模拟回零速率');
press('KeyW'); const gasKey = tick(); release('KeyW');
const keyRelease = coast(gasKey, tick(), 'throttle');
check(keyRelease > 2, '键盘仍使用数字踏板速率');
// 模拟浏览器在慢帧尾部一起派发输入，timeStamp 保留玩家真正按下或松手的时间。
// 1 秒包含长按、两次 36 ms 反打和松刹。每个固定步既比指令也比真实车辆的终点。
function path(kind, intervals) {
  start();
  const epoch = now, samples = [];
  const pos = { gas: [deck, 43, 745, 290], brake: [deck, 44, 640, 290], hand: [deck, 45, 850, 300], right: [canvas, 42, 190, 260], left: [canvas, 41, 190, 260] };
  const code = { gas: 'KeyW', brake: 'KeyS', hand: 'Space', left: 'KeyA', right: 'KeyD' };
  const plan = [[3,'gas'], [90,'right'], [126,'right'], [174,'left'], [210,'left'], [326,'gas'], [361,'brake'], [399,'brake'], [422,'hand'], [458,'hand'], [704,'gas'], [962,'gas']];
  const on = new Set();
  car.reset(OX, OY, 0);
  car.settle(OX, OY, 0, 20);
  for (let frame = 0, step = 1; step <= 60; frame++) {
    now += intervals[frame % intervals.length];
    while (plan.length && epoch + plan[0][0] <= now) {
      const [t, k] = plan.shift(), down = !on.has(k), timeStamp = epoch + t;
      if (down) on.add(k); else on.delete(k);
      if (kind === '键盘') win.emit(down ? 'keydown' : 'keyup', { code: code[k], timeStamp });
      else {
        const [target, pointerId, clientX, clientY] = pos[k];
        const event = { pointerType: 'touch', timeStamp, pointerId, clientX, clientY };
        target.emit(down ? 'pointerdown' : 'pointerup', event);
        if (down && target === canvas) target.emit('pointermove', { ...event, clientX: clientX + (k === 'left' ? -120 : 120) });
      }
    }
    input.poll(now);
    for (; step <= 60 && epoch + 1000 * step / 60 <= now + 1e-6; step++) {
      const command = input.read(epoch + 1000 * step / 60);
      samples.push(command.steer + 2 * command.hand + 4 * command.gas + 8 * command.brake);
      car.step(1 / 60, command);
    }
  }
  return { samples, x: car.x, y: car.y, heading: car.heading, speed: car.speed };
}
const paths = {};
for (const kind of ['键盘','触屏']) {
  const ref = path(kind, [1000 / 60]), errors = [];
  check(ref.samples.includes(5) && ref.samples.includes(3) && ref.samples.includes(8) && ref.samples.includes(2), kind + ' 油门、左右、刹车、手刹均进物理步');
  for (const rate of [12, 15, 20, 24, 30, 60, 90, 120, 144, '慢帧']) {
    const out = path(kind, rate === '慢帧' ? [66, 48, 24, 83, 6, 16, 39, 57, 14] : [1000 / rate]);
    const wrong = out.samples.filter((s, i) => s !== ref.samples[i]).length;
    const delta = Math.hypot(ref.x - out.x, ref.y - out.y);
    check(wrong === 0 && delta < .001 && Math.abs(ref.heading - out.heading) < 1e-5 && Math.abs(ref.speed - out.speed) < 1e-5, kind + ' ' + rate + ' Hz 反打与 60 Hz 同步 ' + wrong + ' 步差 ' + delta.toFixed(3) + ' m');
    errors.push([wrong, +delta.toFixed(3)]);
  }
  paths[kind] = errors;
}
start(true);
button('RT', .68); pad.axes[0] = -.4;
const padBefore = tick();
const mouse = { pointerType: 'mouse', pointerId: 1, clientX: 255, clientY: 240 };
canvas.emit('pointerdown', mouse); canvas.emit('pointermove', { ...mouse, clientX: 400 });
const padDuring = tick(5000);
check(padDuring.gas === padBefore.gas && padDuring.steer === padBefore.steer && input.state.orbit > 1, '手柄长按油门与转向时鼠标可以独立看侧面');
canvas.emit('pointerup', mouse);
check(!input.state.orbit && tick().gas === padBefore.gas, '松开鼠标回正视角，不断手柄油门');
start();
press('KeyC'); press('KeyC'); win.emit('keydown', { code: 'KeyC', repeat: true }); tick(5000); release('KeyC');
check(actions.splice(0).join() === 'camera', '镜头实体键长按只切一次');
start();
press('KeyE'); input.shift(); press('KeyE'); tick(5000); release('KeyE');
check(!input.shift(), '升挡实体键长按不重复');
start();
const fired = now;
now += 800;
win.emit('keydown', { code: 'KeyT', timeStamp: fired + 10 });
win.emit('keyup', { code: 'KeyT', timeStamp: fired + 620 });
check(actions.splice(0).join() === 'restart', '主线程卡住后批量派发的长按按事件时间判断');
start();
press('KeyW'); now += 21; release('KeyW'); win.emit('blur'); win.emit('focus');
check(!input.read(now - 10).gas, '失焦不补发短按');
touch(deck, 'down', 87, 740, 280); now += 40; touch(deck, 'cancel', 87);
check(!input.read(now - 10).gas, '触控取消不补发短按');
start();
touch(deck, 'down', 88, 740, 280); now += 40; touch(deck, 'up', 88);
check(input.read(now - 10).gas === 1 && !input.read(now).gas, '同帧按下与抬起仍有油门，抬起后为零');
start();
press('KeyW'); press('KeyE'); release('KeyE');
check(input.shift(now - 10) === 0 && input.shift(now) === 1 && !input.shift(), '补帧不提前消费换挡');
touch(shifts[1], 'down', 89);
check(!input.shift(now - 10) && input.shift(now) === -1, '触屏降挡也遵守固定步时间');
press('KeyQ'); release('KeyQ'); press('KeyT'); input.discard();
check(!input.shift() && tick(800).gas && !actions.length, '倒带后丢弃迟到换挡和重开，保留真实长踩');
release('KeyT'); release('KeyW');
console.log('慢帧指令差和终点误差', JSON.stringify(paths));

const summary = { overlap, layouts, lag, releaseGas, releaseBrake, footRelease, keyRelease };

console.log(count + ' 项键盘、触屏与手柄输入检查');

// --swerve 对所有车复放两次反向转向。从柏油 80 km/h 或砂石 60 km/h 松油滑行，检查回正后的残余角速度。
if (process.argv.includes('--swerve')) {
  const start = count;
  let maxYaw = 0, maxRoll = 0, maxDiff = 0;
  for (const id of Object.keys(cars)) for (const ground of [0, 1]) for (const assist of ['easy', 'normal']) {
    const v = (ground ? 60 : 80) / 3.6;
    for (const analog of [true, false]) {
      let right;
      for (const sign of [1, -1]) {
        const m = motion(plain(ground), id);
        m.settings.assist = assist;
        m.reset(OX, OY, 0);
        m.settle(OX, OY, 0, v);
        let first = 0, roll = 0, loaded = 4;
        run(m, 3.4, (t) => {
          if (t < .87) first = Math.max(first, sign * m.heading);
          roll = Math.max(roll, Math.abs(m.roll));
          loaded = Math.min(loaded, m.core.tel.grounded);
          const s = t - .2;
          const angle = analog ? .46 * Math.sin(Math.PI * s / .6) : s < .4 ? 1 : s < .6 ? 0 : s < 1 ? -1 : 0;
          return { steer: s >= 0 && s < 1.2 ? sign * angle : 0, analog };
        });
        if (sign > 0) right = first;
        const yaw = Math.abs(m.core.tel.yawRate), diff = Math.abs(right - first);
        maxDiff = Math.max(maxDiff, diff); maxYaw = Math.max(maxYaw, yaw); maxRoll = Math.max(maxRoll, roll);
        check(first > .01 && diff < .02 && yaw < .08 && roll < .3 && loaded >= 2 && m.speed > .4 * v,
          ['避让', id, ground, assist, analog ? '模拟' : '按键', sign, first, diff, yaw, roll, loaded, m.speed].join(' '));
      }
    }
  }
  console.log(count - start, '组避让，首舵左右最大偏差、最大侧倾角和回正后最大角速度（rad、rad、rad/s）', maxDiff.toFixed(4), maxRoll.toFixed(4), maxYaw.toFixed(4));
}

console.log('交接与释放', JSON.stringify(summary));
