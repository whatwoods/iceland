import * as T from 'three';
import codec from './car-codec.js';
import garage from './generated/garage.js';
import traffic from './generated/traffic.js';
import { readChunks, mergeChunks } from './car-mesh.js';

const files = new Map(), cabins = new Map(), closeUps = new Map(), distant = new WeakMap();
const build = (id) => garage[id] || traffic.find((c) => c.id === id);
// 原生解压和路网、地形准备交错运行。只暂存尚未开始拼装的数据，消费时立即摘走。
// 预取后没有使用、任务取消或浏览器不支持时，仍可从同一份压缩流分段解包。
const ready = new Map(), LIMIT = 2 * 1024 * 1024;
let pendingBytes = 0, native = typeof DecompressionStream === 'function';
function take(stream) {
  const data = ready.get(stream);
  if (data) {
    ready.delete(stream);
    pendingBytes -= data.length;
  }
  return data;
}
const eligible = ({ stream, size }) => native && stream.length >= 16384 && size <= LIMIT;
async function prepareRaw(file) {
  if (!eligible(file)) return;
  const { stream, size } = file;
  let decoder;
  try { decoder = new DecompressionStream('deflate-raw'); }
  catch { native = false; return; }
  try {
    const pipe = new Response(stream).body.pipeThrough(decoder);
    const bytes = new Uint8Array(await new Response(pipe).arrayBuffer());
    if (bytes.length !== size) return;
    while (pendingBytes + size > LIMIT) take(ready.keys().next().value);
    pendingBytes += size;
    ready.set(stream, bytes);
  } catch { /* 有些 WebView 只支持带头的 deflate；交给下面的分段解码器。 */ }
}

// 切车常在当前车、转台上的车之间往返。保留最近两台，避免遍历整个车库后仍占用所有座舱和近模。
function recent(cache, key, value) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > 2) cache.delete(cache.keys().next().value);
}
// 车身文件：4 字节头长、JSON 头、deflate 流。kind：空 近景，'-far' 对手、遗车和近处车流，'-dot' 远处车流，'-cabin' 座舱。
export function loadCar(id, kind = '') {
  const key = id + kind;
  const seat = kind === '-cabin';
  const cached = files.get(key) || cabins.get(key);
  const entry = cached || {};
  async function prepare(file) {
    await prepareRaw(file);
    entry.file = file;
    if (seat) {
      // 只淘汰已完成的文件。加载中的请求仍能合并，失败后仍可重试。
      recent(cabins, key, entry);
      files.delete(key);
    }
    return file;
  }
  if (cached) {
    const file = entry.file;
    if (file && (seat || !kind && !closeUps.has(file)) && eligible(file) && !ready.has(file.stream)) {
      // 压缩流还在，顶点或上次的预解压结果已释放。复访也用原生解压，同一份进行中的请求只跑一次。
      entry.file = null;
      cabins.delete(key);
      files.set(key, entry);
      entry.pending = prepare(file);
    } else if (seat && file) recent(cabins, key, entry);
    return entry.pending;
  }
  entry.pending = fetch('./cars/' + key + '.bin').then((r) => {
    if (!r.ok) throw Error('车身读取失败 ' + key);
    return r.arrayBuffer();
  }).then((buffer) => {
    const size = new DataView(buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
    return prepare({ id, ...head, stream: new Uint8Array(buffer, 4 + size) });
  }).catch((error) => { files.delete(key); throw error; });
  files.set(key, entry);
  return entry.pending;
}

// 无原生流时每推一段压缩数据交还一次执行权。
export function* inflateSteps(raw, size, step = 3072) {
  const data = take(raw);
  if (data) return data;
  const out = new Uint8Array(size);
  let at = 0;
  const stream = new codec.Inflate((chunk) => { out.set(chunk, at); at += chunk.length; });
  for (let i = 0; i < raw.length; i += step) {
    stream.push(raw.subarray(i, i + step), i + step >= raw.length);
    yield;
  }
  if (at !== size) throw Error('网格解压长度不一致');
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

// 相同文件的转台、切车和赛事任务可能交错推进。每次 next 只跑一个切片；
// 缓存仅保存只读顶点和索引，不持有场景、材质或 WebGL 资源。每个使用者独占绘制范围。
function* prepared(file, cache, decode) {
  const state = cache.get(file) || { steps: decode(file) };
  if (cache === closeUps) recent(cache, file, state);
  else cache.set(file, state);
  while (state.steps) {
    let next;
    try { next = state.steps.next(); }
    catch (error) {
      if (cache.get(file) === state) cache.delete(file);
      state.steps = null;
      state.error = error;
      throw error;
    }
    if (!next.done) yield;
    else {
      state.steps = null;
      state.data = next.value;
    }
  }
  if (state.error) throw state.error;
  return state.data;
}
function* nearParts(file) {
  const chunks = yield* readChunks(yield* inflateSteps(file.stream, file.size), file.chunks, file.id);
  const data = [];
  for (const part of new Set(chunks.map((c) => c.part))) {
    const mesh = yield* mergeChunks(chunks.filter(c=>c.part===part),part==='lens');
    if (part==='detail' || part==='lens') {
      // 一些原模把车标、镀铬饰条、倒车白灯和前灯编在同一材质里。
      // 分离车头白灯与车尾红/琥珀色灯，车尾的白灯只由倒挡控制。
      const {position,finish,color}=mesh, channels=part==='lens'?4:3;
      for (let i=0;i<position.length/3;i++) {
        if (finish[i*4+2] && position[i*3+2] < .12) {
          const k=i*channels;
          if (color[k+1]*1.48 >= color[k] && color[k+2]*2 >= color[k]) finish[i*4+2]=0;
          else finish[i*4+2]=128;
        }
        if ((i&8191)===8191) yield;
      }
    }
    data.push([part,mesh]);
  }
  return data;
}
/** 近景车身。file 来自 loadCar(id)。geo 按部位分，轮子的几何以轮心为原点、朝左。 */
export function* carGeometry(file) {
  const parts = yield* prepared(file, closeUps, nearParts);
  const geo = {}, wheelGeo = {}, { hubs, lift, tyre, rear, plate, eye } = garage[file.id];
  for (const [part, data] of parts) {
    const g = geometry(data);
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

function* farParts(file) {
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
  const ends = [0, 0, 0, ni];
  let v = 0, e = 0, painted = 0;
  for (const { part, m, at, scale } of parts) {
    const n = m.position.length / 3;
    const flip = scale[0] < 0, base = v * 3, end = base + m.position.length;
    normal.set(m.normal, base);
    if (part === 'wheel') {
      for (let i = 0; i < m.position.length; i += 3) {
        const j = base + i;
        position[j] = m.position[i] * scale[0] + at[0];
        position[j + 1] = m.position[i + 1] * scale[1] + at[1];
        position[j + 2] = m.position[i + 2] * scale[2] + at[2];
        if (flip) normal[j] = -normal[j];
      }
    } else {
      position.set(m.position, base);
      if (lift) for (let j = base + 1; j < end; j += 3) position[j] += lift;
    }
    if (part === 'brake') {
      for (let j = base; j < end; j += 3) { color[j] = 120; color[j + 1] = 6; color[j + 2] = 4; }
    } else color.set(m.color, base);
    if (part === 'paint') painted = n;
    for (let t = 0; t < m.index.length; t += 3) {
      index[e++] = m.index[t] + v; index[e++] = m.index[t + (flip ? 2 : 1)] + v; index[e++] = m.index[t + (flip ? 1 : 2)] + v;
    }
    v += n;
    if (part === 'paint') ends[0] = ends[1] = e;
    if (e < ni) ends[2] = e;
    yield;
  }
  return { position, normal, color, index, painted, ends };
}

/** 整车一份几何，给对手和遗车。ends 是车漆、玻璃、其余（缺左前轮）、全部的索引结尾。 */
export function* farGeometry(file) {
  const data = yield* prepared(file, distant, farParts);
  const g = geometry(data);
  // 刹车灯标志会由 signalGeometry 原地写入，不和遗车或其他批次共用。
  const paint = new Uint8Array(data.position.length / 3);
  paint.fill(1, 0, data.painted);
  g.setAttribute('bodyPaint', new T.BufferAttribute(paint, 1));
  return { geometry: g, ends: data.ends.slice() };
}
