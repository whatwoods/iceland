// 全部设置：默认值、能取的值、老存档换算。页面在 src/shell/settings.js，生效在 main.js 的 applySetting。
export const defaults = {
  // 画面
  quality: 'auto', sharp: 'normal', frameCap: 'max', brightness: 0.5,
  shadows: true, reflection: true, groundCover: true, cloudShadows: true, precipitation: true,
  // 镜头
  camera: 'chase', fov: 0.5, cameraFar: 0.5, shake: 1, lookSpeed: 0.5, lookFlip: false,
  // 驾驶
  difficulty: 'normal', assist: 'easy', gears: 'auto', brakeAssist: true, autoGas: false, guideLine: true,
  // 操作
  touchSteer: 0.5, padSize: 'normal', padFade: 1, lefty: false, tilt: false, tiltSpeed: 0.5, vibrate: false,
  padSteer: 'normal', padDead: 0.25, rumblePower: 1, keys: {},
  // 界面
  unit: 'km', mapTurn: 'car', showMap: true, showGoal: true, showBend: true, showSign: true, showChain: true, showBoard: true, perf: 'off',
  // 声音
  volume: 0.65, engine: 1, tyres: 1, nature: 1, effects: 1, music: 0.55, musicMode: 'coast', recordings: true,
};
const choices = {
  musicMode: ['coast', 'ring'],
  quality: ['auto', 'high', 'mid', 'low'],
  sharp: ['low', 'normal', 'high'],
  frameCap: ['max', '60', '30'],
  camera: ['chase', 'near', 'hood', 'cockpit'],
  difficulty: ['easy', 'normal', 'hard'],
  assist: ['easy', 'normal', 'sport', 'raw'],
  gears: ['auto', 'manual'],
  padSize: ['small', 'normal', 'big'],
  padSteer: ['gentle', 'normal', 'quick'],
  unit: ['km', 'mile'],
  mapTurn: ['car', 'north'],
  perf: ['off', 'simple', 'detail'],
};
/** 能改的键。方向键一直能用，Esc 一直是暂停。 */
export const keyNames = {
  gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', hand: 'Space', up: 'KeyE', down: 'KeyQ',
  rewind: 'KeyR', camera: 'KeyC', rear: 'KeyB', recover: 'KeyT', map: 'KeyM', photo: 'KeyF', pause: 'KeyP',
};
export const keyOf = (settings, act) => settings.keys?.[act] || keyNames[act];
const goodCode = (v) => typeof v === 'string' && /^[A-Za-z0-9]{1,20}$/.test(v) && !/^(Escape|Arrow|Control|Alt|Meta|OS|F\d)/.test(v);
function goodKeys(saved) {
  const out = {}, used = new Set();
  for (const act of Object.keys(keyNames)) if (goodCode(saved?.[act]) && saved[act] !== keyNames[act]) out[act] = saved[act];
  // 两个动作抢同一个键：整份退回默认，免得有动作按不出来。
  for (const act of Object.keys(keyNames)) used.add(out[act] || keyNames[act]);
  return used.size === Object.keys(keyNames).length ? out : {};
}
/** 改一个键；这个键原来管的动作换到让出来的那个键上。 */
export function rebind(settings, act, code) {
  if (!goodCode(code)) return false;
  const was = keyOf(settings, act), other = Object.keys(keyNames).find((k) => k !== act && keyOf(settings, k) === code), keys = { ...settings.keys, [act]: code };
  if (other) keys[other] = was;
  settings.keys = goodKeys(keys);
  return true;
}
export const fresh = () => ({ ...defaults, keys: {} });
/** 逐项看：坏掉的一项退回默认，不拖累整份存档。 */
export function goodSettings(saved) {
  const out = fresh();
  for (const [k, was] of Object.entries(defaults)) {
    const v = saved?.[k];
    if (k === 'keys') out.keys = goodKeys(v);
    else if (choices[k] ? choices[k].includes(v) : typeof was === 'number' ? Number.isFinite(v) && v >= 0 && v <= 1 : typeof v === 'boolean') out[k] = v;
  }
  // 老存档：转向辅助是开关，手柄震动也是。
  if (saved?.assist === undefined && saved?.steeringAssist === false) out.assist = 'normal';
  if (saved?.rumblePower === undefined && saved?.rumble === false) out.rumblePower = 0;
  return out;
}
/** 滑块中间是原样：0 → low 倍，0.5 → 1 倍，1 → high 倍。 */
export const around = (v, low, high) => (v < 0.5 ? low + (1 - low) * v * 2 : 1 + (high - 1) * (v - 0.5) * 2);
export const speedUnit = (settings) => (settings.unit === 'mile' ? [2.236936, '英里/时'] : [3.6, '公里/时']);
