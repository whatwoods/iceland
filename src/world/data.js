import { installMyvatn, lakeCover } from './hero-myvatn.js';
import { lagoonArea, lagoonInset } from './lagoon-bank.js';
import { apronEdge } from './airport-apron.js';
import { inFallsDry, inFallsRiver, skogaField } from './falls-ground.js';
import { onHarpaQuay } from './harpa-quay.js';
import { townDry, basinWater, portGrid } from './harbours.js';
import { inStapiInlet } from './stapi-inlet.js';
import { riverChannels } from './river-channels.js';
import { braidDepth, channelDepth } from './braids.js';
import { inParking } from './reynis-parking.js';
import { DataTexture, RedFormat, RedIntegerFormat, FloatType, UnsignedShortType, NearestFilter } from 'three';
import { LocalRelief } from './local-relief.js';
import { FineRelief, slopeOverlap } from './fine-relief.js';
import { residual, tilesPerSide, heightScale, heightBias, detailInner, detailOuter } from './grid.js';
import { loadImage, loadSheet, readPixels, copyPixels, cropTile } from './png.js';

// 发行包把瓦片合成图集（见 tools/data/pack-tiles.py），开发时仍读单张 PNG。
export const packed = import.meta.env?.MODE === 'm3' && import.meta.env.PROD;
function tileName(layer, index) {
  return layer + '-' + index + (packed ? '.webp' : '.png');
}

export function texture(data, w, h, format = RedFormat, type = FloatType) {
  const tex = new DataTexture(data, w, h, format, type);
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
const cells = 128,
  span = cells * 30,
  atlasSize = cells * 4;
export class Geography {
  constructor(manifest, jobs) {
    this.jobs = jobs;
    this.relief = new LocalRelief(this);
    this.pixelSlices = {};
    this.files = manifest.core.map(([layer, x, y, w, h, pixelsCRC, sw, sh], i) => ({
      layer,
      x,
      y,
      w,
      h,
      pixelsCRC,
      sw,
      sh,
      name: tileName(layer,i),
    }));
    // 发行包里海岸图接在同位置高程图的下方
    if (packed) {
      const heights = new Map(this.files.filter(f => f.layer === 'height').map(f => [f.x + ',' + f.y, f]));
      for (const f of this.files) {
        if (f.layer !== 'coast') continue;
        const h = heights.get(f.x + ',' + f.y);
        f.name = h.name;
        f.sx = 0;
        f.sy = h.h;
      }
    }
    // 同一张图被多个瓦片引用时只解码一次，最后一个引用取走后释放
    this.shared = new Map();
    for (const f of this.files) {
      const s = this.shared.get(f.name) || { uses: 0, image: null };
      s.uses++;
      this.shared.set(f.name, s);
    }
    for (const [name, s] of this.shared) if (s.uses < 2) this.shared.delete(name);
    this.images = new Map();
    const [x, y, e, n] = manifest.bounds;
    this.x = x;
    this.y = y;
    this.w = (e - x) / 200;
    this.h = (n - y) / 200;
    this.coarse = new Uint16Array(this.w * this.h).fill(heightBias * heightScale);
    const layer = this.w * this.h;
    // 前四层是地类、海岸和水文，第五层是按地块换入的 30 米高程和河道岸距，第六层按地点换入机场铺装和冰湖。
    this.mapLayers = new Uint8Array(layer * 6);
    // 流向格在 landscape.js 里填进第三层，解不出来之前当作没有河。
    this.riverCode = Object.assign(() => 0, { origin: [this.x, this.y] });
    this.myvatnStart = installMyvatn(this);
    this.classes = this.mapLayers.subarray(0, layer * 2);
    this.coast = this.mapLayers.subarray(layer * 2, layer * 3);
    this.deltas = new Float32Array(atlasSize * atlasSize);
    this.heightTex = texture(this.coarse, this.w, this.h, RedIntegerFormat, UnsignedShortType);
    this.detailTex = texture(this.deltas, atlasSize, atlasSize);
    this.detailFiles = new Map();
    this.detailBuffers = [];
    this.pending = new Set();
    this.failed = new Map();
    this.loaded = new Set();
    this.version = 0;
    this.heightBias = heightBias;
    this.heightScale = heightScale;
    this.verified = 0;
    this.fine = new FineRelief(this);
    this.channels = riverChannels(this);
    this.base800 = new Float32Array((this.w * this.h) / 16);
    this.fallback = 0;
    this.focusX = this.focusY = 0;

    for (let i = 0; i < manifest.detail.length; i += 2) {
      const slot = i / 2,
        sheet = Math.floor(slot / tilesPerSide ** 2),
        // 发行包每 4 张细节图按 2×2 合成一张
        quad = packed ? sheet % 4 : 0,
        side = tilesPerSide * cells;
      this.detailFiles.set(manifest.detail[i], {
        name: tileName('detail', packed ? Math.floor(sheet / 4) : sheet),
        w: 128,
        h: 128,
        sx: (slot % tilesPerSide) * cells + (quad % 2) * side,
        sy: (Math.floor(slot / tilesPerSide) % tilesPerSide) * cells + Math.floor(quad / 2) * side,
        pixelsCRC: manifest.detail[i + 1],
      });
    }
  }
  key(x, y) {
    return x + 1024 * y;
  }
  image(f) {
    if (f.name.startsWith('fine/')) return this.fine.sheet(f);
    if (!f.name.startsWith('detail')) {
      const s = this.shared.get(f.name);
      if (!s) return loadImage(f);
      return s.image || (s.image = loadSheet(f));
    }
    const hit = this.images.get(f.name);
    if (hit) {
      this.images.delete(f.name);
      this.images.set(f.name, hit);
      return hit;
    }
    const next = packed ? loadSheet(f) : loadImage(f);
    this.images.set(f.name, next);
    if (this.images.size > 5) this.images.delete(this.images.keys().next().value);
    return next;
  }
  async pixels(file, consume, scratch) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const image = await (attempt && this.shared.has(file.name) ? loadImage(file) : this.image(file));
      // 先裁出 128 像素的道路瓦片，防止每次建立 VideoFrame 都同步复制整张图集。
      const tile = file.sx !== undefined && typeof createImageBitmap === 'function'
        ? await this.jobs.add(cropTile(file, image), 3, 'pixels')
        : null;
      try {
        const bytes = typeof VideoFrame === 'function' && attempt === 0
          ? await this.jobs.add(copyPixels(file, tile || image, !!tile, scratch), 3, 'pixels')
          : null;
        if (await this.jobs.add(readPixels(file, tile || image, consume, this.pixelSlices, !!tile, bytes), 3, 'pixels')) {
          this.verified++;
          return;
        }
      } finally {
        tile?.close();
      }
      this.images.delete(file.name);
      this.fallback++;
      console.error('地形像素校验失败，重新读取', file.name);
    }
    throw Error('地形像素重读失败 ' + file.name);
  }
  async loadCore(f, scratch) {
    const stride = f.layer === 'base' ? this.w / 4 : this.w,
      base = this.base800,
      bw = this.w / 4;
    const levels = Geography.levels;
    if (f.layer === 'surface') {
      const packed = new Uint8Array(f.w * f.h);
      await this.pixels(f, (row, start) => {
        for (let i = 0; i < row.length; i += 4) packed[start * f.w + i / 4] = row[i];
      }, scratch);
      await this.jobs.add(this.unpackSurface(f, packed), 3, 'surface');
      return;
    }
    await this.pixels(f, (row, start) => {
      for (let j = 0, k = 0; k < row.length; j++) {
        const y = f.y + start + j,
          offset = y * stride + f.x,
          by = Math.floor(y / 4),
          fy = (y % 4) / 4;
        for (let i = 0; i < f.w; i++, k += 4) {
          const idx = offset + i,
            c = row[k];
          if (f.layer === 'base') {
            const v = c * 256 + row[k + 1];
            base[idx] = v ? v / 2 - 100 : 0;
          } else if (f.layer === 'coast') this.coast[idx] = c;
          else if (!c) this.coarse[idx] = heightBias * heightScale;
          else {
            const x = f.x + i,
              bx = Math.floor(x / 4),
              fx = (x % 4) / 4,
              a = by * bw + bx;
            const right = bx === bw - 1 ? 0 : 1,
              up = by === this.h / 4 - 1 ? 0 : bw;
            const height =
              ((1 - fx) * base[a] + fx * base[a + right]) * (1 - fy) +
              ((1 - fx) * base[a + up] + fx * base[a + up + right]) * fy +
              levels[c] * 2;
            this.coarse[idx] = Math.round((height + heightBias) * heightScale);
          }
        }
      }
    }, scratch);
  }
  *unpackSurface(f, packed) {
    let src = 0,
      count = 0,
      value = 0,
      repeat = false;
    for (let j = 0; j < f.sh; j++) {
      let offset = (f.y + j) * this.w + f.x;
      for (let x = 0; x < f.sw; ) {
        if (!count) {
          const cmd = packed[src++];
          repeat = cmd >= 128;
          count = (cmd & 127) + 1;
          if (repeat) value = packed[src++];
        }
        const n = Math.min(count, f.sw - x);
        if (repeat) this.classes.fill(value, offset, offset + n);
        else {
          this.classes.set(packed.subarray(src, src + n), offset);
          src += n;
        }
        x += n;
        offset += n;
        count -= n;
      }
      if (j % 4 === 0) yield;
    }
    // 伊萨菲厄泽路堤和港区误标的孤立湖格。直接改解包结果，让车轮、房屋和地表缓存同读。
    for (const [x, y, type] of [
      [312600,625500,8], [312900,625700,8], [313300,625900,8], [313400,625900,8],
      [313700,625900,8], [313300,625400,8], [313400,625400,8],
      // 蓝湖和邻池由实测轮廓接管，百米水格还原为周围的熔岩。
      [330600,379700,3], [330700,379700,3], [330600,380000,3],
      [331000,379600,3], [331100,379600,3], [331200,379600,3],
      [330600,379800,3], [330700,379800,3], [330800,379600,3], [330800,379700,3], [330900,379700,3],
    ]) {
      const i = (x - this.x) / 100, j = (y - this.y) / 100, col = i >> 1;
      if (col < f.x || col >= f.x + f.sw || j < f.y || j >= f.y + f.sh) continue;
      const at = j * this.w + col, shift = i % 2 ? 0 : 4;
      if (((this.classes[at] >> shift) & 15) === 1) this.classes[at] ^= (1 ^ type) << shift;
    }
  }
  async start(progress, focus) {
    let done = 0;
    const base = this.files.filter(f => f.layer === 'base');
    const near = [], far = [];
    for (const f of this.files) {
      if (f.layer === 'base') continue;
      // surface 的一字节存两列 100 m 地类，纵向坐标仍以 100 m 为单位。
      const yStep = f.layer === 'surface' ? 100 : 200;
      const x = this.x + f.x * 200, y = this.y + f.y * yStep;
      const w = (f.sw || f.w) * 200, h = (f.sh || f.h) * yStep;
      const outside = focus && (focus[0] < x - 85000 || focus[0] > x + w + 85000 ||
        focus[1] < y - 85000 || focus[1] > y + h + 85000);
      (outside ? far : near).push(f);
    }
    if (packed) {
      // 同一张图集的高程和海岸相邻读取。按图层遍历会把所有已解码的高程图留到最后。
      const bySheet = (a, b) => a.name === b.name ? 0 : a.name < b.name ? -1 : 1;
      near.sort(bySheet);
      far.sort(bySheet);
    }
    const count = base.length + near.length;
    // 每条读取队列只占一份 RGBA 工作区，在上一张图完成校验后交给下一张图。
    const largest = Math.max(...this.files.map(f => f.w * f.h * 4));
    const allocate = () => Array.from({ length: 6 }, () =>
      typeof VideoFrame === 'function' ? new Uint8Array(largest) : null);
    const load = async (files, visible, buffers) => {
      let i = 0;
      await Promise.all(
        buffers.map(async (scratch) => {
          while (i < files.length) {
            const file = files[i++], shared = this.shared.get(file.name);
            try {
              await this.loadCore(file, scratch);
            } finally {
              // 另一条队列可能还在裁剪图集。等两块都读完再释放位图。
              if (shared && --shared.uses === 0) {
                this.shared.delete(file.name);
                shared.image?.then((image) => image.close?.(), () => {});
              }
            }
            if (visible) progress(++done / count);
          }
        }),
      );
    };
    // 流畅档要到离开出生点或打开地图才补远区。避免 distant 持有开局的 4.5 MiB。
    const scratch = allocate();
    await load(base, true, scratch);
    await load(near, true, scratch);
    if (!far.length) {
      this.base800 = null;
      return;
    }
    this.startFocus = focus;
    this.distant = async () => {
      await load(far, false, allocate());
      this.base800 = null;
      this.heightTex.needsUpdate = true;
      // 这一次要整张上传：下一帧画出来之前，远山地块不能把它改回只传一层，否则后读的地区没有湖、地面全黑。
      this.fine.uploaded = false;
      this.mapTexture.clearLayerUpdates();
      this.mapTexture.needsUpdate = true;
      this.version++;
    };
  }
  /** 开局只读了附近，把全岛其余的补上。 */
  complete() {
    if (this.distant) {
      const load = this.distant;
      this.distant = null;
      this.pending.add('distant');
      this.whole = load().catch(error => {
        this.failed.set('distant', error.message);
        console.error(error);
      }).finally(() => this.pending.delete('distant'));
    }
    return this.whole || Promise.resolve();
  }
  stream(x, y) {
    this.focusX = x;
    this.focusY = y;
    // 62 km 的视锥外再留 23 km。离开出生点 10 km 时，提前分帧补全其余地区。
    if (this.distant && Math.hypot(x - this.startFocus[0], y - this.startFocus[1]) > 10000) this.complete();
    this.port = portGrid(x,y);
    this.relief.stream(x, y);
    this.fine.stream(x, y);
    this.channels.near.move(x, y);
    const tx = Math.floor(x / span),
      ty = Math.floor(y / span);
    if (this.tx === tx && this.ty === ty) return;
    this.tx = tx;
    this.ty = ty;
    for (const k of this.loaded)
      if (!this.wanted(k)) {
        this.loaded.delete(k);
        this.clearSlot(k % 1024, Math.floor(k / 1024));
      }
    for (const [ox, oy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
    ]) {
      const k = this.key(tx + ox, ty + oy),
        f = this.detailFiles.get(k);
      if (!f || this.pending.has(k) || this.loaded.has(k) || this.failed.has(k)) continue;
      this.pending.add(k);
      // 相邻的九张道路瓦片反复替换，校验和写入图集都结束后才能复用同一块缓冲。
      const buffer = this.detailBuffers.pop() || {
        values: new Float32Array(cells * cells),
        pixels: typeof VideoFrame === 'function' ? new Uint8Array(cells * cells * 4) : null,
      };
      const values = buffer.values;
      this.pixels(f, (row, start) => {
        for (let i = 0; i < row.length; i += 4) values[start * cells + i / 4] = Geography.levels[row[i]];
      }, buffer.pixels)
        .then(() => this.jobs.add(this.install(k, values), 2, 'detail'))
        .catch((err) => {
          this.failed.set(k, err.message);
          console.error(err);
        })
        .finally(() => {
          this.pending.delete(k);
          if (this.detailBuffers.length < 9) this.detailBuffers.push(buffer);
        });
    }
  }
  wanted(k) {
    return Math.abs(this.tx - (k % 1024)) <= 1 && Math.abs(this.ty - Math.floor(k / 1024)) <= 1;
  }
  clearSlot(x, y) {
    const i = (x % 4) * cells,
      j = (y % 4) * cells;
    for (let z = 0; z < cells; z++)
      this.deltas.fill(0, (j + z) * atlasSize + i, (j + z) * atlasSize + i + cells);
    this.detailTex.needsUpdate = true;
    this.version++;
  }
  *install(k, values) {
    if (!this.wanted(k)) return;
    const x = ((k % 1024) % 4) * cells,
      y = (Math.floor(k / 1024) % 4) * cells;
    for (let j = 0; j < cells; j++)
      this.deltas.set(values.subarray(j * cells, j * cells + cells), (y + j) * atlasSize + x);
    this.loaded.add(k);
    this.detailTex.needsUpdate = true;
    this.version++;
  }
  coarseHeight(x, y) {
    const u = (x - this.x) / 200,
      v = (y - this.y) / 200;
    if (u < 0 || v < 0 || u >= this.w - 1 || v >= this.h - 1) return 0;
    const i = Math.floor(u),
      j = Math.floor(v),
      k = j * this.w + i,
      fx = u - i,
      fy = v - j,
      d = this.coarse;
    return (
      ((1 - fx) * d[k] + fx * d[k + 1]) * (1 - fy) + ((1 - fx) * d[k + this.w] + fx * d[k + this.w + 1]) * fy
    ) / heightScale - heightBias;
  }
  delta(i, j) {
    if (Math.abs(Math.floor(i / cells) - this.tx) > 1 || Math.abs(Math.floor(j / cells) - this.ty) > 1)
      return 0;
    return this.deltas[(j % atlasSize) * atlasSize + (i % atlasSize)];
  }
  base(x, y) {
    let h = this.coarseHeight(x, y);
    const dist = Math.max(Math.abs(x-this.focusX), Math.abs(y-this.focusY));
    let far = this.fine.sample(x, y);
    if (far && dist < detailOuter)
      far *= 1 - slopeOverlap(x, y, h) * Math.min(1, (detailOuter - dist) / (detailOuter - detailInner));
    if (dist < detailOuter) {
      const u=x/30, v=y/30, i=Math.floor(u), j=Math.floor(v), fx=u-i, fy=v-j;
      const south=(1-fx)*this.delta(i,j)+fx*this.delta(i+1,j);
      const north=(1-fx)*this.delta(i,j+1)+fx*this.delta(i+1,j+1);
      const t=Math.min(1,(detailOuter-dist)/(detailOuter-detailInner));
      h+=(south+(north-south)*fy)*t*t*(3-2*t);
    }
    h += far;
    return this.relief.sample(x,y,h);
  }
  waterDepth(x, y) {
    if (this.localPlace?.iceDepth) { const d=this.localPlace.iceDepth(x,y); if(d!==undefined)return d; }
    if (lagoonArea(x, y)) return Math.max(0, Math.min(1.6, lagoonInset(x, y) * .18));
    if (onHarpaQuay(x, y) || townDry(x, y) || skogaField(x, y)) return 0;
    // 海拱下潮沟窄于百米水域格，直接取和破浪同一份十米岸距。超过退潮线后逐渐加深。
    if (this.relief.active?.name==='gatklettur' && inStapiInlet(x,y)) {
      const d=this.relief.sample(x,y,260,1);
      if(d<120 && this.base(x,y)<1.2) return Math.min(1.65,Math.max(0,-.083*(d+.65)));
    }
    const edge = this.channels.near.distance(x, y);
    if (edge != null && this.cellType(x, y) !== 0) return channelDepth(edge);
    const u = (x - this.x) / 100,
      v = (y - this.y) / 100,
      i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    const wet = (ix, iy) => (this.cellType(this.x + ix * 100, this.y + iy * 100) < 2 ? 1 : 0);
    const cover = lakeCover(this, x, y,
      ((1 - a) * wet(i, j) + a * wet(i + 1, j)) * (1 - b) +
      ((1 - a) * wet(i, j + 1) + a * wet(i + 1, j + 1)) * b);
    if (cover <= 0.48) return 0;
    const deeper = cover > 0.99 && wet(i - 1, j) && wet(i + 2, j) && wet(i, j - 1) && wet(i, j + 2);
    const depth = (cover - 0.48) * 0.82 + (deeper ? 1.15 : 0);
    if (this.type(x, y) !== 1) return depth;
    const height = this.base(x, y);
    // 冰河湖通海，百米水域格盖到滩上的部分按高程还给陆地。
    if (height > .9 && Math.hypot(x - 637702, y - 397165) < 3200) return 0;
    if (inFallsDry(x, y, () => height)) return 0;
    if (inFallsRiver(x, y)) return depth;
    // 辫状河只有水道里有水，石滩是干的，和画面读同一块水道图。
    return Math.min(depth, braidDepth(x - this.x, y - this.y, cover, height, this.riverCode));
  }
  /** 二百米格的岸距（米），海里为负，和着色器的 coastGrid 同一套插值。 */
  coastDistance(x, y) {
    const u = (x - this.x) / 200, v = (y - this.y) / 200, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const at = (c, r) => this.coast[Math.min(this.w - 1, Math.max(0, c)) + Math.min(this.h - 1, Math.max(0, r)) * this.w];
    return (((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) - 127) * 3;
  }
  type(x, y) {
    const local = this.localPlace?.type(x,y);
    if (local !== undefined) return local;
    const cell = this.cellType(x, y);
    // 水域插值保留原百米格，只在草甸本身给车轮覆草。
    return cell === 1 && skogaField(x, y) ? 6 : cell;
  }
  cellType(x, y) {
    if (inParking(x, y) || onHarpaQuay(x, y)) return 8;
    if (this.relief.coastal.value) {
      let coast = this.relief.sample(x, y, 260, 1);
      // 补丁边上六格和外面的岸距衔接。拿 260 去接，海里会凭空多出一圈沙滩，上面还撒着石头。
      if (coast < 260) coast = this.relief.sample(x, y, this.coastDistance(x, y), 1);
      // 十米岸距可能在窄浮桥处穿过泊位。和地形、港池的水面着色使用同一条界线。
      if (coast < -1 || (coast<46 && basinWater(x,y)>.5)) return 0;
      const beach = x > 497280 && x < 498160 && y < 322090 && y < 322088 - .33 * (x - 497730);
      if ((coast < 46 || beach) && this.base(x, y) < 14) return 4;
    }
    const i = Math.round((x - this.x) / 100),
      j = Math.round((y - this.y) / 100);
    if (i < 0 || j < 0 || i >= this.w * 2 || j >= this.h * 2) return 0;
    const pair = this.classes[j * this.w + (i >> 1)];
    const type = i % 2 ? pair & 15 : pair >> 4;
    return type === 6 && apronEdge(x, y) <= 0 ? 8 : type;
  }
}

Geography.levels = Float32Array.from({ length: 256 }, (_, i) => residual(i));
