import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDB } from '../tools/local-db.mjs';
import worker from '../worker/index.js';
import { cars } from '../src/drivetrain.js';

const state = {x:450000,y:391000,h:15,heading:1,pitch:0,roll:0,speed:10,paint:123456,model:'D',brake:0,active:true};
function server() {
  const DB = localDB();
  return async (action, session={}, changes={}, expected=200) => {
    const response = await worker.fetch(new Request('https://example.com/api/convoy',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,...session,state:{...state,...changes}})
    }),{DB});
    const data = await response.json();
    assert.equal(response.status,expected,JSON.stringify(data));
    return data;
  };
}
test('同步车辆和灯光，彼此不暴露凭证，房间隔离',async()=>{
  const call = server(), a = await call('create'), b = await call('join',{room:a.room},{model:'gt'});
  assert.deepEqual(b.peers.map(p=>p.slot),[1]);
  assert(!JSON.stringify(b).includes(a.token));
  const solo = await call('create');
  await call('sync',{room:solo.room,token:b.token},{},404);
  await call('sync',b,{model:'r8', x:480000, brake:1});
  const [other] = (await call('sync',a)).peers;
  assert.equal(other.model,'r8');
  assert.equal(other.x,480000);
  assert.equal(other.brake,1);
  assert(!('token' in other));
  assert.equal((await call('sync',solo)).peers.length,0);
  await call('leave',a);
  assert.equal((await call('sync',b)).peers.length,0);
  await call('sync',a,{},404);
});
test('四人满房，离队后新成员能使用空席，旧凭证不能控制新成员',async()=>{
  const call = server(), a = await call('create'), join = () => call('join',{room:a.room});
  const peers = await Promise.all([join(),join(),join()]);
  assert.deepEqual(peers.map(p=>p.slot),[2,3,4]);
  assert.equal((await call('join',{room:a.room},{},409)).error,'full');
  await call('leave',peers[1]);
  const newDriver = await join();
  assert.equal(newDriver.slot,3);
  await call('sync',peers[1],{},404);
  assert.equal((await call('sync',newDriver)).peers.length,3);
});
test('离线 20 秒自动腾出席位，过期房间不能复活',async t=>{
  let now = 100000;
  t.mock.method(Date,'now',()=>now);
  const call = server(), a = await call('create');
  now += 14000;
  const b = await call('join',{room:a.room});
  now += 7000;
  await call('sync',a,{},404);
  assert.equal((await call('sync',b)).peers.length,0);
  now += 21000;
  await call('join',{room:a.room},{},404);
});
test('接受全部 32 种车型，拒绝无效车型、坐标和房间码',async()=>{
  const call = server(), a = await call('create');
  for(const model of Object.keys(cars)) await call('sync',a,{model});
  for(const change of [{model:'toString'},{x:null},{paint:-1},{speed:1000}]) await call('sync',a,change,400);
  await call('join',{room:'<html>'},{},400);
});
test('网页资源交给静态资产服务',async()=>{
  const request = new Request('https://example.com/js/roads.js');
  assert.equal(await worker.fetch(request,{ASSETS:{fetch:r=>r}}),request);
});
