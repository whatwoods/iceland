// meshopt 顶点和索引流的参考解码，摘自车模库 src/carmesh.js（移植自 meshoptimizer，MIT，Arseny Kapoulkine / Jasper St. Pierre）。
const dezig = (v) => (v >>> 1) ^ -(v & 1);
const MODES = [[0, 2, 4, 8], [0, 1, 2, 4], [1, 2, 4, 8]];

export function decodeVertex(target, count, stride, src) {
  if (src[0] !== 0xa0 && src[0] !== 0xa1) throw new Error('meshopt: 顶点流头不对');
  const ver = src[0] & 15, maxB = Math.min((0x2000 / stride) & ~15, 256);
  const deltas = new Uint8Array(maxB * stride);
  const tailSize = ver === 0 ? stride : stride + stride / 4, tailOffs = src.length - tailSize;
  const temp = src.slice(tailOffs, tailOffs + stride);
  const chans = ver === 0 ? null : src.slice(tailOffs + stride, tailOffs + tailSize);
  let so = 1;
  for (let base = 0; base < count; base += maxB) {
    const bc = Math.min(count - base, maxB), groups = (bc + 15) >>> 4, hdr = (groups + 3) >>> 2;
    const ctrl = so;
    so += ver === 0 ? 0 : stride / 4;
    deltas.fill(0);
    for (let byte = 0; byte < stride; byte++) {
      const db = byte * bc;
      const cm = ver === 0 ? 0 : (src[ctrl + (byte >>> 2)] >>> ((byte & 3) << 1)) & 3;
      if (cm === 2) continue;
      if (cm === 3) { deltas.set(src.subarray(so, so + bc), db); so += bc; continue; }
      const hb = so;
      so += hdr;
      for (let g = 0; g < groups; g++) {
        const mode = (src[hb + (g >>> 2)] >>> ((g & 3) << 1)) & 3, mb = MODES[ver === 0 ? 0 : cm + 1][mode], d = db + (g << 4);
        if (mb === 0) continue;
        if (mb === 8) { deltas.set(src.subarray(so, so + 16), d); so += 16; continue; }
        const sb = so, mask = (1 << mb) - 1;
        so += mb * 2;
        for (let m = 0; m < 16; m++) {
          let v;
          if (mb === 1) v = (src[sb + (m >>> 3)] >>> (m & 7)) & 1;
          else if (mb === 2) v = (src[sb + (m >>> 2)] >>> (6 - ((m & 3) << 1))) & 3;
          else v = (src[sb + (m >>> 1)] >>> (4 - ((m & 1) << 2))) & 15;
          deltas[d + m] = v === mask ? src[so++] : v;
        }
      }
    }
    for (let e = 0; e < bc; e++) {
      const de = (base + e) * stride;
      for (let bg = 0; bg < stride; bg += 4) {
        const ch = ver === 0 ? 0 : chans[bg >>> 2] & 3;
        if (ch === 0) {
          for (let b = bg; b < bg + 4; b++) target[de + b] = temp[b] = (temp[b] + dezig(deltas[b * bc + e])) & 255;
        } else if (ch === 1) {
          for (let b = bg; b < bg + 4; b += 2) {
            const t = (temp[b] + (temp[b + 1] << 8) + dezig(deltas[b * bc + e] + (deltas[(b + 1) * bc + e] << 8))) & 0xffff;
            target[de + b] = temp[b] = t & 255; target[de + b + 1] = temp[b + 1] = t >>> 8;
          }
        } else {
          const dl = deltas[bg * bc + e] + (deltas[(bg + 1) * bc + e] << 8) + (deltas[(bg + 2) * bc + e] << 16) + (deltas[(bg + 3) * bc + e] << 24);
          const rot = chans[bg >>> 2] >>> 4;
          const t = (temp[bg] + (temp[bg + 1] << 8) + (temp[bg + 2] << 16) + (temp[bg + 3] << 24)) ^ ((dl >>> rot) | (dl << (32 - rot)));
          for (let k = 0; k < 4; k++) target[de + bg + k] = temp[bg + k] = (t >>> (k * 8)) & 255;
        }
      }
    }
  }
}

export function decodeIndex(dst, count, src) {
  if (src[0] !== 0xe1) throw new Error('meshopt: 索引流头不对');
  const tri = count / 3;
  let co = 1, dp = 1 + tri, aux = src.length - 16, next = 0, last = 0, o = 0;
  const ef = new Uint32Array(32), vf = new Uint32Array(16);
  let eo = 0, vo = 0;
  const leb = () => { let n = 0; for (let i = 0; ; i += 7) { const b = src[dp++]; n |= (b & 127) << i; if (b < 128) return n; } };
  const re = (n) => ef[(eo - 1 - n) & 31], rv = (n) => vf[(vo - 1 - n) & 15];
  const pe = (v) => { ef[eo] = v; eo = (eo + 1) & 31; }, pv = (v) => { vf[vo] = v; vo = (vo + 1) & 15; };
  const di = (v) => (last += dezig(v));
  for (let i = 0; i < tri; i++) {
    const code = src[co++], b0 = code >>> 4, b1 = code & 15;
    let a, b, c;
    if (b0 < 15) {
      a = re(b0 << 1); b = re((b0 << 1) + 1);
      if (b1 === 0) pv((c = next++));
      else if (b1 < 13) c = rv(b1);
      else if (b1 === 13) pv((c = --last));
      else if (b1 === 14) pv((c = ++last));
      else pv((c = di(leb())));
      pe(b); pe(c); pe(c); pe(a);
    } else {
      if (b1 < 14) {
        const e = src[aux + b1], z = e >>> 4, w = e & 15;
        a = next++;
        b = z === 0 ? next++ : rv(z - 1);
        c = w === 0 ? next++ : rv(w - 1);
        pv(a); if (z === 0) pv(b); if (w === 0) pv(c);
      } else {
        const e = src[dp++];
        if (e === 0) next = 0;
        const z = e >>> 4, w = e & 15;
        a = b1 === 14 ? next++ : di(leb());
        b = z === 0 ? next++ : z === 15 ? di(leb()) : rv(z - 1);
        c = w === 0 ? next++ : w === 15 ? di(leb()) : rv(w - 1);
        pv(a); if (z === 0 || z === 15) pv(b); if (w === 0 || w === 15) pv(c);
      }
      pe(a); pe(b); pe(b); pe(c); pe(c); pe(a);
    }
    dst[o++] = a; dst[o++] = b; dst[o++] = c;
  }
}


// 车身流：顶点按首次出现的次序排，位置拿相邻三角形补成平行四边形来预测，存差值；高低字节分开。
// 打包在 tools/sync-cars.mjs，预测要和那边走同一个 walk。
export function* walk(idx, nv, visit) {
  const seen = new Uint8Array(nv), edge = new Map();
  let last = -1;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k];
      if (seen[v]) continue;
      let p = idx[t + (k + 1) % 3], q = idx[t + (k + 2) % 3], far;
      if (seen[p] && seen[q]) far = edge.get(p < q ? p * nv + q : q * nv + p);
      else if (seen[p]) q = p;
      else if (seen[q]) p = q;
      else p = q = last;
      visit(v, p, q, far === undefined ? -1 : far);
      seen[v] = 1; last = v;
    }
    edge.set(a < b ? a * nv + b : b * nv + a, c);
    edge.set(b < c ? b * nv + c : c * nv + b, a);
    edge.set(a < c ? a * nv + c : c * nv + a, b);
    if (t % 1536 === 0) yield;
  }
}
export const GRID = 0.001;
export const COLOR = 1, MIRROR = 2, SEEN = 4, FRONT = 8, UPSIDE = 63;
const linear = Float32Array.from({ length: 64 }, (_, i) => { const c = i / 63; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
const undo = (v) => (v >>> 1) ^ -(v & 1);

// 一块：[部位, 标志, nv, ni, 索引流长, 粗糙, 金属, 灯, r, g, b, 透明]。颜色是线性 0–255。
// 标志带 SEEN 的块在流的末尾另有逐面标记：从驾驶位看得到的是 1，镜像那一半接在后面。
export function* readChunks(raw, chunks, id) {
  let at = 0;
  const from = chunks.map((c) => { const o = at; at += c[2] * 6; return o; });
  const normals = chunks.map((c) => { const o = at; at += c[2] * 2; return o; });
  const shades = chunks.map((c) => { const o = at; at += c[2]; return o; });
  const tints = chunks.map((c) => { const o = at; if (c[1] & COLOR) at += c[2] * 3; return o; });
  const out = [];
  for (let n = 0; n < chunks.length; n++) {
    const [part, flags, nv, ni, size, rough, metal, lamp, r, g, b, alpha] = chunks[n];
    const idx = new Uint32Array(ni);
    decodeIndex(idx, ni, raw.subarray(at, at += size));
    yield;
    const pos = new Int32Array(nv * 3), nor = new Int32Array(nv * 2), ao = new Uint8Array(nv), rgb = new Uint8Array(nv * 3);
    const o = from[n], on = normals[n], os = shades[n], oc = tints[n], tinted = flags & COLOR;
    let i = 0;
    yield* walk(idx, nv, (v, p, q, far) => {
      for (let k = 0; k < 3; k++) {
        const base = p < 0 ? 0 : far < 0 ? (pos[p * 3 + k] + pos[q * 3 + k]) >> 1 : pos[p * 3 + k] + pos[q * 3 + k] - pos[far * 3 + k];
        pos[v * 3 + k] = base + undo(raw[o + k * 2 * nv + i] | raw[o + (k * 2 + 1) * nv + i] << 8);
        if (tinted) rgb[v * 3 + k] = (p < 0 ? 0 : rgb[p * 3 + k]) + undo(raw[oc + k * nv + i]);
      }
      for (let k = 0; k < 2; k++) nor[v * 2 + k] = (p < 0 ? 0 : (nor[p * 2 + k] + nor[q * 2 + k]) >> 1) + undo(raw[on + k * nv + i]);
      ao[v] = (p < 0 ? 0 : (ao[p] + ao[q]) >> 1) + undo(raw[os + i]);
      i++;
    });
    // 整块解完再移出陷入钣金的尾标，避免改变后续顶点的预测值。坐标单位是毫米。
    if (part === 'detail' && metal === 255 && (id === 'D' || id === 'turbo')) {
      for (let j = 0; j < pos.length; j += 3) {
        const x = Math.abs(pos[j]), y = pos[j + 1], z = pos[j + 2];
        if (id === 'D' && z < -1520 && x > 330 && y >= 670 && y < 750) pos[j + 2] -= 7;
        if (id === 'turbo' && z < -2180 && x < 150 && y >= 670 && y < 710) pos[j + 2] -= 6;
      }
    }
    // Tasman 尾门上沿有两个顶点继承了凹槽法线。按同高度钣金的八面体编码恢复朝向。
    if (id === 'pickup' && part === 'paint') {
      for (let j = 0; j < nv; j++) {
        const x = pos[j * 3], y = pos[j * 3 + 1];
        if (pos[j * 3 + 2] < -2880 && ((x === -310 && y === 1132) || (x === 80 && y === 1128))) {
          nor[j * 2] = Math.sign(x) * (UPSIDE - 1);
          nor[j * 2 + 1] = x < 0 ? UPSIDE - 1 : UPSIDE;
        }
      }
    }
    // R8 后格栅内衬复用了前脸的白色材质。
    if (id === 'r8' && part === 'detail' && rough === 179 && rgb) {
      for (let j = 0; j < pos.length; j += 3) {
        if (pos[j + 2] < -1800 && pos[j + 1] > 440) rgb.fill(9, j, j + 3);
      }
    }
    out.push({ part, seen: null, front: !!(flags & FRONT), mirror: !!(flags & MIRROR), nv, idx, pos, nor, ao, rgb: tinted ? rgb : null, rough, metal, lamp, tint: [r, g, b], alpha });
  }
  for (const [n, c] of out.entries()) if (chunks[n][1] & SEEN) c.seen = raw.subarray(at, at += Math.ceil(c.idx.length / 3 * (c.mirror ? 2 : 1) / 8));
  return out;
}

// 同一部位的块并成一份几何。镜像块补出另一半。车内看得到的面排在最前，inside 是它们的索引数。
export function* mergeChunks(list, lens) {
  let nv = 0, ni = 0;
  for (const c of list) { const k = c.mirror ? 2 : 1; nv += c.nv * k; ni += c.idx.length * k; }
  const size = lens ? 4 : 3;
  const position = new Float32Array(nv * 3), normal = new Int8Array(nv * 3), color = new Uint8Array(nv * size), finish = new Uint8Array(nv * 4);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const seen = (c, t) => !!c.seen && !!(c.seen[t >> 3] & 1 << (t & 7));
  let v = 0, inside = 0;
  for (const c of list) for (let t = 0; t < c.idx.length / 3 * (c.mirror ? 2 : 1); t++) if (seen(c, t)) inside += 3;
  const at = [inside, 0];
  yield;
  for (const c of list) for (let pass = 0; pass < (c.mirror ? 2 : 1); pass++) {
    const sx = pass ? -1 : 1;
    for (let i = 0; i < c.nv; i++, v++) {
      let x = c.nor[i * 2] / UPSIDE, y = c.nor[i * 2 + 1] / UPSIDE;
      const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
      x -= x >= 0 ? t : -t; y -= y >= 0 ? t : -t;
      const l = 127 / Math.hypot(x, y, z);
      position[v * 3] = sx * c.pos[i * 3] * GRID; position[v * 3 + 1] = c.pos[i * 3 + 1] * GRID; position[v * 3 + 2] = c.pos[i * 3 + 2] * GRID;
      normal[v * 3] = sx * x * l; normal[v * 3 + 1] = y * l; normal[v * 3 + 2] = z * l;
      const shade = lens ? 1 : c.ao[i] / 31;
      for (let k = 0; k < 3; k++) color[v * size + k] = Math.round(Math.min(255, c.tint[k] * shade * (c.rgb ? linear[c.rgb[i * 3 + k]] : 1)));
      if (lens) color[v * 4 + 3] = c.alpha;
      finish[v * 4] = c.rough; finish[v * 4 + 1] = c.metal; finish[v * 4 + 2] = c.lamp; finish[v * 4 + 3] = c.front ? 255 : 0;
      if (i % 4096 === 4095) yield;
    }
    const base = v - c.nv;
    for (let t = 0; t < c.idx.length; t += 3) {
      const s = +seen(c, t / 3 + (pass ? c.idx.length / 3 : 0)), e = at[s];
      at[s] += 3;
      index[e] = c.idx[t] + base;
      index[e + 1] = c.idx[t + (pass ? 2 : 1)] + base;
      index[e + 2] = c.idx[t + (pass ? 1 : 2)] + base;
    }
    yield;
  }
  return { position, normal, color, finish, index, inside };
}
