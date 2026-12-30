/**
 * Ajusta el trabajo de la mano a lo que el teléfono aguanta. Decide con lo que
 * mide, no con el nombre del modelo.
 *
 * Primero baja las lecturas por segundo: entre una y otra el dibujo se adelanta solo. La
 * segunda mano es lo último, porque el modelo elige cuál deja de ver y puede ser la que
 * pellizca.
 */
export const HAND_LEVELS = Object.freeze([
  Object.freeze({ hz: 30, width: 640 }),
  Object.freeze({ hz: 24, width: 640 }),
  Object.freeze({ hz: 18, width: 512 }),
  Object.freeze({ hz: 12, width: 448 }),
]);

/** Con dos manos, hasta aquí se baja antes de renunciar a una. */
const KEEP_BOTH_UNTIL = 2;
const BAD_NEEDED = 3;
const GOOD_NEEDED = 12;
const REST_MS = 6000;
const RETRY_SECOND_MS = 90_000;

export class HandLoadGovernor {
  #level = 0;
  #floor = 0;
  #wanted = 1;
  #secondPausedAt = null;
  #bad = 0;
  #good = 0;
  #restUntil = -Infinity;

  get level() {
    return HAND_LEVELS[Math.max(this.#level, this.#floor)];
  }

  get hands() {
    return this.#wanted === 2 && this.#secondPausedAt === null ? 2 : 1;
  }

  get secondPaused() {
    return this.#wanted === 2 && this.#secondPausedAt !== null;
  }

  setWanted(count) {
    this.#wanted = count;
    this.#secondPausedAt = null;
    this.#bad = 0;
  }

  /** Nivel mínimo de ahorro, para el modo de energía o el modo de respaldo. */
  setFloor(index) {
    this.#floor = index;
  }

  /**
   * @param reading { t, renderFps, handsHz, cap } `cap` es el tope de la interfaz
   * @returns {"level"|"second-off"|"second-on"|null} qué ha cambiado
   */
  sample({ t, renderFps, handsHz, cap = 60 }) {
    if (renderFps === null || t < this.#restUntil) return null;
    // 30 FPS clavados son el modo de bajo consumo de iOS, no falta de potencia.
    const capped = cap <= 30 || (renderFps > 28.5 && renderFps < 31);
    const slowScreen = renderFps < (capped ? 26 : 46);
    const slowHands = handsHz !== null && handsHz < Math.min(9, this.level.hz * 0.5);
    if (slowScreen || (slowHands && this.hands === 2)) {
      this.#bad += 1;
      this.#good = 0;
    } else {
      this.#good += 1;
      this.#bad = 0;
    }

    if (this.#bad >= BAD_NEEDED) {
      this.#settle(t);
      if (this.hands === 2 && Math.max(this.#level, this.#floor) >= KEEP_BOTH_UNTIL) {
        this.#secondPausedAt = t;
        return 'second-off';
      }
      if (this.#level >= HAND_LEVELS.length - 1) return null;
      this.#level = Math.max(this.#level, this.#floor) + 1;
      this.#level = Math.min(this.#level, HAND_LEVELS.length - 1);
      return 'level';
    }
    if (this.#good >= GOOD_NEEDED) {
      if (this.#level > 0) {
        this.#settle(t);
        this.#level -= 1;
        return 'level';
      }
      if (this.secondPaused && t - this.#secondPausedAt > RETRY_SECOND_MS) {
        this.#settle(t);
        this.#secondPausedAt = null;
        return 'second-on';
      }
    }
    return null;
  }

  #settle(t) {
    this.#bad = 0;
    this.#good = 0;
    this.#restUntil = t + REST_MS;
  }
}
