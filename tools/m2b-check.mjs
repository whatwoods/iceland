import { execFileSync, spawn } from 'node:child_process';
import { readFile, writeFile, access, rm } from 'node:fs/promises';
import { withBrowser } from './cdp.mjs';

process.env.M2B_AUDIT = '1';
const origin = 'http://' + (process.env.LONGROAD_HOST || '127.0.0.1') + ':' + (process.env.LONGROAD_PORT || '5351');
const stages = ['r1', 'r2', 'final', 'measure'];
const stage = process.argv[2] || 'all';
if (!['all', 'sites', ...stages].includes(stage)) throw Error('未知阶段 ' + stage);
const sites = JSON.parse(await readFile('docs/data/landmarks.json', 'utf8')).filter((s) => s.kind === 'sight');
const selected = process.env.M2B_SIGHTS?.split(',');
const heroes =
  'skogafoss seljalandsfoss dettifoss svartifoss reynisdrangar dyrholaey hallgrimskirkja kirkjufell jokulsarlon geysir solheimasandur-dc3'.split(
    ' ',
  );
const townScenes = [
  ['vik-aerial', [63.42088, -19.00208, 216], 16.5, 'clear', ['photo', 8, 216, 0, -5]],
  ['reykjavik-street', [64.1436088, -21.9292117, 148], 16, 'clear', ['photo', 1.7, 148, 0, 4.4]],
];
const folder = (s) => (s === 'r1' || s === 'r2' ? 'data-raw/m2b3-' + s : 'dist');
async function page(cdp, stage, tier = '精致') {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 720,
    height: 405,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await cdp.send('Page.navigate', { url: origin + '/' + folder(stage) + '/index.html?quality=' + tier });
  await cdp.evaluate(
    `(async()=>{while(!window.__g||__g.stats().teleportReadyMs===null||__g.stats().photoSize!==${tier === '精致' ? 512 : 128})await new Promise(r=>setTimeout(r,50))})()`,
    60000,
  );
}
async function saveImage(file, data) {
  if (!data?.startsWith('data:image/jpeg;base64,')) throw Error('截图格式错误 ' + file);
  await writeFile('shots/m2b3_' + file + '.jpg', Buffer.from(data.split(',')[1], 'base64'));
}
async function capture(cdp, stage) {
  const list = stage === 'final' ? sites : sites.filter((s) => heroes.includes(s.id));
  for (const s of list) {
    if (selected && !selected.includes(s.id)) continue;
    const jpg = await cdp.evaluate(
      `(async()=>{const before=__g.save(),image=await __g.postcard(${JSON.stringify(s.id)}),after=__g.save();if(document.body.classList.contains('postcard')||Math.hypot(...before.at.slice(0,2).map((n,i)=>n-after.at[i]))>0.00002)throw Error('明信片结束时车辆位置未恢复');return image})()`,
      60000,
    );
    if (stage === 'final') await saveImage('postcard_' + s.id, jpg);
    if (heroes.includes(s.id)) await saveImage(stage + '_' + s.id, jpg);
    console.log(stage, s.id);
  }
  for (const [key, at, h, w, view, season] of townScenes) {
    if (selected && !selected.includes(key)) continue;
    await cdp.evaluate(
      `(async()=>{__g.teleport(...${JSON.stringify(at)});__g.setSeason(${JSON.stringify(season || 'summer')});__g.setWeather(${JSON.stringify(w)});__g.setTime(${h});__g.view(...${JSON.stringify(view)});while(__g.stats().teleportReadyMs===null)await new Promise(requestAnimationFrame)})()`,
    );
    await saveImage(stage + '_' + key, await cdp.evaluate("__g.shot('capture')"));
  }
  if (stage === 'final') {
    const close = [
      ['skogafoss', 'skogafoss', 63.5314334, -19.5112876, 359.5, 7, 24, 13],
      ['gullfoss', 'gullfoss', 64.3273, -20.1234, 129, -12, 24, 18.5],
      ['reynisdrangar', 'reynisdrangar', 63.40196, -19.03882, 128, 1, 40, 18],
      ['solheimasandur-dc3', 'solheimasandur-dc3', 63.4592402, -19.3650992, 158, 1, 27, 20],
      ['reykjavik-street', 'hallgrimskirkja', 64.1436, -21.92925, 124, 2, 29, 16],
    ];
    for (const [key, id, lat, lon, heading_deg, pitch_deg, focal_mm, hour] of close) {
      if (selected && !selected.includes(key)) continue;
      const camera = { lat, lon, heading_deg, pitch_deg, focal_mm, hour, height_m: 1.5 };
      const jpg = await cdp.evaluate(`__g.postcard(${JSON.stringify(id)},${JSON.stringify(camera)})`);
      await saveImage('close_' + key, jpg);
    }
  }
  execFileSync('python3', ['tools/m2b-compare.py', stage, 'm2b3']);
}
async function sampleSite(at, frames) {
  __g.teleport(...at);
  __g.resetMetrics();
  __g.setSeason('summer');
  __g.setWeather('clear');
  __g.setTime(16);
  __g.view('chase');
  const frame = () => new Promise(requestAnimationFrame);
  while (__g.stats().teleportReadyMs === null) await frame();
  for (let i = 0; i < 8; i++) await frame();
  const gpuTimes = __g.gpuFrames(frames);
  const times = [];
  let previous = await frame();
  let triangles = 0, cars = 0, heap = 0;
  for (let i = 0; i < frames; i++) {
    const now = await frame();
    const stats = __g.stats();
    times.push(now - previous);
    previous = now;
    triangles = Math.max(triangles, stats.triangles);
    cars = Math.max(cars, stats.traffic.peak);
    heap = Math.max(heap, stats.heapBytes);
  }
  times.sort((a, b) => a - b);
  const gpu = (await gpuTimes)?.sort((a, b) => a - b);
  return {
    frames, triangles, cars, heap,
    gpuMedian: gpu?.[Math.floor(gpu.length / 2)],
    gpuMax: gpu?.at(-1),
    median: times[Math.floor(frames / 2)],
    p95: times[Math.floor(frames * .95)],
    max: times.at(-1),
    over33: times.filter((t) => t > 33).length,
  };
}

async function measureSites() {
  const samples = {};
  for (const tier of ['精致', '流畅']) {
    await withBrowser(async (cdp) => {
      await cdp.send('Page.enable');
      await page(cdp, 'measure', tier);
      samples[tier] = {};
      for (const [name, at] of [['首都', townScenes[1][1]], ['斯科加', [63.53143, -19.51129, 0]]]) {
        if (tier === '流畅' && name === '斯科加') continue;
        samples[tier][name] = await cdp.evaluate(
          `(${sampleSite.toString()})(${JSON.stringify(at)},${tier === '精致' ? 90 : 32})`,
        );
      }
    });
  }
  await writeFile('data-raw/m2b3-sites.json', JSON.stringify(samples, null, 2));
  return samples;
}

async function measure() {
  const file = 'data-raw/m2b3-driving.json';
  // 两代验收共用同一次浏览器加载、三条真实路线与逐秒堆采样。
  await rm(file, { force: true });
  let failure;
  try {
    const args = ['tools/m2a-check.mjs', 'measure'];
    if (process.argv.includes('--reuse-build')) args.push('--reuse-build');
    execFileSync(process.execPath, args, {
      stdio: 'inherit',
      env: { ...process.env, M2A_RESULT: file },
    });
  } catch (error) {
    failure = error;
  }
  const data = await readFile(file, 'utf8').catch((error) => {
    throw failure || error;
  });
  const run = JSON.parse(data);
  if (!run.weatherPrograms || !run.samples.normal) throw failure || Error('驾驶采样未完成');
  const peak = (samples) => Math.max(...samples.map((s) => s[1]));
  const links = (samples) => samples.at(-1)[2] - samples[0][2];
  const info = {
    gpu: run.gpu,
    coldMs: run.cold.firstFrameMs,
    zipBytes: run.zip,
    frames: run.normalFrames,
    peakHeap: Math.max(...Object.values(run.samples).map(peak)),
    normalLinks: links(run.samples.normal),
    weatherLinks: run.weatherPrograms[1] - run.weatherPrograms[0],
    routes: run.routes.map((r) => ({
      name: r.name,
      arrived: r.arrived,
      reason: r.reason,
      distanceKm: r.drivenKm,
      traffic: r.traffic,
      links: links(run.samples[r.name]),
      peakHeap: peak(run.samples[r.name]),
    })),
    errors: [...run.errors],
  };
  if (info.zipBytes > 8.65 * 1048576) info.errors.push('发行包超过 8.65 MiB');
  if (info.routes.some((r) => !r.traffic || !r.traffic.spawned || r.traffic.penetrations))
    info.errors.push('车流采样缺失或存在持续穿模');
  info.sites = await measureSites();
  const high = info.sites['精致'], low = info.sites['流畅'];
  if (high['首都'].triangles >= 500000 || low['首都'].triangles >= high['首都'].triangles)
    info.errors.push('首都三角形超出预算');
  const allSites = [...Object.values(high), ...Object.values(low)];
  if (allSites.some((sample) => sample.heap > 200000000)) info.errors.push('地标堆峰值超出预算');
  if (/Apple M3/i.test(info.gpu) && Object.values(high).some((sample) => sample.median > 16.7 || sample.over33))
    info.errors.push('精致档地标帧时超出预算');
  await writeFile('data-raw/m2b3-check.json', JSON.stringify(info, null, 2));
  if (failure || info.errors.length) throw Error(info.errors.join('，') || '旧版验收失败');
}
async function online() {
  try {
    return (await fetch('http://127.0.0.1:' + (process.env.LONGROAD_PORT || '5351') + '/dist/index.html')).ok;
  } catch {
    return false;
  }
}
let server;
try {
  if (['all', 'final'].includes(stage)) execFileSync('pnpm', ['build'], { stdio: 'inherit' });
  if (!(await online())) {
    server = spawn('pnpm', ['dev', '--port', (process.env.LONGROAD_PORT || '5351'), '--strictPort'], { stdio: 'ignore' });
    for (let i = 0; i < 80 && !(await online()); i++) await new Promise((r) => setTimeout(r, 100));
  }
  for (const step of stage === 'all' ? stages : [stage]) {
    if (step === 'r1' || step === 'r2') {
      const frozen = await access(folder(step) + '/index.html').then(
        () => true,
        () => false,
      );
      if (!frozen) {
        for (const id of [...heroes, 'vik-aerial', 'reykjavik-street'])
          await access('shots/m2b3_' + step + '_' + id + '.jpg');
        execFileSync('python3', ['tools/m2b-compare.py', step, 'm2b3']);
        continue;
      }
    }
    if (step === 'sites') {
      console.log(await measureSites());
      continue;
    }
    if (step === 'measure') {
      await measure();
      continue;
    }
    await withBrowser(async (cdp) => {
      await cdp.send('Page.enable');
      await page(cdp, step);
      await capture(cdp, step);
    });
  }
} finally {
  server?.kill();
}
