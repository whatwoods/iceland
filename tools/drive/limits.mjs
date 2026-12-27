// 玩家导航用。桌面离线测量每台车和四档驾驶辅助的极限，手机不跑台架。
// 修改出厂参数或升级内核后与 parts-sheet.mjs 一起重跑。命令末尾可加车号。
// 加 --check 只复算并核对到存盘精度，不写文件；可同时给出车号。
import fs from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { applyFeel, FEELS } from '../../src/core/feel.js';
import { measureLimits } from '../../src/core/drive-limits.js';
import { makeSpec } from '../../src/drive/specs.js';
import garage from '../../src/generated/garage.js';
import { cars } from '../../src/drivetrain.js';

const check = process.argv.includes('--check'), only = process.argv.slice(2).filter((arg) => arg !== '--check'), file = new URL('../../src/generated/drive-limits.js', import.meta.url);
for (const id of only) if (!Object.hasOwn(cars, id)) throw Error('找不到车号 ' + id);
const old = (check || only.length) && fs.existsSync(file) ? (await import(file)).default : {};
const table = {};
let tested = 0;
for (const id of Object.keys(cars)) {
  if (only.length && old[id] && !only.includes(id)) {
    table[id] = old[id];
    continue;
  }
  const spec = applyFeel(makeSpec(id, garage[id].hubs), 'sim'), row = table[id] = {};
  for (const level of ['easy', 'normal', 'sport', 'raw']) {
    const m = measureLimits(spec, { level, feel: FEELS.sim, slow: 18, fast: 34 });
    row[level] = [m.lateral, m.lateralFast, m.brake.lowDecel, m.brake.highDecel].map((v) => +v.toFixed(2));
    if (!row[level].every(Number.isFinite) || row[level].slice(level === 'raw' || level === 'sport' ? 2 : 0).some((v) => v <= 0)) throw Error(id + ' ' + level + ' 测量失败');
  }
  if (check) {
    deepStrictEqual(row, old[id], id + ' 导航参数和实测不一致');
    tested++;
  }
  console.log(id, row.easy.join(' '));
}
const rows = Object.entries(table).map(([id, row]) => '  ' + id + ': ' + JSON.stringify(row).replace(/"(\w+)":/g, '$1:') + ',');
const text = '// 由 tools/drive/limits.mjs 写出。柏油路横向加速度（18、34 m/s）和刹车减速度（均速 14.4、27.2 m/s），单位 m/s²。\nexport default {\n' + rows.join('\n') + '\n};\n';
if (check) console.log(tested + ' 台车的导航参数与实测一致');
else fs.writeFileSync(file, text);
