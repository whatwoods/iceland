export const challengeNames = { speed: '测速点', zone: '区间测速', drift: '漂移段', jump: '飞跃点' };
const tiers = ['一星', '二星', '三星'];
const stars = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

// 档案一律保留米、公里每小时和一位小数；只换算展示值。
function scale(type, mile) {
  if (type === 'drift') return [1, '分'];
  if (type === 'jump') return mile ? [1 / .3048, '英尺'] : [1, '米'];
  return mile ? [1 / 1.609344, ' mph'] : [1, ' km/h'];
}
const num = (n) => Math.round(n * 10) / 10;
const meters = (n, mile) => mile ? Math.round(n / .3048) + ' 英尺' : Math.round(n) + ' 米';

export function challengeResult(c, score, n, old, money, mile) {
  const [k, unit] = scale(c.type, mile), name = stars(n) + '  ' + num(score * k) + unit;
  let gap;
  const previous = old?.score ?? old?.value;
  // 显示的英里差值取两个读数之差，避免 68.4 与 55.9 相减却报 12.4。
  const delta = (goal) => num(Math.max(.1, Math.abs(num(goal * k) - num(score * k))));
  if (score > previous) gap = '新纪录 +' + delta(previous);
  else if (old?.stars === 3 && Number.isFinite(previous)) gap = score === previous ? '追平纪录' : '距纪录 ' + delta(previous);
  else if (n < 3) gap = '距' + tiers[n] + ' ' + delta(c.stars[n]);
  else gap = '拿满三星';
  const reward = money ? '+' + money + ' 克朗' : '';
  return { name: challengeNames[c.type] + '  ' + name, text: [gap, reward].filter(Boolean).join(' · ') };
}

/** 计分只借用自由驾驶的「下一步」位置，不改导航、护照或挑战目标。 */
export function challengeMeter(c, best, run, distance, mile, weekly = 0) {
  const [k, unit] = scale(c.type, mile), n = best?.stars || 0;
  const previous = best?.score ?? best?.value, next = weekly ? weekly - 1 : Math.max(n, run?.tier || 0);
  const target = next >= 3 && Number.isFinite(previous)
    ? '纪录 ' + num(previous * k)
    : tiers[Math.min(2, next)] + ' ' + num(c.stars[Math.min(2, next)] * k);
  let text;
  if (!run) text = '前方 ' + meters(distance, mile) + (c.length ? ' · ' + meters(c.length, mile) + ' 路段' : '');
  else if (run.stopped > 2) text = '已停车 · ' + Math.ceil(6 - run.stopped) + ' 秒后退出';
  else if (run.lost) text = '驶回挑战路段';
  else if (c.type === 'jump') text = '飞跃 ' + num(run.air * k) + unit;
  else {
    const value = c.type === 'zone' ? '均速 ' + num(Math.max(0, run.progress - run.begin) * 3.6 * k / Math.max(.01, run.time)) : num(run.score) + unit;
    text = value + ' · 剩 ' + meters(Math.max(0, run.length - run.progress), mile);
  }
  return { name: (weekly ? '本周' : '') + challengeNames[c.type] + ' · ' + target + unit, text };
}
