/**
 * En qué milisegundo va la canción. Adaptado de Cantani (`position.js` y su suavizado), MIT,
 * © 2026 Cantani contributors.
 *
 * Un reproductor cuenta su posición cuando le conviene, y miente de dos formas: unos la dejan
 * quieta y dicen cuándo la midieron; otros la mueven sin tocar la hora. Regla: si la posición
 * cambia y la hora no, la hora no vale y la posición es de ahora.
 */
const FRESH_MS = 25_000;
const IGNORE_MS = 60;
const JUMP_MS = 3000;
const EASE_MS = 700;

export class SongClock {
  #anchor = null;
  #last = null;
  #before = null;
  #shown = null;
  #shownAt = 0;
  #born = 0;
  mode = 'sin datos';

  /** Canción nueva. Se recuerda por dónde iba la anterior: el reproductor puede repetirlo un rato. */
  reset(now) {
    this.#before = this.#last?.position ?? null;
    this.#anchor = null;
    this.#last = null;
    this.#shown = null;
    this.#born = now;
    this.mode = 'sin datos';
  }

  /**
   * @param reading { position, measuredAt, playing, duration } en ms; `measuredAt` en la misma
   *   escala que `now`, o null si el reproductor no lo dice
   * @returns {number} posición, suavizada
   */
  read(reading, now) {
    const { playing } = reading;
    const position = Number.isFinite(reading.position) ? reading.position : 0;
    const measured = Number.isFinite(reading.measuredAt) && reading.measuredAt <= now + 50 ? reading.measuredAt : null;
    const moved = position !== this.#last?.position;
    const stamped = measured !== null && measured !== this.#last?.measured;
    if (!this.#anchor || moved || stamped || playing !== this.#last?.playing) {
      const at = stamped ? measured : now;
      this.mode = !this.#last ? 'inicial' : stamped ? 'marca' : 'viva';
      const next = { position, at };
      const here = position + (playing ? Math.max(0, now - at) : 0);
      const age = now - this.#born;
      // Recién empezada no puede ir más allá de lo que lleva sonando… salvo que la hayan adelantado.
      const stale = this.#before !== null && age < FRESH_MS && here > age + 5000 && Math.abs(position - this.#before) < 3000;
      this.#anchor = stale ? { position: Math.max(0, age), at: now } : next;
      if (stale) this.mode = 'dato viejo';
    }
    this.#last = { position, measured, playing };

    let target = this.#anchor.position + (playing ? Math.max(0, now - this.#anchor.at) : 0);
    if (reading.duration > 0) target = Math.min(target, reading.duration);
    return this.#ease(target, playing, now);
  }

  /** Una corrección pequeña no se nota; una mediana entra poco a poco; una grande es un salto de verdad. */
  #ease(target, playing, now) {
    const passed = Math.max(0, now - this.#shownAt);
    this.#shownAt = now;
    if (this.#shown === null || !playing) {
      this.#shown = target;
      return target;
    }
    const expected = this.#shown + passed;
    const gap = target - expected;
    if (Math.abs(gap) > JUMP_MS) this.#shown = target;
    else if (Math.abs(gap) < IGNORE_MS) this.#shown = expected;
    else this.#shown = expected + gap * (1 - Math.exp(-passed / EASE_MS));
    return this.#shown;
  }
}
