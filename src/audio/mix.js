// 总线和主要层的音量。增益是线性倍数，每拍现读，改了立刻生效。
export const MIX = {
  master: 0.6, drive: 0.6, engine: 1, chassis: 1, motor: 0.5, near: 1,
  room: { drive: 0.8, menu: 0.45, quiet: 0 }, ui: 0.6,
  music: 0.36, musicRace: 0.501187,
  weather: 0.19, rainHi: 0.079, rainLo: 0.42, sand: 0.39, snow: 0.34,
  surf: 0.22, foam: 0.079, stream: 0.23, fall: 0.37, prop: 0.23, tunnel: 0.39, pass: 0.53, splash: 0.68,
};
