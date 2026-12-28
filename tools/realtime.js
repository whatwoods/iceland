(async () => {
  while (!window.__g || !__g.stats().texturesReady || __g.stats().teleportReadyMs === null)
    await new Promise((resolve) => setTimeout(resolve, 100));
  const gl = __g.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?';
  const t = [], kmAt = [];
  // 限帧时浏览器仍会回调。只统计游戏真正执行的帧，起止都用同一只时钟。
  const start = await new Promise(requestAnimationFrame), before = __g.stats();
  let stats = before, last = start;
  while (last - start < 90000) {
    const now = await new Promise(requestAnimationFrame), next = __g.stats();
    if (next.frames === stats.frames) continue;
    const dt = now - last;
    last = now;
    stats = next;
    t.push(dt);
    if (dt > 25) kmAt.push([+stats.km.toFixed(3), +dt.toFixed(1)]);
  }
  const frames = stats.frames - before.frames;
  t.sort((a, b) => a - b);
  const q = (p) => +t[Math.ceil(p * t.length) - 1].toFixed(1);
  return { gpu, canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight], frames,
    fps: +(frames * 1000 / (last - start)).toFixed(2), km: +(stats.km - before.km).toFixed(3),
    median: q(.5), p95: q(.95), p99: q(.99), max: q(1), over25: kmAt.length,
    over33: t.filter((x) => x > 33).length, over50: t.filter((x) => x > 50).length,
    longFrames: kmAt.slice(0, 30), stats };
})()
