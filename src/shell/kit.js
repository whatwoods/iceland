// 外壳界面共用的小工具：建元素、线性图标、车级、奖牌、等级环
import { levelOf, levelXP } from '../game/progress.js';

export const paths = {
  back: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  close: 'M6 6l12 12M18 6 6 18',
  speed: 'M4 16a8 8 0 1 1 16 0M12 16l4-5',
  bolt: 'M13 3 4 14h7l-1 7 9-11h-7z',
  curve: 'M4 20c4-2 4-8 8-8s4-6 8-8',
  rough: 'M3 20l5-9 4 5 3-4 6 8z',
  water: 'M3 15c2-2 4 2 6 0s4 2 6 0 4 2 6 0M3 19c2-2 4 2 6 0s4 2 6 0 4 2 6 0M12 3l3 5a3 3 0 1 1-6 0z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  pin: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5',
  camp: 'M12 3 21 12 12 21 3 12z',
  nav: 'M3 11 21 3l-8 18-2-8z',
  warp: 'M13 3 4 14h7l-1 7 9-11h-7z',
  check: 'm5 12 5 5 9-10',
  paint: 'M7 21a4 4 0 0 1-4-4c0-3 4-4 4-8l8 8c-4 0-5 4-8 4zM14 4l6 6-4 4-6-6z',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.1-.4-.4-2.1z',
  gauge: 'M4 16a8 8 0 1 1 16 0M8 16h8',
  tyre: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8',
  lift: 'M4 18h16M7 18v-5h10v5M12 3v7M9 6l3-3 3 3',
  engine: 'M4 9h3l2-3h6v3h3v8h-3v2H8l-2-3H4z',
  stripe: 'M4 20 14 4M9 20 19 4',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  leaf: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15zM5 19l7-7',
  snow: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2',
  flame: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-6 6-6 9-1-1-2-2-2-4-1 2-1 4-1 7 0 4 3 7 7 7z',
  road: 'M4 20 10 4h4l6 16M12 8v2M12 13v2',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  trophy: 'M7 4h10v4a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6',
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9a1 1 0 1 0 0 .01',
  relic: 'M4 16l2-5h12l2 5v3H4zM7 11l1.5-4h7L17 11M8 19v1M16 19v1',
  spring: 'M8 4c-1 2 1 3 0 5M12 4c-1 2 1 3 0 5M16 4c-1 2 1 3 0 5M4 14h16c0 4-3 6-8 6s-8-2-8-6z',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
  share: 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6',
  book: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M8 14l2.5 2.5L16 12',
  car: 'M4 16l2-5h12l2 5v3H4zM7 11l1.5-4h7L17 11',
  ring: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l3 2',
  rotate: 'M4 12a8 8 0 1 0 3-6.3M4 4v5h5',
};

export function svg(name, cls = 'ico') {
  return '<svg class="' + cls + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
}

// h('div.panel.lava', {onclick}, 子节点…)
export function h(tag, props, ...kids) {
  const [base, id] = tag.split('#');
  const [name, ...classes] = base.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (id) el.id = id;
  if (props)
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el[k] = v;
      else if (k === 'style') el.style.cssText = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

export const num = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, '\u00a0');

export function clock(s) {
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') + '.' + (Math.floor(s * 10) % 10);
}

export function grade(g) {
  return h('span.cls.' + g.toLowerCase(), null, g);
}

export function medal(kind, big) {
  return h('i.medal.' + kind + (big ? '.big' : ''));
}

// 等级环：用强调色按本级经验进度画
export function levelRing(xp, size = 36) {
  const lv = levelOf(xp),
    a = levelXP(lv),
    b = levelXP(Math.min(50, lv + 1)),
    k = lv >= 50 ? 1 : (xp - a) / Math.max(1, b - a);
  const el = h('div.ring', { style: 'width:' + size / 10 + 'rem;height:' + size / 10 + 'rem' }, h('span.num', null, String(lv)));
  el.style.background = 'conic-gradient(var(--y) 0 ' + (k * 100).toFixed(1) + '%,var(--faint) 0 100%)';
  return el;
}

export function iconButton(name, label, onclick, cls = '') {
  return h('button.icon-btn' + cls, { 'aria-label': label, onclick, html: svg(name) });
}

export function kr(money) {
  return h('span.kr.num', null, num(money), h('small', null, '克朗'));
}
