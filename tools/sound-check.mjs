// node tools/sound-check.mjs。真实浏览器按发行时的相对 URL 下载、解码和播放，仅访问本地文件。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { loops } from '../src/generated/audio.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({
  configFile: false, appType: 'custom', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error',
});
server.middlewares.use('/sound-check', (req,res) => {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><link rel="icon" href="data:,"><body>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = server.resolvedUrls.local[0] + 'sound-check';
  await page.goto(url);
  const r = await page.evaluate(async loops => {
    const { sampleReader } = await import('/src/audio/samples.js');
    const c = new AudioContext(), music = sampleReader(c,32000), fx = sampleReader(c,24000);
    let bytes = 0, worst = 0;
    for (const [name, len] of Object.entries(loops)) {
      const song = ['horizon','race','finish'].includes(name);
      const b = await (song ? music : fx)(name);
      if (b.sampleRate !== (song ? 32000 : 24000) || b.numberOfChannels !== (song ? 2 : 1)) throw Error(name + ' 声道或采样率');
      if (len && b.duration < len + .45) throw Error(name + ' 长度');
      if (!song) bytes += b.numberOfChannels * b.length * 4;
      for (let ch = 0; ch < b.numberOfChannels; ch++) {
        const s = b.getChannelData(ch);
        let power = 0, change = 0, max = 0;
        for (let i = 1; i < s.length; i++) {
          power += s[i] ** 2; change += (s[i] - s[i-1]) ** 2;
          max = Math.max(max, Math.abs(s[i]));
        }
        const db = 10 * Math.log10(power / s.length);
        if (!(db < -15 && db > -27 && max <= 1.08)) throw Error(name + ' ' + db + ' dB 峰值 ' + max);
        if (!len) continue;
        const jump = Math.abs(s[Math.round(.25 * b.sampleRate)] - s[Math.round((.25 + len) * b.sampleRate) - 1]);
        const ratio = jump / Math.sqrt(change / s.length);
        if (!(ratio < 6)) throw Error(name + ' 接缝 ' + ratio);
        worst = Math.max(worst, ratio);
      }
    }
    await c.close();
    return { bytes, worst };
  }, loops);
  console.log('解码', Object.keys(loops).length, '个声音，音效 PCM 上限', r.bytes, 'B，最大接缝比', r.worst.toFixed(2));
  assert(r.bytes < 12e6);

  const samples = await page.evaluate(async loops => {
    const { recordings } = await import('/src/audio/recordings.js');
    const c = new AudioContext(), output = c.createGain(), starts = [];
    output.connect(c.destination); output.gain.value = 0;
    const make = c.createBufferSource.bind(c);
    c.createBufferSource = () => {
      const n = make();
      starts.push(n);
      return n;
    };
    const a = recordings(c, { engine:output, chassis:output, wild:output, wildDrive:output });
    const car = {
      controls:{ throttle:.97 }, tel:{ speed:23, throttle:.97 }, powertrain:{ st:{ boost:.95 } },
      wheels:Array.from({length:4}, () => ({ surface:1, other:5, mix:.5, contact:true, load:3400 })),
      spec:{ engine:{ turbo:{} } },
    };
    const f = { car, mode:'drive', splashes:0, race:{ course:{ progress:10, length:880 }, ai:[{}], phase:'running' } };
    const check = (k, on=true) => { if (a.has(k) !== on) throw Error(k + ' 应为 ' + on); };
    const level = { engine:1, tyres:1, nature:1 };
    const step = () => a.update(f, true, level);
    const wait = ms => new Promise(r=>setTimeout(r, ms));
    const waitFor = async key => {
      for (let i=0; i<600 && !a.has(key); i++) { step(); await wait(33); }
      check(key);
    };
    step();
    for (const k of ['spool','stone','drift','crowd']) await waitFor(k);
    for (const k of ['wind','ice','wet','roof']) check(k,false);
    const fired = () => starts.filter(s=>!s.loop).length;
    await wait(200);
    car.tel.throttle = 0; step(); // 升挡断油
    if (fired()) throw Error('升挡误触泄压');
    car.controls.throttle = .02; step(); step();
    if (fired() !== 1) throw Error('松油泄压次数 ' + fired());
    f.splashes++; step(); step();
    if (fired() !== 2) throw Error('入水重复或未响');
    const again = c.currentTime + .43;
    for (let i=0; c.currentTime < again && i<360; i++) await wait(30);
    if (c.currentTime < again) throw Error('WebAudio 时钟停住 ' + c.state);
    f.splashes++; step();
    const pours = starts.filter(s=>!s.loop);
    if (fired() !== 3 || pours[1].buffer === pours[2].buffer) throw Error('水花未交替 ' + pours.map(s=>s.buffer?.duration));
    for (const w of car.wheels) w.contact = false;
    car.spec.engine.electric = true; f.race.course.progress = 420;
    step(); for (const k of ['spool','stone','drift','crowd']) check(k,false);
    f.rain = 1; f.wind = 1; f.fall = .9; f.surf = 1; f.cabin = true;
    for (const k of ['wind','falls','coast','roof']) await waitFor(k);
    const before=fired();
    f.wiper={ count:0,period:.76 }; step();
    await wait(360);
    f.wiper.count++; step(); step();
    if(fired()!==before+1)throw Error('雨刮外扫未响或重复');
    await wait(390);
    f.wiper.count++; step(); step();
    const swept=starts.filter(s=>!s.loop).slice(-2);
    if(fired()!==before+2||swept[0].buffer===swept[1].buffer)throw Error('回程音未切换');
    f.cabin=false; f.wiper.count++; step(); f.cabin=true; step();
    if(fired()!==before+2)throw Error('外景或返回座舱误响');
    f.cover = 1; f.wiper.count++; step();
    if(fired()!==before+2)throw Error('隧道内雨刮误响');
    for (const k of ['wind','falls','coast','roof']) check(k,false);
    for (const w of car.wheels) Object.assign(w,{ contact:true,surface:6,mix:.5,other:0 });
    f.cover = 0; f.wet = .5; await waitFor('ice'); await waitFor('wet');
    f.mode = 'quiet'; step(); for (const k of Object.keys(loops)) check(k,false);
    f.mode = 'drive'; step(); check('wet');
    a.enable(false); step(); for (const k of Object.keys(loops)) check(k,false);
    await c.close();
    return starts.length;
  }, loops);
  console.log('跨雪线、腾空、松油、过水、雨刮往返、遮雨、观众、倒带与关闭通过，触发',samples,'个声源');

  // 在延迟交付的探索曲还未解码时进入比赛。旧请求不应撤销选曲或重新出声。
  await page.reload();
  const sequence = await page.evaluate(async () => {
    const { createMusic } = await import('/src/audio/music.js');
    const { unlockOn } = await import('/src/audio/out.js');
    const wait = ms => new Promise(r=>setTimeout(r, ms));
    const started = [], live = new Set(), history = [];
    const make = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = make.call(this);
      const start = node.start.bind(node);
      node.start = (...args) => {
        if (node.buffer?.duration > 1) {
          started.push(node);
          history.push(Math.round(node.loop ? node.loopEnd - node.loopStart : node.buffer.duration));
          live.add(node);
          node.addEventListener('ended',()=>live.delete(node));
        }
        start(...args);
      };
      return node;
    };
    const waitFor = async (condition, label) => {
      for (let i=0; i<500 && !condition(); i++) await wait(50);
      if (!condition()) throw Error(label+' '+history);
    };
    let give, got = false, delay = true;
    const fetch = window.fetch.bind(window);
    window.fetch = async name => {
      if (name.includes('horizon') && delay) {
        delay = false;
        await new Promise(r=>{give=r;});
      }
      const r = await fetch(name);
      if (name.includes('finish')) got = true;
      return r;
    };
    const a = createMusic(), target = new EventTarget();
    unlockOn(target); a.setMode('ring'); a.setVolume(0);
    target.dispatchEvent(new Event('pointerdown'));
    await wait(560);
    if (give || history.length) throw Error('静音启动后台加载');
    a.setVolume(.4);
    await waitFor(()=>!!give, '探索曲请求');
    a.race(true);
    await waitFor(()=>history.includes(57)&&got, '比赛曲请求');
    give(); await wait(1200);
    if (history.includes(72)) throw Error('过期请求出声');
    a.race(false); a.finish();
    await waitFor(()=>history.includes(72)&&history.includes(5), '冲线');
    a.setMode('coast');
    await waitFor(()=>history.includes(60), '海岸');
    a.setVolume(0);
    await waitFor(()=>live.size===0, '静音未释放');
    return history;
  });
  console.log('音乐切换与过期加载保护通过，播放顺序按秒',sequence);
  assert.deepEqual(sequence, [57,5,72,60]);
  assert.deepEqual(errors, []);
} finally {
  if (browser) await browser.close();
  await server.close();
}
