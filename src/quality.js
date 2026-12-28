export const profiles = {
  low: { scale: .44, detail: 0 },
  mid: { scale: .74, detail: 1 },
  high: { scale: 1, detail: 2 },
};

// 自动换档会瞬间调整分辨率。路旁的可见距离用同一条连续曲线，在一秒内走完一档。
export function sceneryStep(level, target, dt) {
  return level + Math.min(Math.max(target-level, -dt), dt);
}
export function atDetail(level, low, mid, high) {
  return level <= 1 ? low + (mid-low)*level : mid + (high-mid)*(level-1);
}

const forcedTiers = new Map([['流畅', 'low'], ['均衡', 'mid'], ['精致', 'high']]);
export const forcedTier = (value) => Object.prototype.hasOwnProperty.call(profiles,value) ? value : forcedTiers.get(value);

export function gpuName(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
}

// 基础款 M3 的精致档按约 130 万像素着色，历史图保留输出尺寸。更清楚和拍照用全分辨率。
export function scenePixels(gpu, sharp) {
  if (sharp === 'high' || !/Apple M3\b(?! Pro| Max| Ultra)/i.test(gpu)) return Infinity;
  return 1440 * 900 * (sharp === 'low' ? .75 ** 2 : 1);
}

export function deviceTier(gpu) {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory;
  const pixels = screen.width * screen.height * (devicePixelRatio || 1) ** 2;
  if (/swiftshader|llvmpipe|adreno.*(?:[45]\d\d|61\d)|mali-[tg]?[457]\d\b/i.test(gpu) ||
      cores < 5 || (memory && memory <= 3)) return 'low';
  if (/apple m\d|nvidia|radeon|intel.*arc/i.test(gpu) && cores >= 6) return 'high';
  return pixels > 3e6 && (!memory || memory <= 4) ? 'low' : 'mid';
}

// 只在连续驾驶时累计。降档观察半秒，升档需要十二秒余量，并在切档后重新计时。
export function adaptiveTier() {
  const tiers = ['low', 'mid', 'high'];
  let elapsed = 0, samples = 0, longest = 0, headroom = 0;
  function reset() { elapsed = samples = longest = headroom = 0; }
  return {
    reset,
    sample(tier, dt) {
      const duration = Math.min(dt, .25);
      elapsed += duration;
      longest = Math.max(longest, duration);
      samples++;
      if (elapsed < 0.5) return tier;
      const mean = elapsed / samples, index = tiers.indexOf(tier);
      headroom = mean < 0.0185 ? headroom + elapsed : 0;
      // 偶尔一次编译或加载停顿不触发降档。升档仍要求整段时间都留有余量。
      const sustained = (elapsed - longest) / (samples - 1);
      const next = sustained > 0.029 ? Math.max(0, index - 1)
        : headroom >= 12 ? Math.min(2, index + 1) : index;
      elapsed = samples = longest = 0;
      if (next !== index) reset();
      return tiers[next];
    },
  };
}
