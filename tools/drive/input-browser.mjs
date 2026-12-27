// 浏览器真 DOM 与指针捕获。手柄状态用固定样本，震动与实际设备延迟另需真机。
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { withBrowser } from '../cdp.mjs';
import { loadPage } from './load-page.mjs';

const html = (await fs.readFile(new URL('../../index.html', import.meta.url), 'utf8')).replace(
  '<script type="module" src="/src/main.js"></script>',
  `<script type="module">
  import { controls } from '/src/input/drive-input.js';
  import { fresh } from '/src/settings.js';
  import { watchScreen } from '/src/ui/screen.js';
  import '/src/shell/settings.css';
  watchScreen();
  document.getElementById('loading').hidden = true;
  const hud = document.getElementById('hud'), box = document.createElement('section');
  hud.hidden = false; box.className = 'modal'; box.hidden = true; hud.append(box);
  const prefs = fresh(), events = [], pads = [];
  Object.defineProperty(navigator, 'getGamepads', { value: () => pads });
  const input = controls(document.getElementById('world'), {
    act: k => events.push(k), settings: () => prefs,
    driving: () => !document.querySelector('#hud .modal:not([hidden])'),
  });
  window.probe = {
    box, pads,
    read() {
      input.poll(performance.now());
      return { ...input.read(), kind: input.state.kind, rear: input.state.rear, shift: input.shift(), actions: events.splice(0) };
    },
    layout(left) {
      input.reset();
      document.body.classList.toggle('lefty', prefs.lefty = left);
      const at = key => {
        const r = document.querySelector('[data-key="' + key + '"]').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height * .19 };
      };
      return [at('gas'), at('brake'), at('hand')];
    },
  };
  </script>`,
);
const server = await createServer({ configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
server.middlewares.use('/input-test.html', async (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml('/input-test.html', html));
});
try {
  await server.listen();
  await withBrowser(async ({ send, evaluate, on }) => {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const screen = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 2 });
    await screen(844, 390);
    await loadPage({ send, on }, 'http://127.0.0.1:' + server.httpServer.address().port + '/input-test.html?ui=phone');
    assert.ok(await evaluate('!!window.probe'), '未载入输入台架');
    const read = () => evaluate('new Promise(r => requestAnimationFrame(() => r(probe.read())))');
    const key = (type, code, autoRepeat = false) => send('Input.dispatchKeyEvent', { type, code, key: code.slice(-1).toLowerCase(), autoRepeat });
    const touch = (type, ...points) => send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints: points.map((p, id) => ({ ...p, id })) });
    const quiet = s => !s.gas && !s.brake && !s.steer && !s.hand && !s.rear && !s.shift;
    for (const [w, h] of [[844, 390], [667, 375]]) {
      await screen(w, h); await read();
      for (const left of [false, true]) {
        const [gas, brake, hand] = await evaluate('probe.layout(' + left + ')');
        const pivot = { x: w * (left ? .76 : .24), y: h * .61 };
        assert.ok((left ? gas.x < w / 2 : gas.x > w / 2) && gas.y > 0, '踏板布局');
        await touch('Start', pivot, gas, brake, hand);
        const pedals = await read();
        assert.ok(pedals.gas === 1 && pedals.brake === 1 && pedals.hand === 1 && pedals.analogPedals, JSON.stringify(pedals));
        await touch('Move', { ...pivot, x: pivot.x + .13 * w }, gas, brake, hand);
        assert.equal((await read()).steer, 1);
        await touch('Move', { ...pivot, x: pivot.x - .13 * w }, gas, brake, hand);
        assert.equal((await read()).steer, -1);
        await touch(left ? 'Cancel' : 'End');
        assert.ok(quiet(await read()), '取消和松手都必须复原');
        await touch('Start', gas);
        await touch('Move', brake);
        const swap = await read();
        assert.ok(!swap.gas && swap.brake === 1, '单指切刹车');
        await touch('Move', gas);
        const restore = await read();
        assert.ok(restore.gas === 1 && !restore.brake, '单指切油门');
        await touch('End');
        assert.ok(quiet(await read()));
        console.log(w + '×' + h, left ? '左手踏板' : '右手踏板', '四指操控、捕获释放和单指切踏板通过');
      }
    }
    await key('keyDown', 'KeyD'); await key('keyDown', 'KeyA');
    assert.equal((await read()).steer, -1);
    await key('keyUp', 'KeyA');
    assert.equal((await read()).steer, 1);
    await evaluate('probe.box.hidden = false');
    const menu = await read();
    assert.ok(!menu.enabled && quiet(menu));
    await evaluate('probe.box.hidden = true');
    await key('keyDown', 'KeyD', true);
    assert.ok(quiet(await read()));
    await key('keyUp', 'KeyD');
    await evaluate(`probe.pads.push({ index: 0, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({length: 16}, () => ({ value: 0, pressed: false })) })`);
    await read();
    await evaluate('probe.pads[0].buttons[7].value = .45');
    assert.ok((await read()).gas > .4);
    await evaluate('dispatchEvent(new Event("blur"))');
    assert.ok(quiet(await read()));
    await evaluate('dispatchEvent(new Event("focus"))');
    assert.ok(quiet(await read()));
    await evaluate('probe.pads[0].buttons[6].value = 1');
    const safe = await read();
    assert.ok(!safe.gas && safe.brake === 1);
    console.log('键盘反打、菜单吞键、失焦及独立扳机通过');
    await evaluate('probe.box.hidden = false; probe.pads[0].buttons[6].value = 0; probe.pads[0].buttons[7].value = .067');
    await read();
    await evaluate('probe.box.hidden = true');
    assert.ok(quiet(await read()));
    await evaluate('probe.pads[0].buttons[7].value = .8');
    const held = await read();
    assert.ok(held.gas > .8 && held.kind === 'pad');
    // 上一轮是 667×375 左手布局，屏幕右侧滑动转向。按住时保留扳机，抬手恢复手柄。
    await touch('Start', { x: 500, y: 209 });
    await touch('Move', { x: 540, y: 209 });
    const mixed = await read();
    assert.ok(mixed.steer > .5 && mixed.gas === held.gas && mixed.kind === 'touch', JSON.stringify(mixed));
    await touch('End');
    const again = await read();
    assert.ok(!again.steer && again.gas === held.gas && again.kind === 'pad');
    console.log('暂停时松到底仍有残量的扳机、触屏转向和手柄油门交接通过');
  });
} finally {
  await server.close();
}
