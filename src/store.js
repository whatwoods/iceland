import { newProgress } from './game/progress.js';
import { cars } from './drivetrain.js';
import { fresh as freshSettings, goodSettings } from './settings.js';
import { adopt, restoreGarage } from './game/career.js';
import { toy, toyCloud } from './platform/toy.js';
const cloud = toyCloud('ring');
/** 离开、暂停、结算时叫一次：B 站云存档只在这些时候写。 */
let localMessage='', cloudMessage='';
export const saveWarning = () => localMessage || cloudMessage;
export async function flushSave() {
  const ok=await cloud.flush();
  if(ok===false)cloudMessage='云存档同步未完成';
  else if(ok)cloudMessage='';
  if(ok!==undefined)status(saveWarning());
}
const mem = {};
export const getItem = (key) => mem[key];
export const setItem = (key, value) => {
  mem[key] = value;
};
const key = 'iceland.ring.m1';
export function fresh(count) {
  return {
    version: 3,
    progress: newProgress(),
    at: null,
    car: 'D',
    settings: freshSettings(),
    visited: btoa('\0'.repeat(Math.ceil(count / 8))),
  };
}
let data,
  platform,
  local = false,
  pending = null,
  writing = null,
  lastWritten = null,
  unread = false;
export function validate(obj, count) {
  if (!obj || ![1,3].includes(obj.version) || !Object.prototype.hasOwnProperty.call(cars,obj.car)) throw Error('存档车辆或版本无效');
  if (
    obj.at !== null &&
    (!Array.isArray(obj.at) ||
      obj.at.length !== 3 ||
      !obj.at.every(Number.isFinite) ||
      obj.at[0] < 62 ||
      obj.at[0] > 68 ||
      obj.at[1] < -26 ||
      obj.at[1] > -12)
  )
    throw Error('存档位置无效');
  if (typeof obj.visited !== 'string' || atob(obj.visited).length !== Math.ceil(count / 8))
    throw Error('存档道路位图无效');
  const settings = goodSettings(obj.settings);
  // 只有 v1 没有车库，才从当前车推断所有权。v3 可能在开场或本周单子里借了车。
  const progress = obj.version === 1 ? newProgress(obj.car) : Object.assign(newProgress(), obj.progress);
  if (!obj.progress?.career) {
    progress.career = {};
    adopt(progress);
  }
  if (obj.version === 1) progress.legacyVisited = obj.visited;
  if (typeof progress.coverage !== 'string' || !Array.isArray(progress.owned) || !Number.isFinite(progress.money) || progress.money < 0 || !Number.isFinite(progress.xp) || progress.xp < 0) throw Error('存档成长数据无效');
  restoreGarage(progress);
  const car = progress.owned.includes(obj.car) ? obj.car : progress.owned.find((id) => cars[id]) || 'D';
  return { version: 3, progress, car, at: obj.at?.slice() || null, settings, visited: obj.visited };
}
/** 玩家主动读入或清空存档后，重新允许写入。 */
export function trustSave() {
  unread = false;
  localMessage='';
}
export function writeSave(obj) {
  data = obj;
  return persist();
}
export function clientVersion() {
  const x = window.xhs;
  const version = (l) => Math.floor(Number(l?.miniToolEnv?.buildVersion || 0) / 1000);
  const now = version(x?.launchOptions);
  return now || !x?.miniTool?.getLaunchOptions
    ? Promise.resolve(now)
    : Promise.resolve()
        .then(() => x.miniTool.getLaunchOptions())
        .then(version, () => 0);
}
function status(message) {
  if(message==='存档读取失败'||message==='存档写入失败')localMessage=message;
  window.dispatchEvent(new CustomEvent('storage-status', { detail: message }));
}
// 读不懂旧存档时这一局不再写：旧的那份留着，不能被空档盖掉。
export function persist() {
  if (unread) return;
  const value = JSON.stringify(data);
  if (value === lastWritten && pending === null && !writing) return;
  if (local) {
    try {
      const at = Date.now();
      if (toy()) cloud.write(value, at);
      localStorage.setItem(key, value);
      if (toy()) localStorage.setItem(key + '.at', String(at));
      if (localMessage) {
        localMessage='';
        status(saveWarning());
      }
      lastWritten = value;
    } catch {
      status('存档写入失败');
    }
    return;
  }
  if (!platform) return;
  pending = value;
  if (!writing)
    writing = Promise.resolve().then(async () => {
      while (pending !== null) {
        const next = pending;
        pending = null;
        try {
          const res = await platform.setStorage({ key, data: next });
          if (res?.errMsg && res.errMsg !== 'setStorage:ok') throw Error();
          lastWritten = next;
        } catch {
          lastWritten = null;
          status('存档写入失败');
        }
      }
      writing = null;
    });
  return writing;
}

export async function initStore(count) {
  const mt = window.xhs?.miniTool,
    version = await clientVersion();
  local = !window.xhs || (version > 0 && version < 9460);
  data = fresh(count);
  try {
    let raw, empty = false;
    if (local) {
      // 分开校验本机和云端。断网继续用本机，单侧损坏仍可从另一侧恢复。
      let unavailable=false, bad=false, raw=null, stamp=0, far=null, here=null, there=null;
      const parse = value=>{
        try { return validate(JSON.parse(value),count); }
        catch { bad=true; return null; }
      };
      try {
        raw=localStorage.getItem(key);
        const t=Number(localStorage.getItem(key+'.at'));
        if(Number.isSafeInteger(t) && t>=0)stamp=t;
      } catch { bad=true; }
      if(raw!==null)here=parse(raw);
      if(toy()) {
        try { far=await cloud.read(); }
        catch { unavailable=true; cloudMessage='云存档暂不可用'; }
        if(far)there=parse(far.value);
      }
      if(there && (!here || far.at>stamp)) {
        data=there;
        // 读回的云档立即落地，没开车就重启也能离线继续。
        try {
          localStorage.setItem(key,JSON.stringify(data));
          localStorage.setItem(key+'.at',String(far.at));
        } catch { status('存档写入失败'); }
      } else if(here) data=here;
      else if(bad) throw Error('存档读取失败');
      else if(!unavailable)return { ...data, firstVisit:true };
      return data;
    }
    if (mt?.getStorageInfo && mt.getStorage && mt.setStorage) {
      const info = await mt.getStorageInfo();
      if (info.keys.includes(key)) raw = (await mt.getStorage({ key })).data;
      else empty = true;
      platform = mt;
    }
    if (raw) data = validate(JSON.parse(raw), count);
    // 只把确认无存档的状态交给本次启动，存档自身不增加字段。
    else if (empty && raw == null) return { ...data, firstVisit: true };
  } catch (error) {
    console.warn(error);
    unread = true;
    status('存档读取失败');
  }
  return data;
}
