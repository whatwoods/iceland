// 开着车攒熟练：右上到左下都有人占了，这条小签在画面底边中间露一下就走。
import { cars } from '../drivetrain.js';
import { bond, nextNode } from '../game/mastery.js';
import { h, num, svg } from './kit.js';

export function bondTag() {
  const fill = h('em'), gain = h('b.num'), who = h('span'), tag = h('div#bond', { hidden: true }, h('i', { html: svg('star') }), who, gain, h('u', null, fill));
  const extra = h('div#bond-pay', { hidden: true });
  document.querySelector('#journey').append(tag, extra);
  let timer = 0, payTimer = 0;
  return {
    gain(p, id, n, ready) {
      // 没开营地、正在比赛时，不催人去点天赋。
      ready &&= p.intro >= 5 && !document.body.classList.contains('racing');
      const next = nextNode(p, id);
      who.textContent = ready ? '能点天赋了，回营地' : cars[id].name;
      gain.textContent = '+' + n;
      fill.style.width = (next ? Math.min(1, bond(p, id).points / next.cost) * 100 : 100) + '%';
      tag.classList.toggle('ready', ready);
      tag.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => (tag.hidden = true), ready ? 4500 : 2200);
    },
    pay(money, why) {
      if (!money) return;
      extra.replaceChildren(h('span', null, why), h('b.num', null, '+' + num(money)));
      extra.hidden = false;
      clearTimeout(payTimer);
      payTimer = setTimeout(() => (extra.hidden = true), 3200);
    },
  };
}
