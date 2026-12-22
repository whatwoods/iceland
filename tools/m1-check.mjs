import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { withBrowser } from './cdp.mjs';
import { Roads } from '../src/world/roads.js';
import { waypoint, ford, towns } from '../src/world/itineraries.js';
import { unproject, convergence } from '../src/world/projection.js';
import { RoadSurvey } from '../src/game/road-survey.js';
import graph from '../src/generated/roads.js';

const root = fileURLToPath(new URL('../', import.meta.url)),
  url = 'http://' + (process.env.LONGROAD_HOST || '127.0.0.1') + ':' + (process.env.LONGROAD_PORT || '5351');
process.chdir(root);
const rate = Number(process.env.M1_RATE || 96);
if (!Number.isFinite(rate) || rate < 1 || rate > 160) throw Error('M1_RATE 须在 1 到 160 之间');
const measure = {
  conditions: {
    viewport: [720, 405],
    dpr: 1,
    quality: 'high',
    rate,
    physicsHz: 60,
    freshProfile: true,
    shaderDiskCache: false,
  },
  routes: [],
  teleports: [],
  shots: [],
  errors: [],
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const roads = new Roads();
for (const _ of roads.build(graph)) {
}
function cameraSite(lat, lon, ref, dir = 1) {
  const q = waypoint(roads, [lat, lon, ref]),
    ll = unproject(q.x, q.y);
  return [...ll, (Math.atan2(q.s.dx * dir, q.s.dy * dir) * 180) / Math.PI + convergence(ll[1])];
}
function junction() {
  for (const links of roads.links) {
    if (!links.some(([e]) => e.attr[0] === '36') || !links.some(([e]) => e.attr[0] === '365')) continue;
    const [e, dir] = links.find(([e]) => e.attr[0] === '365');
    const along = dir > 0 ? 34 : e.length - 34,
      s = e.segs.find((p) => p.along + p.len >= along) || e.segs[0];
    const t = Math.min(1, Math.max(0, (along - s.along) / s.len));
    const ll = unproject(s.x + s.dx * t, s.y + s.dy * t);
    return [...ll, (Math.atan2(-dir * s.dx, -dir * s.dy) * 180) / Math.PI + convergence(ll[1])];
  }
  throw Error('找不到 36 和 365 号交点');
}
function structure(index) {
  const e = roads.edges.find(
      (e) => e.attr[index] && e.attr[0] === '1' && e.length > (index === 4 ? 170 : 1200),
    ),
    s = e.segs[0],
    distance = index === 5 ? -18 : 12;
  const ll = unproject(s.x + (s.dx * distance) / s.len, s.y + (s.dy * distance) / s.len);
  return [...ll, (Math.atan2(s.dx, s.dy) * 180) / Math.PI + convergence(ll[1])];
}
async function available() {
  try {
    return (await fetch('http://127.0.0.1:' + (process.env.LONGROAD_PORT || '5351') + '/dist/index.html', { signal: AbortSignal.timeout(800) })).ok;
  } catch {
    return false;
  }
}
function budget() {
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `
import json,os,collections,zipfile,re
p='release/iceland-ring.zip'
with zipfile.ZipFile(p) as z:
 sizes=collections.Counter()
 for e in z.infolist():
  n=e.filename.split('/')[-1].split('-')[0].split('.')[0]
  k=n if n in ['manifest','roads','places','height','base','coast','surface','detail','map'] else 'code' if e.filename.endswith(('.js','.html','.css')) else 'other'
  sizes[k]+=e.compress_size
  if e.filename.endswith('.js') and re.search(rb'\\b(?:fetch|XMLHttpRequest)\\s*\\(|/__shot/',z.read(e)):raise ValueError(e.filename)
  if e.filename.endswith(('manifest.json','roads.json')):raise ValueError(e.filename)
 sizes['overhead']=os.path.getsize(p)-sum(sizes.values())
 print(json.dumps(dict(total=os.path.getsize(p),entries=len(z.infolist()),layers=sizes)))
`,
      ],
      { encoding: 'utf8' },
    ),
  );
}
try {
  if (!process.argv.includes('--reuse-build'))
    execFileSync('pnpm', ['build'], { stdio: ['ignore', 2, 2] });
  measure.zip = budget();
  execFileSync('node', ['tools/data/check.mjs'], { stdio: ['ignore', 2, 2] });
  if (!(await available())) {
    server = spawn('pnpm', ['dev', '--port', (process.env.LONGROAD_PORT || '5351'), '--strictPort'], { stdio: 'ignore' });
    for (let i = 0; i < 80 && !(await available()); i++) await wait(100);
    if (!(await available())) throw Error((process.env.LONGROAD_PORT || '5351') + ' 开发服务器不可用');
  }
  await mkdir('shots', { recursive: true });
  await withBrowser(async ({ send, evaluate, errors }) => {
    const size = (width, height) =>
      send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    const evalWait = (code, limit = 30000) =>
      evaluate(
        '(async()=>{const begin=performance.now();while(!(' +
          code +
          ')){if(performance.now()-begin>' +
          limit +
          ')throw Error("等待超时");await new Promise(r=>setTimeout(r,20));}return true;})()',
      );
    await size(720, 405);
    await send('Page.navigate', { url: url + '/dist/index.html?quality=精致' });
    await evalWait('window.__g', 30000);
    const cold = await evaluate('__g.stats()');
    measure.cold = cold.timings;
    measure.conditions.browser = await evaluate('navigator.userAgent');
    measure.conditions.gpu = await evaluate(
      "(()=>{const gl=document.querySelector('#world').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);})()",
    );
    async function shot(name, path = 'shots/m1_' + name + '.jpg') {
      const capture = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 93,
        fromSurface: true,
      });
      await writeFile(path, Buffer.from(capture.data, 'base64'));
      if (path.startsWith('shots/')) measure.shots.push(path);
    }
    await evalWait('__g.stats().teleportReadyMs!==null');
    await shot('airport');
    const saved = await evaluate('__g.save()');
    const f = cameraSite(...ford, '35');
    const scenes = [
      ['reykjavik', cameraSite(64.1449841, -21.9249191, '')],
      ['golden_junction', junction()],
      ['vik_overview', [63.416, -18.981, 270], ['overview', 600, 288]],
      ['bridge', structure(4)],
      ['tunnel', structure(5)],
      ['f35_ford', f],
    ];
    for (const [name, at, view = ['chase']] of scenes) {
      if (name === 'f35_ford')
        await evaluate('(async()=>{const s=__g.save();s.car="B";await __g.load(s);})()');
      await evaluate('__g.teleport(...' + JSON.stringify(at) + ');__g.view(...' + JSON.stringify(view) + ')');
      await evalWait('__g.stats().teleportReadyMs!==null');
      if (name === 'f35_ford') {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
        await wait(710);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
      }
      const s = await evaluate('__g.stats()');
      measure.teleports.push({ name, ms: s.teleportReadyMs, water: s.waterDepth, tiles: s.pendingTiles });
      await shot(name);
    }
    await evaluate('__g.load(' + JSON.stringify(saved) + ')');
    await evalWait('__g.stats().teleportReadyMs!==null');
    await evaluate("__g.teleport(63.523144,-19.538434,105.46);__g.view('chase')");
    await evalWait('__g.stats().teleportReadyMs!==null');
    await evaluate('__g.measureRate(8);__g.auto(true)');
    await evalWait('__g.stats().speedKmh>46');
    await size(390, 844);
    await wait(150);
    await shot('hud_portrait', 'data-raw/m1-hud-portrait.jpg');
    await evaluate("__g.ui('map')");
    await wait(160);
    const m = await import('../src/generated/manifest.js');
    const p = cameraSite(63.4197, -19.002, '1'),
      { project } = await import('../src/world/projection.js'),
      [x, y] = project(p[0], p[1]);
    const [w, s, e, n] = m.default.bounds,
      k = 0.97 * Math.min(390 / (e - w), 844 / (n - s));
    const px = 195 + (x - (e + w) / 2) * k,
      py = 422 - (y - (n + s) / 2) * k;
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
    });
    await evalWait("[...document.querySelectorAll('.sheet')].some((el)=>!el.hidden)");
    await wait(90);
    await shot('map_portrait', 'data-raw/m1-map-portrait.jpg');
    // 点到地点图标时出地点卡片，点到空白道路时出道路卡片，两者都能导航
    await evaluate("(document.querySelector('.map-card:not([hidden]) .btn.nav')||document.querySelector('#navigate')).click()");
    measure.navigationKm = await evaluate('__g.stats().routeRemainingKm');
    await evaluate("__g.ui('drive')");
    await size(844, 390);
    await wait(170);
    await shot('hud_landscape', 'data-raw/m1-hud-landscape.jpg');
    await size(720, 405);
    await wait(120);
    await shot('hud_landscape');
    // 预置一段已完整开过的维克道路，在地图上实测车费、位置和传送后的驾驶。
    const travelled=new RoadSurvey(roads,[],{coverage:'',roads:[]});
    for(const {edge} of roads.segments(x,y,2200))travelled.mark(edge,0,edge.length);
    const explored=travelled.serialize();
    await evaluate(`(async()=>{__g.auto(false);__g.measureRate(1);const s=__g.save();s.progress.intro=5;s.progress.money=250;s.progress.coverage=${JSON.stringify(explored)};await __g.load(s);})()`);
    await evalWait('__g.stats().teleportReadyMs!==null');
    await evaluate("__g.ui('map')");
    const kk = 0.97 * Math.min(720 / (e - w), 405 / (n - s));
    const tx = 360 + (x - (e + w) / 2) * kk,
      ty = 202.5 - (y - (n + s) / 2) * kk;
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, x: tx, y: ty, button: 'left', clickCount: 1 });
    await evalWait("[...document.querySelectorAll('.sheet')].some((el)=>!el.hidden)");
    const fare = await evaluate(`(() => {
      const button = document.querySelector('.map-card:not([hidden]) .btn.primary') || document.querySelector('#travel');
      if (button.disabled) throw Error('地图选点尚不可快速旅行');
      const before = __g.game.progress.money;
      button.click();
      return before - __g.game.progress.money;
    })()`);
    if (fare !== 250) throw Error('道路快速旅行扣款为 ' + fare);
    await evalWait('__g.stats().teleportReadyMs!==null');
    const before = await evaluate('__g.stats()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
    await evalWait('__g.stats().km>' + (before.km + .0015), 8000);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
    const after = await evaluate('__g.stats()');
    measure.mapTravel = {
      readyMs: before.teleportReadyMs,
      at: [before.lat, before.lon],
      ref: before.ref,
      drivenM: (after.km - before.km) * 1000,
    };
    const cSpec = await evaluate(
      '(async()=>{const s=__g.save();s.car="C";await __g.load(s);__g.ui("settings");return __g.stats().car;})()',
    );
    measure.rally = cSpec;
    await evaluate("__g.ui('drive');__g.measureRate(4);__g.teleport(63.400,-19.000,0)");
    await evalWait('__g.stats().recoveries>0');
    const bank = await evaluate('__g.stats()');
    measure.deepWater = { recoveries: bank.recoveries, depth: bank.waterDepth, ref: bank.ref };
    const cross = structure(4);
    cross[2] += 90;
    await evaluate('__g.teleport(...' + JSON.stringify(cross) + ')');
    await evalWait('__g.stats().teleportReadyMs!==null');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
    await evalWait('__g.stats().collisions>0');
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
    measure.bridgeRail = await evaluate('({hits:__g.stats().collisions,ref:__g.stats().ref})');
    await evaluate('__g.measureRate(1)');
    for (const [name, lat, lon] of towns) {
      const at = cameraSite(lat, lon, '');
      await evaluate('__g.teleport(...' + JSON.stringify(at) + ')');
      await evalWait('__g.stats().teleportReadyMs!==null');
      measure.teleports.push({ name, ms: await evaluate('__g.stats().teleportReadyMs') });
    }
    await evaluate('__g.load(' + JSON.stringify(saved) + ')');
    await evalWait('__g.stats().teleportReadyMs!==null');
    await evaluate('__g.save()');
    // 现有参考 PNG 截断了横屏样张，横屏对照从同一份 HTML 实际渲染。
    await send('Page.navigate', { url: url + '/docs/ui/index.html' });
    await evalWait("document.querySelector('.phone.land')");
    const rect = await evaluate(
      "(()=>{let r=document.querySelector('.phone.land').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1};})()",
    );
    const land = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 95,
      clip: rect,
      captureBeyondViewport: true,
    });
    await writeFile('data-raw/m1-reference-land.jpg', Buffer.from(land.data, 'base64'));
    execFileSync('python3', ['tools/m1-compare.py']);
    measure.shots.push(
      ...['map_portrait', 'hud_portrait', 'hud_landscape_compare'].map((n) => 'shots/m1_' + n + '.jpg'),
    );
    await send('Page.navigate', { url: url + '/dist/index.html?quality=精致' });
    await evalWait('window.__g');
    measure.restored = await evaluate('__g.save()');
    measure.restoreErrorM = Math.hypot(
      (measure.restored.at[0] - saved.at[0]) * 111200,
      (measure.restored.at[1] - saved.at[1]) * 50000,
    );
    delete measure.restored;
    for (const name of ['airport-vik', 'golden-circle', 'f35']) {
      if (name === 'f35') await evaluate('(async()=>{const s=__g.save();s.car="B";await __g.load(s);})()');
      await evaluate('__g.measureRate(' + measure.conditions.rate + ')');
      const record = await evaluate('__g.route(' + JSON.stringify(name) + ')', 600000);
      measure.routes.push(record);
      console.error(
        name,
        record.drivenKm.toFixed(2) + ' km',
        record.arrived,
        record.generationPeakMs.toFixed(1) + ' ms',
      );
    }
    await evaluate('__g.load(' + JSON.stringify(saved) + ')');
    await evaluate("__g.teleport(63.523144,-19.538434,105.46);__g.view('chase');__g.measureRate(1)");
    await evalWait('__g.stats().teleportReadyMs!==null');
    const savedKm = await evaluate('__g.resetMetrics();__g.auto(true);__g.stats().km');
    const realtime = await evaluate(await readFile('tools/realtime.js', 'utf8'), 120000);
    const { stats, longFrames, ...frames } = realtime;
    measure.realtime90s = {
      ...frames,
      car: stats.car,
      quality: stats.quality,
      heapBytes: stats.heapBytes,
      distanceKm: stats.km - savedKm,
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      generationPeakMs: stats.generationPeakMs,
    };
    await evaluate('__g.auto(false)');
    measure.consoleErrors = errors;
  });
} catch (error) {
  measure.errors.push(error.stack || error.message);
} finally {
  server?.kill();
}
const r = measure.routes;
measure.passed =
  !measure.errors.length &&
  !measure.consoleErrors?.length &&
  (!/Apple M3/i.test(measure.conditions.gpu) ||
    (Number(measure.realtime90s.median) <= 16.7 && measure.realtime90s.over33 === 0)) &&
  r.length === 3 &&
  r.every((v) => v.arrived) &&
  r[0].missingDetailFrames === 0 &&
  r[0].missingAheadFrames === 0 &&
  r[0].minBodyClearance >= 0 &&
  r[0].generationPeakMs <= 3 &&
  r[2].splashes > 0 &&
  measure.teleports.every((v) => v.ms <= 3000) &&
  measure.cold.firstFrameMs <= 6000 &&
  measure.cold.bootSlices.car <= 3 &&
  measure.cold.bootSlices.pixels <= 3 &&
  r[0].collisions === 0 &&
  measure.mapTravel.drivenM > 1 &&
  measure.rally === 'C' &&
  measure.deepWater.depth === 0 &&
  measure.bridgeRail.hits > 0 &&
  measure.navigationKm > 0 &&
  measure.restoreErrorM < 2;
await writeFile(process.env.M1_RESULT || 'data-raw/m1-check.json', JSON.stringify(measure, null, 2));
console.log(JSON.stringify(measure, null, 2));
if (!measure.passed) process.exitCode = 1;
