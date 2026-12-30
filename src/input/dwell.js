/**
 * Selección por permanencia: pulsar sin pinza, dejando el cursor quieto encima.
 *
 * Cuidados que evitan clics no queridos:
 *  - Salir del objetivo un instante no lo cancela; salir de verdad, sí.
 *  - Tras pulsar se desarma hasta que el cursor se aleja. Si al pulsar aparece otro
 *    botón debajo, ese tampoco se pulsa solo.
 *  - Lo que decide QUÉ se puede pulsar así está fuera: aquí solo se cuenta tiempo.
 */
const GRACE_MS = 150;
const LEAVE_PX = 40;

export class DwellTimer {
  #ms;
  #target = null;
  #elapsed = 0;
  #away = 0;
  #blockedAt = null;

  constructor({ ms = 1100 } = {}) {
    this.#ms = ms;
  }

  setTime(ms) {
    this.#ms = ms;
  }

  get target() {
    return this.#target;
  }

  get progress() {
    // Los primeros 200 ms no enseñan nada: pasar por encima no es quedarse.
    const quiet = Math.min(200, this.#ms * 0.25);
    return this.#target ? Math.max(0, (this.#elapsed - quiet) / (this.#ms - quiet)) : 0;
  }

  /**
   * @param target objetivo que admite permanencia, o null
   * @param at posición del cursor
   * @param dt milisegundos desde la llamada anterior
   * @param paused congela la cuenta: mano perdida un momento o pinza cerrándose
   * @returns el objetivo pulsado, o null
   */
  update(target, at, dt, paused = false) {
    if (this.#blockedAt) {
      if (Math.hypot(at.x - this.#blockedAt.x, at.y - this.#blockedAt.y) < LEAVE_PX) return null;
      this.#blockedAt = null;
    }
    if (paused) return null;
    if (target !== this.#target) {
      if (this.#target && target === null) {
        this.#away += dt;
        if (this.#away < GRACE_MS) return null;
      }
      this.#target = target;
      this.#elapsed = 0;
      this.#away = 0;
      return null;
    }
    this.#away = 0;
    if (!target) return null;
    this.#elapsed += dt;
    if (this.#elapsed < this.#ms) return null;
    this.block(at);
    return target;
  }

  /** Desarma hasta que el cursor se aleje de este punto. También tras una pinza. */
  block(at) {
    this.#blockedAt = { ...at };
    this.cancel();
  }

  cancel() {
    this.#target = null;
    this.#elapsed = 0;
    this.#away = 0;
  }
}
