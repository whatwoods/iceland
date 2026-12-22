import * as T from 'three';
import codec from './car-codec.js';
import garage from './generated/garage.js';
import traffic from './generated/traffic.js';
import { readChunks, mergeChunks } from './car-mesh.js';

const files = new Map(), build = (id) => garage[id] || traffic.find((c) => c.id === id);
// 车身文件：4 字节头长、JSON 头、deflate 流。kind：空 近景，'-far' 对手、遗车和近处车流，'-dot' 远处车流，'-cabin' 座舱。
export function loadCar(id, kind = '') {
  const key = id + kind;
  if (!files.has(key)) files.set(key, fetch('./cars/' + key + '.bin').then((r) => {
    if (!r.ok) throw Error('车身读取失败 ' + key);
    return r.arrayBuffer();
  }).then((buffer) => {
    const size = new DataView(buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
    return { id, ...head, stream: new Uint8Array(buffer, 4 + size) };
  }).catch((error) => { files.delete(key); throw error; }));
  return files.get(key);
}

// 分段解压：每推一段压缩数据交还一次执行权，冷启动时整块解压要 4 毫秒
export function* inflateSteps(raw, size, step = 3072) {
  const out = new Uint8Array(size);
  let at = 0;
  const stream = new codec.Inflate((chunk) => { out.set(chunk, at); at += chunk.length; });
  for (let i = 0; i < raw.length; i += step) {
    stream.push(raw.subarray(i, i + step), i + step >= raw.length);
    yield;
  }
  return out;
}
export function geometry({ position, normal, color, finish, index, inside = 0 }) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  g.setAttribute('normal', new T.BufferAttribute(normal, 3, true));
  g.setAttribute('color', new T.BufferAttribute(color, color.length / position.length * 3, true));
  if (finish) g.setAttribute('finish', new T.BufferAttribute(finish, 4, true));
  g.setIndex(new T.BufferAttribute(index, 1));
  g.userData.inside = inside;
  return g;
}

/** 近景车身。file 来自 loadCar(id)。geo 按部位分，轮子的几何以轮心为原点、朝左。 */
export function* carGeometry(file) {
  const chunks = yield* readChunks(yield* inflateSteps(file.stream, file.size), file.chunks);
  const geo = {}, wheelGeo = {}, { hubs, lift, tyre, rear, plate, eye } = garage[file.id];
  for (const part of new Set(chunks.map((c) => c.part))) {
    const g = geometry(yield* mergeChunks(chunks.filter((c) => c.part === part), part === 'lens'));
    if (part === 'tyre' || part === 'rim' || part.startsWith('cal')) wheelGeo[part] = g;
    else geo[part] = g;
    yield;
  }
  const wheels = hubs.map(([x, y, z], i) => {
    const back = i > 1, r = tyre * (back ? rear[1] : 1);
    return { x, y, z, front: !back, R: y, scale: [Math.sign(x) * (back ? rear[0] : 1) * tyre, r, r], cal: wheelGeo['cal' + ['FL', 'FR', 'RL', 'RR'][i]] };
  });
  return { geo, wheelGeo, wheels, lift, plate, eye };
}

/** 整车一份几何，给对手和遗车。ends：车漆、玻璃、其余（缺左前轮）、全部，各段在索引里的结尾。 */
export function* farGeometry(file) {
  const chunks = yield* readChunks(yield* inflateSteps(file.stream, file.size), file.chunks);
  const { hubs, lift, tyre, rear } = build(file.id), order = ['paint', 'detail', 'brake'];
  const parts = [];
  for (const part of order) {
    const list = chunks.filter((c) => c.part === part);
    if (list.length) parts.push({ part, m: yield* mergeChunks(list, false), at: [0, lift, 0], scale: [1, 1, 1] });
  }
  // 小模的轮子已并进车身
  const tyres = chunks.filter((c) => c.part === 'tyre'), wheel = tyres.length && (yield* mergeChunks(tyres, false));
  for (const i of wheel ? [3, 2, 1, 0] : []) {
    const [w, r] = i > 1 ? rear : [1, 1];
    parts.push({ part: 'wheel', m: wheel, at: hubs[i], scale: [Math.sign(hubs[i][0]) * w * tyre, r * tyre, r * tyre] });
  }
  const nv = parts.reduce((n, p) => n + p.m.position.length / 3, 0), ni = parts.reduce((n, p) => n + p.m.index.length, 0);
  const position = new Float32Array(nv * 3), normal = new Int8Array(nv * 3), color = new Uint8Array(nv * 3), index = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  const paint = new Uint8Array(nv), ends = [0, 0, 0, ni];
  let v = 0, e = 0;
  for (const { part, m, at, scale } of parts) {
    const n = m.position.length / 3;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      position[(v + i) * 3 + k] = m.position[i * 3 + k] * scale[k] + at[k];
      normal[(v + i) * 3 + k] = m.normal[i * 3 + k] * (k ? 1 : Math.sign(scale[0]));
      color[(v + i) * 3 + k] = part === 'brake' ? [120, 6, 4][k] : m.color[i * 3 + k];
    }
    if (part === 'paint') paint.fill(1, v, v + n);
    const flip = scale[0] < 0;
    for (let t = 0; t < m.index.length; t += 3) {
      index[e++] = m.index[t] + v; index[e++] = m.index[t + (flip ? 2 : 1)] + v; index[e++] = m.index[t + (flip ? 1 : 2)] + v;
    }
    v += n;
    if (part === 'paint') ends[0] = ends[1] = e;
    if (e < ni) ends[2] = e;
    yield;
  }
  const g = geometry({ position, normal, color, index });
  g.setAttribute('bodyPaint', new T.BufferAttribute(paint, 1));
  return { geometry: g, ends };
}
