// 开车时的输入：落指滑块、深浅踏板、键盘、手柄。各手指独立，互不清零。
import { PAD, PAD_SHAPED, createPadEdges, pickGamepad, readDrivePad } from '../core/kit/gamepad.js';
import { around, keyNames, keyOf } from '../settings.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SLOP = 24, FOOT = 0.06, FULL = 0.67, TRAVEL = 0.11, HOLD = 600;
const shape = { gentle: 1.7, normal: 1.35, quick: 1 };
// 方向键固定，其余看设置里的键位。
const arrows = { ArrowUp: 'gas', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right' };
const held = ['gas', 'brake', 'left', 'right', 'hand', 'rear', 'rewind'];

export function controls(canvas, { settings, act, driving }) {
  const keys = new Set(), fingers = new Map(), state = { orbit: 0, tilt: 0, drag: false, rear: false, kind: 'touch' };
  const touch = { steer: 0, gas: 0, brake: 0, hand: 0, held: false };
  const hud = document.getElementById('hud'), steer = hud.querySelector('.steer'), knob = steer.querySelector('.knob'), deck = document.getElementById('pedals');
  const pedals = [...deck.querySelectorAll('[data-key]')];
  const edges = createPadEdges(), stick = {};
  const action = (code) => arrows[code] || Object.keys(keyNames).find((k) => keyOf(settings(), k) === code);
  let shift = 0;
  let pad = null, padUsed = false, touchedAt = -Infinity, holdKey = 0, holdPad = 0, swallow = true;

  function reset() {
    keys.clear();
    shift = 0;
    fingers.clear();
    Object.assign(touch, { steer: 0, gas: 0, brake: 0, hand: 0, held: false });
    state.drag = state.rear = false;
    state.orbit = state.tilt = 0;
    holdKey = holdPad = 0;
    swallow = true;
    steer.hidden = true;
    for (const p of pedals) p.classList.remove('on');
  }
  // 倒带按钮：按住一直倒，松手接着开。
  let back = false;
  const undo = document.getElementById('rewind-button');
  undo.addEventListener('pointerdown', (e) => {
    back = true;
    undo.setPointerCapture(e.pointerId);
    act('rewind');
  });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) undo.addEventListener(k, () => (back = false));
  const typing = (e) => e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range';
  addEventListener('keydown', (e) => {
    if (typing(e)) return;
    state.kind = 'key';
    if (!driving()) return;
    const name = action(e.code);
    if (!name) return;
    e.preventDefault();
    if (held.includes(name)) keys.add(name);
    if (e.repeat) return;
    if (name === 'up' || name === 'down') shift = name === 'up' ? 1 : -1;
    else if (name === 'recover') holdKey = performance.now();
    else if (name === 'rewind' || !held.includes(name)) act(name);
  });
  addEventListener('keyup', (e) => {
    const name = action(e.code);
    keys.delete(name);
    if (name === 'recover' && holdKey) {
      holdKey = 0;
      if (driving()) act('recover');
    }
  });
  addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => document.hidden && reset());

  // 踏板：离得最近的键收下手指，两键之间一人一半；手指越高踩得越深。
  function pedalAt(x, y) {
    let best = null, gap = SLOP;
    for (const el of pedals) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < gap) [best, gap] = [el, d];
    }
    return best;
  }
  function press(f, y) {
    const r = f.pedal.getBoundingClientRect(), key = f.pedal.dataset.key;
    const depth = key === 'hand' ? 1 : clamp(((r.bottom - y) / r.height - FOOT) / (FULL - FOOT), 0.12, 1);
    f.depth = depth;
    settle(key);
  }
  function settle(key) {
    let depth = 0;
    for (const f of fingers.values()) if (f.pedal?.dataset.key === key) depth = Math.max(depth, f.depth);
    touch[key] = depth;
    const el = pedals.find((p) => p.dataset.key === key);
    el.classList.toggle('on', depth > 0);
    el.style.setProperty('--depth', depth.toFixed(2));
  }
  function down(e) {
    if (e.pointerType !== 'mouse') {
      touchedAt = performance.now();
      state.kind = 'touch';
    }
    const pedal = pedalAt(e.clientX, e.clientY), f = { x: e.clientX, y: e.clientY, pedal };
    if (pedal) f.depth = 0;
    else if (e.currentTarget === deck) return;
    else if (e.pointerType !== 'mouse' && (e.clientX < innerWidth / 2) !== settings().lefty) {
      if ([...fingers.values()].some((o) => o.steer)) return;
      f.steer = touch.held = true;
      f.half = (innerWidth * TRAVEL) / around(settings().touchSteer, 0.6, 1.7);
      steer.hidden = false;
      steer.style.cssText = 'left:' + (e.clientX - f.half) + 'px;top:' + e.clientY + 'px;width:' + 2 * f.half + 'px';
      knob.style.transform = '';
    } else {
      f.look = state.drag = true;
      f.orbit = state.orbit;
      f.tilt = state.tilt;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, f);
    if (pedal) press(f, e.clientY);
  }
  function move(e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (f.pedal) press(f, e.clientY);
    else if (f.steer) {
      touch.steer = clamp(dx / f.half, -1, 1);
      knob.style.transform = 'translateX(' + touch.steer * f.half + 'px)';
    } else if (Math.hypot(dx, dy) > 12 || f.moved) {
      f.moved = true;
      const k = around(settings().lookSpeed, 0.5, 2);
      state.orbit = clamp(f.orbit + dx * 0.008 * k, -Math.PI, Math.PI);
      state.tilt = clamp(f.tilt + dy * 0.005 * k * (settings().lookFlip ? -1 : 1), -0.6, 0.6);
    }
  }
  function up(e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    if (f.pedal) settle(f.pedal.dataset.key);
    else if (f.steer) {
      touch.steer = 0;
      touch.held = false;
      steer.hidden = true;
    } else {
      state.drag = [...fingers.values()].some((o) => o.look);
      if (!state.drag) state.orbit = state.tilt = 0;
    }
  }
  for (const el of [canvas, deck]) {
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('pointercancel', up);
  }

  const key = (name) => Number(keys.has(name));
  const shifts = document.querySelector('.shifts');
  for (const b of shifts.children) b.addEventListener('pointerdown', (e) => { e.preventDefault(); shift = +b.dataset.shift; touchedAt = performance.now(); });
  return {
    state,
    reset,
    get pad() { return pad; },
    /** 倒带键还按着没有。 */
    get rewinding() { return keys.has('rewind') || back || !!pad?.buttons[PAD.LB]?.pressed; },
    /** 每帧一次：手柄按键、长按重来。菜单里只选手柄，不读按键。 */
    poll(now) {
      const o = PAD_SHAPED;
      pad = pickGamepad(pad, o);
      if (!driving()) return void edges.reset();
      const hit = edges.step(pad), has = (i) => (hit >> i) & 1, down = (i) => !!pad?.buttons[i]?.pressed;
      readDrivePad(pad, stick, { ...o, dead: 0.02 + settings().padDead * 0.32, curve: shape[settings().padSteer] || shape.normal });
      const sure = now - touchedAt > 1500;
      if (pad && (hit || sure && (stick.axis !== undefined || stick.throttle || stick.brake))) padUsed = true;
      if (!pad || now - touchedAt < 100) padUsed = false;
      hud.classList.toggle('pad', padUsed);
      // 从菜单回来时还按着的键不算按下。
      if (swallow) {
        swallow = !!pad?.buttons.some((b) => b.pressed);
        if (swallow) return;
      }
      if (has(PAD.X)) act('camera');
      if (has(PAD.START)) act('pause');
      if (has(PAD.BACK)) holdPad = now;
      if (holdPad && !down(PAD.BACK)) { holdPad = 0; act('recover'); }
      if (holdPad && now - holdPad > HOLD) { holdPad = 0; act('restart'); }
      if (holdKey && now - holdKey > HOLD) { holdKey = 0; act('restart'); }
      if (has(PAD.LB)) act('rewind');
      if (has(PAD.RB)) shift = 1;
      if (has(PAD.B)) shift = -1;
      if (padUsed) state.kind = 'pad';
      state.rear = down(PAD.Y) || keys.has('rear');
      if (padUsed && !state.drag) {
        state.orbit = stick.lookX * Math.PI * .9;
        state.tilt = stick.lookY * .6 * (settings().lookFlip ? -1 : 1);
      }
    },
    /** 换挡只给一次：取走就没了。 */
    shift() { const v = shift; shift = 0; return v; },
    read() {
      const side = key('right') - key('left'), gas = key('gas'), brake = key('brake');
      const p = padUsed && !swallow ? stick : { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
      return {
        gas: Math.max(touch.gas, gas, p.throttle),
        brake: Math.max(touch.brake, brake, p.brake),
        steer: touch.held ? touch.steer : side || p.steer,
        hand: Math.max(touch.hand, key('hand'), p.handbrake),
        analog: touch.held || !side && !!p.steer,
        analogPedals: !gas && !brake && (touch.gas > 0 || touch.brake > 0 || p.throttle > 0 || p.brake > 0),
      };
    },
  };
}
