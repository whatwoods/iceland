// 远山的 30 米高程（tools/data/fine-dem.py）。按 3.84 km 地块懒加载，写进 geoMaps 的第五层，
// 画面和 geo.base 读同一份。道路、水面、房屋周围的残差恒为零，这一层晚到不会动到车和路脚下。
import fine from '../generated/fine.js';
import { loadSheet } from './png.js';
import { residual } from './grid.js';

const CELL = 30, CELLS = 128, SPAN = CELL * CELLS, SHEET = 8;
export const fineSlots = 8, fineLayer = 4, placeLayer = 5;
// 中心地块四周各三块，最近的缺口在 11.52 km 外。
const REACH = 3, fadeIn = 9600, fadeOut = 11400;
const meters = Float32Array.from({ length: 256 }, (_, i) => residual(i) * fine.step);

// 道路细节瓦片里有三片山坡存的是整面残差（tools/data/mountain-detail.mjs），那里近处以它为准。
const slopes = [[700850, 517380, 2600, 2100, 105], [498570, 325080, 2650, 1880, 66], [716790, 479490, 3150, 2800, 68]];
const smooth = (t) => {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
export function slopeOverlap(x, y, height) {
  let s = 0;
  for (const [cx, cy, rx, ry, floor] of slopes) {
    const u = (x - cx) / rx, v = (y - cy) / ry, q = 1 - u * u - v * v;
    if (q > 0) s = Math.max(s, smooth(q * 4) * smooth((height - floor) / 55));
  }
  return s;
}

// focus 是当前程序里「车的位置」那个量的名字。
export const fineGLSL = (focus = 'center') => `
uniform vec2 fineCenter;
float fineAt(ivec2 a){
  ivec2 t=a>>7;
  if(any(greaterThan(abs(t-ivec2(fineCenter)),ivec2(${REACH}))))return 0.;
  float k=floor(texelFetch(geoMaps,ivec3(a%${fineSlots * CELLS},${fineLayer}),0).r*255.+.5)-128.,v=abs(k);
  return sign(k)*(v<=64.?v:64.+(v-64.)*(1.+(v-64.)/12.))*${fine.step.toFixed(2)};
}
float fineWeight(vec2 p){
  vec2 d=abs(p-${focus});
  return 1.-smoothstep(${fadeIn}.,${fadeOut}.,max(d.x,d.y));
}
float slopeOverlap(vec2 p,float height){
  float s=0.;
${slopes.map(([x, y, rx, ry, floor]) => `  {vec2 u=(p-vec2(${x}.,${y}.))/vec2(${rx}.,${ry}.);float q=1.-dot(u,u);
   if(q>0.)s=max(s,smoothstep(0.,1.,q*4.)*smoothstep(${floor}.,${floor + 55}.,height));}`).join('\n')}
  return s;
}
float fineHeight(vec2 p){
  float w=fineWeight(p);
  if(w<=0.)return 0.;
  ivec2 a=ivec2(floor(p/${CELL}.));vec2 f=fract(p/${CELL}.);
  return w*mix(mix(fineAt(a),fineAt(a+ivec2(1,0)),f.x),mix(fineAt(a+ivec2(0,1)),fineAt(a+1),f.x),f.y);
}
`;

export class FineRelief {
  constructor(geo) {
    this.geo = geo;
    this.wide = geo.w;
    this.codes = geo.mapLayers.subarray(fineLayer * geo.w * geo.h, (fineLayer + 1) * geo.w * geo.h);
    this.codes.fill(128);
    // 河图占满第五层余下的空位，机场和冰湖按地点换入第六层。
    this.places = geo.mapLayers.subarray(placeLayer * geo.w * geo.h, (placeLayer + 1) * geo.w * geo.h);
    this.files = new Map();
    for (let i = 0; i < fine.tiles.length; i += 2) this.files.set(fine.tiles[i], fine.tiles[i + 1]);
    this.slots = new Int32Array(fineSlots * fineSlots).fill(-1);
    this.center = { value: { x: -100, y: -100 } };
    this.tx = this.ty = -100;
    this.queue = [];
    this.busy = 0;
    this.sheets = new Map();
    this.buffers = [];
    this.installed = 0;
  }
  sheet(f) {
    let image = this.sheets.get(f.name);
    if (image) this.sheets.delete(f.name);
    else image = loadSheet(f);
    this.sheets.set(f.name, image);
    if (this.sheets.size > 4) this.sheets.delete(this.sheets.keys().next().value);
    return image;
  }
  stream(x, y) {
    // 台架在 node 里跑，读不了 WebP；路上的高程本来就不含这一层。
    if (typeof Image === 'undefined') return;
    const tx = Math.floor(x / SPAN), ty = Math.floor(y / SPAN);
    if (tx === this.tx && ty === this.ty) return;
    // 开机和传送时身边九块要等齐再放行，行车中换块不等。
    const jump = this.tx > -100 && Math.max(Math.abs(tx - this.tx), Math.abs(ty - this.ty)) > 1;
    this.tx = tx;
    this.ty = ty;
    this.center.value.x = tx;
    this.center.value.y = ty;
    for (let k = 0; k < this.slots.length; k++) {
      const key = this.slots[k];
      if (key >= 0 && !this.wanted(key)) this.clear(k);
    }
    for (const job of this.queue) if (job.hold) this.geo.pending.delete(job.hold);
    this.queue.length = 0;
    for (let j = -REACH; j <= REACH; j++)
      for (let i = -REACH; i <= REACH; i++) {
        const key = tx + i + 1024 * (ty + j), slot = this.slot(key);
        if (!this.files.has(key) || this.slots[slot] === key || this.loading?.has(key)) continue;
        const hold = jump && Math.max(Math.abs(i), Math.abs(j)) <= 1 ? Symbol('fine') : null;
        if (hold) this.geo.pending.add(hold);
        this.queue.push({ key, hold, order: i * i + j * j });
      }
    this.queue.sort((a, b) => a.order - b.order);
    this.pump();
  }
  wanted(key) {
    return Math.abs((key % 1024) - this.tx) <= REACH && Math.abs(Math.floor(key / 1024) - this.ty) <= REACH;
  }
  slot(key) {
    return ((key % 1024) % fineSlots) + (Math.floor(key / 1024) % fineSlots) * fineSlots;
  }
  upload(layer = fineLayer) {
    const map = this.geo.mapTexture;
    if (!map) return;
    // 整张表还没上过显卡时不能只传一层，否则地类和海岸那几层永远是空的。
    if (this.uploaded) map.addLayerUpdate(layer);
    map.needsUpdate = true;
  }
  row(slot, j) {
    return ((Math.floor(slot / fineSlots) * CELLS + j) * this.wide) + (slot % fineSlots) * CELLS;
  }
  clear(slot) {
    this.slots[slot] = -1;
    for (let j = 0; j < CELLS; j++) this.codes.fill(128, this.row(slot, j), this.row(slot, j) + CELLS);
    this.upload();
  }
  pump() {
    while (this.busy < 2 && this.queue.length) {
      const job = this.queue.shift();
      this.busy++;
      (this.loading ||= new Set()).add(job.key);
      this.load(job)
        .catch((error) => {
          this.geo.failed.set('fine-' + job.key, error.message);
          console.error(error);
        })
        .finally(() => {
          this.busy--;
          this.loading.delete(job.key);
          if (job.hold) this.geo.pending.delete(job.hold);
          this.pump();
        });
    }
  }
  async load({ key, hold }) {
    const tx = key % 1024, ty = Math.floor(key / 1024);
    const file = {
      name: `fine/${Math.floor(tx / SHEET)}_${Math.floor(ty / SHEET)}.webp`,
      w: CELLS, h: CELLS, sx: (tx % SHEET) * CELLS, sy: (ty % SHEET) * CELLS,
      pixelsCRC: this.files.get(key),
    };
    const buffer = this.buffers.pop() || {
      codes: new Uint8Array(CELLS * CELLS),
      pixels: typeof VideoFrame === 'function' ? new Uint8Array(CELLS * CELLS * 4) : null,
    };
    try {
      await this.geo.pixels(file, (row, start) => {
        for (let i = 0; i < row.length; i += 4) buffer.codes[start * CELLS + i / 4] = row[i];
      }, buffer.pixels);
      if (!this.wanted(key)) return;
      // 车停在路外时不让脚下的地面换高度。
      if (!hold && this.underfoot(tx, ty, buffer.codes)) return;
      const slot = this.slot(key);
      for (let j = 0; j < CELLS; j++) this.codes.set(buffer.codes.subarray(j * CELLS, (j + 1) * CELLS), this.row(slot, j));
      this.slots[slot] = key;
      this.installed++;
      this.upload();
      if (Math.max(Math.abs(tx - this.tx), Math.abs(ty - this.ty)) <= 1) this.geo.version++;
    } finally {
      this.buffers.push(buffer);
    }
  }
  underfoot(tx, ty, codes) {
    const x = Math.round(this.geo.focusX / CELL) - tx * CELLS, y = Math.round(this.geo.focusY / CELL) - ty * CELLS;
    for (let j = Math.max(0, y - 3); j <= Math.min(CELLS - 1, y + 3); j++)
      for (let i = Math.max(0, x - 3); i <= Math.min(CELLS - 1, x + 3); i++)
        if (codes[j * CELLS + i] !== 128) return true;
    return false;
  }
  at(i, j) {
    if (Math.abs((i >> 7) - this.tx) > REACH || Math.abs((j >> 7) - this.ty) > REACH) return 0;
    const n = fineSlots * CELLS;
    return meters[this.codes[(j % n) * this.wide + (i % n)]];
  }
  sample(x, y) {
    const d = Math.max(Math.abs(x - this.geo.focusX), Math.abs(y - this.geo.focusY));
    if (d >= fadeOut) return 0;
    const u = x / CELL, v = y / CELL, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const h = (this.at(i, j) * (1 - a) + this.at(i + 1, j) * a) * (1 - b) + (this.at(i, j + 1) * (1 - a) + this.at(i + 1, j + 1) * a) * b;
    return h * (1 - smooth((d - fadeIn) / (fadeOut - fadeIn)));
  }
}
