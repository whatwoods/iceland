// 用法：node tools/cdp.mjs URL 表达式文件。CHROME_BIN 可指定 Headless Shell。
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

// 在本机已经开启调试的真 GPU 浏览器内使用临时上下文，断开后由浏览器回收。
async function isolatedPage(port) {
  const origin = 'http://127.0.0.1:' + Number(port);
  const version = await (await fetch(origin + '/json/version')).json();
  const browser = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    browser.onopen = resolve;
    browser.onerror = reject;
  });
  let id = 0;
  const request = (method, params) => new Promise((resolve, reject) => {
    const current = ++id;
    browser.onmessage = ({ data }) => {
      const reply = JSON.parse(data);
      if (reply.id !== current) return;
      if (reply.error) reject(Error(reply.error.message));
      else resolve(reply.result);
    };
    browser.onclose = () => reject(Error('浏览器调试连接已关闭'));
    browser.send(JSON.stringify({ id: current, method, params }));
  });
  try {
    const { browserContextId } = await request('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await request('Target.createTarget', { browserContextId, url: 'about:blank' });
    const tabs = await (await fetch(origin + '/json/list')).json();
    const target = tabs.find((tab) => tab.id === targetId);
    if (!target) throw Error('临时测试页面未注册');
    return { target, browser };
  } catch (error) {
    browser.close();
    throw error;
  }
}

export async function withBrowser(run) {
  const profileRoot = new URL('../data-raw/', import.meta.url);
  await mkdir(profileRoot, { recursive: true });
  const port = process.env.CDP_PORT;
  const dir = port ? null : await mkdtemp(new URL('chrome-', profileRoot));
  const software = process.env.SWIFTSHADER === '1';
  const args = [
    '--remote-debugging-port=0',
    '--user-data-dir=' + dir,
    '--no-first-run',
    '--disable-gpu-shader-disk-cache',
    '--no-default-browser-check',
    '--enable-precise-memory-info',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--window-size=1280,800',
  ];
  if (software)
    args.push(
      '--single-process',
      '--no-zygote',
      '--no-sandbox',
      '--disable-gpu-compositing',
      '--in-process-gpu',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    );
  if (!software && process.platform === 'darwin' && process.env.CHROME_BIN?.endsWith('/chrome-headless-shell'))
    args.push('--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=metal', '--mute-audio');
  if (process.env.CHROME_ARGS) args.push(...process.env.CHROME_ARGS.split(' '));
  const chrome = port ? null : spawn(
    process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [...args, 'about:blank'],
    { stdio: 'ignore' },
  );
  // 脚本被中断时也要带走浏览器，否则它会一直占着显卡。
  if (chrome) process.once('exit', () => chrome.kill());
  const ended = chrome && new Promise((resolve) => chrome.once('exit', resolve));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let ws, shared;
  try {
    if (port) shared = await isolatedPage(port);
    let target = shared?.target;
    for (let i = 0; i < 100 && !target; i++) {
      if (chrome.exitCode !== null || chrome.signalCode)
        throw Error('Chrome 提前退出 ' + (chrome.signalCode || chrome.exitCode));
      await sleep(100);
      try {
        const port = parseInt(await readFile(join(dir, 'DevToolsActivePort'), 'utf8'));
        const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
        target = list.find((t) => t.type === 'page');
      } catch {}
    }
    if (!target) throw Error('等待 Chrome 调试端口超时');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let id = 0;
    const pending = new Map(),
      errors = [],
      // 诊断脚本可订阅 CDP 事件，例如 Tracing.dataCollected
      listeners = new Map();
    ws.onclose = () => {
      for (const call of pending.values()) call.reject(Error('Chrome 调试连接已关闭'));
      pending.clear();
    };
    ws.onmessage = ({ data }) => {
      const d = JSON.parse(data),
        call = pending.get(d.id);
      if (call) {
        pending.delete(d.id);
        if (d.error) call.reject(Error(d.error.message));
        else call.resolve(d.result);
      }
      if (d.method && listeners.has(d.method)) for (const cb of listeners.get(d.method)) cb(d.params);
      if (d.method === 'Runtime.consoleAPICalled' && ['warning', 'error'].includes(d.params.type)) {
        const text = d.params.args.map((a) => a.value ?? a.description).join(' ');
        console.error(d.params.type, text);
        if (d.params.type === 'error' || (process.env.M2B_AUDIT && /\bthree(?:\.|\b)/i.test(text)))
          errors.push(text);
      }
      if (d.method === 'Runtime.exceptionThrown')
        errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
      });
    await send('Runtime.enable');
    if (process.env.DPR || process.env.SIZE) {
      const [width, height] = (process.env.SIZE || '390x844').split('x').map(Number);
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: Number(process.env.DPR) || 1,
        mobile: process.env.DESKTOP !== '1',
      });
    }
    async function evaluate(expression, timeout = 600000) {
      const res = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        timeout,
      });
      if (res.exceptionDetails)
        throw Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      if (errors.length) throw Error(errors.join('\n'));
      return res.result.value;
    }
    const audit = Boolean(process.env.M2B_AUDIT);
    const programs = [];
    if (audit) {
      await send('Page.enable');
      // 链接后保留句柄，延迟到卸载页面时反射，避免冷启动同步等待 GPU。
      function observePrograms() {
        const proto = WebGL2RenderingContext.prototype;
        const link = proto.linkProgram,
          remove = proto.deleteProgram;
        const entries = new Map();
        let links = 0;
        const samplerTypes = new Set(
          [...Object.getOwnPropertyNames(proto), ...Object.getOwnPropertyNames(WebGLRenderingContext.prototype)]
            .filter((name) => /^(?:INT_|UNSIGNED_INT_)?SAMPLER_(?:2D|3D|CUBE)/.test(name))
            .map((name) => proto[name]),
        );
        function inspect(gl, p) {
          if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
          let total = 0;
          const names = [];
          for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
            const u = gl.getActiveUniform(p, i);
            if (samplerTypes.has(u.type)) {
              total += u.size;
              names.push(u.name);
            }
          }
          return { total, names: names.join(',') };
        }
        const retired = [];
        proto.linkProgram = function (program) {
          link.call(this, program);
          links++;
          entries.set(program, this);
        };
        proto.deleteProgram = function (program) {
          if (entries.has(program)) {
            retired.push(inspect(this, program));
            entries.delete(program);
          }
          remove.call(this, program);
        };
        window.__linkedProgramCount = () => links;
        window.__samplerReport = () => retired.concat(Array.from(entries, ([p, gl]) => inspect(gl, p)));
      }
      await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + observePrograms.toString() + ')()' });
    }
    async function collectPrograms() {
      const rows = await evaluate('window.__samplerReport?.() || []');
      programs.push(...rows);
    }
    const result = await run({
      send: async (method, params, sessionId) => {
        if (audit && method === 'Page.navigate') await collectPrograms();
        return send(method, params, sessionId);
      },
      evaluate,
      errors,
      sleep,
      on: (method, cb) => listeners.set(method, [...(listeners.get(method) || []), cb]),
    });
    if (audit) {
      await collectPrograms();
      console.table(programs.map((row, i) => ({ program: i + 1, ...row })));
      if (!programs.length || programs.some((row) => row.total > 14)) throw Error('着色器采样器预算检查失败');
    }
    return result;
  } finally {
    if (ws) ws.close();
    shared?.browser.close();
    if (chrome) {
      chrome.kill();
      await ended;
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [url, exprFile] = process.argv.slice(2),
    expr = await readFile(exprFile, 'utf8');
  const result = await withBrowser(async ({ send, sleep, evaluate }) => {
    await send('Page.navigate', { url });
    await sleep(Number(process.env.WAIT ?? 6000));
    return evaluate(expr);
  });
  console.log(JSON.stringify(result, null, 2));
}
