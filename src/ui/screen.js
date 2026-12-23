// 两套布局：手机和平板（触屏、横握）一套，电脑（鼠标键盘、大屏）一套。
// 样式里 1rem = 设计稿 10 px：手机稿 844×390，电脑稿 1440×900。
const listeners = [];
let touched = false;
export const screen = { pc: false, unit: 1 };
const asked = new URLSearchParams(location.search).get('ui');
function fit() {
  const W = innerWidth, H = innerHeight, fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  screen.pc = asked ? asked === 'pc' : fine && !touched && H >= 560 && W > H;
  const k = screen.pc ? Math.min(W / 1440, H / 900) : Math.min(W / 780, H / 390);
  screen.unit = Math.max(screen.pc ? 0.72 : 0.9, Math.min(screen.pc ? 2.6 : 2, k));
  document.documentElement.style.fontSize = (10 * screen.unit).toFixed(2) + 'px';
  document.body.classList.toggle('pc', screen.pc);
  document.body.classList.toggle('phone', !screen.pc);
  for (const f of listeners) f(screen);
}
export function watchScreen() {
  fit();
  addEventListener('resize', fit);
  // 带触屏的电脑：手指一碰就换成有踏板的那套。
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || touched) return;
    touched = true;
    if (screen.pc) fit();
  }, true);
}
export const onScreen = (f) => { listeners.push(f); f(screen); };
