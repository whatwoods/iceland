// 新手引导的逻辑检查：露面次序、讲解只说一次、老玩家不被打扰、提示一次一条。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import { newProgress } from '../src/game/progress.js';
import { chart } from '../src/game/career.js';
import { deeds, firstTime, fresh, guide, opened, visited } from '../src/game/guide.js';
import { notices } from '../src/game/notices.js';

const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url)));
chart(data.events, data.challenges, sites);
const plain = data.events.filter((e) => !e.special), x = { talent: () => true, score: () => 10, next: () => 'golden' };
const race = (p, n) => plain.slice(0, n).forEach((e) => (p.finishes[e.id] = { medal: 2, place: 2, seconds: 300 }));
const keys = ['garage', 'events', 'week', 'trips', 'ring'], shown = (p) => keys.filter((k) => opened(p, k)).join();
const told = (p) => { const out = []; for (let i = 0; i < 20; i++) guide(p, x, (t) => out.push(t)); return out; };

const p = newProgress();
p.intro = 3;
assert.equal(shown(p), '');
assert.deepEqual(told(p), [], '第一场之前不讲');
race(p, 1); p.intro = 4;
assert.equal(shown(p), 'garage');
assert.deepEqual(told(p), [], '没开营地不讲');
p.intro = 5; p.camps.push('capital');
assert.equal(shown(p), 'garage,events');
assert.deepEqual(told(p), ['攒满 10 个印记'], '开营地只讲印记');
assert(firstTime(p, 'roam') && !firstTime(p, 'roam'), '路遇怎么答应只讲一次');
p.money = 9000; race(p, 2);
assert.deepEqual(told(p), ['车可以改了']);
race(p, 3);
assert.equal(shown(p), 'garage,events,week');
assert.deepEqual(told(p), ['这台车能点天赋了', '本周活动开了']);
race(p, 4);
assert.equal(shown(p), 'garage,events,week,trips');
assert.deepEqual(told(p), ['公路之旅开了']);
assert.deepEqual(told(p), [], '不重复');
assert(fresh(p, 'week')); visited(p, 'week'); assert(!fresh(p, 'week'));
assert.deepEqual(JSON.parse(JSON.stringify(p)).career.seen, p.career.seen);

// 不比赛的人也会一样样露面。
const walker = newProgress(); walker.intro = 5; race(walker, 1);
walker.discoveries.push(...sites.slice(0, 6).map((s) => s.id));
assert.equal(shown(walker), 'garage,events,week,trips');
// 老玩家：什么都开着，一句都不讲。
const old = newProgress(); old.intro = 5; race(old, 12);
assert(deeds(old) >= 14); assert.equal(shown(old), keys.join()); assert.deepEqual(told(old), []); assert(!firstTime(old, 'roam')); assert(keys.every((k) => !fresh(old, k)));

// 队列。
let now = null, log = [], t = 0;
const q = notices((a) => { assert(!now, '一次一条'); now = a; log.push([a, t]); }, () => (now = null));
const run = (s, quiet = false, racing = false) => { for (let i = 0; i < s * 10; i++) { t += 0.1; q.step(0.1, quiet, racing); } };
q.tip('讲一', ''); q.tip('讲二', ''); q.say('甲', '', 3); q.say('乙', '', 3); q.say('乙', '新', 3);
run(4, false, true);
assert.deepEqual(log.map((v) => v[0]), ['甲', '乙'], '比赛时不讲解，同名合并');
run(10); assert.equal(log.length, 2, '一分钟最多两条');
run(60); assert.equal(log[2][0], '讲一');
q.say('丙'); run(1, true); run(200);
const at = (n) => log.filter((v) => v[0] === n).map((v) => v[1]);
assert(at('讲二')[0] - at('讲一').at(-1) >= 60, '两条讲解隔开');
assert(log.some((v) => v[0] === '丙') && q.waiting === 0);
console.log('引导检查全部通过');
