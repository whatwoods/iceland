// CDP 台架共用。按导航 ID 等待带模块脚本的页面完成加载。
export async function loadPage({ send, on }, url) {
  await send('Page.enable');
  await send('Page.setLifecycleEventsEnabled', { enabled: true });
  // about:blank 也可能在 Page.navigate 之后发出 load。按导航 ID 等待测试页自身。
  const complete = new Set();
  let done;
  on('Page.lifecycleEvent', ({ name, loaderId }) => {
    if (name !== 'load') return;
    complete.add(loaderId);
    done?.();
  });
  const { loaderId, errorText } = await send('Page.navigate', { url });
  if (errorText) throw Error(errorText);
  if (!complete.has(loaderId)) await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('载入测试页超时 ' + url)), 90000).unref();
    done = () => { if (complete.has(loaderId)) { clearTimeout(timer); resolve(); } };
  });
}
