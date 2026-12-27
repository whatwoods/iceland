import patches from '../generated/relief.json';
import { stapiInlet } from './stapi-inlet.js';
import { shapeFallsFloor } from './falls-floor.js';
import { loadImage, loadSheet, copyPixels, pixelRows } from './png.js';
import { DataTexture, RGFormat, FloatType, NearestFilter, Vector4 } from 'three';

// 发行包把各处局部地形按 relief.json 的顺序从上到下叠成一张 relief.png（见 tools/data/pack-tiles.py）
const packed = import.meta.env?.MODE === 'm3' && import.meta.env.PROD;
const offsets = new Map();
let stacked = 0;
for (const p of patches) {
  offsets.set(p, stacked);
  stacked += p.size;
}

// 阿尔曼纳峡入口横跨两道陡坎。每个十米测量格分成 2×2，保留原始角点；
// 跨格重采会把步道左坡抬高近三米，没过路边的玄武岩。
export const reliefSegments = (size, name) =>
  name === 'almannagja' && size === 113 ? 224 : size > 145 ? 208 : size > 65 ? 144 : 64;

// 哈帕和雷市港共用同一片岸线。退出泊位网格后保留主地形环，
// 不再把港边的 640 米城区突然换成另一张 10 米网。岸距和高程仍读取实测数据。
export function useReliefGrid(patch) {
  return patch && patch.name !== 'harpa' && !patch.name?.endsWith('-harbour');
}

export class LocalRelief {
  constructor(geo) {
    this.geo = geo;
    this.coastal = { value: false };
    this.region = { value: new Vector4(0, 0, 0, 10) };
    this.texture = new DataTexture(new Float32Array(2), 1, 1, RGFormat, FloatType);
    this.texture.magFilter = this.texture.minFilter = NearestFilter;
    this.texture.needsUpdate = true;
  }
  stream(x, y) {
    const key = Math.floor(x / 512) + 8192 * Math.floor(y / 512);
    if (key === this.cell) return;
    this.cell = key;
    let patch,
      nearest = Infinity;
    for (const p of patches) {
      const reach = p.reach ?? (p.name === 'vestrahorn' ? 4800 : 1600);
      const half = (p.size - 1) * (p.step ?? 10) * 0.5;
      const distance = Math.hypot(
        Math.max(0, Math.abs(x - p.x - half) - half),
        Math.max(0, Math.abs(y - p.y - half) - half),
      );
      if (distance < reach && distance < nearest) {
        patch = p;
        nearest = distance;
      }
    }
    if (patch === this.wanted) return;
    this.wanted = patch;
    this.region.value.z = 0;
    this.active = null;
    this.coastal.value = false;
    this.geo.version++;
    if (!patch) return;
    const file = packed
      ? { name: 'relief.png', w: patch.size, h: patch.size, sx: 0, sy: offsets.get(patch) }
      : { name: 'relief-' + patch.name + '.png', w: patch.size, h: patch.size };
    const request = Symbol(file.name);
    this.geo.pending.add(request);
    // 发行包的整张 relief.png 转成 ImageBitmap 后常驻，之后每处地形只裁一块
    if (packed && !this.sheet) this.sheet = loadSheet(file);
    const source = packed ? this.sheet : loadImage(file);
    source
      .then(async (sheet) => {
        if (this.wanted !== patch) return;
        const cropped = packed && typeof createImageBitmap === 'function';
        const image = cropped ? await createImageBitmap(sheet, file.sx, file.sy, file.w, file.h) : sheet;
        if (this.wanted !== patch) {
          if (cropped) image.close();
          return;
        }
        const bytes = typeof VideoFrame === 'function'
          ? await this.geo.jobs.add(copyPixels(file, image, cropped), 2, 'relief')
          : null;
        try {
          return await this.geo.jobs.add(this.install(patch, file, image, bytes, cropped), 2, 'relief');
        } finally {
          if (cropped) image.close();
        }
      })
      .catch((e) => {
        // 图集读失败时下次重新加载
        if (packed) this.sheet = null;
        this.geo.failed.set(file.name, e.message);
        console.error(e);
      })
      .finally(() => this.geo.pending.delete(request));
  }
  *install(p, file, image, bytes, cropped = false) {
    if (this.wanted !== p) return;
    const data = new Float32Array(p.size * p.size * 2);
    let out = 0;
    // 与基础高程共用分行读取，驾驶中切换崖壁补丁时每批交还帧预算。
    for (const pixels of pixelRows(file, image, this.geo.pixelSlices, cropped, bytes)) {
      if (this.wanted !== p) return;
      for (let i = 0; i < pixels.length; i += 4) {
        data[out++] = (pixels[i] * 256 + pixels[i + 1]) * 0.1;
        data[out++] = pixels[i + 2] - 128;
      }
      yield;
    }
    if (this.wanted !== p) return;
    shapeFallsFloor(p, data);
    stapiInlet(p, data);
    this.active = p;
    this.coastal.value = p.coastal;
    this.data = data;
    this.texture.dispose();
    this.texture.image = { data, width: p.size, height: p.size };
    this.texture.needsUpdate = true;
    this.region.value.set(p.x, p.y, p.size, p.step ?? 10);
    this.geo.version++;
  }
  sample(x, y, h, channel = 0) {
    const p = this.active;
    if (!p) return h;
    const step = p.step ?? 10;
    const u = (x - p.x) / step,
      v = (y - p.y) / step,
      end = p.size - 1;
    const edge = Math.min(u, v, end - u, end - v);
    if (edge <= 0) return h;
    const ix = Math.floor(u),
      iy = Math.floor(v),
      k = (ix + iy * p.size) * 2 + channel,
      d = this.data;
    const a = u - ix,
      b = v - iy,
      w = Math.min(1, edge / 6);
    const value =
      (d[k] * (1 - a) + d[k + 2] * a) * (1 - b) +
      (d[k + p.size * 2] * (1 - a) + d[k + p.size * 2 + 2] * a) * b;
    return h + (value - h) * w * w * (3 - 2 * w);
  }
}
