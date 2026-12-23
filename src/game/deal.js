// 由种子推出来的随机：同一个种子谁算、哪天算都一样。
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
/** 每叫一次给一个 0–1 的数。 */
export function dice(text) {
  let s = hash(text);
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(list, next) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
/** 第 i 次发哪一张：n 张发完一轮再洗，轮与轮之间不挨着重复。 */
export function deal(i, n, salt) {
  if (n < 2) return 0;
  const round = Math.floor(i / n), all = Array.from({ length: n }, (_, k) => k);
  const deck = (r) => shuffle(all, dice(salt + r));
  const now = deck(round);
  if (n > 2 && now[0] === deck(round - 1)[n - 1]) [now[0], now[1]] = [now[1], now[0]];
  return now[i - round * n];
}
