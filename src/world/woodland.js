import cover from '../generated/woodland.js';
import { project } from './projection.js';

const { west, south, width, height, step } = cover;
const columns = Math.ceil(width / 16),
  rows = Math.ceil(height / 16);
const pages = new Uint16Array(columns * rows),
  tiles = [new Uint8Array(256)];
const surveyed = new Map();

function reader(encoded) {
  const data = atob(encoded);
  let i = 0;
  return {
    get done() {
      return i >= data.length;
    },
    read() {
      let value = 0,
        scale = 1,
        b;
      do {
        b = data.charCodeAt(i++);
        value += (b & 127) * scale;
        scale *= 128;
      } while (b & 128);
      return value;
    },
  };
}
const packed = atob(cover.packed);
const sheet = new Uint32Array(cover.pageCount);
let offset = 0,
  previous = 0;
for (let i = 0; i < sheet.length; i++) {
  let b,
    scale = 1;
  do {
    b = packed.charCodeAt(offset++);
    previous += (b & 127) * scale;
    scale *= 128;
  } while (b & 128);
  sheet[i] = previous;
}
const valuesOffset = offset + 8 * sheet.length;
const blocksAcross = Math.ceil(width / 8);
let plant = 0;
for (const block of sheet) {
  const bx = block % blocksAcross,
    by = Math.floor(block / blocksAcross);
  const key = (bx >> 1) + (by >> 1) * columns;
  if (!pages[key]) {
    pages[key] = tiles.length;
    tiles.push(new Uint8Array(256));
  }
  const tile = tiles[pages[key]],
    local = (bx & 1) * 8 + (by & 1) * 128;
  for (let row = 0; row < 8; row++) {
    const mask = packed.charCodeAt(offset++);
    for (let i = 0; i < 8; i++)
      if (mask & (1 << i)) {
        tile[local + row * 16 + i] =
          1 + ((packed.charCodeAt(valuesOffset + (plant >> 2)) >> ((plant & 3) * 2)) & 3);
        plant++;
      }
  }
}
const wooded = tiles.map((tile) => tile.some((kind) => kind > 0 && kind < 4));
export function woodsNearby(x, y, r) {
  const pageSize = 16 * step;
  for (
    let j = Math.max(0, Math.floor((y - r - south) / pageSize));
    j < rows && j <= Math.floor((y + r - south) / pageSize);
    j++
  )
    for (
      let i = Math.max(0, Math.floor((x - r - west) / pageSize));
      i < columns && i <= Math.floor((x + r - west) / pageSize);
      i++
    )
      if (wooded[pages[j * columns + i]]) return true;
  return false;
}
function cell(x, y) {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  return tiles[pages[(x >> 4) + (y >> 4) * columns]][(x & 15) + (y & 15) * 16];
}
// 分布图没收进来的熔岩矮桦：辛格维利尔、米湖东岸、胡萨山、兰德的老熔岩。
const scrubs = [[64.235,-21.08,8.5],[65.595,-16.91,4.5],[64.70,-20.86,6],[64.05,-20.10,7]]
  .map(([lat, lon, km]) => [...project(lat, lon), km * 1000]);
export function birchScrub(x, y) {
  let k = 0;
  for (const [a, b, r] of scrubs) k = Math.max(k, Math.min(1, 2.2 * (1 - Math.hypot(x - a, y - b) / r)));
  if (k <= 0) return 0;
  const wave = 0.5 + 0.28 * Math.sin(x * 0.021 + 1.9 * Math.sin(y * 0.013)) + 0.22 * Math.sin(y * 0.027 - x * 0.009);
  return k * Math.min(1, Math.max(0, (wave - 0.28) * 2.4));
}
export function habitatCorners(x, y, weights) {
  const u = (x - west) / step - 0.5,
    v = (y - south) / step - 0.5,
    col = Math.floor(u),
    row = Math.floor(v);
  const tx = u - col,
    ty = v - row;
  weights.fill(0);
  weights[cell(col, row)] += (1 - tx) * (1 - ty);
  weights[cell(col + 1, row)] += tx * (1 - ty);
  weights[cell(col, row + 1)] += (1 - tx) * ty;
  weights[cell(col + 1, row + 1)] += tx * ty;
}

const [avenues, eastings, northings] = cover.avenues.map(reader);
function signed(v) {
  return v & 1 ? -(v + 1) / 2 : v / 2;
}
function register(x, y, kind) {
  const key = Math.floor(x / 256) + Math.floor(y / 256) * 4096;
  let records = surveyed.get(key);
  if (!records) surveyed.set(key, records = []);
  // 地图上的树列和单株可能重合，避免在同一点生成两根碰撞柱。
  for (const p of records) if (p[0] === x && p[1] === y) return;
  records.push([x, y, kind]);
}
let gx = 0,
  gy = 0;
while (!avenues.done) {
  const header = avenues.read(),
    n = 1 + Math.floor(header / 3),
    kind = header % 3;
  let ax,
    ay,
    gap = 0;
  for (let i = 0; i < n; i++) {
    gx += signed(eastings.read());
    gy += signed(northings.read());
    const x = west + gx * 2,
      y = south + gy * 2;
    if (!i) register(x, y, kind);
    else {
      const dx = x - ax,
        dy = y - ay,
        length = Math.hypot(dx, dy);
      let t = gap;
      for (; t < length; t += 8.7) register(ax + (dx * t) / length, ay + (dy * t) / length, kind);
      gap = t - length;
    }
    if (!i) gap = 8.7;
    ax = x;
    ay = y;
  }
}
export function* mappedTrees(x, y, r) {
  for (let j = Math.floor((y - r) / 256); j <= Math.floor((y + r) / 256); j++)
    for (let i = Math.floor((x - r) / 256); i <= Math.floor((x + r) / 256); i++) {
      const records = surveyed.get(i + j * 4096);
      if (records) for (const p of records) if ((x - p[0]) ** 2 + (y - p[1]) ** 2 <= r * r) yield p;
    }
}

// 全岛只给有植被记录的 16×16 格分配页。树点布局和地形使用相同的格心与分页索引。
export function fillHabitats(target, offset) {
  const cellsOffset = offset + 2 * pages.length;
  if (cellsOffset + 128 * tiles.length > target.length) throw Error('植被分布超出地形图集容量');
  for (let i = 0; i < pages.length; i++) {
    target[offset + 2 * i] = pages[i] & 255;
    target[offset + 2 * i + 1] = pages[i] >> 8;
  }
  for (let p = 1; p < tiles.length; p++)
    for (let j = 0; j < 128; j++)
      target[cellsOffset + p * 128 + j] = tiles[p][2 * j] | (tiles[p][2 * j + 1] << 4);
}
export const habitatVertexGLSL = `
uniform int habitatOffset;
out vec2 vegetationCover;
int habitatByte(int offset){
 int w=textureSize(geoMaps,0).x;
 return int(texelFetch(geoMaps,ivec3(offset%w,offset/w,3),0).r*255.+.5);
}
int habitatPage(ivec2 p){
 if(any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,ivec2(${width},${height}))))return 0;
 int index=(p.x>>4)+(p.y>>4)*${columns}, pointer=habitatOffset+2*index;
 return habitatByte(pointer)+256*habitatByte(pointer+1);
}
vec2 habitatCell(ivec2 p,int page){
 if(page==0)return vec2(0.);
 int k=(p.x&15)+16*(p.y&15);
 int byteValue=habitatByte(habitatOffset+${pages.length * 2}+page*128+(k>>1));
 int kind=(byteValue>>(4*(k&1)))&15;
 return vec2(float(kind>0&&kind<4),float(kind==4));
}
vec2 landHabitat(vec2 xy){
 vec2 uv=(xy-vec2(${west}.,${south}.))/${step}.-.5;
 ivec2 p=ivec2(floor(uv)); vec2 f=fract(uv);
 // 四个相邻采样通常落在同一张 16×16 分页。空页不必再读三次目录。
 int page=habitatPage(p);
 bool nextX=(p.x&15)==15||p.x==${width-1}, nextY=(p.y&15)==15||p.y==${height-1};
 if(page==0&&!nextX&&!nextY)return vec2(0.);
 ivec2 x=p+ivec2(1,0),y=p+ivec2(0,1);
 int b=nextX?habitatPage(x):page,c=nextY?habitatPage(y):page;
 int d=nextX?(nextY?habitatPage(p+1):b):c;
 return mix(mix(habitatCell(p,page),habitatCell(x,b),f.x),mix(habitatCell(y,c),habitatCell(p+1,d),f.x),f.y);
}`;
