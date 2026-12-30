import { AUTO_LADDER } from './profiles.js';

/**
 * Resolución adaptativa. Decide con mediciones, no con el modelo de teléfono.
 *
 * Baja un escalón tras 3 lecturas malas seguidas y sube tras 15 buenas; después
 * de cada cambio espera 8 s para no oscilar.
 *
 * Dos casos que NO son falta de potencia y no deben bajar la calidad:
 *  - iOS en modo de bajo consumo limita la interfaz a 30 FPS estables.
 *  - Con poca luz la cámara alarga la exposición y entrega menos fotogramas.
 */
export class QualityGovernor {
  #level;
  #bad = 0;
  #good = 0;
  #cooldownUntil = -Infinity;
  #ceiling;

  constructor({ start = 'high', ceiling = 'high' } = {}) {
    this.#ceiling = AUTO_LADDER.indexOf(ceiling);
    this.#level = Math.min(AUTO_LADDER.indexOf(start), this.#ceiling);
  }

  get profile() {
    return AUTO_LADDER[this.#level];
  }

  setCeiling(id) {
    this.#ceiling = AUTO_LADDER.indexOf(id);
    this.#level = Math.min(this.#level, this.#ceiling);
    this.#bad = 0;
    this.#good = 0;
  }

  /**
   * @param {{t:number, renderFps:number|null, videoFps:number|null, expectedVideoFps:number, luma:number|null}} reading
   * @returns {string|null} nuevo perfil, o null si no hay que cambiar
   */
  sample({ t, renderFps, videoFps, expectedVideoFps = 30, luma = null }) {
    if (renderFps === null && videoFps === null) return null;
    if (t < this.#cooldownUntil) return null;

    const slowRender = renderFps !== null && renderFps < 24;
    const slowVideo = videoFps !== null && videoFps < expectedVideoFps * 0.75;
    const dark = luma !== null && luma < 0.18;
    const bad = slowRender || (slowVideo && !dark);

    if (bad) {
      this.#bad += 1;
      this.#good = 0;
    } else {
      this.#good += 1;
      this.#bad = 0;
    }

    if (this.#bad >= 3 && this.#level > 0) return this.#move(-1, t);
    if (this.#good >= 15 && this.#level < this.#ceiling) return this.#move(1, t);
    return null;
  }

  #move(direction, t) {
    this.#level += direction;
    this.#bad = 0;
    this.#good = 0;
    this.#cooldownUntil = t + 8000;
    return this.profile;
  }
}
