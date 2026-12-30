/**
 * Resumen estadístico de una serie de FPS. `low` es el percentil 5: lo que se
 * nota al usarlo son los peores momentos, no la media.
 */
export function summarize(values) {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mean = clean.reduce((sum, value) => sum + value, 0) / clean.length;
  const low = clean[Math.floor((clean.length - 1) * 0.05)];
  return { mean, low, min: clean[0], max: clean.at(-1), samples: clean.length };
}

/**
 * Prueba de 60 segundos con una muestra por segundo. Existe porque el autor no
 * tuvo un iPhone 13 delante: quien sí lo tiene puede obtener cifras reales.
 */
export function createBenchmark({ seconds = 60, read, timers = globalThis, now = () => new Date().toISOString() }) {
  let timer = null;
  let samples = [];
  let report = null;
  const listeners = new Set();
  const notify = () => {
    for (const fn of [...listeners]) fn();
  };

  function finish() {
    timers.clearInterval(timer);
    timer = null;
    const last = samples.at(-1) ?? {};
    report = {
      date: now(),
      seconds: samples.length,
      mode: last.mode ?? 'sin modo',
      powerSave: last.powerSave ?? false,
      profiles: [...new Set(samples.map((sample) => sample.profile))],
      resolution: last.resolution ?? null,
      video: summarize(samples.map((sample) => sample.video)),
      render: summarize(samples.map((sample) => sample.render)),
      analysisMs: summarize(samples.map((sample) => sample.analysisMs)),
      handsHz: summarize(samples.map((sample) => sample.handsHz)),
      handsMs: summarize(samples.map((sample) => sample.handsMs)),
    };
    notify();
  }

  return {
    start() {
      if (timer !== null) return;
      samples = [];
      report = null;
      timer = timers.setInterval(() => {
        samples.push(read());
        if (samples.length >= seconds) finish();
        else notify();
      }, 1000);
      notify();
    },
    cancel() {
      if (timer === null) return;
      timers.clearInterval(timer);
      timer = null;
      samples = [];
      notify();
    },
    state: () => ({ running: timer !== null, remaining: seconds - samples.length, report }),
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
