// node tools/drive/transition-check.mjs dist --tier=high --frames=1200 --route=city [--cpu|--buffers]
import assert from 'node:assert/strict';
import { profiles, scenePixels } from '../../src/quality.js';
import { cpuProbe, allocationProbe } from './transition-probe.mjs';

// 只替换驾驶时钟。资源加载、浏览器刷新与任务调度仍走实时时钟。
// info 默认每次 renderer.render 重置。按整个驾驶帧清零才能计入倒影和后期。
function clock() {
  const raf = window.requestAnimationFrame.bind(window);
  let tick, step = 0, running = false, ready = false, capture, calls, triangles, empty, last, intervals, keys;
  let gl, timer, disjoint, pending = [], gpu = [];
  // 逐帧配对整段驾驶的查询。只回收驱动已完成的结果，尾部读回单列在主线程计时之外。
  function collect() {
    if (!timer) return;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const q of pending) gl.deleteQuery(q);
      pending.length = gpu.length = 0;
      disjoint = true;
      timer = null;
      return;
    }
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = pending.shift();
      gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
  }
  window.driveTimers = async () => {
    const until = performance.now() + 30000;
    while (pending.length && performance.now() < until) {
      await new Promise(raf);
      collect();
    }
    const missing = pending.length;
    for (const query of pending) gl.deleteQuery(query);
    pending = [];
    const context = __g.renderer.getContext();
    const debug = context.getExtension('WEBGL_debug_renderer_info');
    const renderer = context.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : context.RENDERER);
    return { gpu: missing ? [] : gpu, disjoint, missing, renderer };
  };
  function press(code, down, time) {
    const e = new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles:true, cancelable:true });
    Object.defineProperty(e, 'timeStamp', { value:time });
    document.dispatchEvent(e);
  }
  // 首步多留 1 微秒，避免 1/60 秒的舍入误差把物理步推迟一帧。资源加载时固定在起点。
  const driveTime = step => 1 + step * 1000/60 + (step ? .001 : 0);
  window.startDrive = fn => { tick = fn; requestAnimationFrame(tick); };
  window.requestAnimationFrame = fn => fn !== tick ? raf(fn) : raf(t => {
    if (ready && !running) return requestAnimationFrame(tick);
    if (running) step++;
    const at = driveTime(step);
    if (!capture) return fn(at);
    if (last !== undefined) intervals.push(t-last);
    last = t;
    const action = keys?.get(capture.length);
    if (action) press(...action, at-1000/60);
    const info = __g.renderer.info, autoReset = info.autoReset;
    if (info.reset) {
      info.autoReset = false;
      info.reset();
    }
    if (timer) collect();
    const query = timer && gl.createQuery();
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    const start = performance.now();
    try {
      fn(at);
      capture.push(performance.now()-start);
      calls += info.render.calls;
      triangles += info.render.triangles;
      if (!info.render.calls) empty++;
    } finally {
      if (query) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push(query);
      }
      info.autoReset = autoReset;
    }
  });
  window.warmDrive = async () => {
    ready = running = true;
    const warmup = __g.game.race ? 181 : 120;
    while (step < warmup) await new Promise(raf);
    running = false;
  };
  window.measureDrive = async (count, skipGpu, player) => {
    const { frames:first, east, north, sceneSize } = __g.stats();
    const start = { east, north, sceneSize, elapsed:__g.game.race?.elapsed };
    const times = [];
    if (!skipGpu) {
      gl = __g.renderer.getContext();
      timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (timer) gl.getParameter(timer.GPU_DISJOINT_EXT);
    }
    calls = triangles = empty = 0;
    intervals = [];
    last = undefined;
    capture = times;
    __g.auto(!player);
    keys = player ? new Map([[0,['KeyW',true]], [145,['KeyA',true]], [151,['KeyA',false]], [182,['KeyD',true]], [188,['KeyD',false]]]) : null;
    running = true;
    while (times.length < count) await new Promise(raf);
    running = false;
    capture = null;
    if (player) for (const code of ['KeyW','KeyA','KeyD']) press(code, false, driveTime(step));
    const canvas = __g.renderer.domElement;
    return { times, intervals, calls, triangles, start, first, empty, output:[canvas.width,canvas.height], end:__g.stats(), elapsed:__g.game.race?.elapsed };
  };
}

const routes = {
  ring: 'at=65.300729,-15.244890,-115.26',
  city: 'at=64.14709325,-21.93664998,-145.07',
  race: 'event=road-01',
  player: 'event=road-01',
};
function summary(times) {
  if (!times?.length) return null;
  const n = times.length;
  times.sort((a,b) => a-b);
  return { n, mean: times.reduce((a,b) => a+b)/n, p50: times[Math.floor(n*.5)], p95: times[Math.floor(n*.95)], p99: times[Math.floor(n*.99)] };
}

export async function measureFrames({ send, evaluate }, port, { tier, route = 'ring', cpu = false, buffers = false, frames, size = '1280x720' }, discovered) {
  const n = Number(frames);
  assert.ok(Number.isInteger(n) && n > 0 && Object.hasOwn(routes,route));
  assert.match(size, /^[1-9]\d*x[1-9]\d*$/);
  const [width,height] = size.split('x').map(Number);
  await send('Emulation.setDeviceMetricsOverride', { width, height, mobile:false, deviceScaleFactor:1 });
  await send('Page.enable');
  await send('Performance.enable', { timeDomain:'threadTicks' });
  const source = (buffers ? '('+allocationProbe+')(true,false);' : '') +
    [cpu && cpuProbe, discovered, clock].filter(Boolean).map(fn => '(' + fn + ')();').join('\n');
  await send('Page.addScriptToEvaluateOnNewDocument', { source });
  const meter = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const url = 'http://127.0.0.1:'+port+'/index.html?quality='+tier+'&ui=pc&t=14&weather=clear&drive&'+routes[route];
  await send('Page.navigate', { url });
  await evaluate(`(async()=>{
    const step=()=>new Promise(requestAnimationFrame);
    while(!window.__g || !__g.stats().texturesReady || __g.stats().pendingTiles || !document.getElementById('wipe').hidden) await step();
    await warmDrive();
  })()`, 1200000);
  const before = await meter();
  const { times, intervals, calls, triangles, start, first, empty, output, end, elapsed } =
    await evaluate('measureDrive('+n+','+(cpu || buffers)+','+(route === 'player')+')', 1200000);
  const after = await meter();
  const { gpu, disjoint, missing, renderer } = await evaluate('driveTimers()', 45000);
  if (gpu.length) assert.equal(gpu.length, n);
  assert.equal(end.ui,'drive');
  assert.equal(end.quality,tier);
  assert.equal(end.failedTiles.length,0);
  assert.equal(times.length,n);
  assert.equal(intervals.length,n-1);
  assert.equal(end.frames-first,n);
  const scale = profiles[tier].scale;
  assert.deepEqual(output, [Math.floor(width * scale), Math.floor(height * scale)], '输出尺寸不符');
  assert.deepEqual(end.sceneSize, start.sceneSize, '采样中途改变了场景尺寸');
  const internal = tier === 'high' ? Math.min(1, Math.sqrt(scenePixels(renderer, 'normal') / (width * height))) : 1;
  assert.deepEqual(end.sceneSize, output.map(v => Math.round(v * internal)), '场景尺寸不符');
  const displacement = Math.hypot(end.east - start.east, end.north - start.north);
  assert.ok(Number.isFinite(displacement) && (n < 120 || displacement > 1), '驾驶采样没有有效位移');
  if (route === 'race' || route === 'player') {
    // 赛事每两个物理步结算一次，奇数帧采样与驾驶时钟最多相差半个赛事步。
    const duration = elapsed - start.elapsed;
    assert.ok(duration > 0 && Math.abs(duration - n / 60) <= 1 / 60 + 1e-6, '比赛计时与驾驶帧数不符');
  }
  if (!cpu) {
    assert.equal(empty,0);
    assert.ok(triangles>0);
  }
  console.log(JSON.stringify({
    tier, route, cpu, buffers, renderer, output, screen:end.sceneSize, kmh:end.speedKmh, lat:end.lat, lon:end.lon, elapsed,
    start, east:end.east, north:end.north, displacement,
    missed:route === 'player' ? null : end.missingDetailFrames, tickMs:summary(times), rafMs:summary(intervals),
    threadMs:(after.ThreadTime-before.ThreadTime)*1000/n, scriptMs:(after.ScriptDuration-before.ScriptDuration)*1000/n,
    gpuMs:summary(gpu), gpuDisjoint:disjoint, gpuPending:missing, calls:cpu ? null : calls/n, triangles:cpu ? null : triangles/n,
  }));
}
