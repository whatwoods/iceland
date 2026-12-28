// 整个游戏一个 AudioContext，第一次操作才连接输出。限幅后软削波，任何声音都不直接接 destination。
let ctx = null, out = null, hidden = false;
const waiting = [];
export const audioContext = () => ctx;
export function onAudio(f) { ctx ? f(ctx, out) : waiting.push(f); }
function build() {
  const clip = ctx.createWaveShaper(), curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
  }
  clip.curve = curve;
  clip.connect(ctx.destination);
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  lim.connect(clip);
  return lim;
}
function createContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { return new AC(); } catch { return null; }
}

let prepared;
export function prepareOutput() {
  // 桌面首次打开音频设备可能占满数帧。趁首帧还在 GPU 上绘制，先建立挂起的上下文。
  prepared = createContext();
  prepared?.suspend().catch(() => {});
}

export function unlockOn(target) {
  const go = () => {
    if (!ctx) {
      ctx = prepared || createContext();
      if (!ctx) return;
      try {
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination); s.start(0);
      } catch (e) { /* 不要紧 */ }
      out = build();
      for (const f of waiting.splice(0)) f(ctx, out);
    }
    if (!hidden && ctx.state !== 'running') ctx.resume().catch(() => {});
  };
  for (const name of ['pointerdown', 'pointerup', 'touchend', 'keydown']) target.addEventListener(name, go, true);
}
export function suspend(v) {
  hidden = v;
  if (ctx) (v ? ctx.suspend() : ctx.resume()).catch(() => {});
}
