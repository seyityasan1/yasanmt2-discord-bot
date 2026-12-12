// Çakışma korumalı merkezi zamanlayıcı (tüm interval'leri temiz kapatır)
class Scheduler {
  constructor() {
    this.jobs = new Map();
  }

  register(name, intervalMs, fn, { runImmediately = false } = {}) {
    if (!Number.isFinite(intervalMs) || intervalMs < 1000) {
      throw new Error(`Geçersiz zamanlayıcı aralığı (${name}): ${intervalMs}`);
    }
    this.unregister(name);

    const job = { name, running: false, timer: null };
    const runSafely = async () => {
      if (job.running) return;
      job.running = true;
      try {
        await fn();
      } catch (err) {
        console.log(`⚠️ Zamanlayıcı hatası [${name}]: ${err?.message || err}`);
      } finally {
        job.running = false;
      }
    };

    job.timer = setInterval(runSafely, intervalMs);
    this.jobs.set(name, job);
    if (runImmediately) {
      runSafely();
    }
  }

  unregister(name) {
    const existing = this.jobs.get(name);
    if (existing) {
      clearInterval(existing.timer);
      this.jobs.delete(name);
    }
  }

  stopAll() {
    for (const [, job] of this.jobs) {
      clearInterval(job.timer);
    }
    this.jobs.clear();
  }
}

module.exports = { Scheduler };
