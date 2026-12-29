// 开车时的输入。按实体键、手指和手柄通道独立记录，菜单也能读手柄选项。
import { PAD, PAD_SHAPED, createMenuPad, createPadEdges, pickGamepad, readDrivePad } from '../core/kit/gamepad.js';
import { around, keyNames, keyOf } from '../settings.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SLOP = 24, FOOT = 0.06, FULL = 0.67, TRAVEL = 0.11, HOLD = 600;
const shape = { gentle: 1.7, normal: 1.35, quick: 1 };
const arrows = { ArrowUp: 'gas', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right' };
const actions = Object.keys(keyNames);
const axes = ['gas', 'brake', 'left', 'right', 'hand'];
const channels = ['steer', 'throttle', 'brake', 'handbrake', 'lookX', 'lookY', 'rear', 'rewind'];
const off = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

export function controls(canvas, { settings, act, driving, engage }) {
  const keys = new Map(), fingers = new Map(), back = new Set();
  const history = [], padHistory = [];
  const state = { orbit: 0, tilt: 0, drag: false, rear: false, kind: 'touch' };
  const touch = { steer: 0, gas: 0, brake: 0, hand: 0, held: false };
  const hud = document.getElementById('hud'), steer = hud.querySelector('.steer'), knob = steer.querySelector('.knob'), deck = document.getElementById('pedals');
  const pedals = [...deck.querySelectorAll('[data-key]')];
  const edges = createPadEdges(), stick = {}, blocked = {}, unplugged = new Set();
  const action = (code) => arrows[code] || actions.find((k) => keyOf(settings(), k) === code);
  let shift = 0, shiftAt = 0, padShift = false, lastKind = 'touch', pad = null, padUsed = false;
  let holdKey = null, holdPad = null, menuIndex = null, arm = true, focused = true, live = false;
  let analog = false, analogPedals = false, analogThrottle, analogBrake, padSample = off;
  const enabled = () => focused && !document.hidden && driving();
  function key(name) {
    for (const value of keys.values()) if (value === name) return 1;
    return 0;
  }
  // 浏览器卡住时同一帧可能派发按下和松开。按事件时间给每个固定步取值。
  // 只保存变化前的键和触点。上限覆盖四指 240 Hz 的 90 ms 积压。
  function eventTime(e) {
    const now = performance.now();
    return e.timeStamp > 0 && e.timeStamp <= now + 1 ? e.timeStamp : now;
  }
  function physical() {
    let side = 0;
    // 交错按左右时新方向接管，松开后退回仍按着的键。
    for (const name of keys.values()) {
      if (name === 'right') side = 1;
      if (name === 'left') side = -1;
    }
    return { side, gasKey: key('gas'), brakeKey: key('brake'), handKey: key('hand'), ...touch };
  }
  function remember(e) {
    const at = Math.max(eventTime(e), history.at(-1)?.at || 0);
    if (history.length === 128) history.shift();
    history.push({ at, before: physical() });
  }
  function sample(queue, at) {
    if (at !== undefined) {
      while (queue.length && queue[0].at <= at + .001) queue.shift();
      if (queue.length) return queue[0].before;
    }
  }
  // 支持时间戳的手柄不应把刚踩下的扳机填到这一帧积压的所有物理步里。
  // 缺失、过期或异时钟的报告按本次轮询立即响应，和旧设备行为一致。
  function rememberPad(now) {
    const stamp = pad?.timestamp, next = pad ? stick : off;
    // 帧回调给的是这一帧开始的时间。手柄报告可能在地形任务和本次轮询之间才到。
    const valid = stamp > 0 && stamp >= now - 100 && (stamp <= now + 1 || stamp <= performance.now() + 1);
    const at = valid ? Math.min(now, stamp) : 0;
    if (padSample.steer !== next.steer || padSample.throttle !== next.throttle ||
        padSample.brake !== next.brake || padSample.handbrake !== next.handbrake) {
      if (at && at >= (padHistory.at(-1)?.at || 0)) {
        if (padHistory.length === 16) padHistory.shift();
        padHistory.push({ at, before: padSample });
      } else padHistory.length = 0;
      padSample = pad ? { steer: stick.steer, throttle: stick.throttle, brake: stick.brake, handbrake: stick.handbrake } : off;
    }
    return at;
  }
  function discard() {
    history.length = padHistory.length = 0;
    shift = 0;
    padShift = false;
    holdKey = holdPad = null;
  }
  function cancelTouch() {
    history.length = 0;
    fingers.clear();
    back.clear();
    Object.assign(touch, { steer: 0, gas: 0, brake: 0, hand: 0, held: false });
    state.drag = false;
    state.orbit = state.tilt = 0;
    steer.hidden = true;
    for (const p of pedals) p.classList.remove('on');
  }
  function clearPad() {
    pad = null;
    padUsed = false;
    padHistory.length = 0;
    padSample = off;
    if (menuIndex === null) edges.reset();
    holdPad = null;
    if (padShift) shift = 0;
    padShift = false;
    stick.rewind = stick.rear = 0;
    state.kind = lastKind;
    state.rear = !!key('rear');
    if (!state.drag) state.orbit = state.tilt = 0;
    hud.classList.remove('pad');
  }
  function reset() {
    keys.clear();
    discard();
    cancelTouch();
    clearPad();
    arm = true;
    live = analog = analogPedals = false;
    analogThrottle = analogBrake = undefined;
  }
  function suspend() { focused = false; menuIndex = null; reset(); }
  function resume() { focused = true; }
  addEventListener('blur', suspend);
  addEventListener('focus', resume);
  addEventListener('pagehide', suspend);
  addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { menuIndex = null; reset(); } });
  addEventListener('resize', () => { if (fingers.size || back.size) cancelTouch(); });
  addEventListener('gamepaddisconnected', ({ gamepad }) => {
    unplugged.add(gamepad.index);
    if (menuIndex === gamepad.index) menuIndex = null;
    if (pad?.index === gamepad.index) clearPad();
  });

  // 按住倒带。两个手指同时按同一键时，必须等最后一指抬起。
  function capture(e) {
    try { e.currentTarget.setPointerCapture?.(e.pointerId); }
    catch { /* 某些宿主不允许捕获，窗口的抬指和取消事件仍可收尾。 */ }
  }
  const undo = document.getElementById('rewind-button');
  undo.addEventListener('pointerdown', (e) => {
    if (!enabled()) return;
    back.add(e.pointerId);
    capture(e);
    if (back.size === 1) act('rewind');
  });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) undo.addEventListener(k, (e) => back.delete(e.pointerId));
  const typing = (e) => e.metaKey || e.ctrlKey || e.altKey || e.target.isContentEditable ||
    (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range');
  addEventListener('keydown', (e) => {
    if (typing(e) || !enabled()) return;
    const name = action(e.code);
    if (!name) {
      if (e.code==='KeyH' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) act('horn');
      if (e.code === 'Enter' && !e.repeat && engage?.()) e.preventDefault();
      return;
    }
    e.preventDefault();
    // 后台返回时系统可能只重发 repeat。没有新的首次按下，就不能重新踩踏板。
    if (e.repeat || keys.has(e.code)) return;
    state.kind = lastKind = 'key';
    if (axes.includes(name)) remember(e);
    keys.set(e.code, name);
    if (name === 'up' || name === 'down') { shift = name === 'up' ? 1 : -1; shiftAt = eventTime(e); padShift = false; }
    else if (name === 'recover') holdKey = { code: e.code, at: eventTime(e) };
    else if (name !== 'rear' && !axes.includes(name)) act(name);
  });
  addEventListener('keyup', (e) => {
    // 解绑也认按下时的实体键，避免重绑定让旧键永久按住。
    if (axes.includes(keys.get(e.code))) remember(e);
    keys.delete(e.code);
    if (holdKey?.code === e.code) {
      const ms = eventTime(e) - holdKey.at;
      holdKey = null;
      if (enabled()) act(ms >= HOLD ? 'restart' : 'recover');
    }
  });

  // 一次落指只读一次踏板布局。手指越高踩得越深，屏幕尺寸变化会取消旧坐标。
  function pedalAt(f) {
    let gap = SLOP;
    for (const el of pedals) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (!r.height || r.right <= r.left) continue;
      f[el.dataset.key] = r;
      const d = Math.hypot(Math.max(r.left - f.x, 0, f.x - r.right), Math.max(r.top - f.y, 0, f.y - r.bottom));
      if (d < gap) { f.pedal = el; f.bounds = r; gap = d; }
    }
  }
  // 拇指可以在油门、刹车之间平移。进入另一块踏板内部才切换，边缘抖动和经过手刹不切换。
  function slide(f, x, y) {
    const from = f.pedal.dataset.key;
    if (from === 'hand') return;
    const to = from === 'gas' ? 'brake' : 'gas', r = f[to];
    if (r && x > r.left + 8 && x < r.right - 8 && y > r.top + 6 && y < r.bottom - 6) {
      f.pedal = pedals.find((p) => p.dataset.key === to);
      f.bounds = r;
      f.depth = 0;
      settle(from);
    }
    press(f, y);
  }
  function press(f, y) {
    const r = f.bounds, key = f.pedal.dataset.key;
    const depth = key === 'hand' ? 1 : clamp(((r.bottom - y) / r.height - FOOT) / (FULL - FOOT), 0.12, 1);
    if (depth === f.depth) return;
    f.depth = depth;
    settle(key);
  }
  function settle(key) {
    let depth = 0;
    for (const f of fingers.values()) if (f.pedal?.dataset.key === key) depth = Math.max(depth, f.depth);
    if (touch[key] === depth) return;
    touch[key] = depth;
    const el = pedals.find((p) => p.dataset.key === key);
    el.classList.toggle('on', depth > 0);
    el.style.setProperty('--depth', depth.toFixed(2));
  }
  function down(e) {
    if (!enabled()) return;
    if (e.pointerType !== 'mouse') {
      hud.classList.remove('pad');
      state.kind = lastKind = 'touch';
    }
    const f = { x: e.clientX, y: e.clientY };
    pedalAt(f);
    if (f.pedal) f.depth = 0;
    else if (e.currentTarget === deck) return;
    else if (e.pointerType !== 'mouse' && (e.clientX < innerWidth / 2) !== settings().lefty) {
      if ([...fingers.values()].some((o) => o.steer)) return;
      remember(e);
      f.steer = touch.held = true;
      f.half = (innerWidth * TRAVEL) / around(settings().touchSteer, 0.6, 1.7);
      steer.hidden = false;
      steer.style.cssText = 'left:' + (e.clientX - f.half) + 'px;top:' + e.clientY + 'px;width:' + 2 * f.half + 'px';
      knob.style.transform = '';
    } else {
      if (state.drag) return;
      f.look = state.drag = true;
      f.orbit = state.orbit;
      f.tilt = state.tilt;
    }
    e.preventDefault();
    capture(e);
    fingers.set(e.pointerId, f);
    if (f.pedal) { remember(e); press(f, e.clientY); }
  }
  function move(e) {
    const f = fingers.get(e.pointerId);
    if (!f || !enabled()) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (!f.look) remember(e);
    if (f.pedal) slide(f, e.clientX, e.clientY);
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
  let tapAt = -Infinity;
  function up(e, cancel = false) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    if (cancel) history.length = 0;
    else if (!f.look) remember(e);
    fingers.delete(e.pointerId);
    if (f.pedal) settle(f.pedal.dataset.key);
    else if (f.steer) {
      touch.steer = 0;
      touch.held = false;
      steer.hidden = true;
    } else {
      if (!cancel && enabled() && e.pointerType==='touch' && !f.moved) {
        const t = eventTime(e);
        if (t-tapAt<320) { act('horn'); tapAt = -Infinity; }
        else tapAt = t;
      }
      state.drag = [...fingers.values()].some((o) => o.look);
      if (!state.drag) state.orbit = state.tilt = 0;
    }
  }
  for (const el of [canvas, deck]) {
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('lostpointercapture', (e) => up(e, true));
    el.addEventListener('pointercancel', (e) => up(e, true));
  }
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => {
    back.delete(e.pointerId);
    up(e, type === 'pointercancel');
  });

  const shifts = document.querySelector('.shifts');
  for (const b of shifts.children) b.addEventListener('pointerdown', (e) => {
    if (!enabled()) return;
    e.preventDefault();
    shift = +b.dataset.shift;
    shiftAt = eventTime(e);
    padShift = false;
  });

  // 菜单返回和手柄重连时，只隔离仍按住的通道。两次采样之间直接反打也算过了中点。
  function samplePad(options, block, changed) {
    const hit = edges.step(pad);
    readDrivePad(pad, stick, options);
    stick.rear = +!!pad?.buttons[PAD.Y]?.pressed;
    stick.rewind = +!!pad?.buttons[PAD.LB]?.pressed;
    // 有的扳机松到底仍报 0.05–0.08。交接、重连或等回中时容忍这部分残量，
    // 否则切菜单一次，整条轴会永久等不到零。正常操控仍走内核的原曲线。
    const rest = .05 / (options.triggerFull - options.triggerDead);
    for (const k of channels) {
      if (block || blocked[k] || !padUsed || state.kind !== 'pad') {
        if ((k === 'throttle' || k === 'brake') && stick[k] <= rest) stick[k] = 0;
        else if ((k === 'steer' || k === 'lookX' || k === 'lookY') && Math.abs(stick[k]) <= .01) stick[k] = 0;
      }
      const sign = Math.sign(stick[k]);
      if (block) blocked[k] = sign;
      else if (changed || blocked[k] !== sign) blocked[k] = 0;
      if (blocked[k]) stick[k] = 0;
    }
    return block ? 0 : hit;
  }
  return {
    state,
    reset,
    discard,
    get pad() { return pad; },
    get rewinding() { return enabled() && !!(key('rewind') || back.size || stick.rewind); },
    // 失焦不驱动也不操作菜单。菜单里只把手柄交给选项导航。
    poll(now) {
      const drive = enabled();
      if (!drive && (live || keys.size || fingers.size || back.size || shift || holdKey)) reset();
      if (!focused || document.hidden) return;
      const prefs = settings(), previous = pad, wasPad = padUsed;
      const o = { ...PAD_SHAPED, dead: .02 + prefs.padDead * .32, curve: shape[prefs.padSteer] || shape.normal };
      const next = pickGamepad(pad, o);
      const changed = next?.index !== previous?.index || next?.id !== previous?.id;
      if (previous && (!next || previous.connected === false)) unplugged.add(previous.index);
      if (changed) clearPad();
      pad = next;
      if (!drive) {
        // 记录菜单最后一帧按住的通道。回到车里首帧才踩下的油门仍然立即响应。
        samplePad(o, true, changed);
        menuIndex = pad?.index ?? null;
        return;
      }
      live = true;
      const returning = menuIndex !== null && menuIndex === pad?.index;
      menuIndex = null;
      const rejoined = pad && (unplugged.delete(pad.index) || changed && previous?.index === pad.index);
      const touching = touch.held || touch.gas || touch.brake || touch.hand;
      const hit = samplePad(o, (arm && !returning) || rejoined, changed && !returning);
      arm = false;
      const has = (i) => (hit >> i) & 1;
      const active = stick.steer || stick.throttle || stick.brake || stick.handbrake || stick.lookX || stick.lookY;
      if (pad && (hit || active)) padUsed = true;
      if (!pad || touching || (!active && !hit && state.kind === 'key')) padUsed = false;
      const padAt = rememberPad(now);
      if (wasPad && !padUsed) {
        state.kind = lastKind;
        if (!state.drag) state.orbit = state.tilt = 0;
      }
      hud.classList.toggle('pad', padUsed);
      if (has(PAD.START)) { shift = 0; return act('pause'); }
      if (has(PAD.UP) && engage?.()) return;
      if (has(PAD.LS)) act('horn');
      if (has(PAD.X)) act('camera');
      if (has(PAD.BACK)) holdPad = now;
      if (holdPad !== null && (now - holdPad >= HOLD || !pad?.buttons[PAD.BACK]?.pressed)) {
        const long = now - holdPad >= HOLD;
        holdPad = null;
        act(long ? 'restart' : 'recover');
      }
      if (holdKey && now - holdKey.at >= HOLD) { holdKey = null; act('restart'); }
      if (has(PAD.LB)) act('rewind');
      if (has(PAD.RB) || has(PAD.B)) { shift = has(PAD.RB) ? 1 : -1; shiftAt = padAt; padShift = true; }
      if (padUsed) state.kind = 'pad';
      state.rear = !!(stick.rear || key('rear'));
      if (padUsed && !state.drag) {
        state.orbit = stick.lookX * Math.PI * .9;
        state.tilt = stick.lookY * .6 * (prefs.lookFlip ? -1 : 1);
      }
    },
    shift(at = Infinity) {
      if (!shift || shiftAt > at + .001) return 0;
      const v = shift;
      shift = 0;
      padShift = false;
      return enabled() ? v : 0;
    },
    read(at) {
      if (!enabled()) return { enabled: false, gas: 0, brake: 0, steer: 0, hand: 0, analog: true, analogPedals: true };
      const t = sample(history, at) || physical(), { side, gasKey, brakeKey } = t;
      // 触屏接管当前轴。两块踏板共用一个拇指，移向刹车时必须切断手柄油门。
      // 左手扶方向时右扳机应继续供油，点手刹也不应丢掉摇杆的反打。
      const p = sample(padHistory, at) || padSample;
      const foot = t.gas || t.brake ? off : p;
      // 抬指、扳机归零和摇杆回中也要以模拟轴的速率传给内核，直到下一次按键接管。
      if (t.held || !side && p.steer) analog = true;
      else if (side) analog = false;
      if (gasKey || brakeKey) analogPedals = false;
      else if (t.gas || t.brake || foot.throttle || foot.brake) analogPedals = true;
      else if (settings().autoGas) analogPedals = false;
      // 交替踩键和扣扳机时，每个踏板按上一次操控它的方式归零。
      if (gasKey) analogThrottle = false;
      else if (t.gas || foot.throttle) analogThrottle = true;
      if (brakeKey) analogBrake = false;
      else if (t.brake || foot.brake) analogBrake = true;
      return {
        enabled: true,
        gas: Math.max(t.gas, gasKey, foot.throttle),
        brake: Math.max(t.brake, brakeKey, foot.brake),
        steer: t.held ? t.steer : side || p.steer,
        hand: Math.max(t.hand, t.handKey, p.handbrake),
        analog, analogPedals, analogThrottle: settings().autoGas ? undefined : analogThrottle, analogBrake,
      };
    },
  };
}

// 进菜单时继续让内核处理按键沿与长按重复，只隔离弯中暂停仍推着的左摇杆。
export function menuController(actions) {
  const menu = createMenuPad(actions), still = [0, 0];
  const tilted = pad => !!pad && Math.max(Math.abs(pad.axes[0] || 0), Math.abs(pad.axes[1] || 0)) > .5;
  let turning = false, seen = false, ready = 0;
  return {
    idle(pad) {
      menu.idle();
      turning = tilted(pad);
      seen ||= !!pad;
      ready = 0;
    },
    poll(pad, now, home) {
      if (!pad) {
        ready = home ? now : 0;
        return menu.poll(null, now);
      }
      // 有些浏览器等第一次按键才公开设备。只在首页“继续上路”已经就绪且有新报告时接收首次确认。
      // 已在加载时按着、菜单换页或重连，都沿用内核的松键保护。
      if (!seen && ready && home && pad.timestamp >= ready && document.activeElement?.matches('.home-menu .go') &&
          (pad.buttons[PAD.A]?.pressed || pad.buttons[PAD.START]?.pressed)) {
        menu.poll({ index: pad.index, axes: still, buttons: [] }, now);
      }
      seen = true;
      turning &&= tilted(pad);
      menu.poll(turning ? { index: pad.index, buttons: pad.buttons, axes: still } : pad, now);
    },
  };
}
