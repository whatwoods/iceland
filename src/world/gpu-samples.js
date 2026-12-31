// 查询覆盖同帧的水面倒影、阴影和主画面，读取结果只在驱动报告可用时进行。
export function gpuSamples(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const queued = [];
  let run = null,
    active = null;
  function finish(values) {
    for (const q of run.pending) gl.deleteQuery(q);
    run.resolve(values);
    run = null;
  }
  return {
    // 最多排两帧。命令队列满时在动画回调之间等，避免随机阻塞在上传和绘制中。
    ready() {
      if (queued.length < 2) return true;
      if (gl.clientWaitSync(queued[0], gl.SYNC_FLUSH_COMMANDS_BIT, 0) === gl.TIMEOUT_EXPIRED) return false;
      gl.deleteSync(queued.shift());
      return true;
    },
    request(n = 40) {
      if (!ext) return Promise.resolve(null);
      if (run) throw Error('GPU 正在采样');
      return new Promise((resolve) => {
        run = {
          wanted: Math.min(180, Math.max(1, n | 0)),
          resolve,
          pending: [],
          values: [],
          start: performance.now(),
        };
      });
    },
    begin() {
      if (!run) return;
      if (gl.getParameter(ext.GPU_DISJOINT_EXT) || performance.now() - run.start > 60000) {
        finish(null);
        return;
      }
      while (run.pending.length && gl.getQueryParameter(run.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = run.pending.shift();
        run.values.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
      if (run.values.length >= run.wanted) {
        finish(run.values);
        return;
      }
      if (run.pending.length < 8 && run.values.length + run.pending.length < run.wanted) {
        active = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
      }
    },
    end() {
      if (active) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        run.pending.push(active);
        active = null;
      }
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence) queued.push(fence);
      gl.flush();
    },
  };
}
