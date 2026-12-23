// 提示排队：照试玩的头三十分钟和更密的路上各放一遍，数任意一分钟里弹几条、要紧的丢没丢、等了多久。
// node tools/notice-check.mjs [别的 notices.js]
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const other = process.argv[2], { notices } = await import(other ? pathToFileURL(other).href : '../src/game/notices.js');

/** 放一遍。list：{ t, kind, ... }；race [起, 止]；held 路遇在演 [起, 止]。返回弹出来的 [时刻, 标题]。 */
function play(list, minutes, races = [], scenes = []) {
  const out = [], q = notices((a) => out.push([t, a]), () => {}), inside = (spans) => spans.some(([a, b]) => t >= a && t < b);
  let t = 0, i = 0;
  list.sort((a, b) => a.t - b.t);
  for (; t < minutes * 60; t += 0.1) {
    while (i < list.length && list[i].t <= t) {
      const n = list[i++], name = n.name;
      if (n.tip) q.tip(name, '');
      else q.say(name, '', n.s || 3, n.feat ? (on) => on && out.push([t, name]) : null, { rank: n.rank, life: n.life, key: n.key, scene: n.scene });
    }
    q.step(0.1, false, inside(races), inside(scenes));
  }
  return { out, left: q.waiting };
}
const worst = (out) => Math.max(0, ...out.map(([t]) => out.filter(([u]) => u >= t && u < t + 60).length));
const perMinute = (out, minutes) => Array.from({ length: minutes }, (_, m) => out.filter(([t]) => Math.floor(t / 60) === m).length);
const wait = (out, list, name) => { const a = list.find((v) => v.name === name), b = out.find((v) => v[1] === name); return b ? b[0] - a.t : Infinity; };

// 头三十分钟：时刻取自第七期试玩的记录，路遇和挑战是补的，比它更挤。
const at = (m, s = 0) => m * 60 + s;
const first = [
  { t: at(8, 59), name: '成就 横着走', feat: 1, s: 3.6 },
  { t: at(10, 24), name: '营地', rank: 3, s: 5 }, { t: at(10, 25), name: '成就 八方营火', feat: 1, s: 3.6 }, { t: at(10, 26), name: '讲解 印记', tip: 1 },
  { t: at(11, 40), name: '测速点', life: 5 }, { t: at(11, 41), name: '讲解 牌子', tip: 1 }, { t: at(11, 42), name: '本周 +3 分', rank: 1, life: 90, key: 'week' },
  { t: at(11, 59), name: '成就 样样都来', feat: 1, s: 3.6 },
  { t: at(19, 5), name: '成就 借过', feat: 1, s: 5.5 }, { t: at(19, 7), name: '讲解 改车', tip: 1 },
  { t: at(20, 10), name: '邀请', rank: 3, life: 12, key: 'roam', scene: true, s: 6.5 }, { t: at(20, 17), name: '答应', rank: 1, life: 3, key: 'roam', scene: true }, { t: at(20, 30), name: '路书', rank: 1, key: 'survey' },
  { t: at(20, 58), name: '路遇结果', rank: 3, life: 30, key: 'roam', scene: true, s: 4.5 }, { t: at(20, 59), name: '成就 路上的事', feat: 1, s: 3.6 },
  { t: at(27, 0), name: '印记过半' }, { t: at(27, 1), name: '成就 离开柏油', feat: 1, s: 3.6 }, { t: at(27, 5), name: '讲解 天赋', tip: 1 }, { t: at(27, 6), name: '讲解 本周', tip: 1 },
];
const races = [[at(6, 9), at(8, 51)], [at(13, 9), at(18, 39)], [at(21, 30), at(26, 40)]], scenes = [[at(19, 40), at(20, 58)]];
{
  const { out, left } = play(first.map((v) => ({ ...v })), 30, races, scenes), per = perMinute(out, 30);
  console.log('头三十分钟：来了 ' + first.length + ' 条，弹了 ' + out.length + ' 条，还排着 ' + left + '；每分钟 ' + per.join(' '));
  console.log('  任意一分钟最多 ' + worst(out) + ' 条');
  if (!other) {
    assert(worst(out) <= 2);
    for (const n of ['营地', '邀请', '路遇结果']) assert(wait(out, first, n) < 13, n + ' 等了 ' + wait(out, first, n));
    for (const v of first) if (v.feat || v.tip) assert(out.some((o) => o[1] === v.name) || left, v.name + ' 丢了');
    console.log('  营地等 ' + wait(out, first, '营地').toFixed(0) + ' 秒，路遇邀请 ' + wait(out, first, '邀请').toFixed(0) + ' 秒，结果 ' + wait(out, first, '路遇结果').toFixed(0) + ' 秒，印记讲解 ' + wait(out, first, '讲解 印记').toFixed(0) + ' 秒');
  }
}
// 乱放：每分钟平均来四条，放一百个三十分钟。
let seed = 11, most = 0, came = 0, showed = 0, big = 0, bigShown = 0, slow = 0;
const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
for (let round = 0; round < 100; round++) {
  const list = Array.from({ length: 120 }, (_, i) => { const k = rnd(), base = { t: rnd() * 1700, name: i + '' }; return k < 0.12 ? { ...base, rank: 3 } : k < 0.4 ? { ...base, rank: 2, life: 5 } : k < 0.55 ? { ...base, feat: 1, key: '成就' } : k < 0.6 ? { ...base, tip: 1 } : { ...base, rank: 1 }; });
  const { out } = play(list, 30);
  most = Math.max(most, worst(out));
  came += list.length;
  showed += out.length;
  for (const v of list.filter((v) => v.rank === 3)) { big++; const w = wait(out, list, v.name); if (w < Infinity) bigShown++, slow = Math.max(slow, w); }
}
console.log('乱放一百个三十分钟：来了 ' + came + ' 条，弹了 ' + showed + ' 条，任意一分钟最多 ' + most + ' 条；要紧的 ' + big + ' 条说到 ' + bigShown + ' 条，最久等 ' + slow.toFixed(0) + ' 秒');
if (!other) {
  assert(most <= 2);
  assert(bigShown > big * 0.95, '要紧的丢太多');
  console.log('提示检查全部通过');
}
