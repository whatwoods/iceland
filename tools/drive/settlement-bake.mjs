// 用完整路网和地形决定补建房屋的位置。改动路网、海岸、建筑或放置规则后加 --write。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { world } from './island.mjs';
import { gzipSync } from 'node:zlib';

const target = new URL('../../src/generated/settlement-houses.js', import.meta.url);
const { ground, geo } = await world();
const { surveySettlements, settlementRow, prepareSettlements, houses, builtUp } = await import('../../src/world/settlement-data.js');
const { default: { farms } } = await import('../../src/generated/settlements.js');
function run(generator) {
  let result, steps = 0;
  do {
    result = generator.next();
    steps++;
  } while (!result.done);
  return { steps, rows: result.value };
}
const { steps, rows } = run(surveySettlements(ground));
const stored = rows.map(row => {
  const [x, y, w, d, angle, area, seed, use] = row, item = [x, y, w, d, angle, use];
  if (area !== w * d || seed !== x + y || row[15]) item.push(area, seed);
  if (row[15]) item.push(row[15]);
  return item;
});
assert.deepEqual(stored.map(settlementRow), rows, '房舍还原不得丢失占地、配色、位置或朝向');
const source = '// node tools/drive/settlement-bake.mjs --write\nexport default [\n  ' +
  stored.map(r => JSON.stringify(r)).join(',\n  ') + '\n];\n';
const changed = readFileSync(target, 'utf8') !== source;
console.log(stored.length, '座补建房屋，源文件', Buffer.byteLength(source), 'B，gzip', gzipSync(source).length, 'B');
if (changed) {
  assert.ok(process.argv.includes('--write'), '房屋定位表有变化，请重跑 node tools/drive/settlement-bake.mjs --write');
  writeFileSync(target, source);
  console.log('已更新，请再次运行检查');
} else {
  const sample = () => {
    const all = new Set();
    for (const [x, y] of farms) for (const row of houses(x, y, 52)) all.add(JSON.stringify(row));
    return all;
  };
  const before = sample();
  // 远区地类、高程海岸图还未到达，传送时可能已经查过目的地。模拟这一顺序。
  const land = geo.classes.slice(), coast = geo.coast.slice();
  geo.distant = () => {};
  geo.classes.fill(0);
  geo.coast.fill(0);
  const baked = run(prepareSettlements(ground));
  for (let i = farms.length - 1; i >= 0; i -= 19) {
    const [x, y] = farms[i];
    builtUp(x, y);
    Array.from(houses(x, y, 52));
  }
  geo.classes.set(land);
  geo.coast.set(coast);
  geo.distant = null;
  geo.whole = Promise.resolve();
  assert.deepEqual(sample(), before, '分区载入后周围的建筑与全岛加载不同');
  assert.ok(baked.steps < steps);
  console.log(farms.length, '个农场周围的', before.size, '件建筑完全相同，生成器调用', steps, '→', baked.steps);
}
