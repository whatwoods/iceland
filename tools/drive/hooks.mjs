// 在 Node 里载入浏览器模块：JSON 直接导入，DOM 用空壳顶着。
import { registerHooks } from 'node:module';
registerHooks({
  load(url, ctx, next) {
    return next(url, url.endsWith('.json') ? { ...ctx, format: 'json', importAttributes: { type: 'json' } } : ctx);
  },
});
const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : el()), apply: () => el(), set: () => true });
globalThis.document ??= { createElement: () => el(), querySelector: () => el(), addEventListener() {} };
globalThis.window ??= globalThis;
