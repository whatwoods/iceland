// 主入口中的事件和 fixed-step 调度。提取正式函数，替身只负责页面、渲染、存储和异步 I/O。
// 这样不用等 RAF 或启动 WebGL，也能复现「手柄在累加时间之后开始倒带」这类顺序问题。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import { parseAst } from 'vite';
import { fresh } from '../../src/settings.js';
import { rewinder } from '../../src/game/rewind.js';
import { Jobs, pumpJobs, foreground } from '../../src/world/jobs.js';
import { deviceFixture } from './input-fixture.mjs';
import { motion, plain, OX, OY, STEP } from './island.mjs';

const { Vehicle } = await import('../../src/vehicle.js');
const source = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
const declarations = parseAst(source).body.find(n => n.id?.name === 'startGame').body.body;
const named = (node, name) => node.id?.name === name || node.declarations?.some(d => d.id.name === name);
const declaration = name => declarations.find(n => named(n, name));
const text = node => source.slice(node.start, node.end);
function property(node, key) {
  if (node?.type === 'Property' && node.key.name === key) return node;
  if (!Array.isArray(node) && !node?.type) return;
  for (const child of Object.values(node)) {
    const result = property(child, key);
    if (result) return result;
  }
}
const tick = declaration('tick').body.body;
const begin = tick.find(n => named(n, 'streamingRace'));
const end = tick.find(n => n.type === 'WhileStatement' && n.test.left.name === 'accumulator');
assert(begin && end && begin.start < end.start, '主入口时钟结构已变，请更新取样范围');
const names = ['seat', 'sitInside', 'view', 'recoverAt', 'recover', 'restart', 'clearRewind', 'startRewind', 'stopRewind', 'press', 'switchCar'];
const hooks = ['changeScreen', 'raceLeft'].map(key => text(property(declarations, key)));
const prize = property(declarations, 'prize').value.body.body.find(n => n.type === 'TryStatement').block.body;
const accept = prize.find(n => n.expression?.callee?.property?.name === 'prize').expression.arguments[1];
const driveAway = compileFunction('return (' + text(accept) + ')()', ['title', 'game', 'endFilm']);
const view = declaration('updateView');
const wheel = view.body.body.find(n => n.expression?.callee?.object?.name === 'car' && n.expression.callee.property?.name === 'draw');
const update = tick.find(n => n.expression?.callee?.name === 'updateView');
const create = compileFunction(`
  'use strict';
  const { rewinder, input, settings, STEP, createVehicle, OX, OY, loadCockpit, jobs, foreground } = fixture;
  const rewind = rewinder(), audio = null, film = { on: false, stop() {} }, title = { hide() {} };
  const game = { steps: 0, busy: false, race: null, combo: { restore() {} }, screen: { rewind() {} }, step() { this.steps++; } };
  const drive = false, transferring = false, tripRun = null, nav = null, boot = false;
  const roads = {}, snapRoad = () => ({ s: { dx: 1, dy: 0, len: 1, half: 0 }, x: OX + 1000, y: OY });
  const save = () => {}, keepScreen = () => {}, flushSave = () => {}, visited = new Uint8Array(1);
  const ui = { screen: 'drive', show(name) { this.screen = name; hooks.changeScreen(name); } };
  let id = 'rx7', car = createVehicle(id), snap = true, accumulator = 0, mode = 'chase', homeCam = false;
  let alt, viewHeading, photoDistance, photoPitch, photoLat, waiting, finale = 0;
  const roadside = { done: 0, scrub(back, done) { if (done) this.done++; } };
  const life = { step() {}, assist: (_, c) => c }, profiles = { low: {} }, profile = 'low', chase = { step() {} }, feel = { listening: false };
  const postcardSession = false, playRate = 1, padFeel = () => {};
  let auto = false, gyro = 0, intro = null;
  // 在真正的接管判据前记录每个物理步收到的输入。另由 opening-drive 验收真实路线与交车。
  const { touched } = { ${text(property(declarations, 'touched'))} };
  function watch(title = false) {
    const rows = [];
    auto = !title;
    intro = { driving: !title, step(dt, u) {
      const take = touched(u);
      rows.push({ dt, ...u, take });
      if (take) { auto = false; if (title) intro = null; }
    }};
    return rows;
  }
  const loadCar = async target => target, ground = null, env = null, routeRequest = 0;
  const camera = {}, renderer = { compile() {} }, scene = { add() {}, remove() {} };
  const land = { uniforms: { debugMap: {} } }, scenery = { root: {} }, road = { mesh: {} };
  function *carGeometry(file) { yield; return file; }
  function Vehicle(_, m, target) { return createVehicle(target); }
  function changeSetting(k, v) { settings[k] = v; if (k === 'camera') view(v); }
  ${names.map(name => text(declaration(name))).join('\n')}
  const hooks = { ${hooks.join(',\n')} };
  // 只画轮子，在真实 Vehicle.draw 上验证正放、停转与倒放的时间符号。
  function updateView(${view.params.map(text).join(', ')}) { const ox = 0, oy = 0; ${text(wheel)} }
  function loop(now, dt) {
    ${source.slice(begin.start, end.end)}
    car.beginView(Math.min(1, accumulator / STEP));
    ${text(update)}
    car.endView();
  }
  return { loop, game, roadside, rewind, press, ui, watch, tilt: v => gyro = v, get car() { return car; }, get mode() { return mode; }, view, switchCar, ...hooks };
`, ['fixture']);

const settings = fresh(), jobs = new Jobs();
let now = 1000, active, checks = 0;
const { input, classes, pads, pad, button, press, release, touch, undo, canvas } = deviceFixture({
  now: () => now, settings, act: name => active.press[name](), driving: () => active?.ui.screen === 'drive',
});
const check = (ok, label) => { checks++; assert.ok(ok, label); };
const pending = [], disposed = [];
function createVehicle(id) {
  const car = motion(plain(0), id);
  car.reset(OX, OY, 0);
  car.body = {
    position: { set() {} }, rotation: { set() {} }, visible: true,
    traverse(fn) { if (car.cabin?.mounted) fn({ geometry: { dispose: () => disposed.push('重复') } }); },
  };
  car.draw = Vehicle.prototype.draw;
  car.automatic = () => ({ gas: 0, steer: 0, brake: 0 });
  car.finish = { lampNight: {}, brakeLamp: {} };
  car.wheels = car.core.wheels.map(w => ({
    x: 0, y: 0, z: 0, R: w.rollingRadius, front: w.front,
    pivot: { position: { set() {} }, rotation: {} }, spin: { rotation: { x: 0 } },
  }));
  car.plateTex = { dispose() {} };
  car.setInside = function(c) { this.inside = !!c; if (c) { this.cockpit = c; c.mounted = true; } };
  car.setLowDetail = () => {};
  return car;
}
function loadCockpit(id) {
  const cabin = {
    id, mounted: false, turn() {}, dispose: () => disposed.push(id),
    group: { traverse() {}, removeFromParent() { cabin.mounted = false; } },
  };
  function *decode() { yield; return cabin; }
  return new Promise(resolve => pending.push(async () => resolve(await jobs.add(decode(), foreground, 'cockpit'))));
}
function start() {
  input.reset();
  classes.clear();
  for (const b of pad.buttons) { b.pressed = false; b.value = 0; }
  const w = active = create({ rewinder, input, settings, STEP, createVehicle, OX, OY, loadCockpit, jobs, foreground });
  w.go = (dt = STEP) => { now += dt * 1000; w.loop(now, dt); };
  for (let f = 0; f < 210; f++) w.go();
  check(w.rewind.ready, '已录制');
  return w;
}
pads[0] = pad;
{
  const w = start(), flight = w.watch();
  button('RT', .45);
  w.go();
  check(flight[0].take && flight[0].gas > .4 && w.car.core.controls.throttle > 0, '右扳机同一物理步接管并踩油门');
  button('RT', 0); w.go();
  touch(canvas, 'down', 6, 190, 320);
  touch(canvas, 'move', 6, 135, 320);
  w.go();
  check(flight.at(-1).take && flight.at(-1).steer < 0, '触摸转向接管');
  touch(canvas, 'up', 6);
  settings.tilt = true;
  w.tilt(.03); w.go();
  check(!flight.at(-1).take, '手机轻微晃动不抢车');
  w.tilt(.22); w.go();
  check(flight.at(-1).take, '倾斜转向接管');
  settings.tilt = false;
  for (const key of ['KeyE', 'Space', 'KeyS', 'KeyD']) {
    press(key); w.go(); release(key);
    check(flight.at(-1).take, key + ' 可接管');
  }
}
{
  const w = start(), flight = w.watch();
  now += 10; press('KeyW'); now += 26; release('KeyW'); now -= 36;
  w.go(.085);
  check(flight.length === 5 && flight.map(r => +r.take).join('') === '11000', '85ms 帧内的 26ms 短按保留两步');
  press('KeyR'); w.go(.085);
  check(w.rewind.on && flight.length === 5, '倒带时不开下一段');
  release('KeyR');
  while (w.rewind.on) w.go();
  check(flight.length === 5, '松手当帧不补算开场时长');
  w.go();
  check(flight.length === 6, '倒带之后恢复开场时钟');
}
{
  const w = start(), title = w.watch(true), steps = w.game.steps;
  settings.autoGas = true;
  for (let i = 0; i < 42; i++) w.go();
  check(!title.some(r => r.take) && steps === w.game.steps, '机场片名期间自动油门不擅自开走');
  press('KeyW'); w.go(); release('KeyW');
  check(title.at(-1).take && w.game.steps === steps + 1 && w.car.core.controls.throttle > 0, '机场油门接管立即开始驾驶');
  settings.autoGas = false;
}
{
  const w = start(), n = w.game.steps;
  button('LB', 1); w.go(.085);
  check(w.rewind.on && w.game.steps === n, 'LB 触发同帧不能补算正向物理步');
  button('LB', 0); press('KeyE'); release('KeyE');
  for (let f = 0; f < 300 && w.rewind.on; f++) w.go();
  check(!input.shift(), '倒带退出丢弃缓存换挡');
  check(w.roadside.done === 1 && !classes.has('rewinding'), '正常退出倒带');
}
{
  const w = start();
  press('KeyR'); w.go(.05); release('KeyR');
  press('KeyT'); w.go(.04); release('KeyT'); w.go(.01);
  check(!w.rewind.on && !w.rewind.ready && !classes.has('rewinding') && Math.abs(w.car.x - OX - 1000) < 1, '倒带中复位后保持复位');
}
{
  const w = start();
  press('KeyT'); for (let i = 0; i < 45; i++) w.go(); release('KeyT');
  check(Math.abs(w.car.x - OX - 1000) < 1, '自由驾驶 T 长按也能复位');
}
{
  const w = start();
  touch(undo, 'down', 7); w.go(.05); button('START', 1); w.go(.05); touch(undo, 'up', 7);
  check(!w.rewind.on && !classes.has('rewinding') && w.ui.screen === 'pause' && w.roadside.done === 1, '手柄暂停时终止触屏倒带');
}
{
  const w = start(); w.raceLeft({ phase: 'running' });
  check(!w.rewind.ready, '退赛清带');
}
{
  const w = start(), wheel = w.car.wheels[0].spin.rotation;
  w.car.settle(OX, OY, 0, 14);
  for (let i = 0; i < 90; i++) w.go();
  const angle = wheel.x;
  check(angle > 10, '前进轮辋正转');
  w.ui.show('pause'); w.go(.08);
  check(wheel.x === angle, '暂停轮辋不空转');
  w.ui.show('drive'); w.go();
  press('KeyR'); w.go(.08);
  check(wheel.x < angle, '倒带时车轮随画面反转');
  release('KeyR');
}
const close = pumpJobs(jobs, () => false, () => false);
const timeout = setTimeout(() => { throw Error('未等到前台解码'); }, 10000);
try {
  const w = start();
  let background = 0;
  jobs.add((function *() { background++; })(), 1, 'traffic');
  w.view('cockpit'); w.view('chase'); w.view('cockpit');
  check(pending.length === 1, '同台异步加载合并');
  await pending.shift()();
  check(w.car.inside && w.car.body.visible, '切回座舱启用');
  await w.switchCar('civic');
  check(!w.rewind.ready, '切车清旧带');
  check(!w.car.body.visible && !w.car.inside, '新舱没到先隐藏车身');
  check(disposed.join() === 'rx7', '前车座舱释放一次');
  await w.switchCar('D');
  await pending.shift()();
  check(disposed.at(-1) === 'civic' && !w.car.inside && !w.car.cabin, '上一台车迟到座舱直接释放');
  w.view('near'); await pending.shift()();
  check(!w.car.inside && w.car.body.visible && w.car.cabin.id === 'D', '外观视角加载完不切回');
  w.view('cockpit');
  check(w.car.inside && w.car.body.visible && !pending.length, '缓存命中新车座舱');
  for (let i = 0; i < 65; i++) w.go();
  check(w.rewind.ready, '机场 Jimny 有独立倒带');
  w.ui.show('pause');
  await w.switchCar('C');
  await pending.shift()();
  check(!w.rewind.ready && w.car.id === 'C' && w.car.inside && w.car.cabin.id === 'C', '首次领车切换到 GTI 座舱，旧带不跟车');
  const award = intro => {
    const trace = [];
    driveAway({ hide() {} }, { progress: { intro }, actions: { hop: id => trace.push(id) } }, seconds => trace.push(seconds));
    return trace.join(',');
  };
  check(award(4) === '0,capital', '传送第一营地不延续终点绕车过渡');
  check(award(5) === '1.1', '原地领车保持过渡');
  w.ui.show('drive');
  press('KeyW'); w.go(); release('KeyW');
  check(w.car.core.controls.throttle > 0, '新车接手第一步响应油门');
  check(!background && jobs.queue.length === 1, '无 RAF 的前台任务不消耗车流队列');
  jobs.run();
  check(background === 1 && !jobs.queue.length, '常规帧可以继续车流生成');
} finally {
  clearTimeout(timeout);
  close();
}
console.log(checks + ' 项主流程驾驶输入、倒带、复位和异步座舱切换检查');
