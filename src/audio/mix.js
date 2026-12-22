// 全部音量在这张表里。增益是线性倍数，每拍现读，改了立刻生效。
export const MIX = {
  master: 0.6, drive: 0.6, engine: 1, chassis: 1, motor: 0.5, near: 1,
  room: { drive: 0.8, menu: 0.45, quiet: 0 }, ui: 0.6,
  music: 0.36, musicRace: 0.501187,
  weather: 0.16, rainHi: 0.05, rainLo: 0.09, sand: 0.06, snow: 0.02,
  surf: 0.16, foam: 0.16, stream: 0.15, fall: 0.2, prop: 0.23, tunnel: 0.5, pass: 0.22, splash: 0.3,
};
