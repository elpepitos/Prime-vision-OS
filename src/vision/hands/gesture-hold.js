/**
 * Un gesto de postura (palma, puño) cuenta cuando se mantiene quieto un tiempo.
 * Después hay que deshacerlo para poder repetirlo: mantener la palma levantada no
 * abre y cierra el menú sin parar.
 */
export class GestureHold {
  #pose;
  #holdMs;
  #graceMs;
  #since = null;
  #lastSeen = -Infinity;
  #origin = null;
  #spent = false;
  progress = 0;

  constructor({ pose, holdMs, graceMs = 160 }) {
    this.#pose = pose;
    this.#holdMs = holdMs;
    this.#graceMs = graceMs;
  }

  /**
   * @param at posición de la mano y `size` su tamaño, en píxeles
   * @returns true solo en el instante en que se completa
   */
  update(pose, at, size, t, allowed = true) {
    if (pose === this.#pose) this.#lastSeen = t;
    else if (t - this.#lastSeen > this.#graceMs) {
      this.reset();
      this.#spent = false;
      return false;
    }
    if (this.#spent) return false;
    const moved = this.#origin && Math.hypot(at.x - this.#origin.x, at.y - this.#origin.y) > size * 0.45;
    if (!allowed || moved || this.#since === null) {
      this.#since = allowed ? t : null;
      this.#origin = allowed ? { ...at } : null;
      this.progress = 0;
      return false;
    }
    this.progress = Math.min(1, (t - this.#since) / this.#holdMs);
    if (this.progress < 1) return false;
    this.#spent = true;
    this.progress = 0;
    return true;
  }

  reset() {
    this.#since = null;
    this.#origin = null;
    this.progress = 0;
  }
}
