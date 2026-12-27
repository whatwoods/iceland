// 由 transition-check.mjs --controls=pc|phone 调用。临时页只替换手柄读数，--cpu 另跳过绘制。
import assert from 'node:assert/strict';
import { cpuProbe } from './transition-probe.mjs';
import { loadPage } from './load-page.mjs';
import { PAD } from '../../src/core/kit/gamepad.js';

function simulatedPad() {
  const pad = { index: 0, connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  window.pull = (i, value) => {
    pad.buttons[i] = { value, pressed: value > .5 };
    pad.timestamp = performance.now();
  };
}

async function until(test) {
  const start = performance.now();
  do {
    await new Promise(requestAnimationFrame);
    const s = window.__g?.stats();
    if (!s && document.getElementById('loading').hidden) throw Error(document.querySelector('output').textContent);
    if (s && test(s) && document.getElementById('wipe').hidden) return s.ui;
  } while (performance.now() - start < 240000);
  throw Error('等待操作失败 ' + test + ' ' + document.body.className);
}

export async function controlRoute(browser, url, mode, cpu, race) {
  const { send, evaluate } = browser, phone = mode === 'phone';
  const source = (cpu ? '(' + cpuProbe + ')();' : '') + '(' + simulatedPad + ')();';
  await send('Page.addScriptToEvaluateOnNewDocument', { source });
  await send('Emulation.setDeviceMetricsOverride', {
    mobile: phone, width: phone ? 844 : 1280, height: phone ? 390 : 720, deviceScaleFactor: 1,
  });
  await loadPage(browser, race ? url + '&drive' : url);
  const wait = test => evaluate('(' + until + ')(s => ' + test + ')', 260000);
  const frames = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(0)))))');
  const push = async (button, value) => {
    await evaluate('pull(' + PAD[button] + ',' + value + ')');
    await frames();
  };
  const tap = async button => { await push(button, 1); await push(button, 0); };
  const enter = async () => {
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    await frames();
  };
  if (race) return acrossRaces({ mode, evaluate, wait, tap, push });
  await wait("s.car === 'super' && __g.opening()?.driving && s.teleportReadyMs != null");
  await push('RT', .5);
  await wait("Math.abs(__g.vehicle().core.controls.throttle - .5) < .001 && !__g.film.on");
  await push('RT', 0);
  if (phone) await tap('UP'); else await enter();
  await wait("s.car === 'D' && !__g.opening() && s.teleportReadyMs != null");
  console.log(mode, '借车时扳机接管、跳过和机场提车通过');
  await evaluate("__g.ui('home')");
  await frames();
  await tap('START');
  assert.equal(await evaluate('__g.stats().ui'), 'drive');
  await push('RT', .72);
  await wait('__g.vehicle().core.controls.throttle > .6');
  await evaluate("navigator.getGamepads()[0].axes[0] = .9");
  await frames();
  await tap('START');
  assert.equal(await evaluate('__g.stats().ui'), 'pause');
  await frames();
  assert.ok(await evaluate("document.activeElement?.matches('#pause .go')"), '弯中暂停不能带走焦点');
  await evaluate("navigator.getGamepads()[0].axes[0] = 0");
  await push('RT', .067);
  await tap('A');
  assert.equal(await evaluate('__g.stats().ui'), 'drive');
  await push('RT', .8);
  await wait('__g.vehicle().core.controls.throttle > .8');
  await push('RT', 0);
  console.log(mode, '首页 START 上路、暂停、A 继续和再次给油通过');
  // 从机场到首场的循迹与制动见 opening-drive.mjs --lesson。这里单独测赛前入口和倒数。
  await evaluate('(()=>{const c=__g.vehicle(),e=__g.game.content.events.find(e=>e.intro); c.reset(...e.start,0)})()');
  await wait("__g.game.entry && document.querySelector('#entry .go:enabled')?.offsetParent");
  if (phone) await tap('UP'); else await enter();
  await wait("__g.game.race?.phase === 'grid' && document.querySelector('#grid .go')?.offsetParent");
  await frames();
  if (phone) await tap('A'); else await enter();
  await wait("__g.game.race?.phase === 'countdown'");
  console.log(mode, phone ? '十字键上进场、A 出发通过' : '回车进场与出发通过');
}

// 两场实岛比赛，中间退回自由驾驶。按键和长按经过真实菜单与 fixed-step，直接选择场次省去转场赶路。
async function acrossRaces({ mode, evaluate, wait, tap, push }) {
  const check = async (test, label) => assert.ok(await evaluate('!!(' + test + ')'), label);
  await wait("s.car === 'D' && !__g.opening() && s.teleportReadyMs != null");
  await evaluate("__g.event('road-01'); void 0");
  await wait("__g.game.race?.phase === 'countdown'");
  // 赛前尝试倒带不生效，留下录制器引用以便只读观察后续手柄操作。
  await evaluate('window.rv = __g.rewind(); void 0');
  await check('!rv.on && !rv.ready', '首场不能继承机场录像');
  await wait("__g.game.race.phase === 'running'");
  await push('RT', .83);
  await wait("__g.game.race.elapsed > 8 && rv.ready");
  await push('LB', 1);
  await check('rv.on && rv.back > 0', 'LB 未能开始倒带');
  for (const camera of ['near', 'hood', 'cockpit']) {
    await tap('X');
    await check('__g.vehicle().settings.camera === "' + camera + '"', '倒带切换 ' + camera);
  }
  await push('LB', 0);
  await wait('!rv.on && __g.vehicle().inside && __g.game.race.rewound');
  await check('__g.vehicle().body.visible && __g.vehicle().cabin', '松开倒带后座舱未启用');
  await wait('__g.game.race.elapsed > 3.5 && rv.ready');
  await push('LB', 1);
  await tap('START');
  await check("!rv.on && __g.stats().ui === 'pause' && !document.body.classList.contains('rewinding')", '倒带时暂停');
  await push('LB', 0);
  await push('RT', 0);
  await tap('A');
  await push('RT', .66);
  await wait("__g.vehicle().core.controls.throttle > .6 && s.ui === 'drive'");
  console.log(mode, '赛事倒带中连切三种视角、暂停、恢复油门通过');

  await push('BACK', 1);
  await wait("__g.game.race.phase === 'countdown'");
  await check('!rv.on && !rv.ready && !__g.game.race.rewound', '同场重开清带');
  await push('BACK', 0);
  await push('RT', 0);
  await wait("__g.game.race.phase === 'running' && rv.ready");
  await check('__g.vehicle().inside', '重开保留座舱');
  await evaluate('__g.game.leave(); void 0');
  await check('!rv.ready && !__g.game.race', '退赛清带');
  await wait('rv.ready');
  await evaluate("__g.event('road-02'); void 0");
  await check('!rv.ready && !__g.game.race.rewound', '下一场不能继承自由驾驶录像');
  await wait("__g.game.race.phase === 'running' && __g.game.race.elapsed > 1.5 && rv.ready");
  await push('RT', .91);
  await wait('__g.vehicle().core.controls.throttle > .85');
  await tap('X');
  await check("!__g.vehicle().inside && __g.vehicle().settings.camera === 'chase'", '次场回到追车');
  await tap('LB');
  await wait("!rv.on && __g.game.race.rewound");
  await check("__g.game.race.event.id === 'road-02' && __g.game.race.course.progress < 100", '倒带只能退回本场');
  await push('RT', 0);
  await evaluate('__g.game.leave(); void 0');
  await wait('!__g.game.race && rv.ready');
  console.log(mode, '同场重开、跨场、自由驾驶隔离和重新录制通过');
}
