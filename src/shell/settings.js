// 设置页：七个标签。手机是顶上一排标签、下面两栏；电脑是左边一列大标签、中间一栏、右边说明。
// 默认值和取值范围在 src/settings.js，改了怎么生效在 main.js 的 applySetting。
import { defaults, keyNames, keyOf, rebind, around } from '../settings.js';
import { screen as device, onScreen } from '../ui/screen.js';
import { h, svg } from './kit.js';
import { cars } from '../drivetrain.js';
import originals from '../generated/credits.js';
import './settings.css';

const pct = (v) => Math.round(v * 100) + '%';
const scaled = (low, high) => (v) => pct(around(v, low, high));
const seg = (key, name, choices, tip, more) => ({ key, name, choices, tip, ...more });
const slide = (key, name, show = pct, tip = '', more) => ({ key, name, show, tip, slide: true, ...more });
const flip = (key, name, tip, more) => ({ key, name, tip, ...more });
const touch = () => navigator.maxTouchPoints > 0 || !device.pc;
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()].some(Boolean) : false);
const labels = {
  gas: '油门', brake: '刹车、倒车', left: '左转', right: '右转', hand: '手刹', up: '升挡', down: '降挡', rewind: '倒带', camera: '换镜头',
  rear: '看后面', recover: '回到路上，长按重来', map: '地图', photo: '拍照', pause: '暂停',
};
const spell = { Space: '空格', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', Enter: '回车', Tab: 'Tab', Backspace: '退格', Comma: '，', Period: '。', Slash: '/', Semicolon: '；', Quote: '’', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\', CapsLock: 'Caps' };
export const keyText = (code) => spell[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, '小键盘 ');

const tabs = [
  { id: 'picture', name: '画面', rows: [
    seg('quality', '画质', [['auto', '自动'], ['low', '流畅'], ['mid', '均衡'], ['high', '精致']], '自动会看帧数升降档'),
    seg('sharp', '清晰度', [['low', '省电'], ['normal', '标准'], ['high', '更清楚']], '更清楚会更吃显卡，也更费电'),
    seg('frameCap', '帧数上限', [['max', '不限'], ['60', '60'], ['30', '30']], '发热、掉电快就选 30'),
    slide('brightness', '亮度', scaled(0.7, 1.4)),
    flip('shadows', '影子', '流畅档不画'),
    flip('reflection', '水面和车身倒影', '只在精致档有'),
    flip('groundCover', '草和野花', '关掉能省不少'),
    flip('cloudShadows', '云影', '流畅档不画'),
    flip('precipitation', '雨雪飞沙', '只关画面，路面照样湿滑'),
    { name: '全屏', act: () => (document.fullscreenElement ? '退出全屏' : '全屏显示'), run: (x) => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).then(x.render, x.render), when: () => !!document.fullscreenEnabled },
  ] },
  { id: 'camera', name: '镜头', rows: [
    seg('camera', '默认镜头', [['chase', '追尾远'], ['near', '追尾近'], ['hood', '车头'], ['cockpit', '车内']], '路上也能随时换'),
    slide('fov', '视野', (v) => (v === 0.5 ? '标准' : (v > 0.5 ? '宽 ' : '窄 ') + Math.round(Math.abs(v - 0.5) * 24) + '°'), '越宽越有速度感，太宽边上会变形'),
    slide('cameraFar', '追尾距离', scaled(0.8, 1.35), '只管两种追尾镜头'),
    slide('shake', '镜头晃动', pct, '晕车就调小'),
    slide('lookSpeed', '转视角快慢', scaled(0.5, 2)),
    flip('lookFlip', '上下反过来', '拖动或推摇杆看上下时'),
  ] },
  { id: 'drive', name: '驾驶', rows: [
    seg('difficulty', '对手强度', [['easy', '简单'], ['normal', '普通'], ['hard', '困难']], '困难奖金多 25%，下场生效'),
    seg('assist', '驾驶辅助', [['easy', '新手'], ['normal', '标准'], ['sport', '进阶'], ['raw', '全关']], (s) => ({ easy: '抓地更好，打滑会帮你拉回来', normal: '真实抓地，留着防滑和车身稳定', sport: '只留防抱死，尾巴自己收', raw: '什么都不帮，防抱死也没有' })[s.assist]),
    seg('gears', '变速箱', [['auto', '自动'], ['manual', '手动']], (s) => (s.gears === 'manual' ? (touch() ? '踏板上方多两个换挡键' : keyText(keyOf(s, 'up')) + ' 升挡，' + keyText(keyOf(s, 'down')) + ' 降挡；手柄 RB、B') : '电车只有一个挡，不用换')),
    flip('brakeAssist', '弯前刹车', '进弯太快时替你先踩一脚'),
    flip('autoGas', '自动油门', '只管转向和刹车'),
    flip('guideLine', '路面引导带', '蓝色正好，黄色偏快，红色要刹'),
  ] },
  { id: 'input', name: '操作', rows: [
    { head: '触屏', when: touch },
    slide('touchSteer', '转向灵敏度', scaled(0.6, 1.7), '越高，手指滑得越少', { when: touch }),
    seg('padSize', '踏板大小', [['small', '小'], ['normal', '标准'], ['big', '大']], '', { when: touch }),
    slide('padFade', '踏板深浅', pct, '看着碍眼就调淡，按着照样管用', { when: touch }),
    flip('lefty', '左右手互换', '踏板到左边，右手滑动转向', { when: touch }),
    flip('tilt', '重力转向', '左右倾斜手机来转向', { when: touch }),
    slide('tiltSpeed', '倾斜灵敏度', scaled(0.5, 2), '', { when: () => touch(), off: (s) => !s.tilt }),
    flip('vibrate', '手机震动', '压到路肩、碰撞时轻震', { when: touch }),
    { head: '键盘', note: '点一下再按新的键。方向键一直能用。', when: () => device.pc },
    ...Object.keys(keyNames).map((act) => ({ bind: act, name: labels[act], when: () => device.pc })),
    { head: '手柄', note: 'RT 油门　LT 刹车　A 手刹　X 镜头　Y 看后面　LB 倒带', when: pads },
    seg('padSteer', '转向手感', [['gentle', '平稳'], ['normal', '标准'], ['quick', '灵敏']], '摇杆中间那一段有多敏感', { when: pads }),
    slide('padDead', '摇杆死区', (v) => pct(0.02 + v * 0.32), '车自己跑偏就调大', { when: pads }),
    slide('rumblePower', '震动强弱', (v) => (v ? pct(v) : '关'), '', { when: pads }),
    { head: '手柄', note: '接上手柄按一下，这里就会多出它的选项。', when: () => !pads() },
  ] },
  { id: 'hud', name: '界面', rows: [
    seg('unit', '车速', [['km', '公里'], ['mile', '英里']]),
    seg('mapTurn', '小地图朝向', [['car', '跟着车头'], ['north', '北朝上']]),
    flip('showMap', '小地图', '关了还能从暂停里开地图'),
    flip('showGoal', '下一步', '小地图边上的主线提示'),
    flip('showBend', '弯道提示', '前面的弯有多急、建议多快'),
    flip('showSign', '路牌', '换路时顶上那块牌子'),
    flip('showChain', '连段分数', '不显示也照样算分'),
    flip('showBoard', '比赛排名表', '右上角那张名单', { when: () => device.pc }),
    seg('perf', '性能面板', [['off', '关'], ['simple', '简单'], ['detail', '详细']], '详细多出耗时、绘制量和设备信息，只显示不上传'),
  ] },
  { id: 'sound', name: '声音', rows: [
    slide('volume', '总音量', pct, '不管音乐'),
    slide('music', '音乐'),
    seg('musicMode', '配乐', [['coast', '海岸'], ['ring', '环线']], '环线会随探索、比赛和冲线切换曲目'),
    { name: '曲目', track: true, act: () => '下一首', run: x => x.skipTrack(), when: s => s.musicMode === 'ring' },
    flip('recordings', '增强音效', '根据车轮接地、涡轮增压与沿途天气加入细节'),
    slide('engine', '引擎', pct, '对手和路上的车也算'),
    slide('tyres', '轮胎和路面', pct, '打滑、碎石、碰撞'),
    slide('nature', '风雨和海浪'),
    slide('effects', '提示音', pct, '倒数、过门、奖牌、按键'),
  ] },
  { id: 'other', name: '其他', rows: [
    { name: '开场', act: () => '再看一次', run: (x) => x.replay(), tip: '三段快切，约两分钟', off: (s, x) => x.racing() },
    { name: '全部设置', act: () => '恢复默认', run: (x) => x.reset(), tip: '键位也一起还原，进度不动' },
    { name: '从头开始', hold: '按住三秒', run: (x) => x.wipe(), tip: '车、钱、印记全部清空，找不回来', off: (s, x) => x.racing() },
    { credits: true },
  ] },
];

export function settingsPage({ root, settings, change, reset, wipe, replay, trackTitle, skipTrack, racing, back }) {
  let tab = 'picture', listening = null, stopListen = () => {};
  const bar = h('nav.st-tabs', { role: 'tablist' }), body = h('div.st-body'), aside = h('p.st-tip'), title = h('h2', null, '设置');
  const exit = h('button.icon-btn.st-back', { 'aria-label': '返回', onclick: () => back(), html: svg('back') });
  root.replaceChildren(h('div.st', null, h('header', null, exit, title), bar, body, aside));
  const ctx = {
    replay, skipTrack, racing, render,
    reset() { reset(); render(); },
    wipe,
  };
  const tipOf = (r) => (typeof r.tip === 'function' ? r.tip(settings()) : r.tip) || '';
  function set(key, value) {
    change(key, value);
    render();
  }
  function control(r) {
    const s = settings(), off = r.off?.(s, ctx) || undefined;
    if (r.bind) {
      const on = listening === r.bind;
      return h('button.st-key' + (on ? '.on' : ''), { onclick: () => listen(r.bind) }, on ? '按一个键' : keyText(keyOf(s, r.bind)));
    }
    if (r.act) return h('button.st-do', { disabled: off, onclick: () => r.run(ctx) }, r.act());
    if (r.hold) return holdButton(r, off);
    if (r.slide) {
      const out = h('output.num', null, r.show(s[r.key])), el = h('input', { type: 'range', min: 0, max: 1, step: 0.05, disabled: off, 'aria-label': r.name });
      const paint = () => {
        el.style.setProperty('--v', el.value * 100 + '%');
        out.textContent = r.show(+el.value);
      };
      el.value = s[r.key];
      paint();
      el.oninput = () => {
        change(r.key, +el.value);
        paint();
      };
      return h('div.st-slide', null, el, out);
    }
    if (r.choices) return h('div.st-seg', { role: 'radiogroup', 'aria-label': r.name }, r.choices.map(([v, text]) => h('button' + (s[r.key] === v ? '.on' : ''), { role: 'radio', 'aria-checked': String(s[r.key] === v), onclick: () => set(r.key, v) }, text)));
    return h('button.st-flip', { role: 'switch', 'aria-checked': String(!!s[r.key]), 'aria-label': r.name, disabled: off, onclick: () => set(r.key, !settings()[r.key]) }, h('i', null, '关'), h('i', null, '开'));
  }
  function holdButton(r, off) {
    const b = h('button.st-do.st-hold', { disabled: off }, r.hold);
    let timer = 0;
    const stop = () => {
      clearTimeout(timer);
      b.classList.remove('down');
    };
    const start = () => {
      if (off || b.classList.contains('down')) return;
      b.classList.add('down');
      timer = setTimeout(() => { stop(); r.run(ctx); }, 3000);
    };
    b.onpointerdown = start;
    for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(k, stop);
    b.onkeydown = (e) => ['Enter', 'Space'].includes(e.code) && start();
    b.onkeyup = stop;
    // 手柄确认是一下一下的点，没法按住：连按两次。
    b.onclick = (e) => {
      if (e.isTrusted) return;
      if (b.dataset.ask) r.run(ctx);
      else b.textContent = b.dataset.ask = '再按一次';
    };
    return b;
  }
  const track = h('span');
  function updateTrack() {
    if (tab !== 'sound' || settings().musicMode !== 'ring') return;
    const name = trackTitle();
    if (track.textContent !== name) track.textContent = name;
  }
  function row(r) {
    if (r.track) updateTrack();
    if (r.credits) return credits();
    if (r.head) return h('div.st-head', null, h('h3', null, r.head), r.note ? h('p', null, r.note) : '');
    const tip = tipOf(r), show = () => aside.replaceChildren(...(tip ? [h('b', null, r.name), tip] : []));
    return h('div.st-row' + (tip ? '.tipped' : ''), { 'data-key': r.key || r.bind || r.name, onpointerenter: show, onfocusin: show }, r.track ? track : h('span', null, r.name), control(r), tip ? h('small', null, tip) : '');
  }
  function render() {
    // 重画时留住焦点，手柄和键盘接着往下走。
    const at = document.activeElement?.closest?.('.st-row'), key = at?.dataset.key, nth = at ? [...at.querySelectorAll('button, input')].indexOf(document.activeElement) : -1;
    const s = settings(), t = tabs.find((v) => v.id === tab), rows = t.rows.filter((r) => !r.when || r.when(s)), same = body.dataset.tab === tab, top = body.scrollTop;
    bar.replaceChildren(...tabs.map((v) => h('button' + (v.id === tab ? '.on' : ''), { role: 'tab', 'aria-selected': String(v.id === tab), onclick: () => open(v.id) }, v.name)));
    const keys = rows.map((r) => r.key).filter(Boolean), changed = keys.some((k) => s[k] !== defaults[k]) || (rows.some((r) => r.bind) && Object.keys(s.keys).length > 0);
    body.dataset.tab = tab;
    body.replaceChildren(...rows.map(row), changed ? h('button.st-undo', { onclick: () => undo(keys, rows) }, '这一页恢复默认') : '');
    body.scrollTop = same ? top : 0;
    aside.replaceChildren();
    const first = rows.find((r) => tipOf(r));
    if (first && !at) aside.append(h('b', null, first.name), tipOf(first));
    if (key) [...body.querySelectorAll('.st-row')].find((el) => el.dataset.key === key)?.querySelectorAll('button, input')[nth]?.focus({ preventScroll: true });
  }
  function undo(keys, rows) {
    for (const k of keys) if (settings()[k] !== defaults[k]) change(k, defaults[k]);
    if (rows.some((r) => r.bind)) change('keys', {});
    render();
  }
  function open(id) {
    stopListen();
    tab = id;
    render();
    bar.querySelector('.on').focus({ preventScroll: true });
  }
  // 等一个键：抢在驾驶和菜单前面收下，Esc 作罢。
  function listen(act) {
    stopListen();
    listening = act;
    const take = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'keyup') return;
      if (e.code !== 'Escape') {
        const s = settings();
        if (!rebind(s, act, e.code)) return;
        change('keys', s.keys);
      }
      stopListen();
      render();
    };
    const away = (e) => { if (!e.target.closest?.('.st-key.on')) { stopListen(); render(); } };
    addEventListener('keydown', take, true);
    addEventListener('pointerdown', away, true);
    stopListen = () => {
      removeEventListener('keydown', take, true);
      removeEventListener('pointerdown', away, true);
      listening = null;
      stopListen = () => {};
    };
    render();
  }
  addEventListener('gamepadconnected', () => root.hidden || render());
  addEventListener('gamepaddisconnected', () => root.hidden || render());
  onScreen(() => root.hidden || render());
  return {
    render, updateTrack,
    close: () => stopListen(),
    /** 手柄 LB RB、键盘 Q E 换标签。 */
    page(dir) {
      const i = tabs.findIndex((t) => t.id === tab);
      open(tabs[(i + dir + tabs.length) % tabs.length].id);
    },
  };
}
function credits() {
  const link = (name, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, name);
  const names = h('details.st-models', null,
    h('summary', null, '车模与作者 · ' + originals.length + ' 份原作'),
    h('p', null, '以下作品采用 ', link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'),
      ' 许可。制作时拆分了车轮，调整了材质、车灯和座舱，并为不同视距精简网格。'),
    ...originals.map(([id, title, url, author, profile]) => h('div', null,
      h('b', null, cars[id].short), h('span', null, link(title, url), ' · ', link(author, profile)))));
  return h('div.st-credits', { html: '得意黑、Archivo 字体 · SIL OFL 1.1<br>© OpenStreetMap contributors · ODbL<br>Copernicus DEM · ESA WorldCover 2021<br>地表影像改编自 © ESA WorldCover project 2021，含 Copernicus Sentinel 数据 · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a><br>ArcticDEM v4.1 · Polar Geospatial Center · CC BY 4.0' }, names);
}
