import { loops } from '../generated/audio.js';

// 音乐只保留正在播放的曲目，环境与机械音按需解码。用原始采样率省内存，
// Web Audio 在播放端重采样。老浏览器不能建离线上下文时用游戏自己的解码器。
export function sampleReader(ctx, hz) {
  let decoder;
  return async (name) => {
    if (!Object.prototype.hasOwnProperty.call(loops, name)) throw Error('未知声音 ' + name);
    const r = await fetch('audio/' + name + '.bin');
    if (!r.ok) throw Error(name + ' ' + r.status);
    const raw = await r.arrayBuffer();
    if (!decoder) {
      try { decoder = new OfflineAudioContext(1, 1, hz); } catch { decoder = ctx; }
    }
    return new Promise((resolve, reject) => decoder.decodeAudioData(raw, resolve, reject));
  };
}

export function source(ctx, to, name, buffer, rate = 1, pan = 0) {
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  const length = loops[name];
  src.buffer = buffer;
  src.playbackRate.value = rate;
  if (length) {
    src.loop = true;
    src.loopStart = .25;
    src.loopEnd = Math.min(.25 + length, buffer.duration);
  }
  gain.gain.value = 0;
  src.connect(gain);
  const p = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (p) { p.pan.value = pan; gain.connect(p); p.connect(to); }
  else gain.connect(to);
  src.onended = () => { src.disconnect(); gain.disconnect(); p?.disconnect(); };
  return { src, gain: gain.gain };
}
