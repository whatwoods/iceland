import manifest from '../generated/manifest.js';
export function driveMenus({ $, icon, options, settings, changeSetting, show, shell, journey }) {
  // 分段按钮、开关和音量条使用同一份设置。
  for (const [key, name, choices] of options) {
    const row = document.createElement('div');
    row.className = 'opt' + (Array.isArray(choices) ? ' wide' : '');
    row.dataset.key = key;
    const label = document.createElement('span');
    label.textContent = name;
    row.append(label);
    if (typeof choices === 'function') {
      const b = document.createElement('button');
      b.className = 'btn ghost';
      b.textContent = '再看一次';
      b.onclick = choices;
      row.append(b);
    } else if (choices) {
      const seg = document.createElement('div');
      seg.className = 'seg';
      for (const [value, text] of choices) {
        const b = document.createElement('button');
        b.textContent = text;
        b.dataset.value = value;
        b.onclick = () => {
          changeSetting(key, value);
          sync();
        };
        seg.append(b);
      }
      row.append(seg);
    } else if (key === 'volume' || key === 'music') {
      const el = document.createElement('input');
      el.type = 'range';
      el.min = 0;
      el.max = 1;
      el.step = 0.01;
      el.id = 'setting-' + key;
      el.oninput = () => changeSetting(key, Number(el.value));
      row.append(el);
    } else {
      const b = document.createElement('button');
      b.className = 'toggle';
      b.setAttribute('role', 'switch');
      b.onclick = () => {
        changeSetting(key, !settings()[key]);
        sync();
      };
      row.append(b);
    }
    $('#options').append(row);
  }
  function sync() {
    for (const row of document.querySelectorAll('#options .opt')) {
      const key = row.dataset.key,
        value = settings()[key];
      for (const b of row.querySelectorAll('.seg button')) b.classList.toggle('on', b.dataset.value === value);
      const t = row.querySelector('.toggle');
      if (t) t.setAttribute('aria-checked', value ? 'true' : 'false');
      const r = row.querySelector('input');
      if (r) r.value = value ?? 0.55;
    }
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].some(Boolean) : false;
    for (const row of document.querySelectorAll('#options .opt')) {
      if (['padSteer', 'rumble'].includes(row.dataset.key)) row.hidden = !pads;
      if (['tilt', 'vibrate', 'autoGas'].includes(row.dataset.key)) row.hidden = !navigator.maxTouchPoints;
      if (row.dataset.key === 'opening') row.hidden = !!journey()?.race;
    }
    $('.gas').hidden = settings().autoGas;
    $('.pedals').classList.toggle('auto', !!settings().autoGas);
  }
  // 暂停页的格子：赛事和公路之旅里换成重来、回到路上、退出。
  sync.tiles = (run) => {
    const list = run.restart
      ? [['drive', '继续'], ['restart', '重来'], ['recover', '回到路上'], ['leave', '退出']]
      : [['drive', '继续'], ['map', '地图'], ['garage', '车库'], ['book', '手记'], ['album', '相册'], ['recover', '回到路上']];
    $('.tiles').classList.toggle('free', !run.restart);
    $('.tiles').replaceChildren(...list.map(([k, title]) => {
      const b = document.createElement('button');
      b.className = 'tile' + (k === 'drive' ? ' go' : '');
      b.innerHTML = icon(k);
      b.append(title);
      b.onclick = () => (run[k] ? run[k]() : k === 'book' ? shell.open('journal') : k === 'garage' || k === 'album' ? shell.open(k) : show(k));
      return b;
    }));
  };
  // 左边的色块：平时写在哪儿，比赛里写第几名。
  sync.pause = (car, fillSign) => {
    const slab = $('.slab'), [isle, ref, name, note] = slab.children, [shore, dot] = isle.children, race = journey()?.race;
    if (race) {
      ref.textContent = race.event.class + ' 级';
      name.textContent = '第 ' + race.rank;
      note.textContent = race.event.name;
    } else {
      const hit = fillSign({ querySelector: (q) => (q === '.shield' ? ref : name) }, car);
      note.textContent = hit ? '已走遍全岛 ' + (journey()?.percent || 0).toFixed(1) + '%' : '路外';
    }
    // 全岛轮廓，点出自己在哪儿。
    if (!shore.getAttribute('d')) shore.setAttribute('d', $('#outline').getAttribute('d'));
    const [west, , , north] = manifest.bounds;
    dot.setAttribute('cx', (car.x - west) / 800);
    dot.setAttribute('cy', (north - car.y) / 800);
    name.classList.toggle('long', name.textContent.length > 8);
  };
  const foot = [
    ['settings', '设置', 'pause-settings', () => show('settings')],
    ['camera', '拍照', 'pause-photo', () => shell.open('photo')],
    ['home', '首页', 'pause-home', () => show('home')],
  ];
  $('.pause-foot').append(...foot.map(([k, name, cls, run]) => {
    const b = document.createElement('button');
    b.className = 'foot ' + cls;
    b.setAttribute('aria-label', name);
    b.innerHTML = icon(k) + '<span>' + name + '</span>';
    b.onclick = run;
    return b;
  }));
  return sync;
}
