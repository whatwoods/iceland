// 极光之夜的亮度条：现在平均多少，下一块牌的线在哪。数字在 race.js 的 GLOW。
import { h, medal } from '../shell/kit.js';
import { GLOW } from './race.js';
import './aurora.css';
const FULL = 0.35, kinds = ['s', 'g'], names = ['银牌', '金牌'];
const pct = (v) => Math.floor(v * 100 + 1e-6) + '%';
/** 赛事详情里三块牌的线；不是极光返回空。 */
export const tiersOf = (e) => (e.special === 'aurora' ? [pct(GLOW[1]), pct(GLOW[0]), '跑完'] : null);
/** 赛事卡上金牌要什么：极光写亮度，别的场返回空。 */
export const goldOf = (e) => (e.special === 'aurora' ? pct(GLOW[1]) : '');
export function glowBar() {
  const now = h('b.num'), fill = h('em'), next = h('span');
  const marks = GLOW.map((v, i) => h('i.' + kinds[i], { style: 'left:' + ((v / FULL) * 100).toFixed(1) + '%' }));
  const root = h('section#glow', { hidden: true }, h('small', null, '亮度'), now, h('div.rail', null, h('div.fill', null, fill), marks), next);
  let shown = '', got = -1;
  function tick(r) {
    root.hidden = r?.event.special !== 'aurora' || r.phase !== 'running';
    if (root.hidden) return void (got = -1);
    const v = r.glow, n = GLOW.filter((k) => v >= k).length, text = pct(v);
    // 连段把天点亮的时候，条也跟着亮。
    root.classList.toggle('hot', r.brightness > v + 0.01);
    if (text !== shown) {
      now.textContent = shown = text;
      fill.style.transform = 'scaleX(' + Math.min(1, v / FULL).toFixed(3) + ')';
    }
    if (n === got) return;
    got = n;
    marks.forEach((m, i) => m.classList.toggle('on', i < n));
    next.replaceChildren(medal(kinds[Math.min(n, 1)]), n < 2 ? names[n] + ' ' + pct(GLOW[n]) : '保住');
  }
  return { root, tick };
}
