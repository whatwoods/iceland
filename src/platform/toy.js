// B 站 Toy：云存档、横屏安全区、存相册。window.toy 只在 B 站产物里有，别处全部跳过。
const CHUNK = 1000, MOST = 120;
export const toy = () => {
  const t = window.toy;
  return t && typeof t.isSupport === 'function' ? t : null;
};
const seen = new Map();
export function can(name) {
  if (!toy()) return Promise.resolve(false);
  if (!seen.has(name)) seen.set(name, Promise.resolve().then(() => toy().isSupport(name)).then(Boolean, () => false));
  return seen.get(name);
}
const within = (job, ms) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(Error('超时')), ms))]);
/** 云端存一份字符串：切成一千字节的块，另记块数和时刻。存档都是 ASCII 和少量中文，先转义成 ASCII。 */
export function toyCloud(name) {
  let ready = false, blocks = 0, next = null, busy = false, wait = 15000, until = 0;
  const ascii = (s) => s.replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return {
    async read() {
      if (!(await can('getCloudStorage')) || !(await can('setCloudStorage'))) return null;
      const all = await within(toy().getCloudStorage(), 4000);
      ready = true;
      const head = /^(\d+):(\d+)$/.exec(all?.[name + '-m'] || '');
      if (!head) return null;
      blocks = +head[1];
      let value = '';
      for (let i = 0; i < blocks; i++) {
        if (typeof all[name + '-' + i] !== 'string') return null;
        value += all[name + '-' + i];
      }
      return { value, at: +head[2] };
    },
    write(value, at) { next = { value: ascii(value), at }; },
    /** 平台按整个作品共享调用额度：只在离开、暂停、结算时写。 */
    async flush() {
      if (!ready || busy || !next || Date.now() < until) return;
      const { value, at } = next, n = Math.ceil(value.length / CHUNK), items = {};
      next = null;
      if (n > MOST) return;
      for (let i = 0; i < n; i++) items[name + '-' + i] = value.slice(i * CHUNK, (i + 1) * CHUNK);
      items[name + '-m'] = n + ':' + at;
      busy = true;
      try {
        await toy().setCloudStorage(items);
        const old = [];
        for (let i = n; i < blocks; i++) old.push(name + '-' + i);
        blocks = n;
        wait = 15000;
        if (old.length && (await can('removeCloudStorage'))) await toy().removeCloudStorage(old).catch(() => {});
      } catch (e) {
        next = next || { value, at };
        if (e?.code === 307044) until = Date.now() + (wait = Math.min(wait * 2, 600000));
      } finally {
        busy = false;
      }
    },
  };
}
/** 横屏沉浸，并把安全区交给 apply({ top, right, bottom, left })。右上角有平台按钮。 */
export async function toyScreen(apply) {
  if (await can('setContainerMode')) await toy().setContainerMode({ orientation: 'landscape', immersive: true }).catch(() => {});
  if (!(await can('getContainerState'))) return;
  const use = (s) => {
    const a = s?.safeArea;
    if (!a) return;
    const k = s.viewport?.width ? innerWidth / s.viewport.width : 1;
    apply({ top: (a.top || 0) * k, right: (a.right || 0) * k, bottom: (a.bottom || 0) * k, left: (a.left || 0) * k });
  };
  use(await toy().getContainerState().catch(() => null));
  if (await can('onContainerChange')) toy().onContainerChange(use);
}
export const toySave = (url) => toy().saveImageToAlbum({ base64Data: url });
