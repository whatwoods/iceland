// 模拟 Toy SDK 和本地存储。只读游戏资源，不访问网络和真实账号。
import assert from 'node:assert/strict';
import { toyCloud } from '../src/platform/toy.js';
import { fresh, validate } from '../src/store.js';
import graph from '../src/generated/roads.js';
import content from '../src/generated/events.js';
import { Roads } from '../src/world/roads.js';
import { RoadSurvey } from '../src/game/road-survey.js';
import { PHYS } from '../src/game/progress.js';
import { cars } from '../src/drivetrain.js';

const remote = {}, local = new Map(), writes = [], removed=[];
let rejectRead = false, failLocal = false, rejectWrite = null, hold = null;
globalThis.window = new EventTarget();
window.toy = {
  isSupport: async () => true,
  async getCloudStorage() {
    if (rejectRead) throw Error('网络不可用');
    return { ...remote };
  },
  async setCloudStorage(items) {
    writes.push(items);
    if (rejectWrite) throw rejectWrite;
    if (hold) await hold;
    Object.assign(remote,items);
  },
  async removeCloudStorage(keys) {
    removed.push(...keys);
    for(const k of keys) delete remote[k];
  }
};
globalThis.localStorage = {
  getItem(k) { return local.get(k) ?? null; },
  setItem(k,v) {
    if (failLocal)throw Error('容量不足');
    local.set(k,String(v));
  }
};
const name='ring', meta=name+'-m', key='iceland.ring.m1';
const cloud=toyCloud(name);
assert.equal(await cloud.read(),null);
const count=graph.edges.length;
const legacy=fresh(count);
legacy.version=1;
legacy.car='C';
delete legacy.progress;
const old=JSON.stringify(legacy);
cloud.write(old,12);
assert.equal(writes.length,0);
assert.equal(await cloud.flush(),true);
assert.match(remote[meta],/^\d+:12$/);
assert.deepEqual(await cloud.read(),{value:old,at:12});
assert.deepEqual(validate(JSON.parse(old),count).progress.owned,['D','C']);

const roads=new Roads();
for(const _ of roads.build(graph)) {}
const save=fresh(count), p=save.progress;
p.owned=Object.keys(cars);
const survey=new RoadSurvey(roads,content.collections,p);
let seed=395;
function randomInt(n) {
  seed=Math.imul(seed,1664525)+1013904223>>>0;
  return Math.floor(seed/4294967296*n);
}
for(let i=0;i<survey.bits.length;i++)survey.bits[i]=randomInt(256);
p.coverage=survey.serialize();
p.camps=content.camps.map(o=>o.id);
p.roads=content.collections.map(o=>o.id);
for(const e of content.events) {
  p.finishes[e.id]={medal:3,seconds:125+randomInt(39000)/100,place:1,phys:PHYS,car:'p959'};
  if(e.type==='rally')p.ghosts[e.id]={step:1,points:Array.from({length:960},(_,i)=>i%2?randomInt(320)-160:i*97+randomInt(30))};
}
for(const c of content.challenges)p.best[c.id]={stars:3,score:randomInt(100000),car:'raid'};
for(const id of p.owned){
  p.setup[id]={power:3,lift:2,tyres:2,finish:2,color:11,stripe:6,
    parts:{power:[0,1,2,3],lift:[0,1,2],tyres:[0,1,2],finish:[0,1,2],color:[0,1,2,3,4,5,6,7,8,9,10,11],stripe:[0,1,2,3,4,5,6]}};
  p.mastery[id]={points:0,all:55,got:['p1','p2','p3','p4'],seen:['p1','p2','p3','p4']};
}
save.car='raid'; p.money=10235555; p.xp=127000; p.intro=7;
p.certificate={driver:'雷克雅未克 🌊',car:'雪佛兰'};
save.settings.musicMode='ring';
const full=JSON.stringify(save);
assert.deepEqual(validate(JSON.parse(full),count).progress,p);
let n=writes.length;
cloud.write(full,20);
cloud.write(full,21);
assert.equal(writes.length,n);
assert.equal(await cloud.flush(),true);
assert.equal(writes.length,++n);
const restored=await cloud.read();
assert.equal(restored.at,21);
assert.deepEqual(JSON.parse(restored.value),save);
const ascii=full.replace(/[\u0080-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
console.log(p.owned.length+' 台、'+content.events.length+' 场、'+Object.keys(p.ghosts).length+' 条拉力记录，含全部改装和里程图',
  Buffer.byteLength(full)+' B，云端转义后 '+ascii.length+' B');
const send=async (s,at)=>{
  cloud.write(s,at);
  assert.equal(await cloud.flush(),true);
  const back=await cloud.read();
  assert.equal(back.at,at);
  assert.deepEqual(JSON.parse(back.value),JSON.parse(s));
};
const big=structuredClone(save);
big.progress.feats={got:{},n:{}};
for(let i=0;i<350;i++)big.progress.feats.n['earned-'+i]=randomInt(10000);
const over=JSON.stringify(big);
assert.ok(over.length>120000);
await send(over,22);
assert.match(remote[meta],/^\d+:22:z1:\d+:\d+$/);
const blocks=Object.keys(remote).filter(k=>k!==meta);
assert.ok(blocks.length<=120);
assert.ok(Object.values(remote).every(s=>Buffer.byteLength(s)<=1000));
console.log('加压样本 '+Buffer.byteLength(over)+' B，分成 '+blocks.length+' 块，共 '+blocks.reduce((n,k)=>n+remote[k].length,0)+' B，压缩前后存档字段完全一致');
const intact={...remote};
function reset() { for (const k in remote) delete remote[k]; Object.assign(remote,intact); }
// 校验失败时，不能把缺块或损坏的云档识别成空档并立即覆盖。
for(const damage of [
  ()=>delete remote['ring-1'],
  ()=>remote[meta]='121:55',
  ()=>remote[meta]=remote[meta].replace(/:\d+$/,':0'),
  ()=>remote[meta]='1:4:z1:9000000:2',
  ()=>remote[meta]='1:5:z9:6456:12'
]) {
  const c=toyCloud(name);
  damage();
  await assert.rejects(c.read());
  const before=writes.length;
  c.write(old,24); await c.flush();
  assert.equal(writes.length,before);
  reset();
}
const ch=toyCloud(name);
await ch.read();
let free;
hold=new Promise(resolve=>free=resolve);
ch.write(over,25);
const sending=ch.flush();
ch.write(old,26);
await ch.flush();
ch.write(full,27);
await ch.flush();
hold=null;free();
await sending;
assert.equal((await ch.read()).at,27);
assert.equal(writes.at(-1)[meta].split(':')[1],'27');
assert.equal(writes.at(-2)[meta].split(':')[1],'25');
// 另一台设备重新读入，清理这次实际读取的分块。
await cloud.read();
await send(old,28);
assert.ok(removed.length>0);
assert.equal(Object.keys(remote).length,1+Number(remote[meta].split(':')[0]));
const now=Date.now;
let t=now();
Date.now=()=>t;
try {
  rejectWrite={code:307044};
  cloud.write(full,29);
  assert.equal(await cloud.flush(),false);
  const before=writes.length;
  rejectWrite=null;
  cloud.write(full,30); await cloud.flush();
  assert.equal(writes.length,before);
  t+=31000;
  await cloud.flush();
  assert.equal((await cloud.read()).at,30);
} finally { Date.now=now; }
const boot=async id=> {
  // 复现重新加载时游戏模块的内存状态。
  const api=await import('../src/store.js?case='+id);
  const state=await api.initStore(count);
  return {state,api};
};
reset();
const first=await boot('device-2');
assert.equal(first.state.car,'raid');
assert.deepEqual(first.state.progress,big.progress);
assert.deepEqual(JSON.parse(local.get(key)).progress,big.progress);
rejectRead=true;
const offline=await boot('offline');
assert.deepEqual(offline.state,first.state);
assert.ok(offline.api.saveWarning().includes('云'));
rejectRead=false;
local.set(key,'not json');
const badLocal=await boot('recover-local');
assert.deepEqual(badLocal.state,first.state);
remote['ring-1']='';
const badRemote=await boot('recover-remote');
assert.deepEqual(badRemote.state,first.state);
assert.ok(badRemote.api.saveWarning().includes('云'));
reset();
const rich=structuredClone(save); rich.progress.money+=300;
local.set(key,JSON.stringify(rich));local.set(key+'.at','99');
const own=await boot('prefer-local');
assert.equal(own.state.progress.money,rich.progress.money);
failLocal=true;
const stamp=local.get(key+'.at');
await own.api.writeSave(own.state);
assert.equal(own.api.saveWarning(),'存档写入失败');
assert.equal(local.get(key+'.at'),stamp);
await own.api.flushSave();
assert.equal(own.api.saveWarning(),'存档写入失败');
failLocal=false;
await own.api.writeSave(own.state);
assert.equal(own.api.saveWarning(),'');
await own.api.flushSave();
local.clear();
assert.equal((await boot('after-retry')).state.progress.money,rich.progress.money);
console.log('旧档、分块校验、并发合并、限流重试、重启、离线与单侧恢复通过');
