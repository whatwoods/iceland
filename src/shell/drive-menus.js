import { saveWarning } from '../store.js';
import { keyOf, speedUnit } from '../settings.js';
import { keyText } from './settings.js';
import manifest from '../generated/manifest.js';
export function driveMenus({ $, icon, settings, show, shell, journey }) {
  // 设置里和驾驶画面有关的开关，都落在 body 的类和变量上。
  function sync() {
    const s = settings(), on = (name, v) => document.body.classList.toggle(name, v), root = document.body.style;
    on('off-map', !s.showMap);
    on('off-goal', !s.showGoal);
    on('off-sign', !s.showSign);
    on('off-chain', !s.showChain);
    on('off-board', !s.showBoard);
    on('manual', s.gears === 'manual');
    on('lefty', s.lefty);
    root.setProperty('--pedal', { small: 0.86, normal: 1, big: 1.18 }[s.padSize]);
    root.setProperty('--pedal-fade', 0.15 + 0.85 * s.padFade);
    $('.dial .u').textContent = speedUnit(s)[1];
    $('.gas').hidden = s.autoGas;
    $('.pedals').classList.toggle('auto', !!s.autoGas);
    for (const [sel, act] of [['#camera-button kbd', 'camera'], ['#rewind-button kbd', 'rewind']]) if ($(sel)) $(sel).textContent = keyText(keyOf(s, act));
  }
  // 暂停页的格子：赛事和公路之旅里换成重来、回到路上、退出。
  sync.tiles = (run) => {
    const list = run.restart
      ? [['drive', '继续'], ['restart', '重来'], ['recover', '回到路上'], ['leave', '退出']]
      : [['drive', '继续'], ['map', '地图'], ['garage', '车库'], ['book', '护照'], ['album', '相册'], ['recover', '回到路上']];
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
  // 存档失败只在暂停页提示，行驶中不覆盖前方视野。
  const warning = document.createElement('span');
  warning.className = 'save-warning';
  warning.setAttribute('role','status');
  const updateSave = () => { warning.textContent = saveWarning(); };
  window.addEventListener('storage-status',updateSave);
  $('.pause .slab').append(warning);
  // 左边的色块：平时写在哪儿，比赛里写第几名。
  sync.pause = (car, fillSign) => {
    updateSave();
    const slab = $('.slab'), [isle, ref, name, note] = slab.children, [shore, dot] = isle.children, race = journey()?.race;
    if (race) {
      ref.textContent = race.event.class + ' 级';
      name.textContent = '第 ' + race.rank;
      note.textContent = race.event.name;
    } else {
      const hit = fillSign({ querySelector: (q) => (q === '.shield' ? ref : name) }, car);
      note.textContent = hit ? '' : '路外';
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
