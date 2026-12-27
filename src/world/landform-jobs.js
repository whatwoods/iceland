// 景点与道路共用生成队列。传送在队列清空后出画，驾驶中沿用总预算。
// 镜头离开时停止推进，不阻塞下一处；重返原地可接着构建。
export function landformJobs(ground, label, limit = Infinity) {
  const jobs = ground.jobs;
  let current, queued, active;
  function* drain(task) {
    try {
      while (active && current === task) {
        if (task.next().done) { current = null; return; }
        yield;
      }
    } finally {
      if (queued === task) queued = null;
    }
  }
  return {
    start(task) {
      current?.return();
      current = task;
    },
    update(on) {
      active = on;
      if (!current || !active) return;
      if (jobs) {
        if (queued !== current) {
          queued = current;
          jobs.add(drain(current), 0, label, drain);
        }
        return;
      }
      // 独立地形检查没有主循环和共享队列。
      const until = performance.now() + 1.6;
      for (let i = 0; i < limit; i++) {
        if (current.next().done) { current = null; return; }
        if (performance.now() >= until) return;
      }
    },
  };
}
