// 画质自动档（来自城市赛道、纽博格林的 src/render/autoq.ts）：按局内实测帧率在一串「画质档 × 分辨率比例」之间走。
// 每 2 秒算一次平均帧率：低于 DOWN 就往下走一级；连续三次高于 UP 再往上走一级，不超过起点。
// 往下走一级后帧率没涨（< 5%）说明瓶颈不在像素（CPU、或者设备把刷新锁在 30），退回去、不再调。
// 同一级往下掉过两次就不再升到它，免得来回跳。

/** 默认的一串「画质档 × 分辨率比例」（城市赛道那串）。游戏可以传自己的 ladder，比如顶上加 ultra。 */
/** @type {(readonly [string, number])[]} */
export const LADDER = [
  ['high', 1], ['mid', 1], ['mid', 0.88], ['mid', 0.78], ['low', 0.88], ['low', 0.76],
];
const WINDOW = 2, DOWN = 38, UP = 55;

/**
 * apply(tier, scale)：换档时调。start：从 ladder 第几级起步。
 * 选项 ladder（默认 LADDER）、down（某一级的降档线，函数 (tier) => fps，默认恒 38；比如 ultra 要稳过 50 帧才留）。
 * @param {(tier: string, scale: number) => void} apply
 * @param {number} start
 * @param {{ ladder?: readonly (readonly [string, number])[], down?: (tier: string) => number, recover?: boolean, initial?: number }} [options]
 */
export function createAutoQuality(apply, start, { ladder: LADDER_ = LADDER, down = () => DOWN, recover = false, initial = start } = {}) {
  const LADDER = LADDER_;
  if (recover) return recovering(i => apply(...LADDER[i]), start, initial, LADDER, down);
  let i = start, top = start, sum = 0, n = 0, skip = 1, fast = 0, locked = false;
  /** @type {{ from: number, fps: number } | null} */
  let probe = null;
  const drops = LADDER.map(() => 0);
  const go = (k) => { i = k; apply(LADDER[i][0], LADDER[i][1]); skip = 1; };
  function decide(fps) {
    if (probe) {
      const p = probe; probe = null;
      if (fps < p.fps * 1.05) { go(p.from); locked = true; return; }
    }
    if (fps < down(LADDER[i][0]) && i < LADDER.length - 1) {
      drops[i]++;
      if (drops[i] >= 2) top = Math.max(top, i + 1);
      probe = { from: i, fps };
      fast = 0;
      go(i + 1);
    } else if (fps > UP && i > top) {
      if (++fast >= 3) { fast = 0; go(i - 1); }
    } else fast = 0;
  }
  return {
    get level() { return i; },
    get locked() { return locked; },
    /** 局内每帧调；dt 秒。卡顿（> 0.1 s）不算，切了档之后的第一个窗口也不算（着色器、缓冲重建） */
    frame(dt) {
      if (locked || dt > 0.1) return;
      sum += dt; n++;
      if (sum < WINDOW) return;
      const fps = n / sum;
      sum = 0; n = 0;
      if (skip > 0) { skip--; return; }
      decide(fps);
    },
    /** 离开局内（菜单、暂停）时清掉没算完的窗口 */
    reset() { sum = 0; n = 0; skip = 1; },
    /** 新开一局：上一局「降了也没用」的判断作废，重新试（场景不同，瓶颈可能也不同） */
    unlock() { locked = false; probe = null; sum = 0; n = 0; skip = 1; },
  };
}

// 手选画质的动态分辨率：画质档不动，只按实测帧率调渲染比例。
// 真机（A18 Pro，高画质，林子）：刚加载完 17 ms/帧，满负荷画二十来秒后 GPU 整体慢约 2.5 倍，
// 停在 41-45 ms；关掉单项效果都小，只有少画像素稳定有效（主场景只画四分之一像素 41 → 29 ms）。
// 每秒算一次平均帧率：低于 DOWN 降一级（低于 30 帧一次降两级）；连续三次高于 UP 升一级。
// 降了没涨（< 5%）说明瓶颈不在像素（或设备把刷新锁在 30），退回去这一局不再调；同一级降过两次就不再升到它。
const SCALES = [1, 0.9, 0.8, 0.72, 0.65, 0.6];
const DYN_WINDOW = 1, DYN_DOWN = 40, DYN_UP = 55;

/** @param {(scale: number) => void} apply
 * @param {{recover?:boolean}} [options]
 */
export function createDynamicScale(apply, { recover = false } = {}) {
  if (recover) {
    const q = recovering(i => apply(SCALES[i]), 0, 0, null, null);
    return { get scale() { return SCALES[q.level]; }, get locked() { return q.locked; },
      frame: q.frame, reset: q.reset, unlock: q.unlock };
  }
  let i = 0, top = 0, sum = 0, n = 0, skip = 1, fast = 0, locked = false;
  /** @type {{ from: number, fps: number } | null} */
  let probe = null;
  const drops = SCALES.map(() => 0);
  const go = (k) => { i = k; apply(SCALES[i]); skip = 1; };
  function decide(fps) {
    if (probe) {
      const p = probe; probe = null;
      if (fps < p.fps * 1.05) { go(p.from); locked = true; return; }
    }
    if (fps < DYN_DOWN && i < SCALES.length - 1) {
      drops[i]++;
      if (drops[i] >= 2) top = Math.max(top, i + 1);
      probe = { from: i, fps };
      fast = 0;
      go(Math.min(SCALES.length - 1, i + (fps < 30 ? 2 : 1)));
    } else if (fps > DYN_UP && i > top) {
      if (++fast >= 3) { fast = 0; go(i - 1); }
    } else fast = 0;
  }
  return {
    get scale() { return SCALES[i]; },
    get locked() { return locked; },
    /** 局内每帧调；dt 秒。卡顿（> 0.1 s）不算，换比例后的第一个窗口也不算（渲染目标重建） */
    frame(dt) {
      if (locked || dt > 0.1) return;
      sum += dt; n++;
      if (sum < DYN_WINDOW) return;
      const fps = n / sum;
      sum = 0; n = 0;
      if (skip > 0) { skip--; return; }
      decide(fps);
    },
    reset() { sum = 0; n = 0; skip = 1; },
    /** 新开一局：解除「降了也没用」的锁，比例沿用（发热不会因为换一局就消失） */
    unlock() { locked = false; probe = null; sum = 0; n = 0; skip = 1; },
  };
}

// 以行驶中的实际时间为准。试降一档没有收益时恢复清晰度，记住当时的帧率。
// 这样稳定的 30 Hz 宿主不会来回切档。若发热后继续降速或负载已明显改变，
// 重新评估当前路段。试升失败的档位暂缓再次尝试，冷却后允许逐级恢复。
function recovering(apply, first, initial, ladder, threshold) {
  const automatic = !!ladder;
  const count = automatic ? ladder.length : SCALES.length;
  if (!Number.isInteger(first) || first < 0 || first >= count) throw new RangeError('Invalid quality level');
  if (!Number.isInteger(initial) || initial < first || initial >= count) throw new RangeError('Invalid initial quality');
  const windowSeconds = automatic ? 1.5 : 1;
  let previewing = false;
  const retryAfter = new Float32Array(count);
  let i = initial, t = 0, sum = 0, worst = 0, n = 0, warmup = true;
  let fast = 0, changed = 0, holding = 0, lastUp = -60, severe = 0;
  /** @type {{from:number, fps:number}|null} */
  let probe = null;

  function reset() {
    sum = worst = n = fast = changed = severe = 0;
    warmup = true;
  }
  function move(level) {
    reset();
    i = level;
    apply(i);
  }
  function decide(fps) {
    if (holding) {
      // A single slow corner must not restart probing on a capped display.
      const shifted = fps < holding * .84 || fps > holding * 1.22;
      changed = shifted ? changed + 1 : 0;
      if (changed < 2) return;
      changed = holding = 0;
    }
    if (probe) {
      const { from, fps: baseline } = probe;
      probe = null;
      if (fps < baseline * 1.05) {
        holding = baseline;
        move(from);
        return;
      }
      retryAfter[from] = t + (t - lastUp < 8 ? 30 : 9);
    }
    const down = previewing ? 24 : automatic ? threshold(ladder[i][0]) : DYN_DOWN;
    if (fps < down && i + 1 < count) {
      probe = { from: i, fps };
      // Under heavy load skip one pixel step but keep all effects at the
      // selected tier. Automatic mode keeps every transition between tiers.
      const jump = !automatic && fps < 30 ? 2 : 1;
      move(Math.min(count - 1, i + jump));
    } else if (fps > UP && i > (previewing ? initial : first) && t >= retryAfter[i - 1]) {
      if (++fast >= 3) { lastUp = t; move(i - 1); }
    } else fast = 0;
  }
  return {
    get level() { return i; },
    get locked() { return holding > 0; },
    frame(dt, preview = false) {
      // The garage and intro may need relief before the player takes control.
      // A 30 Hz menu stays at full resolution. Its load cannot be used to
      // infer driving headroom for ultra, or to lock a race to the menu rate.
      if (previewing !== preview) {
        previewing = preview; reset(); holding = 0; probe = null;
      }
      // Ignore a lone compile spike. Take sustained overload seriously.
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      if (dt > 8) { reset(); return; }
      severe = dt >= .125 ? severe + 1 : 0;
      if (severe >= 4) {
        holding = 0; probe = null; severe = 0;
        if (i < count - 1) {
          retryAfter[i] = t + 9;
          // Skip intermediate pixel scales if even the menu is under 8 Hz.
          let next = i + (automatic ? 1 : 2);
          if (previewing && automatic) {
            // 低于 8 帧的预览直接换到下一档，跳过同档的中间分辨率。
            while (next < count && ladder[next][0] === ladder[i][0]) next++;
          }
          move(Math.min(count - 1, next));
          return;
        }
      }
      if (dt > .25) { fast = 0; return; }
      sum += dt; n++; t += dt;
      worst = Math.max(worst, dt);
      if (sum < windowSeconds) return;
      // Discard at most one isolated compile/GC spike. Recurrent stalls still count.
      const trim = n >= 14 && worst > 2.5 * sum / n;
      const fps = trim ? (n - 1) / (sum - worst) : n / sum;
      sum = n = worst = 0;
      if (warmup) { warmup = false; return; }
      decide(fps);
    },
    reset,
    unlock() {
      reset();
      holding = 0; probe = null;
    },
  };
}
