// 宿主相关：避开顶部的返回键和胶囊按钮，以及振动、常亮、存相册、发笔记这些端能力。
// 全部先查方法和版本，不支持就静默跳过。
import { clientVersion } from './store.js';
import { can, toy, toySave, toyScreen } from './platform/toy.js';

const mt = () => window.xhs && window.xhs.miniTool;
const has = (name) => {
  const m = mt();
  return !!m && typeof m[name] === 'function';
};
let ver = 0;
clientVersion().then((v) => {
  ver = v;
});

// 顶栏一行：和宿主胶囊同高、同一水平线；左边留出返回键
let host = null;
function layout() {
  const root = document.documentElement.style;
  const W = innerWidth;
  let top = 0,
    h = 32,
    left = 16,
    right = 96;
  root.removeProperty('--host-bottom');
  if (host && host.safeArea) {
    // 不显示的按钮可能是 null，也可能是全 0 的矩形（模拟器就是后者）；胶囊有的版本叫 capsule
    const k = W / (host.windowWidth || W),
      b = host.menuButtons || {};
    const real = (r) => r && r.width > 0 && r.height > 0;
    const caps = ['capsule', 'me', 'share'].map((n) => b[n]).filter(real);
    if (Number.isFinite(host.safeArea.bottom) && host.windowHeight) {
      const inset = (host.windowHeight - host.safeArea.bottom) * k;
      if (inset > 0) root.setProperty('--host-bottom', Math.ceil(inset + 8) + 'px');
    }
    top = host.safeArea.top * k + 6;
    if (caps.length) {
      const c = caps[0];
      top = c.top * k;
      h = c.height * k;
      right =
        W -
        Math.min.apply(
          null,
          caps.map((r) => r.left),
        ) *
          k +
        8;
    }
    if (real(b.back)) {
      top = b.back.top * k;
      h = b.back.height * k;
      left = b.back.right * k + 10;
    }
  } else if (!window.xhs) {
    // 浏览器里直接打开：交给样式表里贴着安全区的那组值
    for (const n of ['--bar-top', '--bar-h', '--bar-l', '--bar-r']) root.removeProperty(n);
    return;
  } else {
    // 没有窗口信息：按经验值给宿主留位置（返回键在左、胶囊在右，中心约 y=70）
    top = 54;
    h = 32;
    left = 16;
    right = 96;
  }
  root.setProperty('--bar-top', Math.round(top) + 'px');
  root.setProperty('--bar-h', Math.round(h) + 'px');
  root.setProperty('--bar-l', Math.round(left) + 'px');
  root.setProperty('--bar-r', Math.round(right) + 'px');
}
function ask() {
  if (!has('getWindowInfo')) return;
  Promise.resolve()
    .then(() => mt().getWindowInfo())
    .then((i) => {
      host = i || null;
      layout();
    })
    .catch(() => {});
}
export function initHost() {
  if (toy()) {
    // 平台按钮只在右上角：左边和居中的不下移，右上角的让到按钮左边。
    const root = document.documentElement.style, px = (v) => Math.round(v) + 'px';
    can('saveImageToAlbum').then((v) => (album = v));
    return void toyScreen((a) => {
      root.setProperty('--bar-l', px(Math.max(16, a.left + 6)));
      root.setProperty('--bar-r', px(Math.max(a.top > 20 ? 110 : 16, a.right + 6)));
      root.setProperty('--host-bottom', px(Math.max(18, a.bottom + 8)));
    });
  }
  // 浏览器里直接打开（开发时）没有宿主按钮，顶栏贴着安全区。
  // 宿主接口可能比页面晚注入：开头几秒里多问几次，拿到窗口信息为止。
  const check = () => {
    document.documentElement.classList.toggle('bare', !window.xhs);
    layout();
    if (!host) ask();
  };
  check();
  for (const t of [300, 1000, 2500, 5000]) setTimeout(check, t);
  addEventListener('resize', () => {
    layout();
    ask();
  });
}

export function buzz(type) {
  if (ver < 9500 || !has('vibrateShort')) return;
  Promise.resolve()
    .then(() => mt().vibrateShort({ type }))
    .catch(() => {});
}
let screenOn = false;
export function keepScreen(on) {
  if (on === screenOn) return;
  screenOn = on;
  if (ver < 9550 || !has('setKeepScreenOn')) return;
  Promise.resolve()
    .then(() => mt().setKeepScreenOn({ keepScreenOn: on }))
    .catch(() => {});
}

let album = false;
export const canSave = () => album || has('saveImageToPhotosAlbum') && has('writeTempFile');
export const canNote = () => has('postNote') && has('writeTempFile');
const toFile = (dataUrl) =>
  mt()
    .writeTempFile({ data: dataUrl })
    .then((r) => r.filePath);
export async function saveImage(dataUrl) {
  if (album) return toySave(dataUrl);
  await mt().saveImageToPhotosAlbum({ filePath: await toFile(dataUrl) });
}
export async function postNote(dataUrl, title, content) {
  const url = await toFile(dataUrl);
  await mt().postNote({
    title,
    content,
    pageType: 'photo_publish',
    mediaInfo: { image_resources: [{ url }] },
  });
}
