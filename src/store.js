import { newProgress } from './game/progress.js';
import { cars } from './drivetrain.js';
import { adopt } from './game/career.js';
import { toy, toyCloud } from './platform/toy.js';
const cloud = toyCloud('ring');
/** 离开、暂停、结算时叫一次：B 站云存档只在这些时候写。 */
export const flushSave = () => cloud.flush();
const mem = {};
export const getItem = (key) => mem[key];
export const setItem = (key, value) => {
  mem[key] = value;
};
const key = 'iceland.ring.m1',
  defaults = {
    quality: 'auto',
    difficulty: 'normal',
    camera: 'chase',
    steeringAssist: true,
    brakeAssist: true,
    autoGas: false,
    tilt: false,
    volume: 0.65,
    music: 0.55,
    padSteer: 'normal',
    rumble: true,
    vibrate: false,
  };
const choices = {
  quality: ['auto', 'high', 'mid', 'low'],
  difficulty: ['easy', 'normal', 'hard'],
  camera: ['chase', 'near', 'hood', 'cockpit'],
  padSteer: ['gentle', 'normal', 'quick'],
};
// 设置逐项看：坏掉的一项退回默认，不拖累整份存档。
function goodSettings(saved) {
  const out = { ...defaults };
  for (const [k, was] of Object.entries(defaults)) {
    const v = saved?.[k];
    if (choices[k] ? choices[k].includes(v) : typeof was === 'number' ? Number.isFinite(v) && v >= 0 && v <= 1 : typeof v === typeof was) out[k] = v;
  }
  return out;
}
export function fresh(count) {
  return {
    version: 3,
    progress: newProgress(),
    at: null,
    car: 'D',
    settings: { ...defaults },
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
  const progress = Object.assign(newProgress(obj.car), obj.version === 3 ? obj.progress : {});
  if (!obj.progress?.career) adopt(progress);
  if(obj.version===1)progress.legacyVisited=obj.visited;
  if (typeof progress.coverage !== 'string' || !Array.isArray(progress.owned) || !Number.isFinite(progress.money) || progress.money < 0 || !Number.isFinite(progress.xp) || progress.xp < 0) throw Error('存档成长数据无效');
  return { version: 3, progress, car: obj.car, at: obj.at?.slice() || null, settings, visited: obj.visited };
}
/** 玩家主动读入或清空存档后，重新允许写入。 */
export function trustSave() {
  unread = false;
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
      if (toy()) {
        cloud.write(value, at);
        localStorage.setItem(key + '.at', at);
      }
      localStorage.setItem(key, value);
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
    let raw;
    if (local) {
      raw = localStorage.getItem(key);
      // 云端那份更新，或者本机没有，就用云端的。读不到云端照用本机。
      const far = toy() && (await cloud.read().catch(() => null));
      if (far && (!raw || far.at > Number(localStorage.getItem(key + '.at') || 0))) raw = far.value;
    }
    else if (mt?.getStorageInfo && mt.getStorage && mt.setStorage) {
      const info = await mt.getStorageInfo();
      if (info.keys.includes(key)) raw = (await mt.getStorage({ key })).data;
      platform = mt;
    }
    if (raw) data = validate(JSON.parse(raw), count);
  } catch (error) {
    console.warn(error);
    unread = true;
    status('存档读取失败');
  }
  return data;
}
