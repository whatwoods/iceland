import { onAudio } from './out.js';
import { MIX } from './mix.js';
import { sampleReader, source } from './samples.js';

const drive = ['headland', 'midnight', 'tideline', 'horizon', 'embers'];
const sprint = ['basalt', 'whiteout', 'race'];
export const tracks = {
  headland: '海岬公路', midnight: '午夜冰湖', tideline: '潮线', horizon: '天际线', embers: '余火',
  basalt: '玄武岩', whiteout: '风雪追光', race: '竞速', finish: '冲线',
};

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
  let ctx, read, bus, bed, current, fading, jingle, win, skipTimer;
  let quiet = false, volume = .55, mode = 'coast', racing = false, ticket = 0, wanted, queued;
  const index = [0, 0];
  const list = () => racing ? sprint : drive;
  const at = (offset = 0) => list()[(index[+racing] + offset) % list().length];
  const advance = () => { index[+racing] = (index[+racing] + 1) % list().length; };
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
    voice.gain.cancelScheduledValues(ctx.currentTime);
    voice.gain.setTargetAtTime(0, ctx.currentTime, tc);
    voice.src.stop(ctx.currentTime + 6 * tc);
  };
  function fadeBed(tc) {
    // 快速换歌时提前结束上一段淡出，避免几首完整的立体声同时占用内存。
    retire(fading, .025);
    fading = current;
    if (!current) return;
    const old = current;
    old.src.addEventListener('ended', () => { if (fading === old) fading = null; });
    retire(old, tc);
  }
  const select = async () => {
    clearTimeout(skipTimer);
    skipTimer = null;
    if (!ctx) return;
    let name = !volume ? '' : mode === 'coast' ? 'original' : at();
    if (name === wanted) return;
    wanted = name;
    const n = ++ticket, ready = queued;
    queued = null;
    if (!name || mode !== 'ring') {
      retire(jingle, .06);
      jingle = null;
    }
    if (!name) {
      fadeBed(.05);
      current = null;
      return;
    }
    if (mode === 'ring' && racing && !win) load('finish').then(b => { win = b; }, () => {});
    let buffer;
    for (let tries = 1; !buffer; tries++) {
      if (current?.name === name && (name === 'original' || ctx.currentTime < current.end - 2)) return;
      try {
        buffer = await (ready?.name === name ? ready.buffer : load(name));
      } catch {
        if (n !== ticket || name === 'original') return;
        advance();
        name = wanted = tries < list().length ? at() : 'original';
      }
      if (n !== ticket) return;
    }
    const next = source(ctx, bed, name, buffer);
    if (name === 'original') {
      next.src.loop = true;
      next.src.loopStart = .5;
      next.src.loopEnd = Math.min(60.5, buffer.duration);
    }
    const t = ctx.currentTime + .035;
    next.src.start(t, next.src.loopStart);
    next.gain.setTargetAtTime(1, t, current ? .32 : .95);
    fadeBed();
    const end = t + (next.src.loopEnd || buffer.duration) - next.src.loopStart;
    current = { ...next, name, end };
  };
  function skip() {
    if (mode !== 'ring') return;
    advance();
    clearTimeout(skipTimer);
    skipTimer = setTimeout(select, 150);
  }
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
    skip,
    title: () => !skipTimer && wanted === 'original' ? '海岸' : tracks[at()],
    update() {
      if (skipTimer || !current || current.name !== wanted || current.name === 'original') return;
      // 看音频时钟，切到后台挂起后仍从同一拍继续。转场前才解码下一首。
      const left = current.end - ctx.currentTime;
      if (left <= 1.5) { advance(); select(); }
      else if (left < 10 && !queued) {
        const name = at(1), buffer = load(name);
        buffer.catch(() => {});
        queued = { name, buffer };
      }
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      level(.05);
      select();
    },
    setMode(v) {
      mode = v;
      select();
    },
    duck(on) { if (quiet !== on) { quiet = on; level(quiet ? .07 : .4); } },
    race(on) {
      if (racing === on) return;
      if (mode === 'ring' && current?.name === at()) advance();
      racing = on;
      level(.18);
      select();
    },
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
