// 性能面板。简单：帧率、慢帧、卡在哪。详细：再加耗时分项、绘制量、显存对象、设备和 WebGPU 是否可用。只显示，不上传。
const mid = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0);
const ms = (v) => v.toFixed(1) + ' ms';

/** 帧时够不够、不够时卡在哪边。gpu 为 null 表示这台设备测不到，只能从 CPU 占比推断。 */
export function verdict({ gap, cpu, gpu, cap }) {
  if (gap <= (1000 / cap) * 1.08) return '流畅';
  if (gpu != null) return Math.max(cpu, gpu) < gap * .6 ? '在等屏幕或系统' : gpu >= cpu ? '卡在显卡' : '卡在 CPU';
  return cpu > gap * .7 ? '卡在 CPU' : '多半卡在显卡';
}

async function webgpu() {
  if (!isSecureContext) return '不可用（页面不是安全来源）';
  if (!navigator.gpu) return '不支持';
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return '有接口，没有可用显卡';
    const info = adapter.info || {};
    return '可用' + (info.isFallbackAdapter || adapter.isFallbackAdapter ? '（软件模拟）' : '') + (info.vendor ? ' ' + info.vendor + ' ' + (info.architecture || '') : '');
  } catch {
    return '有接口，启动失败';
  }
}

/** read() 给出当前画面的计数；gpu 是 gpu-samples.js 的采样器。 */
export function perfPanel({ root, gl, gpu, read }) {
  let level = 'off', at = 0, gpuMs = null, gpuAsk = false, webgpuText = '';
  const gaps = [], cpus = [], line = document.createElement('b'), rows = document.createElement('pre'), chart = document.createElement('canvas');
  chart.width = 180;
  chart.height = 36;
  root.append(line, chart, rows);
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  const device = String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60);
  function ask() {
    if (gpuAsk) return;
    gpuAsk = true;
    // 别的工具正在采样时会直接抛错，下一轮再问。
    Promise.resolve().then(() => gpu.request(20)).then((v) => { gpuMs = v ? mid(v) : null; }, () => {}).then(() => { gpuAsk = false; });
  }
  function draw() {
    const c = chart.getContext('2d'), w = chart.width, h = chart.height;
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,.3)';
    c.fillRect(0, h - 16.7 * .6, w, 1);
    gaps.slice(-w / 2).forEach((v, i) => {
      c.fillStyle = v > 34 ? '#ff5a4a' : v > 18 ? '#ffc21a' : '#7ddc8a';
      const tall = Math.min(h, v * .6);
      c.fillRect(i * 2, h - tall, 1.5, tall);
    });
  }
  return {
    level(next) {
      level = next;
      root.hidden = next === 'off';
      root.className = next;
      gaps.length = cpus.length = 0;
      if (next === 'detail' && !webgpuText) {
        webgpuText = '检测中';
        webgpu().then((t) => { webgpuText = t; });
      }
    },
    /** gap 两帧间隔，cpu 这一帧脚本用时，cap 帧数上限。 */
    frame(now, gap, cpu, cap) {
      if (level === 'off') return;
      // 切后台、换场的大间隔不算进帧率。
      if (gap > 0 && gap < 1000) {
        gaps.push(gap);
        cpus.push(cpu);
        if (gaps.length > 240) gaps.shift(), cpus.shift();
      }
      if (now - at < 500 || !gaps.length) return;
      at = now;
      ask();
      const mean = gaps.reduce((s, v) => s + v, 0) / gaps.length, slow = gaps.slice().sort((a, b) => b - a)[Math.floor(gaps.length * .01)];
      const busy = mid(cpus), state = verdict({ gap: mean, cpu: busy, gpu: gpuMs, cap });
      line.textContent = Math.round(1000 / mean) + ' 帧　慢帧 ' + Math.round(1000 / slow) + '　' + state;
      if (level !== 'detail') return;
      draw();
      const s = read(), output = s.width + '×' + s.height;
      const scaled = s.scene && (s.scene.width !== s.width || s.scene.height !== s.height);
      rows.textContent = [
        ['帧间隔', ms(mean) + '，最慢 ' + ms(slow)],
        ['CPU', ms(busy) + '（物理 ' + ms(s.physics) + '，生成 ' + ms(s.generate) + '，绘制 ' + ms(s.submit) + '）'],
        ['显卡', gpuMs == null ? '这台设备测不到' : ms(gpuMs)],
        ['绘制', s.calls + ' 次，' + (s.triangles / 1e4).toFixed(1) + ' 万三角'],
        ['画面', (scaled ? s.scene.width + '×' + s.scene.height + ' / ' : '') + output + '，' + s.quality],
        ['对象', '贴图 ' + s.textures + '，网格 ' + s.geometries + '，程序 ' + s.programs],
        ['内存', performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : '测不到'],
        ['显卡型号', device],
        ['WebGPU', webgpuText],
      ].map(([k, v]) => k + '　' + v).join('\n');
    },
  };
}
