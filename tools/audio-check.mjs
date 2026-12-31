// node tools/audio-check.mjs  单个 Chromium，音频图和总线走正式入口。
// AUDIO_DIR 指向含 ref/ 的外部目录时另出实录对照。无实录也能跑离线断言。
import fs from 'node:fs';
import { tracks } from '../src/audio/music.js';
import { build } from 'vite';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');

const work = path.resolve(process.env.AUDIO_DIR || (fs.existsSync('../../real/sound') ? '../../real/sound' : 'shots/audio'));
const rich = process.env.RECORDINGS === '1';
const out = path.join(work, rich ? 'recordings' : 'compare'), sr = 24000;
const rolling = { speed: 22 };
const cases = {
  cruise: { ...rolling, wind: .22, engine: true }, wind: { wind: 1 }, shelter: { wind: 1, open: .38 }, sandstorm: { wind: .96, sand: 1 },
  blizzard: { wind: .51, flakes: 1, snow: 1 }, snowfield: { wind: .42, snow: 1 },
  sea: { surf: 1 }, beach: { surf: 1, black: 1 }, river: { stream: .5 },
  falls: { fall: 1 }, distant: { fall: .18 }, icebergs: { ice: 1 },
  drip: { hit: 'drip' }, floe: { hit: 'floe' }, stone: { hit: 'stone' }, splash: { hit: 'splash' },
  rain: { rain: .9 }, roof: { rain: .9, cabin: true },
  asphalt: rolling, wet: { ...rolling, wet: 1 }, gravel: { ...rolling, surface: 1 },
  sand: { ...rolling, surface: 2 }, grass: { ...rolling, surface: 3 }, lava: { ...rolling, surface: 4 },
  mud: { ...rolling, surface: 3, wet: 1 }, snow: { ...rolling, surface: 5, snow: 1 },
  ice: { ...rolling, surface: 6 }, skid: { ...rolling, slip: 1.7 }, ford: { speed: 13, depth: .22 },
  shoulder: { ...rolling, shoulder: 1 }, bridge: { ...rolling, bridge: 1 },
  edgeDrive: rolling, joints: rolling, contacts: rolling,
  motor: { speed: 26, ev: true }, motorDrag: { speed: 26, ev: true }, engine: { speed: 0, engine: true }, idle: { engine: true, rpm: 830 },
  outside: { ...rolling, engine: true }, inside: { ...rolling, engine: true, cabin: true },
  tunnel: { ...rolling, cover: 1 }, canyon: { ...rolling, canyon: 1 }, rail: { ...rolling, rail: 1, side: -1 },
  wall: { ...rolling, wall: 1, side: 1 }, passing: { pass: true }, plane: { plane: true },
  gull: { cliff: 1 }, puffin: { puffin: 1 }, plover: { meadow: 1 }, sheep: { heading: 0, animals: [{ x: 500006, y: 492008 }] },
  ...Object.fromEntries(['horse','lamb','fox','deer','seal','swan','whale'].map(kind=>[kind,{
    heading:0, animals:[{ x:500006,y:492008,time:0,seed:.5,size:1,gait:0,cycle:0,
      horse:kind==='horse'||kind==='deer',lamb:kind==='lamb',swim:['seal','swan','whale'].includes(kind),
      kind:['horse','lamb'].includes(kind)?undefined:kind }],
  }])),
  geyser: { jet: 1 }, bubbles: { pot: 1 }, steam: { steam: 1 },
  mixed: { speed: 45, wind: 1, rain: .9, wet: 1, engine: true, surf: 1, black: 1, pass: true, wall: 1, slip: 1.6 },
  speed: { sweep: true }, distance: { ramp: 'fall' }, riverDistance: { ramp: 'stream' },
  trafficFade: { pass: true }, trafficIdle: { pass: true },
  levels: { speed: 20, wind: .75, ev: true }, modes: { speed: 27, rain: .8, ev: true },
};

// 在每个渲染块边界挂起，以 30 Hz 喂真实帧。只把手动挂起的离线时钟标成 running。
async function render({ name, options: o, sr, rich }) {
  let clock = 0, seed = 5483;
  Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const seconds = o.sweep || o.ramp ? 10 : ['contacts', 'levels', 'modes', 'sea', 'beach', 'mixed', 'passing', 'geyser', 'trafficFade', 'trafficIdle'].includes(name) ? 7 : 5;
  const ctx = new OfflineAudioContext(2, sr * seconds, sr), nodes = [], sources = [], loops = new Map();
  const make = ['Gain', 'Oscillator', 'BufferSource', 'StereoPanner', 'BiquadFilter', 'DynamicsCompressor', 'Delay', 'Convolver', 'WaveShaper'];
  for (const type of make) {
    const create = ctx['create' + type].bind(ctx);
    ctx['create' + type] = (...args) => {
      const node = create(...args);
      nodes.push(node);
      if (node.start) {
        sources.push(node);
        const start = node.start.bind(node);
        node.start = (...args) => {
          if (node.loop) loops.set(node.buffer, [node.loopStart, node.loopEnd]);
          args[0] = Math.max(clock, args[0] || 0);
          start(...args);
        };
      }
      return node;
    };
  }
  window.AudioContext = function () {
    return new Proxy(ctx, { get(c, k) {
      if (k === 'state') return 'running';
      if (k === 'currentTime') return clock;
      const v = c[k];
      return typeof v === 'function' ? v.bind(c) : v;
    } });
  };
  const { createAudio, voices } = window.testAudio();
  const car = {
    spec: { engine: { electric: !o.engine, cylinders: 4, idle: 830, redline: 6700 }, mass: 1350 },
    body: { x: 0, z: 0, vx: 0, vz: 0 }, tel: { rpm: o.rpm || 3600, gear: 3, throttle: o.rpm ? 0 : .68, heading: Math.PI, speed: 0 },
    wheels: Array.from({ length: 4 }, (_, i) => ({ contact: true, front: i < 2, left: i % 2 === 0, R: .32, load: 3000, surface: o.surface || 0 })),
  };
  const v = { x: 500003.6, y: 492120, ux: 0, uy: -1, target: 42, speed: 41 };
  const f = { mode: 'drive', x: 500000, y: 492000, car, traffic: [], splashes: 0, cover: 0, ...o };
  const target = new EventTarget(), a = createAudio(target);
  // 两轮共用同样的总线断言。RECORDINGS=1 时额外测纹理音，转场另见 sound-check.mjs。
  a.setRecordings(rich); a.setMusicVolume(0);
  if (!o.engine && !o.ev && !o.pass) a.setLevel('engine', 0);
  if (name === 'mixed') a.setVolume(1);
  target.dispatchEvent(new Event('pointerdown'));
  // 从混合场景拆出一次性声源，独立查瞬态和接缝。用正式的默认总线增益。
  if (o.hit) {
    const bus = ctx.createGain(), { hit } = voices(ctx);
    bus.gain.value = .65 * a.mix.master * (['drip', 'floe'].includes(o.hit) ? a.mix.room.drive : a.mix.drive);
    bus.connect(ctx.destination);
    for (let i = 0; i < 4; i++) hit(bus, o.hit, o.hit === 'splash' ? a.mix.splash : .35, .8 + i * .13, 0, .45 + i * 1.16);
  }
  const frame = (i) => {
    clock = i / 30;
    const t = clock;
    f.seconds = 22 + t;
    if (name === 'edgeDrive') {
      f.shoulderPan = t < 2 ? -1 : t < 3 ? 0 : 1;
      f.shoulder = Math.abs(f.shoulderPan);
    }
    if (name === 'joints') f.deck = i < 30 ? 0 : i < 35 ? 1 : i < 90 ? 3 : i < 95 ? 2 : 0;
    if (name === 'motorDrag') {
      car.spec.engine.braking = 95;
      car.powertrain = { maxTorque: 800, st: { torque: t < 1.5 ? 540 : t < 3 ? 0 : -45 } };
    }
    if (o.depth && t >= 1) { f.splashes = 1; car.tel.wade = o.depth; }
    if (o.ramp) f[o.ramp] = Math.max(0, 1 - Math.abs(t - 5) / 5) ** 2;
    if (o.plane) f.planeGap = (3.5 - t) * 62;
    if (name === 'trafficFade' || name === 'trafficIdle') {
      // 固定左右距离，自己静止，单独听车流。前者用电车隔离风噪，后者用等候车辆隔离引擎。
      f.traffic = [v];
      v.y = f.y;
      v.flash = 1.6 - (t % 1.6);
      if (name === 'trafficFade') {
        v.model = t < 2 ? 'D' : 'ev';
        v.speed = t < 1 || t >= 3 ? 38 : 0;
        v.cover = t < 1 || t >= 6 ? 0 : (t >= 3 && t < 4) || t >= 5 ? .25 : 1;
        v.parked = t >= 1 && t < 2;
      } else {
        v.model = t >= 3 && t < 4.5 ? 'ev' : 'D';
        v.speed = v.target = 0;
        v.parked = t >= 1.5 && t < 3;
        v.cover = t < 5.75 ? 1 : 0;
      }
    } else if (o.pass) { v.y = 492000 + Math.min(110, (3.5 - t) * v.speed); f.traffic = [v]; }
    const speed = o.sweep ? i / (30 * seconds - 1) * 200 / 3.6 : o.speed || 0;
    car.tel.speed = speed;
    for (const w of car.wheels) {
      w.vLong = speed; w.omega = speed / .32; w.slip = o.slip || 0; w.vLat = 6 * w.slip;
    }
    if (name === 'contacts') {
      const material = { 15:'plastic', 48:'post', 81:'rail', 120:'concrete', 157:'car' }[i];
      car.tel.contacts = material ? [{ material, first:true, closing:17, left:i%2 ? -.83 : .83, prop:i===15, impulse:98 }]
        : i > 81 && i < 104 ? [{ material:'rail', first:false, slip:17, frictionWork:1400 }] : [];
      car.tel.impact = i === 188 ? 9 : 0;
    }
    if (name === 'levels') {
      if (i === 30) for (const k of ['engine', 'nature', 'tyres', 'effects']) a.setLevel(k, 0);
      if (i === 60 || i === 105) a.chime('finish');
      if (i === 90) a.setLevel('effects', 1);
      if (i === 135) for (const k of ['engine', 'nature', 'tyres']) a.setLevel(k, 1);
      if (i === 165) a.setVolume(0);
    }
    if (name === 'modes') f.mode = t < 1 ? 'drive' : t < 3 ? 'menu' : t < 5.5 ? 'quiet' : 'drive';
    a.step(car); a.frame(1 / 30, f);
  };
  frame(0);
  await window.pendingSound();
  if (rich) {
    // 涉水和远近瀑布会在片段中才首次出现，先把同一组解码好，避免受测试机速度影响。
    if (o.depth || o.ramp) {
      const key = o.depth ? 'wet' : o.ramp;
      const old = f[key];
      f[key] = .1;
      a.frame(1 / 30, f);
      await window.pendingSound();
      f[key] = old;
    }
  }

  if (o.engine || o.pass) {
    while (a.engines.queued) await new Promise(r => setTimeout(r, 20));
    if (o.engine && !a.engines.bands) throw Error('引擎未合成');
  }
  // 提前一小段排好 AudioParam，减少跨线程挂起。声音仍在各自的时间点启停。
  const batch = 30, frames = 30 * seconds;
  let pending = ctx.suspend(batch / 30);
  for (let i = 1; i < batch; i++) frame(i);
  const done = ctx.startRendering();
  for (let i = batch; i < frames; i += batch) {
    await pending;
    for (let j = i; j < i + batch; j++) frame(j);
    if (i + batch < frames) pending = ctx.suspend((i + batch) / 30);
    await ctx.resume();
  }
  const pcm = await done;
  let seam = 0;
  for (const [b, [start, end]] of loops) for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch).subarray(Math.round(start * b.sampleRate), end ? Math.round(end * b.sampleRate) : b.length);
    let energy = 0, peak = 0;
    for (let i = 1; i < d.length; i++) {
      const diff = d[i] - d[i - 1];
      energy += diff * diff; peak = Math.max(peak, Math.abs(diff));
    }
    const jump = Math.abs(d[0] - d[d.length - 1]);
    seam = Math.max(seam, jump / Math.sqrt(energy / d.length || 1));
    if (jump > peak * 1.05) throw Error('循环跳变 ' + jump);
  }
  let peak = 0, power = 0;
  const buf = new Int16Array(2 * pcm.length), windows = [], colour = [];
  for (let i = 0; i < pcm.length; i += sr / 4) {
    let energy = 0, high = 0;
    for (let c = 0; c < 2; c++) {
      const d = pcm.getChannelData(c);
      for (let j = i; j < i + sr / 4; j++) {
        peak = Math.max(peak, Math.abs(d[j]));
        energy += d[j] ** 2; high += (d[j] - (d[j - 1] || 0)) ** 2;
        buf[j * 2 + c] = Math.round(d[j] * 32767);
      }
    }
    power += energy;
    windows.push(10 * Math.log10(energy * 2 / sr + 1e-14));
    colour.push(10 * Math.log10(high / (energy || 1) + 1e-14));
  }
  if (!Number.isFinite(peak + power + seam)) throw Error('非有限值');
  if (name === 'edgeDrive') {
    const energy = (channel, start) => pcm.getChannelData(channel).subarray(start * sr, (start + 1) * sr)
      .reduce((sum, v) => sum + v * v, 0);
    for (const [side, start] of [[0, 1], [1, 4]]) {
      const ratio = energy(side, start) / energy(1 - side, start);
      if (ratio < 1.06) throw Error('轮胎压边的声像方向 ' + side + ' ' + ratio);
    }
  }
  const bytes = new Uint8Array(buf.buffer);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { wav: btoa(raw), peak, db: 10 * Math.log10(power / buf.length), seam, loops: loops.size,
    windows, colour, nodes: nodes.length, sources: sources.length };
}

function save(name, wav) {
  const pcm = Buffer.from(wav, 'base64'), h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(pcm.length + 36, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(path.join(out, name + '.wav'), Buffer.concat([h, pcm]));
}

fs.mkdirSync(out, { recursive: true });
// 用项目同一打包器生成内存脚本，每次渲染重新初始化模块。无服务、无网络、无音乐下载。
const entry = path.join(import.meta.dirname, '../src/audio');
const bundle = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  plugins: [{
    name: 'audio-check',
    resolveId(id) { if (id === path.resolve('test-audio')) return '\0test-audio'; },
    load(id) {
      if (id === '\0test-audio') return `export { createAudio } from ${JSON.stringify(path.join(entry, 'index.js'))};
        export { voices } from ${JSON.stringify(path.join(entry, 'voices.js'))};`;
    },
  }],
  build: { write: false, target: 'es2017', minify: false, lib: { entry: 'test-audio', formats: ['iife'], name: 'AudioTest' } },
});
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN }), rows = {};
try {
  // 只有一个浏览器，最多两页。两个离线时钟互不影响，输出仍按场景表排序。
  const tasks = Object.entries(cases).filter(([name]) => process.argv.length === 2 || process.argv.slice(2).includes(name));
  assert(tasks.length, '没有匹配的声音场景');
  const queue = tasks.slice(), results = new Map(), js = (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code;
  async function run() {
    const page = await browser.newPage();
    {
      const files = Object.fromEntries(fs.readdirSync('public/audio').filter(f=>!Object.hasOwn(tracks, path.parse(f).name))
        .map(f=>['audio/'+f, fs.readFileSync('public/audio/'+f).toString('base64')]));
      await page.evaluate(files => {
        const decoding = new Set(), missing = [];
        const proto = OfflineAudioContext.prototype, decode = proto.decodeAudioData;
        proto.decodeAudioData = function (...args) {
          const p = decode.call(this, ...args);
          decoding.add(p);
          p.then(()=>decoding.delete(p),()=>missing.push('解码'));
          return p;
        };
        window.fetch = async name => {
          if (!(name in files)) missing.push(name);
          // 预载的包内字节直接交给解码器。Response 的流读取可能落在第一批离线帧之后。
          return { ok: name in files, arrayBuffer: async () => Uint8Array.from(atob(files[name]), x=>x.charCodeAt(0)).buffer };
        };
        window.pendingSound = async () => {
          await new Promise(r=>setTimeout(r, 0));
          await Promise.all(decoding);
          if (missing.length) throw Error(missing);
        };
      }, files);
    }
    await page.addScriptTag({ content: 'window.testAudio = () => {\n' + js + '\nreturn AudioTest; };' });
    while (queue.length) {
      const [name, options] = queue.shift();
      const { wav, ...r } = await page.evaluate(render, { name, options, sr, rich });
      results.set(name, r);
      save(name, wav);
      console.log(name, r.db.toFixed(1), r.peak.toFixed(4), r.seam.toFixed(2), r.nodes, r.sources);
    }
  }
  await Promise.all(tasks.length > 1 ? [run(), run()] : [run()]);
  for (const [name] of tasks) rows[name] = results.get(name);
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(rows, null, 2));
for (const [name, r] of Object.entries(rows)) {
  const min = ['trafficFade', 'trafficIdle', 'drip', 'floe', 'stone', 'splash', 'distant', 'gull', 'puffin', 'plover', 'sheep', 'passing'].includes(name) ? -58 : -52;
  assert(r.db >= min && r.db <= -20, name + ' RMS ' + r.db);
  assert(r.peak < .89, name + ' 峰值');
  assert(r.seam < 6, name + ' 循环接缝');
}

// 250 ms 一窗。用一阶差分相对功率衡量明暗，避开最初的静音，保留自然起伏。
function adjacent(values, start, end, test, name) {
  for (let i = start; i <= end; i++) {
    const diff = values[i] - values[i - 1];
    assert(test(diff), name + ' 第 ' + i + ' 窗变化 ' + diff.toFixed(2) + ' dB');
  }
}
if (rich && rows.contacts && rows.asphalt)
  for (const i of [2, 6, 11, 16, 21, 25])
    assert(rows.contacts.windows[i] > rows.asphalt.windows[Math.min(i, 18)] + 2, '碰撞第 ' + i + ' 窗听不到冲击');
if (rows.joints && rows.asphalt)
  assert.equal(rows.joints.sources - rows.asphalt.sources, 4, '进出桥两次，每次各响前后轴');
if (rows.motorDrag) {
  const w = rows.motorDrag.windows;
  assert(w[5] > w[18] + 3 && w[18] > w[10] + 2, '电机驱动、反拖、滑行应有区别');
}
if (rows.trafficFade) {
  const w = rows.trafficFade.windows;
  assert(Math.max(...w.slice(0, 12), ...w.slice(26)) < -85, '隐藏车辆、熄火停车和静止电车必须无声');
  const loud = Math.max(...w.slice(17, 20)), left = Math.max(...w.slice(13, 16)), right = Math.max(...w.slice(21, 24));
  assert(loud > -54 && loud - left > 8 && loud - right > 8, '自己静止也能听到驶过的车，车影渐入渐出时风噪随动');
  assert(Math.abs(left - right) < 5, '相同覆盖率');
}
if (rows.trafficIdle) {
  const w = rows.trafficIdle.windows;
  assert(w[4] > -60 && w[21] > -60, '临时等车和重新开车保留怠速');
  assert(Math.max(...w.slice(8, 18), ...w.slice(25)) < -85, '熄火停车、换成电车和移出车流后无引擎残留');
}
if (rows.speed) {
  const { windows, colour } = rows.speed;
  assert(windows[0] < -85 && windows[39] > windows[3] + 12 && colour[39] > colour[2] + 6, '起步和高速');
  adjacent(windows, 2, 39, d => d > -3.5 && d < 8, '速度音量');
  adjacent(colour, 2, 39, d => Math.abs(d) < 4, '速度音色');
}
for (const r of [rows.distance, rows.riverDistance]) if (r) {
  const w = r.windows;
  assert(w[20] > Math.max(w[6], w[34]) + 17, '远近动态');
  adjacent(w, 4, 20, d => d >= -1 && d < 9, '接近');
  adjacent(w, 22, 37, d => d <= 1 && d > -9, '远离');
}
if (rows.levels) {
  const w = rows.levels.windows;
  assert(Math.max(...w.slice(7, 12), ...w.slice(24)) < -85 && w[14] > -60 && w[20] > -40, '分组、提示音、总音量');
}
if (rows.modes) {
  const w = rows.modes.windows;
  assert(w[8] < w[3] - 5 && w[8] > -60 && w[17] < -85 && w[26] > -40, '菜单、暂停、倒带、恢复');
}
if (rows.cruise) assert(rows.cruise.nodes < 95, '晴天巡航节点数');
if (rows.wind && rows.shelter) assert(rows.wind.db > rows.shelter.db + 4, '遮风');
if (rows.inside && rows.outside) assert(rows.inside.db < rows.outside.db - 2, '隔音');
if (rows.falls && rows.distant) assert(rows.falls.colour[10] < rows.distant.colour[10] - 5, '远瀑低频衰减');
if (rows.gull && rows.puffin) assert(rows.gull.colour[1] > rows.puffin.colour[1] + 3, '海鸟音域');
if (fs.existsSync(path.join(work, 'ref/map.json'))) {
  execFileSync('python3', [path.join(import.meta.dirname, 'audio-report.py'), work], { stdio: 'inherit' });
}
console.log(Object.keys(rows).length, '项通过，输出目录', out);
