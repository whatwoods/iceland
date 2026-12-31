import { photoTextures } from './world/photo-textures.js';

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

// 拍照导出单独用原尺寸。持续过载时只收紧场景预算，保留精致档的材质和输出尺寸。
export function scenePixels(gpu, sharp, limited = false) {
  if (!limited && (sharp === 'high' || !/Apple M3\b(?! Pro| Max| Ultra)/i.test(gpu))) return Infinity;
  if (sharp === 'low') return 1440 * 900 * .75 ** 2;
  return limited ? 1440 * 900 : 1600 * 1041;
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
  let limited = false, windowMs = 0;
  const intervals = [];
  function reset() {
    elapsed = samples = longest = headroom = 0;
    windowMs = intervals.length = 0;
  }
  return {
    reset,
    get limited() { return limited; },
    // 精致档独立于自动换档。只看最近连续三秒，回退后在本次运行内不再升分辨率。
    limitScene(ms) {
      if (limited) return false;
      if (!ms) {
        windowMs = intervals.length = 0;
        return false;
      }
      intervals.push(ms);
      windowMs += ms;
      while (windowMs - intervals[0] >= 3000) windowMs -= intervals.shift();
      if (windowMs < 3000 || windowMs / intervals.length <= 14) return false;
      limited = true;
      return true;
    },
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

// 生成地面和水面图集时只用到图片解码和二维画布。工作线程独占这两个适配器。
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data: { tier, base } }) => {
    buildMaps(tier, base).catch(error => self.postMessage({ error: String(error) }));
  };
  async function buildMaps(tier, base) {
    self.document = { createElement: () => new self.OffscreenCanvas(1, 1) };
    self.Image = class extends self.OffscreenCanvas {
      constructor() { super(1, 1); }
      set src(path) {
        fetch(new URL(path, base)).then(r => r.blob()).then(blob => createImageBitmap(blob)).then(img => {
          this.width = img.width;
          this.height = img.height;
          this.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
          img.close();
          this.onload();
        }).catch(this.onerror);
      }
    };
    self.requestAnimationFrame = resolve => queueMicrotask(resolve);
    const maps = await photoTextures();
    await maps.change(tier);
    const layers = [];
    for (const name of ['photoGround', 'photoResponse', 'cloudPhoto', 'islandPhoto', 'lichenPhoto', 'cabinPhoto', 'roadDetail']) {
      const t = maps.u[name].value;
      const { depth } = t.image;
      const canvas = depth ? t.image.data : t.image;
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      let data = new Uint8Array(pixels.buffer);
      canvas.width = 0;
      if (name === 'cloudPhoto') {
        for (let i = 0; i < width * height; i++) data[i] = pixels[i * 4];
        data = data.slice(0, width * height);
      }
      const { wrapS, wrapT, anisotropy, format, minFilter, magFilter, generateMipmaps } = t;
      layers.push({ name, data, width, height, depth, options: { flipY: t.flipY, wrapS, wrapT, anisotropy, format, minFilter, magFilter, generateMipmaps } });
    }
    self.postMessage(layers, layers.map(layer => layer.data.buffer));
  }
}
