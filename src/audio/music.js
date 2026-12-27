import { onAudio } from './out.js';
import { MIX } from './mix.js';
import { sampleReader, source } from './samples.js';

// 默认沿用海岸。环线模式随比赛切曲，转场完成便释放上一首的 PCM。
function original(ctx) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'music/coast.js';
    el.onerror = () => { el.remove(); reject(Error('海岸曲')); };
    el.onload = () => {
      el.remove();
      const text = window.__gtMusic;
      window.__gtMusic = null;
      if (!text) return reject(Error('海岸曲为空'));
      const raw = atob(text), bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      ctx.decodeAudioData(bytes.buffer, resolve, reject);
    };
    document.head.appendChild(el);
  });
}

export function createMusic() {
  let ctx, read, bus, bed, current, jingle, win;
  let quiet = false, volume = .55, mode = 'coast', racing = false, ticket = 0, wanted;
  const pending = new Map();
  const level = (tc) => {
    if (!ctx) return;
    bus.gain.setTargetAtTime(volume * MIX.music * (quiet ? .24 : 1), ctx.currentTime, tc);
    bed.gain.setTargetAtTime(racing ? MIX.musicRace : 1, ctx.currentTime, tc);
  };
  const load = name => {
    if (!pending.has(name)) {
      const request = name === 'original' ? original(ctx) : read(name);
      const drop = () => pending.delete(name);
      request.then(drop, drop);
      pending.set(name, request);
    }
    return pending.get(name);
  };
  const retire = (voice, tc = .26) => {
    if (!voice) return;
    voice.gain.setTargetAtTime(0, ctx.currentTime, tc);
    voice.src.stop(ctx.currentTime + 6 * tc);
  };
  const select = async () => {
    if (!ctx) return;
    let name = !volume ? '' : mode === 'coast' ? 'original' : racing ? 'race' : 'horizon';
    if (name === wanted) return;
    wanted = name;
    const n = ++ticket;
    if (!name) {
      retire(current, .05);
      current = null;
      return;
    }
    if (mode === 'ring' && racing && !win) load('finish').then(b => { win = b; }, () => {});
    if (current?.name === name) return;
    let buffer;
    try { buffer = await load(name); }
    catch {
      if (n !== ticket || current || name === 'original') return;
      name = 'original';
      try { buffer = await load(name); } catch { return; }
    }
    if (n !== ticket) return;
    const next = source(ctx, bed, name, buffer);
    if (name === 'original') {
      next.src.loop = true;
      next.src.loopStart = .5;
      next.src.loopEnd = Math.min(60.5, buffer.duration);
    }
    const t = ctx.currentTime;
    next.src.start(t + .035, next.src.loopStart);
    next.gain.setTargetAtTime(1, t, current ? .32 : .95);
    retire(current);
    current = { ...next, name };
  };
  onAudio((c, out) => {
    read = sampleReader(c, 32000);
    // 把首次解码放到车库和驾驶界面之后。
    setTimeout(() => {
      ctx = c;
      bus = c.createGain(); bed = c.createGain();
      bed.connect(bus); bus.connect(out);
      level(.05);
      select();
    }, 400);
  });
  return {
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      level(.05);
      select();
    },
    setMode(v) {
      mode = v;
      if (mode !== 'ring' && jingle) { retire(jingle, .06); jingle = null; }
      select();
    },
    duck(on) { if (quiet !== on) { quiet = on; level(quiet ? .07 : .4); } },
    race(on) { racing = on; level(.18); select(); },
    finish() {
      if (!ctx || !volume || !win || mode !== 'ring') return;
      retire(jingle, .04);
      const next = source(ctx, bus, 'finish', win);
      next.gain.value = .92;
      next.src.start(ctx.currentTime);
      jingle = next;
    },
  };
}
