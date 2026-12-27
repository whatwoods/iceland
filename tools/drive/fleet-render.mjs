// 真 WebGL 只计入队批次、缓冲上传和实际像素，不对比软件光栅器的绝对帧率。
// 使用项目 tools/cdp.mjs 的 CHROME_BIN 或 CDP_PORT。
import { createServer } from 'vite';
import { withBrowser } from '../cdp.mjs';
import assert from 'node:assert/strict';

async function probe(fast, prewarm = true) {
  const finish = fast ? (await import('/src/render/instance-batch.js')).finishBatch : (mesh) => {
    if (mesh.count) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  };
  const renderer = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(64, 48);
  const gl = renderer.getContext(), pix = new Uint8Array(64 * 48 * 4);
  let bytes = 0, queued = 0;
  const init = gl.bufferData, patch = gl.bufferSubData;
  gl.bufferData = function (...args) {
    bytes += args[1].byteLength || args[1];
    return init.apply(this, args);
  };
  gl.bufferSubData = function (...args) {
    bytes += args[4] ? args[4] * args[2].BYTES_PER_ELEMENT : args[2].byteLength;
    return patch.apply(this, args);
  };
  const scene = new T.Scene(), eye = new T.PerspectiveCamera(45, 4 / 3, .1, 100);
  eye.position.set(3, 2, 6);
  eye.lookAt(0, .8, 0);
  const key = new T.DirectionalLight(0xffe0ae, 2.1), sky = new T.HemisphereLight(0xfff4ed, 0x939699, 1.8);
  for (const light of [key, sky]) {
    light.layers.enable(2);
    if (fast) light.layers.enable(6);
    scene.add(light);
  }
  // 原配置由车漆探针把两盏灯都加入第 1 层。另测没有探针、仅靠第 6 层补光的情况。
  if (prewarm) carReflection(renderer, scene, [key, sky]);
  const cloud = new T.DataTexture(new Uint8Array([92, 135, 181, 255]), 1, 1);
  cloud.needsUpdate = true;
  const mat = rivalMaterial({ u: {
    cloudPhoto: { value: cloud }, daylight: { value: 1 }, cloud: { value: .31 },
    sun: { value: new T.Vector3(.1, .8, -.2).normalize() },
    skyK: { value: Array.from({ length: 8 }, () => new T.Vector3(.1, .22, .36)) },
  } });
  const all = [];
  // 历史上开过所有赛事、见过全部近远档车流，当前画面只有 7 辆对手。
  const rows = Object.keys(garage).map(id => [id, '-far', 7]);
  for (const { id } of traffic) rows.push([id, '-far', 22], [id, '-dot', 22]);
  const files = await Promise.all(rows.map(([id, kind]) => loadCar(id, kind)));
  for (const [i, file] of files.entries()) {
    const iter = farGeometry(file);
    let step;
    do step = iter.next(); while (!step.done);
    const n = rows[i][2], geo = signalGeometry(step.value.geometry, file, n);
    const mesh = new T.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    mesh.layers.enable(6);
    mesh.onBeforeRender = () => queued++;
    mesh.setColorAt(0, new T.Color(0xffffff));
    mesh.count = 0;
    scene.add(mesh);
    all.push(mesh);
    finish(mesh, true);
  }
  if (prewarm) renderer.compile(scene, eye);
  const warm = renderer.info.programs.length;
  function draw(layer = 0) {
    bytes = queued = 0;
    eye.layers.set(layer);
    if (layer === 6) { eye.layers.enable(1); eye.layers.enable(3); }
    renderer.render(scene, eye);
    gl.readPixels(0, 0, 64, 48, gl.RGBA, gl.UNSIGNED_BYTE, pix);
    const color = pix.reduce((sum, c, i) => i % 4 === 3 ? sum : sum + c, 0);
    return { queued, bytes, color, pixels: String.fromCharCode(...pix), calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, programs: renderer.info.programs.length };
  }
  const pose = new T.Matrix4(), tint = new T.Color();
  function race(n) {
    all.forEach((mesh, i) => {
      mesh.count = 0;
      if (i < n) {
        mesh.setMatrixAt(0, pose.makeTranslation((i - 3) * 1.2, 0, (i % 2) * 1.8));
        mesh.setColorAt(0, tint.setHex(0xff8833));
        signals(mesh, .75, 1);
        mesh.count = 1;
      }
      finish(mesh, true);
    });
  }
  const empty = draw();
  race(7);
  const first = draw(), mirror = draw(6);
  race(7);
  const rolling = draw();
  race(0);
  const paused = draw();
  mat.needsUpdate = true;
  for (let i = 0; i < 950; i++) race(0);
  const idle = draw();
  race(7);
  const resumed = draw();
  for (const mesh of all) {
    mesh.geometry.dispose();
    mesh.dispose();
  }
  mat.dispose();
  cloud.dispose();
  const released = renderer.info.memory.geometries;
  renderer.dispose();
  renderer.forceContextLoss();
  return { batches: all.length, warm, empty, first, mirror, rolling, paused, idle, resumed, released };
}
const server = await createServer({ configFile: false, appType: 'custom', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
server.middlewares.use('/fleet-test.html', async (req, res) => {
  const html = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="module">
    import * as T from 'three';
    import garage from '/src/generated/garage.js';
    import traffic from '/src/generated/traffic.js';
    import { loadCar, farGeometry } from '/src/fleet.js';
    import { carReflection } from '/src/world/car-reflection.js';
    import { signalGeometry, signals, rivalMaterial } from '/src/game/rival-material.js';
    window.runFleet = (${probe});
  </script>`;
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml('/fleet-test.html', html));
});
try {
  await server.listen();
  await withBrowser(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.httpServer.address().port + '/fleet-test.html' });
    await evaluate(`(async () => {
      const start = Date.now();
      while (!window.runFleet) {
        if (Date.now() - start > 60000) throw Error('载入车流台架超时');
        await new Promise(r => setTimeout(r, 25));
      }
    })()`, 90000);
    const base = await evaluate('window.runFleet(false)');
    const result = await evaluate('window.runFleet(true)');
    const cold = await evaluate('window.runFleet(true, false)');
    for (const key of ['empty', 'first', 'mirror', 'rolling', 'paused', 'idle', 'resumed']) {
      assert.ok(result[key].pixels === base[key].pixels && cold[key].pixels === base[key].pixels, key + ' 像素不同');
      assert.equal(result[key].calls, base[key].calls, key + ' 绘制次数不同');
      assert.equal(result[key].programs, result.warm, key + ' 没有正确预编译');
    }
    assert.ok(result.first.color > 0 && result.first.pixels === result.mirror.pixels && result.first.pixels === result.resumed.pixels);
    assert.ok(result.rolling.bytes < base.rolling.bytes && result.rolling.queued < base.rolling.queued);
    assert.equal(result.empty.queued + result.empty.bytes + result.paused.queued + result.idle.geometries + result.released, 0);
    console.log(result.batches, '个赛事和车流批次，空场上传', base.empty.bytes, '→', result.empty.bytes, 'B');
    console.log('七台对手，渲染队列', base.rolling.queued, '→', result.rolling.queued, '批，逐帧上传', base.rolling.bytes, '→', result.rolling.bytes, 'B');
    console.log('探针和预热开关、主镜头和后视镜层、闲置重入像素一致，闲置几何数', result.idle.geometries);
  });
} finally {
  await server.close();
}
