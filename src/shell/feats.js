// 成就的两处界面：护照里的成就页，和路上拿到时那一下。规则都在 game/feats.js。
import { close, coatFrom, done, feats, featOf, grand, groups, hasTitle, howOf, looked, metal, prizeOf, secret, speech, tally, tierOf, titleOf, titles, toward, visible, wearTitle } from '../game/feats.js';
import { liveryOf } from '../game/liveries.js';
import { featArt, snowArt } from '../ui/feat-icons.js';
import { h, num } from './kit.js';
import { swatch } from './wheel.js';
import './feats.css';

const kindOf = (f, tier) => (!tier ? 'off' : f.steps.length === 1 ? 'one' : 't' + metal(f, tier));
const tierName = ['', '铜', '银', '金'];
const amount = (v, unit) => (v >= 1e5 ? Math.floor(v / 1000) / 10 + '万' : unit === '公里' && v < 100 ? String(Math.floor(v * 10) / 10) : num(Math.floor(v)));

/** 成就页。slab 是护照左边那块，box 放右边。 */
export function featPage({ progress, slab, box, save, chime }) {
  let group = 'near', picked = null, fresh = [], timer = 0;
  const nav = h('nav.ft-nav'), wall = h('div.ft-wall');
  box.append(nav, wall);

  const listOf = (p, key) => {
    const mine = feats.filter((f) => visible(p, f) && (key === 'near' || f.group === key));
    if (key !== 'near') return mine;
    const lately = p.feats.last.map((id) => featOf[id]).filter(Boolean);
    return [...new Set([...close(p, 8), ...lately])].slice(0, 16);
  };
  const pips = (p, f) => h('span.ft-pips', null, f.steps.map((_, i) => h('i' + (tierOf(p, f) > i ? '.' + (f.steps.length === 1 ? 'one' : 't' + (i + 1)) : ''))));
  function card(p, f) {
    const tier = tierOf(p, f), hid = secret(p, f), full = done(p, f), way = hid ? null : toward(p, f);
    return h('button.ft-card' + (tier ? '.got' : '') + (full ? '.full' : '') + (hid ? '.hid' : '') + (picked === f.id ? '.pick' : ''),
      { 'aria-label': hid ? '还没找到的传说' : f.name, onclick: () => { picked = f.id; draw(); } },
      h('span.ft-pic', { html: hid ? snowArt() : featArt(f.id, kindOf(f, tier)) }),
      h('b', null, hid ? '传说' : f.name),
      hid ? h('p', null, f.hint) : full ? pips(p, f) : h('i.ft-bar', null, h('em', { style: 'width:' + (way.k * 100).toFixed(1) + '%' })),
      fresh.includes(f.id) ? h('u', null, '新') : null);
  }
  function titleRow(p, f) {
    const own = hasTitle(p, f), on = p.feats.title === f.id && own, i = f.steps.length - 1;
    return h('button.ft-title' + (own ? '.own' : '') + (on ? '.on' : ''),
      { onclick: () => { picked = f.id; if (own) { wearTitle(p, on ? '' : f.id); chime('click'); save(); } draw(); } },
      h('b', null, f.title), h('span', null, own ? (on ? '戴着' : '戴上') : howOf(f, i)));
  }
  function draw() {
    const p = progress(), at = wall.scrollLeft, down = wall.scrollTop, all = tally(p);
    const chips = [['near', '快拿到'], ...groups, ['title', '称号']];
    nav.replaceChildren(...chips.map(([key, name]) => {
      const n = key === 'near' || key === 'title' ? null : tally(p, key);
      return h('button' + (group === key ? '.on' : ''), { onclick: () => { group = key; picked = null; wall.scrollLeft = wall.scrollTop = 0; draw(); nav.querySelector('.on').scrollIntoView({ block: 'nearest', inline: 'center' }); } }, name, n ? h('small.num', null, n.got + '/' + n.all) : null);
    }));
    wall.classList.toggle('names', group === 'title');
    if (group === 'title') {
      const list = titles.filter((f) => visible(p, f) && !secret(p, f)).sort((a, b) => hasTitle(p, b) - hasTitle(p, a));
      if (!picked) picked = (hasTitle(p, featOf[p.feats.title]) && p.feats.title) || list[0].id;
      wall.replaceChildren(...list.map((f) => titleRow(p, f)));
    } else {
      const list = listOf(p, group);
      if (!picked || !list.some((f) => f.id === picked)) picked = (list.find((f) => !done(p, f) && !secret(p, f)) || list[0] || feats[0]).id;
      wall.replaceChildren(...list.map((f) => card(p, f)));
    }
    wall.scrollLeft = at;
    wall.scrollTop = down;
    detail(p, featOf[picked], all);
  }
  function detail(p, f, all) {
    const tier = tierOf(p, f), hid = secret(p, f), full = done(p, f), head = h('div.pp-count', null, h('strong.num', null, String(all.got)), h('span', null, '/' + all.all + ' 枚'));
    if (hid) return slab.replaceChildren(head, h('div.ft-big', { html: snowArt() }), h('h2', null, '传说'), h('p.says', null, f.hint), h('p.ft-say', null, '碰上了才知道'));
    const way = toward(p, f), v = prizeOf(f, way.i), coat = v.coat && liveryOf(v.coat);
    const worn = titleOf(p) && p.feats.title === f.id;
    slab.replaceChildren(...[
      head,
      h('div.ft-big', { html: featArt(f.id, kindOf(f, tier)) }),
      h('h2', null, f.name, f.steps.length > 1 && tier ? h('small.ft-tier.t' + tier, null, tierName[tier]) : null),
      h('p.says', null, howOf(f, way.i)),
      full ? h('p.ft-say', null, f.say) : f.unit || f.steps[0] > 1
        ? h('div.pp-bar', null, h('i', null, h('em', { style: 'width:' + (way.k * 100).toFixed(1) + '%' })), h('b.num', null, amount(way.have, f.unit) + ' / ' + amount(way.want, '')), h('span', null, f.unit || ''))
        : null,
      h('p.prize', null, h('small', null, full ? '已领' : f.steps.length > 1 ? tierName[way.i + 1] + '奖' : '奖励'), v.money ? num(v.money) + ' 克朗' : v.xp + ' 经验'),
      v.title || coat ? h('p.ft-more', null, v.title ? h('span', null, h('small', null, '称号'), v.title) : null, coat ? h('span', null, h('small', null, '涂装'), swatch(coat), coat.name) : null) : null,
      hasTitle(p, f) ? h('footer', null, h('button.go', { onclick: () => { wearTitle(p, worn ? '' : f.id); chime('click'); save(); draw(); } }, worn ? '摘下称号' : '戴上称号')) : null,
    ].filter(Boolean));
  }
  return {
    /** 打开这一页：红点就此消掉，这次看的时候还标着「新」。 */
    open() {
      const p = progress();
      if (p.feats.fresh.length) { fresh = [...p.feats.fresh]; looked(p); }
      draw();
    },
    reset() { group = 'near'; picked = null; fresh = []; clearTimeout(timer); wall.scrollLeft = wall.scrollTop = 0; },
    badge: () => progress().feats?.fresh?.length || 0,
  };
}

/** 车库涂装页用：还没拿到的成就涂装，给 { 怎么拿, 进度 }。 */
export function coatNeeds(p, id) {
  const f = coatFrom(id);
  if (!f || !p.feats?.got) return null;
  const i = f.steps.length - 1, have = Math.min(f.steps[i], f.now(p, i) || 0);
  return { how: howOf(f, i), at: f.steps[i] > 1 ? amount(have, f.unit) + ' / ' + amount(f.steps[i], '') : '' };
}

/** 路上拿到时那一下。排在 notices 的队里；普通的贴左下，隆重的在天上横着一条。 */
export function featTag({ progress, chime, say }) {
  const box = h('div#feat', { hidden: true, 'aria-live': 'polite' });
  document.querySelector('#journey').append(box);
  let queued = false, now = null;
  function look(on) {
    if (!on) {
      box.hidden = true;
      return;
    }
    // 被页面打断过的那条接着说；说完整的才算完。
    now = speech(progress()) || now;
    queued = false;
    if (!now) return;
    const { items, money, big } = now, [{ f, tier }] = items, v = prizeOf(f, tier - 1), coat = v.coat && liveryOf(v.coat), rest = items.length - 1;
    box.className = (big ? 'big' : 'small') + ' ' + kindOf(f, tier);
    box.replaceChildren(
      h('span.ft-pic', { html: featArt(f.id, kindOf(f, tier)) }),
      h('div.ft-word', null,
        h('small', null, f.hint ? '传说' : f.steps.length > 1 ? tierName[tier] + '成就' : '成就'),
        h('b', null, f.name),
        h('span', null, rest ? '另外还有 ' + rest + ' 枚' : big ? f.say : howOf(f, tier - 1))),
      h('div.ft-gain', null,
        money ? h('strong.num', null, '+' + num(money)) : null,
        v.title ? h('span', null, '称号 ', h('b', null, v.title)) : null,
        coat ? h('span', null, swatch(coat), h('b', null, coat.name)) : null));
    box.hidden = false;
    if (big) chime('finish');
    chime('medal', metal(f, tier), big ? 0.5 : 0);
  }
  return {
    /** 每秒问一次：有新的就排一条；老存档补上的只说一句总数。 */
    tell() {
      const s = progress().feats;
      if (s.late) {
        say('补上了 ' + s.late + ' 枚成就', '以前做到的都算，护照里能看', 4);
        delete s.late;
      }
      if (s.wait.length && !queued) {
        queued = true;
        say('成就', '', s.wait.some((w) => featOf[w.id] && grand(featOf[w.id], w.tier)) ? 5.5 : 3.6, look);
      }
    },
  };
}
