export function driveMenus({ $, icon, options, settings, changeSetting, show, shell }) {
  // 分段按钮、开关和音量条使用同一份设置。
  for (const [key, name, choices] of options) {
    const row = document.createElement('div');
    row.className = 'opt' + (choices ? ' wide' : '');
    row.dataset.key = key;
    const label = document.createElement('span');
    label.textContent = name;
    row.append(label);
    if (choices) {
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
    $('.gas').hidden = settings().autoGas;
    $('.pedals').classList.toggle('auto', !!settings().autoGas);
  }
  for (const [k, title] of [
    ['drive', '继续'],
    ['map', '地图'],
    ['garage', '车库'],
    ['book', '手记'],
    ['album', '相册'],
  ]) {
    const b = document.createElement('button');
    b.className = 'panel tile ' + (k === 'drive' ? 'go' : k === 'map' ? 'sign' : '');
    b.innerHTML = icon(k);
    b.append(title);
    b.onclick = () =>
      k === 'garage' ? shell.open('garage') : k === 'book' ? shell.open('journal') : k === 'album' ? shell.open('album') : show(k);
    $('.tiles').append(b);
  }
  // 设置放在当前位置路牌的右侧，六宫格保持偶数
  const gear = document.createElement('button');
  gear.className = 'icon-btn pause-settings';
  gear.setAttribute('aria-label', '设置');
  gear.innerHTML = icon('settings');
  gear.onclick = () => show('settings');
  const cam = document.createElement('button');
  cam.className = 'icon-btn pause-photo';
  cam.setAttribute('aria-label', '拍照');
  cam.innerHTML = icon('camera');
  cam.onclick = () => shell.open('photo');
  const homeBtn = document.createElement('button');
  homeBtn.className = 'icon-btn pause-home';
  homeBtn.setAttribute('aria-label', '首页');
  homeBtn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7M6 9v11h12V9"/></svg>';
  homeBtn.onclick = () => show('home');
  $('.pause').prepend(gear, cam, homeBtn);
  return sync;
}
