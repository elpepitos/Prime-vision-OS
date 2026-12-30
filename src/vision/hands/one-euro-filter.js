/**
 * Filtro One Euro (Casiez, Roussel y Vogel, 2012). Quita el temblor cuando la
 * mano está quieta y responde sin retraso cuando se mueve deprisa.
 */
const smoothing = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  #minCutoff;
  #beta;
  #dCutoff;
  #value = null;
  #speed = 0;
  #time = null;

  constructor({ minCutoff = 1.2, beta = 0.02, dCutoff = 1 } = {}) {
    this.#minCutoff = minCutoff;
    this.#beta = beta;
    this.#dCutoff = dCutoff;
  }

  /** @param t instante en milisegundos */
  filter(value, t) {
    if (this.#time === null || t <= this.#time || t - this.#time > 500) {
      this.#value = value;
      this.#speed = 0;
      this.#time = t;
      return value;
    }
    const dt = (t - this.#time) / 1000;
    this.#time = t;
    const rawSpeed = (value - this.#value) / dt;
    this.#speed += (rawSpeed - this.#speed) * smoothing(this.#dCutoff, dt);
    const cutoff = this.#minCutoff + this.#beta * Math.abs(this.#speed);
    this.#value += (value - this.#value) * smoothing(cutoff, dt);
    return this.#value;
  }

  reset() {
    this.#value = null;
    this.#time = null;
    this.#speed = 0;
  }
}
