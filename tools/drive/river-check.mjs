// 对照全图扫描。包含相邻回填会互相影响的河滩，流向取值必须与填补前的一圈邻居一致。
import './hooks.mjs';
import assert from 'node:assert/strict';
import rivers from '../../src/generated/rivers.js';
const { fillRiverGaps } = await import('../../src/world/landscape.js');

function check(src, w) {
  const got = src.slice(), want = src.slice();
  const offsets = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  for (let k = w + 1; k < src.length - w - 1; k++) {
    if (src[k] > 127) continue;
    let count = 0, first = 0;
    for (const d of offsets) {
      const code = src[k + d];
      if (code > 127) {
        count++;
        first ||= code;
      }
    }
    if (count >= 3) want[k] = first;
  }
  fillRiverGaps(got, w);
  assert.deepStrictEqual(got, want);
  return got.reduce((n, v, i) => n + (v !== src[i]), 0);
}

// 每个方向分配不同流向，遍历八邻域全部 256 种组合。
for (let mask = 0; mask < 256; mask++) {
  const field = new Uint8Array(9);
  field[4] = 127;
  for (let i = 0; i < 8; i++)
    if (mask & (1 << i)) field[i + (i >= 4)] = 128 + i;
  check(field, 3);
}
for (let w = 4; w < 64; w++) {
  let seed = w;
  const field = Uint8Array.from({ length: w * (w + 2) }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  check(field, w);
}
const field = new Uint8Array(rivers.width * rivers.height);
const codes = Buffer.from(rivers.cells, 'base64');
for (let i = 0, k = -1; i < codes.length;) {
  let step = 1, b;
  do {
    b = codes[i++];
    k += (b & 127) * step;
    step *= 128;
  } while (b & 128);
  field[k] = codes[i++];
}
console.log({ cases: 317, cells: field.length, filled: check(field, rivers.width) });
