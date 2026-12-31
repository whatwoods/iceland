// 同一个驾驶员、同一把尺子重算牌线，再给每场的对手定配速。真物理从头跑到尾，可以重复跑。
// node tools/race-tune.mjs [medals|rivals|all] [赛事号,…]，两个进程一起跑，全部约十五分钟；加 --dry 只看不写。
// 用 m3-content.mjs 重新生成 events.js 以后：先 race-lines.mjs，再跑它。名路十场只报数，不改。
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

// ===== 数字都在这里 =====
/** 三块牌各看哪一档水平（三次取中间那次，免得一次失误定了牌线），再放宽多少。 */
const RULER = { bronze: { skill: [0.4, 0.45, 0.5], slack: 1.08 }, silver: { skill: [0.55, 0.6, 0.65], slack: 1.05 }, gold: { skill: [0.75, 0.8, 0.85], slack: 1.03 } };
const STEP = [1.08, 1.12]; // 金到银、银到铜至少隔这么多
const RANGE = [0.55, 1.5], TURNS = 6, NEAR = 0.01;

const [what = 'all', only = ''] = process.argv.slice(2).filter((a) => !a.startsWith('--')), part = process.argv.find((a) => a.startsWith('--part='))?.slice(7);
const file = new URL('../src/generated/events.js', import.meta.url);
if (!part) {
  const { default: data } = await import(file), rows = [];
  await Promise.all(['0/2', '1/2'].map((k) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL(import.meta.url)), what, only, '--part=' + k], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (b) => { text += b; for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) { const v = JSON.parse(text.slice(0, i)); rows.push(v); console.log(v.say); } });
    child.on('close', done);
  })));
  for (const v of rows) {
    const e = data.events.find((e) => e.id === v.id);
    if (e.elite) continue;
    if (v.medals && !v.medals.every(Number.isFinite)) throw Error('没量出来 ' + v.id);
    if (v.medals) e.medals = v.medals;
    if (v.vs) e.vs = v.vs;
  }
  if (!process.argv.includes('--dry')) fs.writeFileSync(file, 'export default ' + JSON.stringify(data) + ';\n');
  process.exit(0);
}
const { levels, paceOf, LEVEL, LEAD, EASE } = await import('../src/game/rivals.js');
// 配速按“照实跑”量，难度那几层放松不算进来。
LEVEL.normal = LEAD.normal = 1;
for (const k in EASE) EASE[k] = 1;
const { drive, events } = await import('./play-lib.mjs'), [pi, pn] = part.split('/').map(Number);
const mid = (list) => list.sort((a, b) => a - b)[1], say = (v) => console.log(JSON.stringify(v));
const time = async (e, row) => { const all = []; for (const skill of row.skill) { const r = await drive(e, { skill, solo: true }); all.push(r.done && r.ok ? r.time : Infinity); } return mid(all); };
const list = events.events.filter((e) => !only || only.split(',').includes(e.id));
for (const [i, e] of list.entries()) {
  if (i % pn !== pi) continue;
  const out = { id: e.id, say: e.id };
  // 规则会让慢的那次提前出局，量时间时先关掉。
  const plain = { ...e, medals: [2000, 1900, 1800], rule: undefined, special: undefined };
  let T6 = null, T45 = null;
  if (what !== 'rivals') {
    const g = await time(plain, RULER.gold), s = await time(plain, RULER.silver), b = await time(plain, RULER.bronze);
    [T6, T45] = [s, b];
    const gold = Math.ceil(g * RULER.gold.slack), silver = Math.ceil(Math.max(s * RULER.silver.slack, gold * STEP[0])), bronze = Math.ceil(Math.max(b * RULER.bronze.slack, silver * STEP[1]));
    out.medals = [bronze, silver, gold];
    out.say += `  水平 0.8/0.6/0.45：${g}/${s}/${b} 秒  牌线 ${e.medals.join('/')} → ${out.medals.join('/')}` + (e.elite ? '（名路不改）' : '');
  }
  if (what !== 'medals' && !e.special && !e.elite && levels(e).length) {
    const T8 = await time(plain, RULER.gold);
    T6 ??= await time(plain, RULER.silver);
    T45 ??= await time(plain, RULER.bronze);
    // 水平 → 该跑多少秒：三个实测点之间直线连，再慢的往外延。
    const at = (v) => (v > 0.6 ? T6 + ((T8 - T6) * (v - 0.6)) / 0.2 : T6 + ((T45 - T6) * (0.6 - v)) / 0.15);
    const goal = levels(e).map(at), run = { ...plain, vs: goal.map((_, k) => paceOf(e, k)) };
    let best = null;
    for (let turn = 0; turn < TURNS; turn++) {
      const { cars } = await drive(run, { skill: e.intro ? 0.45 : 0.6 }), miss = Math.max(...cars.map((t, k) => Math.abs(t / goal[k] - 1)));
      if (!best || miss < best.miss) best = { miss, vs: run.vs, cars };
      if (miss < NEAR) break;
      run.vs = run.vs.map((v, k) => +Math.max(RANGE[0], Math.min(RANGE[1], v * (cars[k] / goal[k]))).toFixed(3));
    }
    out.vs = best.vs;
    out.say += `  对手该跑 ${goal.map(Math.round).join('/')}，跑出 ${best.cars.map(Math.round).join('/')}，配速 ${best.vs.join('/')}`;
  }
  say(out);
}
process.exit(0);
