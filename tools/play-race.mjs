// 试玩：每场用真物理从头跑到尾。node tools/play-race.mjs <水平> <难度> [i/n] [赛事号,…|elite|cross…] [车号] [输出 json]
// 每行：赛事、车、牌、名次、用时、和金牌比、和第一（或第二）差几秒、后四分之一三秒内有对手的时间占比、放回和卡住。
import fs from 'node:fs';
import { badge, drive, events } from './play-lib.mjs';
const [skill = '.8', level = 'normal', part = '0/1', only = '', car = '', out = ''] = process.argv.slice(2), [pi, pn] = part.split('/').map(Number);
const list = events.events.filter((e) => !only || only.split(',').some((k) => e.id === k || e.type === k || (k === 'elite' && e.elite) || (k === 'special' && e.special)));
const rows = [];
for (const [i, e] of list.entries()) {
  if (i % pn !== pi) continue;
  const r = await drive(e, { skill: +skill, level, car });
  delete r.race;
  rows.push(r);
  console.log([e.id, r.car, e.class, badge[r.medal], r.rank + '/' + r.of, r.time, '÷金' + (r.time / e.medals[2]).toFixed(2), '差' + r.first, '近' + r.near, '放回' + r.put.length + (r.put.length ? '@' + JSON.stringify(Object.entries(r.put.reduce((a, [s, k]) => (a[Math.round(s / 50) * 50 + k] = (a[Math.round(s / 50) * 50 + k] || 0) + 1, a), {}))) : ''), '卡' + r.stuck.length, '倒车' + r.back, '撞' + r.hits, r.done ? '' : '停在' + r.at + '/' + r.km, e.special === 'aurora' ? '亮' + r.score : ''].join(' '));
  if (out) fs.writeFileSync(out, JSON.stringify(rows));
}
process.exit(0);
