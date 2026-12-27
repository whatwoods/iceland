// node tools/drive/dial-coverage.mjs [车号...] [--fov=54] [--json]
// 用 Canvas 2D 读真实字形，CPU 计算驾驶位的几何遮挡。平路、头部居中，改变车速、挡位和前轮转角。
// 只测仪表数字。未模拟侧倾、手动环顾、屏幕 HUD、同图集指针或透明材质反光。
// --json 每项均为笔画面积百分比，digits 是各单字可见率，box 另计整个字框的可见率。
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import { withBrowser } from '../cdp.mjs';
import { loadPage } from './load-page.mjs';

const width = 1280, height = 720;
// turn 是 Motion.steer 的前轮弧度，右转为正。座舱按自身传动比驱动方向盘。
const poses = [
  ['直行', 60, 3, 0],
  ['左轻转', 48, 3, -.06], ['右轻转', 48, 3, .06],
  ['高速', 120, 5, 0],
  ['左大转', 22, 2, -.34], ['右大转', 22, 2, .34],
];

// 数字附近的深度图。保留主相机近裁面、网格显隐、驾驶位索引范围与面朝向。
// 正的相机纵深取倒数后在屏幕上做线性插值，数值越大越接近驾驶员。
function depthMask(camera, width, height) {
  const z = new Float32Array(width * height), labels = new Uint8Array(z.length);
  const view = new T.Matrix4(), p = new T.Vector3(), near = camera.near;
  let fx, fy, x0, x1, y0, y1;
  function reset(digits, mesh) {
    z.fill(0);
    fx = camera.projectionMatrix.elements[0] * width / 2;
    fy = camera.projectionMatrix.elements[5] * height / 2;
    x0 = width; y0 = height; x1 = y1 = -1;
    for (const { index } of digits) for (let i = index; i < index + 4; i++) {
      p.fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(mesh.matrixWorld).project(camera);
      const x = Math.floor((.5 + p.x / 2) * width), y = Math.floor((.5 - p.y / 2) * height);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    x0 = Math.max(0, x0 - 1); x1 = Math.min(width - 1, x1 + 1);
    y0 = Math.max(0, y0 - 1); y1 = Math.min(height - 1, y1 + 1);
  }
  function triangle(v, a, b, c, side, label) {
    const x = v[a], y = v[a + 1], depth = v[a + 2];
    const l = Math.max(x0, Math.ceil(Math.min(x, v[b], v[c]) - .5));
    const r = Math.min(x1, Math.floor(Math.max(x, v[b], v[c]) - .5));
    if (l > r) return;
    const t = Math.max(y0, Math.ceil(Math.min(y, v[b + 1], v[c + 1]) - .5));
    const d = Math.min(y1, Math.floor(Math.max(y, v[b + 1], v[c + 1]) - .5));
    if (t > d) return;
    const ux = v[b] - x, uy = v[b + 1] - y, vx = v[c] - x, vy = v[c + 1] - y;
    const det = ux * vy - uy * vx;
    if (Math.abs(det) < 1e-9 || side * det > 0) return;
    for (let j = t; j <= d; j++) for (let i = l; i <= r; i++) {
      const rx = i + .5 - x, ry = j + .5 - y;
      const u = (rx * vy - ry * vx) / det, w = (ux * ry - uy * rx) / det;
      if (u < 0 || w < 0 || u + w > 1) continue;
      const offset = j * width + i;
      const value = depth + u * (v[b + 2] - depth) + w * (v[c + 2] - depth);
      if (value > z[offset]) {
        z[offset] = value;
        labels[offset] = label;
      }
    }
  }
  function draw(mesh, label) {
    const mat = mesh.material;
    if (!mat.visible || !mat.depthWrite) return;
    const face = mat.side === T.DoubleSide ? 0 : mat.side === T.BackSide ? -1 : 1;
    const side = mesh.matrixWorld.determinant() < 0 ? -face : face;
    view.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    const { attributes: { position }, index, drawRange } = mesh.geometry;
    const end = Math.min((index || position).count, drawRange.start + drawRange.count);
    if (!end) return;
    const vertices = new Float32Array(3 * position.count);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(view);
      if (p.z > -near) continue;
      vertices[i * 3] = width / 2 - fx * p.x / p.z;
      vertices[i * 3 + 1] = height / 2 + fy * p.y / p.z;
      vertices[i * 3 + 2] = -1 / p.z;
    }
    for (let j = drawRange.start; j < end; j += 3) {
      const a = 3 * (index ? index.getX(j) : j), b = 3 * (index ? index.getX(j + 1) : j + 1);
      const c = 3 * (index ? index.getX(j + 2) : j + 2);
      const da = vertices[a + 2], db = vertices[b + 2], dc = vertices[c + 2];
      if (da && db && dc) triangle(vertices, a, b, c, side, label);
      else if (da || db || dc) {
        // 方向盘或立柱穿过近裁面时保留仍可见部分。
        const points = [a, b, c].map(k => new T.Vector3().fromBufferAttribute(position, k / 3).applyMatrix4(view));
        const clipped = [];
        const add = q => clipped.push(width / 2 - fx * q.x / q.z, height / 2 + fy * q.y / q.z, -1 / q.z);
        for (let k = 0; k < 3; k++) {
          const v = points[k], w = points[(k + 1) % 3];
          if (v.z <= -near) add(v);
          if ((v.z <= -near) !== (w.z <= -near)) add(p.lerpVectors(v, w, (-near - v.z) / (w.z - v.z)));
        }
        triangle(clipped, 0, 3, 6, side, label);
        if (clipped.length === 12) triangle(clipped, 0, 6, 9, side, label);
      }
    }
  }
  function read(point) {
    const distance = -point.z;
    if (distance < near || distance > camera.far) return 1;
    const x = Math.floor(width / 2 + fx * point.x / distance), y = Math.floor(height / 2 - fy * point.y / distance);
    if (x < 0 || x >= width || y < 0 || y >= height) return 1;
    const i = y * width + x;
    // 留半毫米消除斜面取两个相邻采样点造成的深度舍入差。
    return z[i] > 1 / (distance - .0005) ? labels[i] : 0;
  }
  return { reset, draw, read };
}

// 用转动和换挡识别活动方向盘与字模，兼容原车内饰和定制仪表的不同顺序。
function identify(cab, core, mesh) {
  const uv = mesh.geometry.attributes.uv;
  function snapshot(speed, angle) {
    cab.turn(angle, core, speed / 3.6);
    cab.group.updateMatrixWorld(true);
    return uv.array.slice();
  }
  const base = snapshot(123, 0), transforms = new Map();
  cab.group.traverse(o => { if (o.isMesh) transforms.set(o, o.matrixWorld.clone()); });
  const speed = snapshot(246, .06), wheel = new Set();
  for (const [o, m] of transforms) if (!m.equals(o.matrixWorld)) wheel.add(o);
  const reverse = snapshot(-123, 0), digits = [];
  for (let i = 0; i < uv.count; i += 4) {
    const changed = sample => sample[i * 2] !== base[i * 2];
    if (changed(speed)) digits.push({ index: i, type: 'speed' });
    else if (changed(reverse)) digits.push({ index: i, type: 'gear' });
  }
  if (!wheel.size || digits.filter(d => d.type === 'speed').length !== 3 || digits.filter(d => d.type === 'gear').length !== 1)
    throw Error('无法定位方向盘、三位车速或单个挡位');
  return { wheel, digits };
}

function measure(mesh, digits, mask, camera, atlas) {
  const { uv, position } = mesh.geometry.attributes;
  const view = new T.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
  const result = { speed: [], gear: [] };
  const p = new T.Vector3();
  for (const { index, type } of digits) {
    const u = Math.round(uv.getX(index) * atlas.width), v = Math.round((1 - uv.getY(index)) * atlas.height);
    const w = Math.round(uv.getX(index + 1) * atlas.width) - u;
    const h = Math.round((1 - uv.getY(index + 2)) * atlas.height) - v;
    if (!w) continue; // 两位车速不计空白的百位。
    const vertex = i => new T.Vector3().fromBufferAttribute(position, index + i).applyMatrix4(view);
    const origin = vertex(0), across = vertex(1).sub(origin), down = vertex(3).sub(origin);
    const bins = [0, 0, 0, 0, 0, 0];
    let box = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      p.copy(origin).addScaledVector(across, (i + .5) / w).addScaledVector(down, (j + .5) / h);
      const label = mask.read(p);
      if (!label) box++;
      if (atlas.data[((v + j) * atlas.width + u + i) * 4 + 3] / 255 >= mesh.material.alphaTest) bins[label]++;
    }
    if (!bins.some(Boolean)) throw Error('数字图集为空');
    result[type].push({ bins, box, area: w * h });
  }
  function summary(items) {
    const sum = list => list.reduce((a, b) => a + b, 0);
    const counts = items[0].bins.map((_, i) => sum(items.map(d => d.bins[i])));
    const percent = (n, total) => Math.round(1000 * n / total) / 10;
    const [visible, clipped, wheel, cabin, map, body] = counts.map(n => percent(n, sum(counts)));
    return { visible, clipped, wheel, cabin, map, body, box: percent(sum(items.map(d => d.box)), sum(items.map(d => d.area))),
      digits: items.map(d => percent(d.bins[0], sum(d.bins))) };
  }
  return { speed: summary(result.speed), gear: summary(result.gear) };
}

async function inspect(id, fov, poses, width, height) {
  const jobs = { add(it) { let r; do r = it.next(); while (!r.done); return Promise.resolve(r.value); } };
  const [cab, model] = await Promise.all([
    loadCockpit(id, jobs, { u: { daylight: { value: 1 } } }),
    loadCar(id).then(file => jobs.add(carGeometry(file))),
  ]);
  const spec = makeSpec(id, model.wheels.map(w => [w.x, w.y, w.z]));
  const tel = { rpm: 2600, gear: 3, ax: 0, az: 0 }, core = { spec, tel };
  const body = new T.Group(), panels = {};
  for (const [key, geo] of Object.entries(model.geo)) {
    const panel = new T.Mesh(geo, carMaterial(key));
    panel.position.y = model.lift;
    panels[key] = panel;
    body.add(panel);
  }
  const car = { id, core, body, panels, x: 0, y: 0, h: 0, heading: 0, lift: 0, eye: model.eye, eyeLift: model.lift,
    finish: { inside: { value: 0 } } };
  seatView(car, cab);
  const dash = cab.group.getObjectByName('instruments'), { wheel, digits } = identify(cab, core, dash);
  const canvas = dash.material.map.image;
  const atlas = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const view = chaseView(), camera = new T.PerspectiveCamera(fov, width / height, .22, 62000);
  const mask = depthMask(camera, width, height), results = [];
  const outer = new Set([...Object.values(panels), car.lining]);
  for (const [name, kmh, gear, turn] of poses) {
    tel.gear = Math.min(gear, spec.gearbox.ratios.length);
    car.speed = kmh / 3.6;
    cab.turn(turn, core, car.speed);
    // 开启中控屏的速度页。地图页与速度页使用相同网格。
    cab.navigate?.(null, car, results.length * 1000, false, false);
    body.updateMatrixWorld(true);
    camera.fov = view.update(camera, car, 0, 0, 1 / 60, { mode: 'cockpit', snap: true, wide: fov - 54 });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    mask.reset(digits, dash);
    body.traverseVisible(o => {
      if (o.isMesh && o !== dash) mask.draw(o, outer.has(o) ? 5 : wheel.has(o) ? 2 : o.name === 'navigator' ? 4 : 3);
    });
    const sample = measure(dash, digits, mask, camera, atlas);
    if (sample.speed.digits.length !== String(kmh).length) throw Error('速度数字位数不匹配');
    results.push({ name, kmh, shift: spec.engine.electric ? 'D' : tel.gear, turn, ...sample });
  }
  cab.dispose();
  for (const m of Object.values(panels)) { m.geometry.dispose(); m.material.dispose(); }
  car.lining?.material.dispose();
  return { id, results };
}

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  fov: { type: 'string', default: '54' }, json: { type: 'boolean' },
} });
const fov = Number(values.fov);
assert.ok(fov >= 42 && fov <= 66, '视野范围 42 至 66 度');
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
server.middlewares.use('/dial-coverage.html', async (req, res) => {
  const html = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="module">
    import * as T from 'three';
    import garage from '/src/generated/garage.js';
    import { loadCockpit } from '/src/cockpit.js';
    import { makeSpec } from '/src/drive/specs.js';
    import { carMaterial, seatView } from '/src/car-looks.js';
    import { loadCar, carGeometry } from '/src/fleet.js';
    import { chaseView } from '/src/view/chase.js';
    ${depthMask}
    ${identify}
    ${measure}
    window.inspect = ${inspect};
    window.ids = Object.keys(garage);
  </script>`;
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml('/dial-coverage.html', html));
});
try {
  await server.listen();
  const cars = await withBrowser(async ({ send, evaluate, on }) => {
    // 模块导入失败要带出浏览器的具体错误，不在跳转前的空页上轮询车单。
    await loadPage({ send, on }, 'http://127.0.0.1:' + server.httpServer.address().port + '/dial-coverage.html');
    const ids = await evaluate('window.ids');
    assert.ok(ids?.length, '仪表测试未取得车单');
    const data = [];
    for (const id of positionals.length ? positionals : ids) {
      assert.ok(ids.includes(id), '未知车型 ' + id);
      const args = JSON.stringify([id, fov, poses, width, height]);
      try { data.push(await evaluate('window.inspect(...' + args + ')', 90000)); }
      catch (err) { throw Error(id + ' ' + err.message); }
    }
    return data;
  });
  if (values.json) console.log(JSON.stringify({ width, height, fov, cars }));
  else {
    console.log('驾驶位', fov, '度。每格为速度 / 挡位的字形可见百分比，末列为最差一位数字或字母。');
    console.table(cars.map(({ id, results }) => ({
      车号: id, ...Object.fromEntries(results.map(r => [r.name, r.speed.visible + '/' + r.gear.visible])),
      最差单字: Math.min(...results.flatMap(r => [...r.speed.digits, ...r.gear.digits])),
    })));
    const stats = values => {
      const a = [...values].sort((x, y) => x - y);
      const q = t => {
        const k = (a.length - 1) * t, l = Math.floor(k);
        return Math.round(10 * (a[l] + (a[Math.ceil(k)] - a[l]) * (k - l))) / 10;
      };
      return [q(0), q(.1), q(.5)].join('/');
    };
    console.log('最低 / 第 10 百分位 / 中位');
    console.table(poses.map(([name], i) => {
      const rows = cars.map(c => c.results[i]);
      return { 工况: name, 车速: stats(rows.map(r => r.speed.visible)), 挡位: stats(rows.map(r => r.gear.visible)) };
    }));
  }
} finally {
  await server.close();
}
