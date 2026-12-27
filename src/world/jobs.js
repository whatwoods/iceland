// 高速时按一帧驶过的米数增加生成预算。留出最后一个短切片的余量。
export function travelBudget(speed, dt) {
  return .65 + Math.min(2.12, Math.abs(speed)*dt*1.2);
}

const SLICE = .17;
// 每个生成器在短行或短路段后交还执行权，所有驾驶期工作共用同一份帧预算。
export class Jobs {
  constructor() {
    this.queue = [];
    this.clock = 0;
    this.peak = 0;
    this.last = 0;
    this.totals = {};
    this.slowest = {};
  }
  add(generator, priority = 0, label = 'generate', owner) {
    // 移动窗口只需最新原点。移除旧任务，避免车已驶离后仍保留整条待生成队列。
    // 接替同一窗口的任务继承等待顺序，换格不会把它一次次推到末尾。
    let due = this.clock;
    if (owner) {
      const index = this.queue.findIndex((job) => job.owner === owner);
      if (index >= 0) {
        const [old] = this.queue.splice(index, 1);
        due = old.due;
        old.generator.return();
        old.resolve();
      }
    }
    return new Promise((resolve, reject) => {
      // 近路床每移 64 米就要提交，赶不上会影响车轮。远路床只作远景，允许分摊。
      const weight = label === 'roadbed' && priority > 0 ? .18 :
        label === 'generate' ? .54 : 1 / Math.max(.6, 1 + priority*.55);
      const job = { generator, priority, label, owner, resolve, reject, due, weight };
      const index = this.queue.findIndex((other) => other.priority < priority);
      if (index < 0) this.queue.push(job);
      else this.queue.splice(index, 0, job);
      if (this.wake) this.wake();
    });
  }
  // 解码和地形装载保留严格优先级。路床、车流、石头和路面轮流获得时间片。
  // 生成器一次 yield 往往只做八个采样。按用时分配，不能简单按 yield 个数轮换。
  next(minimum) {
    const first = this.queue[0];
    if (first.priority >= 2) return first;
    let best = first;
    for (let i=1; i<this.queue.length; ++i) {
      const job = this.queue[i];
      if (job.priority < minimum) break;
      if (job.due < best.due) best = job;
    }
    this.clock = best.due;
    return best;
  }
  run(budget = .65, minPriority = -Infinity) {
    const start = performance.now();
    while (this.queue.length && this.queue[0].priority >= minPriority && performance.now() - start < budget) {
      const job = this.next(minPriority);
      const begin = performance.now();
      let before = begin;
      try {
        for (;;) {
          const result = job.generator.next();
          const now = performance.now(), elapsed = now - before;
          this.totals[job.label] = (this.totals[job.label] || 0) + elapsed;
          this.slowest[job.label] = Math.max(this.slowest[job.label] || 0, elapsed);
          if (result.done) {
            this.queue.splice(this.queue.indexOf(job), 1);
            job.resolve(result.value);
            break;
          }
          const used = now - begin;
          if (used >= SLICE || now - start >= budget || this.queue[0].priority >= 2) {
            // 系统抢占或一次垃圾回收不算作持续占用，避免下一轮饿死同一层。
            job.due += Math.min(.42,used)*job.weight;
            break;
          }
          before = now;
        }
      } catch (error) {
        this.queue.splice(this.queue.indexOf(job), 1);
        job.reject(error);
      }
    }
    this.last = performance.now() - start;
    this.peak = Math.max(this.last, this.peak);
  }
}

// 用户点了换车、切进驾驶室后，不用等下一帧再解码。仍按短片段把主线程还给输入和绘制。
// 瓦片和车流留在原来的帧预算内。启动、传送时沿用原来的全队列调度。
export const foreground = 4;
export function pumpJobs(jobs, booting, travelling) {
  const pump = new MessageChannel();
  let scheduled = false;
  const urgent = () => jobs.queue.length && jobs.queue[0].priority >= foreground;
  jobs.wake = () => {
    if (!scheduled && (booting() || travelling() || urgent())) {
      scheduled = true;
      pump.port2.postMessage(0);
    }
  };
  pump.port1.onmessage = () => {
    scheduled = false;
    if (booting()) jobs.run(4);
    else if (travelling()) jobs.run();
    else if (urgent()) jobs.run(.65, foreground);
    if (jobs.queue.length) jobs.wake();
  };
  return () => {
    jobs.wake = null;
    pump.port1.close();
    pump.port2.close();
  };
}
