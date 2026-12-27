// 车单或章节奖励更新后刷新车库说明和署名。
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { cars, disciplines } from '../src/drivetrain.js';
import { regions, finale } from '../src/game/career.js';
import garage from '../src/generated/garage.js';
import sources from '../src/generated/credits.js';

const all = Object.values(cars);
const chapters = { D:'机场提车', C:'首场公路赛', [finale.prize]:'环岛终章' };
for (const r of regions) if (typeof r.prize === 'string') chapters[r.prize] = r.name+'盖章';
const origins = { winter:'集齐八枚冬季银章', elite:'完成十场名路', relic:'荒原遗车' };
const source = c => c.source === 'shop' ? c.price.toLocaleString('zh-CN')+' 克朗' : (chapters[c.id] || origins[c.source]);
const rows = [];
for (const grade of 'DCBAS') for (const kind of Object.keys(disciplines)) {
  for (const c of all.filter(c=>c.grade === grade && c.discipline === kind)) {
    assert(source(c) && garage[c.id]?.source, c.id);
    rows.push('| '+[c.name, grade, disciplines[kind], source(c), '`'+c.id+'`', '`'+garage[c.id].source+'`'].join(' | ')+' |');
  }
}
assert.equal(rows.length, all.length);
const roster = ['| 车型 | 原厂级别 | 用途 | 获得方式 | 存档车号 | 车模库 |',
  '| --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
const names = ['| 原作 | 作者 | 游戏车型 |','| --- | --- | --- |',
  ...sources.map(([id,title,url,author,profile]) => '| ['+title+']('+url+') | ['+author+']('+profile+') | '+cars[id].name+' |')].join('\n');
for (const [file, key, text] of [['docs/garage.md','roster',roster],['CREDITS.md','cars',names]]) {
  const path = new URL('../'+file, import.meta.url), input = fs.readFileSync(path,'utf8');
  const a = '<!-- '+key+' -->', b = '<!-- /'+key+' -->';
  assert(input.includes(a) && input.indexOf(b)>input.indexOf(a), file);
  const out = input.slice(0,input.indexOf(a)+a.length)+'\n'+text+'\n'+input.slice(input.indexOf(b));
  if (process.argv.includes('--check')) assert(input === out, '需要更新 '+file);
  else if (out!==input) fs.writeFileSync(path, out);
}
console.log(rows.length+' 台车与 '+sources.length+' 份新增原作一一对应');
