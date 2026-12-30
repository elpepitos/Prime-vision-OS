import { RateMeter } from '../core/fps-meter.js';

/**
 * Turnos para todo lo que mira la cámara.
 *
 * Garantías:
 *  - Solo se ejecuta una tarea a la vez. Con 4 GB de memoria, dos modelos en
 *    paralelo es la forma más rápida de que iOS cierre la app.
 *  - Carga diferida: `load()` se llama la primera vez que se activa la tarea.
 *  - Si una tarea va lenta, se saltan turnos. Nunca se acumula cola.
 *  - Al desactivarla se llama a `dispose()` y se libera su memoria.
 *  - `hold()` la detiene sin descargarla, para pausas cortas.
 *  - La prioridad adelanta, no acapara: una tarea rápida no deja sin turno a otra.
 *
 *  - `ready()` permite esperar a que haya un fotograma nuevo: repetir el anterior
 *    gasta batería y no aporta nada.
 *
 * Contrato de tarea: { id, hz, priority?, ready?(), load?(), run(t), dispose?(), onResult?(r) }
 */
export class InferenceScheduler {
  #tasks = new Map();
  #busy = false;
  #paused = new Set();
  #log;
  #now;

  constructor({ log, now = () => performance.now() } = {}) {
    this.#log = log;
    this.#now = now;
  }

  register(task) {
    if (!task?.id || typeof task.run !== 'function' || !(task.hz > 0)) {
      throw new Error('Tarea de visión mal definida');
    }
    this.#tasks.set(task.id, {
      ...task,
      priority: task.priority ?? 0,
      enabled: false,
      held: false,
      status: 'idle',
      last: -Infinity,
      failures: 0,
      cost: null,
      meter: new RateMeter({ windowMs: 3000, staleMs: 2000 }),
    });
  }

  async enable(id) {
    const task = this.#need(id);
    if (task.enabled) return;
    task.enabled = true;
    task.failures = 0;
    if (task.status !== 'idle') return;
    task.status = 'loading';
    try {
      await task.load?.();
      if (!task.enabled) {
        this.#unload(task);
        return;
      }
      task.status = 'ready';
    } catch (error) {
      task.enabled = false;
      task.status = 'idle';
      this.#log?.error('visión', `No se pudo cargar "${id}"`, error?.message);
      throw error;
    }
  }

  disable(id) {
    const task = this.#need(id);
    task.enabled = false;
    // Si está cargando o ejecutándose, se libera al terminar.
    if (task.status === 'ready') this.#unload(task);
  }

  hold(id, held) {
    this.#need(id).held = held;
  }

  setHz(id, hz) {
    this.#need(id).hz = hz;
  }

  pause(reason) {
    this.#paused.add(reason);
  }

  resume(reason) {
    this.#paused.delete(reason);
  }

  stats(id) {
    const task = this.#need(id);
    return { status: task.status, enabled: task.enabled, hz: task.meter.value(this.#now()), cost: task.cost };
  }

  /** Lo llama el bucle de dibujo. Como mucho arranca una tarea por llamada. */
  tick(t) {
    if (this.#busy || this.#paused.size > 0) return null;
    let chosen = null;
    let most = 0;
    for (const task of this.#tasks.values()) {
      if (!task.enabled || task.held || task.status !== 'ready') continue;
      const lateness = ((t - task.last) * task.hz) / 1000;
      // Quien espera un fotograma admite algo de holgura: si no, a 30 Hz con vídeo a
      // 30 FPS perdería uno de cada dos por llegar un milisegundo antes.
      if (lateness < (task.ready ? 0.8 : 0.98)) continue;
      if (task.ready && !task.ready()) continue;
      const urgency = lateness * (1 + task.priority);
      if (!chosen || urgency > most) {
        chosen = task;
        most = urgency;
      }
    }
    return chosen ? this.#run(chosen, t) : null;
  }

  async #run(task, t) {
    this.#busy = true;
    task.status = 'running';
    task.last = t;
    const started = this.#now();
    try {
      const result = await task.run(t);
      const ended = this.#now();
      task.cost = task.cost === null ? ended - started : task.cost * 0.8 + (ended - started) * 0.2;
      task.failures = 0;
      if (result !== null && task.enabled) {
        task.meter.tick(ended);
        task.onResult?.(result, ended);
      }
    } catch (error) {
      task.failures += 1;
      this.#log?.warn('visión', `Fallo en "${task.id}"`, error?.message);
      if (task.failures >= 5) {
        task.enabled = false;
        this.#log?.error('visión', `"${task.id}" desactivada tras 5 fallos seguidos`);
      }
    } finally {
      this.#busy = false;
      task.status = 'ready';
      if (!task.enabled) this.#unload(task);
    }
  }

  #unload(task) {
    task.status = 'idle';
    task.meter.reset();
    task.cost = null;
    try {
      task.dispose?.();
    } catch (error) {
      this.#log?.warn('visión', `Fallo al liberar "${task.id}"`, error?.message);
    }
  }

  #need(id) {
    const task = this.#tasks.get(id);
    if (!task) throw new Error(`Tarea de visión desconocida: ${id}`);
    return task;
  }
}
