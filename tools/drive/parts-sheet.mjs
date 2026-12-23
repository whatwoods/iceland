// 台架量出每台车每件每档的效果，写进 src/generated/parts-sheet.js，车库的数字和前后对比都从那里来。
// 改过 specs.js、parts.js、surfaces.js 或换了内核就重跑：node tools/drive/parts-sheet.mjs
import fs from 'node:fs';
import { cars } from './island.mjs';
import { measure } from './measure.mjs';
const { PARTS, SLIDES } = await import('../../src/drive/parts.js');
const out = {}, r3 = (v) => +v.toFixed(3);
for (const id of Object.keys(cars)) {
  const base = measure(id, {}), ratio = (setup) => measure(id, setup).map((v, i) => r3(v / base[i]));
  const row = (out[id] = { base: base.map((v, i) => +v.toFixed([1, 0, 1, 3, 3, 3][i])) });
  for (const [key, part] of Object.entries(PARTS)) row[key] = part.levels.slice(1).map((_, i) => ratio({ [key]: i + 1 }));
  for (const key of Object.keys(SLIDES)) row[key] = [-5, 5].map((v) => ratio({ tune: { [key]: v } }));
}
const text = '// 由 tools/drive/parts-sheet.mjs 写出，别手改。六个数：加速秒、极速、百米刹停、柏油 g、松软 g、冰雪 g；base 是原厂，其余是相对原厂的倍数。\nexport default {\n' +
  Object.entries(out).map(([id, row]) => '  ' + id + ': ' + JSON.stringify(row).replace(/"(\w+)":/g, '$1:') + ',').join('\n') + '\n};\n';
fs.writeFileSync(new URL('../../src/generated/parts-sheet.js', import.meta.url), text);
console.log(Object.keys(out).length + ' 台车，' + (text.length / 1024).toFixed(1) + ' KB');
