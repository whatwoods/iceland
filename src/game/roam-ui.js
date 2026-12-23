// 路遇进行中的小条：在做什么、还差多少。没有路遇时不建也不碰页面。
import { h } from '../shell/kit.js';
import { roamLog } from './roam.js';
import './roam.css';

const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const meters = (m) => (m >= 995 ? [(m / 1000).toFixed(1), '公里'] : [String(Math.round(m / 10) * 10), '米']);
export function roamChip(layer) {
  let el = null, parts = null;
  const put = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  return (c) => {
    if (!c) {
      if (el && !el.hidden) {
        el.hidden = true;
        document.body.classList.remove('roaming');
      }
      return;
    }
    if (!el) {
      if (!layer?.()) return;
      parts = { name: h('span.rm-name'), value: h('b.rm-value.num'), unit: h('small.rm-unit'), side: h('span.rm-side.num'), bar: h('em') };
      el = h('aside.rm-chip', { hidden: true }, parts.name, h('p', null, parts.value, parts.unit), parts.side, h('i', null, parts.bar));
      layer().append(el);
    }
    const [value, unit] = c.unit === '米' && typeof c.value === 'number' ? meters(c.value) : [String(c.value), c.unit || ''];
    put(parts.name, c.name);
    put(parts.value, value);
    put(parts.unit, unit);
    const ahead = c.gap !== undefined && Math.abs(c.gap) >= 3;
    put(parts.side, c.gap !== undefined ? (ahead ? (c.gap > 0 ? '领先 ' : '落后 ') + Math.round(Math.abs(c.gap)) + ' 米' : '并排') : c.clock !== undefined ? clock(c.clock) : c.side !== undefined ? meters(c.side).join(' ') : '');
    parts.side.hidden = !parts.side.textContent;
    el.classList.toggle('late', !!c.bad || c.gap < -3 || c.clock === 0);
    parts.bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, c.k ?? 0)).toFixed(3) + ')';
    if (el.hidden) document.body.classList.add('roaming');
    el.hidden = false;
  };
}
/** 护照“旅途”里的一行；一次都没碰上过就不占地方。 */
export function roamRow(p) {
  const list = roamLog(p);
  if (!list) return [];
  return [h('h3', null, '路上碰见　', h('span.num', null, list.filter((k) => k.done).length + '/' + list.length)),
    h('div.rm-log', null, list.map((k) => h('span' + (k.done ? '.on' : ''), null, k.name, k.done ? h('b.num', null, k.verb + ' ' + k.done) : '')))];
}
