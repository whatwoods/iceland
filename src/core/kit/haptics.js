// Browser transport. Coalesce physics samples into 25 Hz output slots.
// Trigger-capable pads receive one four-channel effect per slot.
// options.buzz(kind): the host's own short buzz ('light' | 'medium' | 'heavy'), for phones whose
// browser has no navigator.vibrate (iOS, mini-tool containers). It has no length or strength,
// so a slot picks the kind by strength and a steady rumble repeats it no oftener than BUZZ_GAP.
const SLOT = 40;
const empty = () => ({strong: 0, weak: 0, leftTrigger: 0, rightTrigger: 0});
const BUZZ = { min: 0.12, medium: 0.25, heavy: 0.55 }; // strength for a buzz, and for each kind
const BUZZ_GAP = { light: 140, medium: 100, heavy: 60 }; // ms before the next buzz after one
const clear = f => { f.strong = f.weak = f.leftTrigger = f.rightTrigger = 0; };

export function createHapticOutput(mobile, onSuspend, options = {}) {
  const buzz = typeof options.buzz === 'function' ? options.buzz : null;
  let buzzAt = -Infinity, buzzGap = 0;
  const peak = empty();
  let actuator = null, padIndex = -1, padId = '', selected = false, failedTrigger = false, failedDual = false;
  let active = '', next = null, previewUntil = 0, armed = false;
  let focused = document.hasFocus(), showing = true;
  let suspended = document.hidden || !focused;
  let generation = 0, lastRequest = 0;
  function cancelEffect() {
    generation++;
    try {
      if (active === 'phone') navigator.vibrate(0);
      else if (active && actuator && actuator.reset) Promise.resolve(actuator.reset()).catch(() => {});
    } catch { /* detached during output */ }
    active = '';
  }
  function stop() {
    cancelEffect(); next = null; previewUntil = 0; clear(peak);
  }
  function select(pad) {
    if (pad?.connected === false) pad = null;
    const handle = pad?.vibrationActuator ?? null;
    const index = pad ? pad.index : -1;
    const id = pad?.id ?? '';
    const changed = index !== padIndex || id !== padId || handle !== actuator;
    if (changed) {
      if (selected) stop();
      failedTrigger = failedDual = false;
    }
    selected = true; padIndex = index; padId = id; actuator = handle;
    return changed;
  }
  function mode() {
    if (actuator && actuator.playEffect) {
      const effects = actuator.effects;
      if (!failedTrigger && effects && effects.includes('trigger-rumble')) return 'trigger-rumble';
      if (!failedDual && (!effects || effects.includes('dual-rumble'))) return 'dual-rumble';
    }
    if (buzz) return 'host';
    return mobile && typeof navigator.vibrate === 'function' ? 'phone' : '';
  }
  // A touch or key means the page is in front, whatever hasFocus() said at load (some WebViews
  // start false and never send focus).
  const arm = () => { armed = true; if (!focused && !document.hidden) { focused = true; syncVisibility(); } };
  function syncVisibility() {
    const inactive = document.hidden || !focused || !showing;
    if (inactive === suspended) return;
    suspended = inactive;
    if (suspended) { stop(); onSuspend(); }
  }
  window.addEventListener('pointerdown', arm);
  window.addEventListener('keydown', arm);
  window.addEventListener('blur', () => { focused = false; syncVisibility(); });
  window.addEventListener('focus', () => { focused = true; syncVisibility(); });
  window.addEventListener('pagehide', () => { showing = false; syncVisibility(); });
  window.addEventListener('pageshow', () => { showing = true; focused = document.hasFocus(); syncVisibility(); });
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('gamepaddisconnected', e => {
    if (e.gamepad.index === padIndex && (e.gamepad.id ?? '') === padId && (e.gamepad.vibrationActuator ?? null) === actuator) {
      select(null); onSuspend();
    }
  });
  function send(strong, weak, lt, rt, epoch, request, expires) {
    const target = mode(), four = target === 'trigger-rumble';
    const left = four ? strong : Math.max(strong,lt);
    const right = four ? weak : Math.max(weak,rt);
    const strength = Math.max(left,right,lt,rt);
    if (!target || strength < .015) {
      if (active) cancelEffect();
      return;
    }
    if (target === 'host') {
      active = '';
      const now = performance.now();
      if (strength < BUZZ.min || now - buzzAt < buzzGap) return;
      const kind = strength >= BUZZ.heavy ? 'heavy' : strength >= BUZZ.medium ? 'medium' : 'light';
      buzzAt = now; buzzGap = BUZZ_GAP[kind];
      try { buzz(kind); } catch { /* not there after all */ }
      return;
    }
    if (target === 'phone') {
      try { active = navigator.vibrate(Math.max(1,Math.round(SLOT*strength))) ? 'phone' : ''; }
      catch { active = ''; }
      return;
    }
    function failed() {
      if (epoch !== generation) return;
      if (four) failedTrigger = true; else failedDual = true;
      if (request !== lastRequest) return;
      active = '';
      // A rejected API can fall through to the next supported output in this slot.
      // Delayed rejections cannot replay the collision after its deadline.
      if (performance.now() < expires) send(strong,weak,lt,rt,epoch,request,expires);
    }
    try {
      const effect = {duration:65, startDelay:0, strongMagnitude:left, weakMagnitude:right};
      if (four) { effect.leftTrigger = lt; effect.rightTrigger = rt; }
      active = target;
      Promise.resolve(actuator.playEffect(target,effect)).catch(failed);
    } catch { failed(); }
  }
  return {
    stop, selectGamepad:select,
    get listening() { return !suspended; },
    available(pad) { select(pad); return !suspended && !!mode(); },
    preview(pad) {
      select(pad); arm();
      if (!mode() || suspended) return false;
      previewUntil = performance.now() + 200;
      return true;
    },
    capture(f) {
      if (suspended) return;
      peak.strong = Math.max(peak.strong,f.strong); peak.weak = Math.max(peak.weak,f.weak);
      peak.leftTrigger = Math.max(peak.leftTrigger,f.leftTrigger); peak.rightTrigger = Math.max(peak.rightTrigger,f.rightTrigger);
    },
    flush(now, pad, gain) {
      select(pad);
      if (!armed && pad && pad.buttons.some(b => b.pressed)) arm();
      if (suspended || !armed || !(gain > 0)) { if (active) stop(); else clear(peak); return; }
      if (next !== null && now < next) return;
      // Stay on the original 40 ms grid. A late render sends the current peak once.
      next = next === null ? now + SLOT : next + (1 + Math.floor((now-next)/SLOT))*SLOT;
      if (now < previewUntil) {
        peak.strong = Math.max(peak.strong,.4); peak.weak = Math.max(peak.weak,.25);
        peak.leftTrigger = Math.max(peak.leftTrigger,.18); peak.rightTrigger = Math.max(peak.rightTrigger,.18);
      }
      const strong = gain*peak.strong, weak = gain*peak.weak;
      const lt = gain*peak.leftTrigger, rt = gain*peak.rightTrigger;
      clear(peak);
      send(strong,weak,lt,rt,generation,++lastRequest,performance.now()+(next-now));
    },
  };
}
