/**
 * Único requestAnimationFrame de la aplicación.
 *
 * Tener un solo bucle permite pausarlo todo de golpe, limitar los FPS desde un
 * sitio y medir el ritmo real de dibujo. Si nadie está suscrito, no hay bucle.
 */
export class FrameLoop {
  #tasks = new Map();
  #pauses = new Set();
  #handle = null;
  #raf;
  #caf;
  #cap = 60;
  #lastFrame = -Infinity;
  #log;

  constructor({ raf, caf, log } = {}) {
    this.#raf = raf ?? ((fn) => requestAnimationFrame(fn));
    this.#caf = caf ?? ((id) => cancelAnimationFrame(id));
    this.#log = log;
  }

  get running() {
    return this.#handle !== null;
  }

  get size() {
    return this.#tasks.size;
  }

  /** @returns {() => void} función que retira la tarea */
  add(id, fn, { fps = 60 } = {}) {
    this.#tasks.set(id, { fn, fps, last: -Infinity, failures: 0 });
    this.#sync();
    return () => this.remove(id);
  }

  remove(id) {
    this.#tasks.delete(id);
    this.#sync();
  }

  setFps(id, fps) {
    const task = this.#tasks.get(id);
    if (task) task.fps = fps;
  }

  /** Tope global. 30 en ahorro de energía, 60 en uso normal. */
  setCap(fps) {
    this.#cap = fps;
  }

  pause(reason) {
    this.#pauses.add(reason);
    this.#sync();
  }

  resume(reason) {
    this.#pauses.delete(reason);
    this.#sync();
  }

  #sync() {
    const shouldRun = this.#tasks.size > 0 && this.#pauses.size === 0;
    if (shouldRun && this.#handle === null) {
      this.#handle = this.#raf(this.#tick);
    } else if (!shouldRun && this.#handle !== null) {
      this.#caf(this.#handle);
      this.#handle = null;
    }
  }

  #tick = (t) => {
    this.#handle = this.#raf(this.#tick);
    // Margen de 3 ms: los pulsos de la pantalla no llegan exactamente a tiempo.
    if (t - this.#lastFrame < 1000 / this.#cap - 3) return;
    this.#lastFrame = t;

    for (const [id, task] of [...this.#tasks]) {
      const elapsed = t - task.last;
      if (elapsed < 1000 / task.fps - 3) continue;
      const dt = Number.isFinite(elapsed) ? Math.min(elapsed, 250) : 16;
      task.last = t;
      try {
        task.fn(t, dt);
        task.failures = 0;
      } catch (error) {
        task.failures += 1;
        this.#log?.error('bucle', `Fallo en "${id}"`, error?.message);
        // Una tarea rota no puede arrastrar al resto ni inundar el registro.
        if (task.failures >= 3) {
          this.#log?.error('bucle', `"${id}" retirada tras 3 fallos seguidos`);
          this.remove(id);
        }
      }
    }
  };
}
