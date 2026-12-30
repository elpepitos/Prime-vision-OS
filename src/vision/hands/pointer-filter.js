import { OneEuroFilter } from './one-euro-filter.js';

/**
 * Suaviza el temblor y descuenta parte del retraso.
 *
 * El filtro One Euro calma la mano quieta y deja pasar la rápida. Después, el
 * cursor se adelanta lo que la mano ha avanzado mientras el modelo pensaba. Solo
 * a partir de cierta velocidad: adelantar una mano quieta amplificaría el temblor.
 */
export class PointerFilter {
  #x;
  #y;
  #last = null;
  #speed = { x: 0, y: 0 };

  /** @param steadiness de 0, más ágil, a 1, más firme */
  constructor({ steadiness = 0.5 } = {}) {
    this.setSteadiness(steadiness);
  }

  setSteadiness(value) {
    const options = { minCutoff: 2.6 - 1.9 * value, beta: 0.022 - 0.014 * value };
    this.#x = new OneEuroFilter(options);
    this.#y = new OneEuroFilter(options);
    this.#last = null;
  }

  /** @param delayMs lo que ha tardado esta lectura desde que se tomó la imagen */
  filter(x, y, t, delayMs = 0) {
    const point = { x: this.#x.filter(x, t), y: this.#y.filter(y, t) };
    const last = this.#last;
    this.#last = { ...point, t };
    if (!last || t <= last.t || t - last.t > 250) {
      this.#speed = { x: 0, y: 0 };
      return point;
    }
    const dt = t - last.t;
    const k = 0.5;
    this.#speed.x += ((point.x - last.x) / dt - this.#speed.x) * k;
    this.#speed.y += ((point.y - last.y) / dt - this.#speed.y) * k;
    const speed = Math.hypot(this.#speed.x, this.#speed.y);
    // Entra en juego entre 0,12 y 0,45 px/ms y nunca adelanta más de 70 ms.
    const trust = Math.min(1, Math.max(0, (speed - 0.12) / 0.33));
    const lead = Math.min(70, delayMs) * trust;
    return { x: point.x + this.#speed.x * lead, y: point.y + this.#speed.y * lead };
  }

  reset() {
    this.#x.reset();
    this.#y.reset();
    this.#last = null;
    this.#speed = { x: 0, y: 0 };
  }
}
