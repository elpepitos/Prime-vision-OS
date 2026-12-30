/**
 * Qué lujos visuales se permite el teléfono. Decide con los FPS medidos.
 *
 * Orden de sacrificio, de lo que menos se nota a lo que más:
 *  0. todo
 *  1. sin vídeo a 60: la cámara vuelve a 30
 *  2. sin desenfoque: el cristal pasa a ser un tono oscuro
 *  3. sin mano por delante
 * Solo vuelve a subir una vez: oscilar se nota más que quedarse un escalón abajo.
 */
export const EFFECT_LEVELS = 4;
const BAD_NEEDED = 3;
const GOOD_NEEDED = 20;
const REST_MS = 5000;

export class EffectsGovernor {
  level = 0;
  #bad = 0;
  #good = 0;
  #retried = false;
  #restUntil = -Infinity;

  get smoothVideo() {
    return this.level < 1;
  }

  get blur() {
    return this.level < 2;
  }

  get handInFront() {
    return this.level < 3;
  }

  /** @returns true si ha cambiado */
  sample({ t, renderFps, cap = 60 }) {
    if (renderFps === null || t < this.#restUntil) return false;
    // 30 clavados es el modo de bajo consumo de iOS, no falta de potencia.
    const limited = cap <= 30 || (renderFps > 28.5 && renderFps < 31);
    if (renderFps < (limited ? 25 : 50)) {
      this.#bad += 1;
      this.#good = 0;
    } else {
      this.#good += 1;
      this.#bad = 0;
    }
    if (this.#bad >= BAD_NEEDED && this.level < EFFECT_LEVELS - 1) return this.#move(1, t);
    if (this.#good >= GOOD_NEEDED && this.level > 0 && !this.#retried) {
      this.#retried = true;
      return this.#move(-1, t);
    }
    return false;
  }

  #move(by, t) {
    this.level += by;
    this.#bad = 0;
    this.#good = 0;
    this.#restUntil = t + REST_MS;
    return true;
  }
}
