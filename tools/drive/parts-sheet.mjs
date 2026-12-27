// 台架量出每台车每件每档的效果，写进 src/generated/parts-sheet.js，车库的数字和前后对比都从那里来。
// 改过 specs.js、parts.js、surfaces.js、车模尺寸或换了内核就重跑：node tools/drive/parts-sheet.mjs
// 只改一台车可以在命令后面加车号，例如 node tools/drive/parts-sheet.mjs mini
// 加 --check 只复算并核对到存盘精度，不写文件；可同时给出车号。
import fs from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { cars } from './island.mjs';
import { measure } from './measure.mjs';
const { PARTS, SLIDES } = await import('../../src/drive/parts.js');
const check = process.argv.includes('--check'), only = process.argv.slice(2).filter((arg) => arg !== '--check');
for (const id of only) if (!Object.hasOwn(cars, id)) throw Error('找不到车号 ' + id);
const old = check || only.length ? (await import('../../src/generated/parts-sheet.js')).default : {};
const out = {}, r3 = (v) => +v.toFixed(3);
let tested = 0;
for (const id of Object.keys(cars)) {
  if (only.length && old[id] && !only.includes(id)) {
    out[id] = old[id];
    continue;
  }
  const base = measure(id, {}), ratio = (setup) => measure(id, setup).map((v, i) => r3(v / base[i]));
  const row = (out[id] = { base: base.map((v, i) => +v.toFixed([1, 0, 1, 3, 3, 3][i])) });
  for (const [key, part] of Object.entries(PARTS)) row[key] = part.levels.slice(1).map((_, i) => ratio({ [key]: i + 1 }));
  for (const key of Object.keys(SLIDES)) row[key] = [-5, 5].map((v) => ratio({ tune: { [key]: v } }));
  if (!Object.values(row).flat(2).every((v) => Number.isFinite(v) && v > 0)) throw Error(id + ' 台架测量失败');
  if (check) {
    deepStrictEqual(row, old[id], id + ' 改装表和实测不一致');
    tested++;
  }
  console.log(id, row.base.join(' '));
}
const text = '// 由 tools/drive/parts-sheet.mjs 写出，别手改。六个数：加速秒数、极速、100 km/h 刹停米数、柏油 g、松软 g、冰雪 g；base 是原厂，其余是相对原厂的倍数。\nexport default {\n' +
  Object.entries(out).map(([id, row]) => '  ' + id + ': ' + JSON.stringify(row).replace(/"(\w+)":/g, '$1:') + ',').join('\n') + '\n};\n';
if (check) console.log(tested + ' 台车的改装表与实测一致');
else {
  fs.writeFileSync(new URL('../../src/generated/parts-sheet.js', import.meta.url), text);
  console.log(Object.keys(out).length + ' 台车，' + (text.length / 1024).toFixed(1) + ' KB');
}
