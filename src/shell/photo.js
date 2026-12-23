// 拍照模式：拖动绕车取景，双指或滑条调远近，快门出图后可保存
import { canNote, sendImage } from '../share.js';
import { h, iconButton, svg } from './kit.js';
import mark from './xhs-wordmark.png';

const NAME = '冰岛环线';
const logo = new Image();
const logoReady = new Promise((resolve, reject) => {
  logo.onload = resolve;
  logo.onerror = reject;
});
logo.src = mark;

// 小红书搜索引导：红色胶囊 + 官方字标 + 白底搜索区（只画在导出图里）
function rounded(g, x, y, w, hgt, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + hgt - r);
  g.quadraticCurveTo(x + w, y + hgt, x + w - r, y + hgt);
  g.lineTo(x + r, y + hgt);
  g.quadraticCurveTo(x, y + hgt, x, y + hgt - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function searchGuide(g, cx, cy, hgt) {
  g.save();
  const lw = (logo.width / logo.height) * (hgt - 6),
    font = Math.round(hgt * 0.42);
  g.font = '600 ' + font + 'px -apple-system, "PingFang SC", sans-serif';
  const tw = g.measureText(NAME).width,
    box = hgt * 0.62 + tw + hgt * 0.5,
    w = lw + box + 6,
    x = cx - w / 2,
    y = cy - hgt / 2;
  g.fillStyle = '#ff2442';
  rounded(g, x, y, w, hgt, hgt / 2);
  g.fill();
  g.drawImage(logo, x + 3, y + 3, lw, hgt - 6);
  const bx = x + lw + 3,
    bh = hgt - 6;
  g.fillStyle = '#fff';
  rounded(g, bx, y + 3, box, bh, bh / 2);
  g.fill();
  const r = hgt * 0.13,
    mx = bx + hgt * 0.3,
    my = cy - r * 0.2;
  g.strokeStyle = '#ff2442';
  g.lineWidth = Math.max(2, hgt * 0.05);
  g.beginPath();
  g.arc(mx, my, r, 0, Math.PI * 2);
  g.moveTo(mx + r * 0.72, my + r * 0.72);
  g.lineTo(mx + r * 1.5, my + r * 1.5);
  g.stroke();
  g.fillStyle = '#111';
  g.textBaseline = 'middle';
  g.fillText(NAME, bx + hgt * 0.62, cy + 1);
  g.restore();
}

async function compose(url) {
  await logoReady;
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  const W = img.width,
    H = img.height,
    strip = Math.round(W * .075),
    c = document.createElement('canvas');
  c.width = W;
  c.height = H + strip;
  const g = c.getContext('2d');
  g.fillStyle = '#0b1217';
  g.fillRect(0, 0, W, H + strip);
  g.drawImage(img, 0, 0, W, H);
  searchGuide(g, W / 2, H + strip / 2, strip * .52);
  return c.toDataURL('image/jpeg', 0.9);
}

export function photo({ camera, taken, back }) {
  const root = h('section.overlay.shell.photo#photo', { hidden: true });
  const pad = h('div.photo-pad');
  const zoom = h('input.photo-zoom', { type: 'range', min: 2.5, max: 16, step: 0.1, 'aria-label': '远近' });
  const lens = h('div.seg.photo-lens', null, [24, 35, 50, 85, 135].map((mm) =>
    h('button', { onclick: () => pick(mm) }, String(mm))));
  const hour = h('input.photo-hour', { type: 'range', min: 0, max: 23.9, step: 0.1, 'aria-label': '时刻', hidden: true });
  const shutter = h('button.shutter', { 'aria-label': '拍照' });
  const viewer = h('figure.viewer', { hidden: true });
  root.append(
    pad,
    h('div.photo-top', null, iconButton('back', '返回', () => close()), iconButton('sun', '时刻', () => (hour.hidden = !hour.hidden)), hour),
    h('div.photo-bar', null, zoom, lens, shutter),
    viewer,
  );
  document.body.append(root);

  let bearing = 0,
    dist = 7,
    height = 1.6,
    focal = 24,
    busy = false;
  const aim = () => camera().aim(bearing, dist, height, focal);
  function pick(mm) {
    focal = mm;
    for (const b of lens.children) b.classList.toggle('on', b.textContent === String(mm));
    aim();
  }
  hour.oninput = () => camera().setHour(Number(hour.value));
  async function send(url, button, action) {
    const ok = await sendImage(url, { name: NAME, action });
    button.replaceChildren(h('span', { html: svg(ok ? 'check' : 'close') }));
  }

  const touches = new Map();
  let pinch = 0;
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  };
  pad.onpointermove = (e) => {
    const last = touches.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last[0],
      dy = e.clientY - last[1];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) dist = Math.min(16, Math.max(2.5, (dist * pinch) / d));
      pinch = d;
      zoom.value = dist;
    } else {
      bearing = (bearing - dx * 0.35 + 360) % 360;
      height = Math.min(12, Math.max(0.35, height - dy * 0.025));
    }
    aim();
  };
  pad.onpointerup = pad.onpointercancel = (e) => {
    touches.delete(e.pointerId);
    pinch = 0;
  };
  pad.onwheel = (e) => {
    e.preventDefault();
    dist = Math.min(16, Math.max(2.5, dist * Math.exp(e.deltaY * 0.001)));
    zoom.value = dist;
    aim();
  };
  zoom.oninput = () => {
    dist = Number(zoom.value);
    aim();
  };

  shutter.onclick = async () => {
    if (busy) return;
    busy = true;
    root.classList.add('flash');
    try {
      const url = await compose(camera().capture());
      viewer.replaceChildren(
        h('img', { src: url, alt: '' }),
        h(
          'div.v-btns',
          null,
          iconButton('close', '关闭', () => (viewer.hidden = true)),
          iconButton('share', '保存', (e) => send(url, e.currentTarget)),
          canNote() && iconButton('book', '发笔记', (e) => send(url, e.currentTarget, 'note')),
        ),
      );
      viewer.hidden = false;
      taken();
    } finally {
      busy = false;
      setTimeout(() => root.classList.remove('flash'), 180);
    }
  };

  function open() {
    // 默认从车的左后方三分之一处取景
    bearing = (camera().enter() + 25) % 360;
    // 竖屏视角窄，退远一些才能装下整车
    dist = innerWidth < innerHeight ? 11 : 7;
    height = 1.6;
    zoom.value = dist;
    hour.value = camera().hour;
    hour.hidden = true;
    pick(24);
    viewer.hidden = true;
    root.hidden = false;
    document.body.classList.add('photo-mode');
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true;
    viewer.hidden = true;
    document.body.classList.remove('photo-mode');
    camera().exit();
    if (silent !== true) back();
  }
  return { open, close };
}
