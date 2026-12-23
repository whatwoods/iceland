// 旅人手记：等级、克朗、每日路书、营地时刻与季节、收集统计、徽章、绕岛证书
import { levelOf, levelXP, badges } from '../game/progress.js';
import { h, svg, num, levelRing, iconButton, kr } from './kit.js';

export function journal({ actions, progress, sites, content, percent, back }) {
  const root = h('section.overlay.shell.journal#journal', { hidden: true });
  const page = h('div.page');
  root.append(page);
  document.body.append(root);

  function stat(icon, value, total) {
    return h(
      'div',
      null,
      h('div.v.num', null, value, total ? h('small', null, ' / ' + total) : null),
      h('div.k', { html: svg(icon) }),
    );
  }

  function render() {
    const p = progress(),
      lv = levelOf(p.xp),
      a = levelXP(lv),
      b = levelXP(Math.min(50, lv + 1)),
      camp = actions.camp(),
      all = sites(),
      sights = all.filter((s) => s.kind === 'sight'),
      relics = all.filter((s) => s.kind === 'relic'),
      springs = all.filter((s) => s.kind === 'hotspring'),
      found = (list) => list.filter((s) => p.discoveries.includes(s.id)).length;

    const head = h(
      'header.j-head',
      null,
      iconButton('back', '返回', close),
      h('div.panel.wallet', null, kr(p.money)),
    );

    const hero = h(
      'div.j-level',
      null,
      h('div.big', null, h('span.lv.num', null, String(lv))),
      h(
        'div.xpwrap',
        null,
        h('div.xp', null, h('i', { style: 'width:' + (lv >= 50 ? 100 : ((p.xp - a) * 100) / Math.max(1, b - a)).toFixed(1) + '%' })),
        h('div.xpn.num', null, num(p.xp - a), h('small', null, ' / ' + num(b - a) + ' 经验')),
      ),
    );

    const daily = p.daily?.tasks || [];
    const book = h(
      'div.panel.lava.j-daily',
      null,
      h('div.j-row', null, h('span', { html: svg('book') }), h('b.num.streak', null, h('span', { html: svg('flame') }), String(p.streak))),
      daily.map((t) => {
        const v = Math.max(0, Math.min(t.target, Math.floor(p[t.key] - t.start)));
        return h(
          'div.task' + (t.done ? '.done' : ''),
          null,
          h('span.t', null, t.name),
          h('div.b', null, h('i', { style: 'width:' + ((v * 100) / t.target).toFixed(0) + '%' })),
          h('span.n.num', null, v + ' / ' + t.target + ' ' + t.unit),
          t.done ? h('span.ok', { html: svg('check') }) : null,
        );
      }),
    );

    let campBox = null;
    if (camp) {
      const env = actions.climate(),
        hour = Math.floor(env.hour);
      const slider = h('input', { type: 'range', min: 0, max: 23, step: 1, value: hour, 'aria-label': 'hour' });
      const hourLabel = h('b.num', null, String(hour).padStart(2, '0') + ':00');
      slider.oninput = () => {
        hourLabel.textContent = String(slider.value).padStart(2, '0') + ':00';
        actions.time(+slider.value);
      };
      const seasons = [
        ['summer', 'sun', 1],
        ['autumn', 'leaf', 10],
        ['winter', 'snow', 20],
      ];
      campBox = h(
        'div.panel.j-camp',
        null,
        h('div.j-row', null, h('span.diamond'), h('b', null, camp.name)),
        h('div.hour', null, h('span', { html: svg('sun') }), slider, hourLabel),
        h(
          'div.seg',
          null,
          seasons.map(([s, icon, need]) =>
            h(
              'button' + (env.season === s ? '.on' : ''),
              {
                disabled: lv < need || undefined,
                onclick: () => {
                  try {
                    actions.season(s);
                  } catch {}
                  render();
                },
              },
              h('span', { html: svg(lv < need ? 'lock' : icon) }),
              lv < need ? h('small.num', null, 'Lv.' + need) : null,
            ),
          ),
        ),
      );
    }

    const stats = h(
      'div.j-stats',
      null,
      stat('road', num(p.km)),
      stat('trophy', String(p.won)),
      stat('photo', found(sights), sights.length),
      stat('curve', String(p.roads.length), content().collections.length),
      stat('relic', found(relics), relics.length),
      stat('spring', found(springs), springs.length),
      stat('pin', percent().toFixed(1) + '%'),
      stat('flag', String(Object.keys(p.finishes).length), content().events.length),
      stat('star', String(Object.values(p.best).reduce((s, v) => s + (v.stars || 0), 0)), content().challenges.length * 3),
    );

    const grid = h(
      'div.j-badges',
      null,
      badges.map(([name]) =>
        h('div.badge' + (p.badges.includes(name) ? '.on' : ''), null, h('i', { html: svg('star') }), h('span', null, name)),
      ),
    );

    const cert = p.certificate
      ? h('button.btn.nav.cert', { onclick: () => actions.certificate() }, h('span.shield', null, '1'), h('span', { html: svg('share') }))
      : null;

    page.replaceChildren(head, hero, book, campBox || '', stats, cert || '', grid);
  }

  function open() {
    root.hidden = false;
    render();
    page.scrollTop = 0;
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true;
    if (silent !== true) back();
  }
  return { root, open, close };
}
