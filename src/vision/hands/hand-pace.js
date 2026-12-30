/**
 * Cuántas veces por segundo se pregunta al modelo de la mano, y por cuántas manos.
 *
 * Es lo que más calienta el teléfono. Hasta la V0.8 se le pedían 30 lecturas por segundo
 * siempre, con dos manos: buscar la segunda cuando solo hay una cuesta el doble en cada
 * lectura (medido: 56 ms contra 27), y buscar en una habitación vacía cuesta lo mismo que
 * seguir una mano. El tamaño de la imagen, en cambio, no cambia nada: el modelo la reduce
 * por su cuenta. Así que se ahorra en cuándo, no en cuánto.
 *
 * En el iPhone 13 del fundador, con la V0.8 y sin ninguna mano delante, cada búsqueda tardaba
 * 61 ms y se hacían 12,5 por segundo: un núcleo entero ocupado para nada.
 */
export const RATES = Object.freeze({ empty: 4, away: 2.5, still: 8, live: 12, busy: 16 });
/** Por debajo de esto se escapan pinzas. */
const LEAST_LIVE = 8;
/** Sin manos tanto tiempo, se busca aún menos. */
const AWAY_MS = 25_000;
/** Una mano quieta y abierta este rato no necesita más. */
const CALM_MS = 1500;
/** Cada cuánto se mira si ha aparecido la otra. */
const PROBE_MS = 1600;
const PROBE_STILL_MS = 4000;
/** Lecturas seguidas buscando dos antes de rendirse: la primera tras cambiar puede fallar. */
const PROBE_READS = 2;
const LOST_READS = 3;

export class HandPace {
  #wanted = 2;
  #count = 2;
  #seenAt = -Infinity;
  #livelyAt = -Infinity;
  #probedAt = -Infinity;
  #tries = 0;
  #alone = 0;
  #present = 0;
  #busy = false;
  #scale = 1;
  #full = false;
  #slowEngine = false;
  #free = false;

  /** Las lee el chip del teléfono: cuestan casi nada y él lleva su propio ritmo. */
  setFree(on) {
    this.#free = on;
  }

  /** Cuántas manos hay que buscar en la próxima lectura. */
  get hands() {
    return this.#free ? this.#wanted : this.#count;
  }

  setWanted(count) {
    this.#wanted = count;
    this.#count = count;
    this.#tries = 0;
  }

  /** @param scale lo que deja el calor, de 0 a 1 */
  setScale(scale) {
    this.#scale = scale;
  }

  /** Jugando y calibrando hace falta todo. */
  setFull(on) {
    this.#full = on;
  }

  /** Con el modelo en la página, cada lectura detiene el dibujo. */
  setSlowEngine(on) {
    this.#slowEngine = on;
  }

  /**
   * Tras cada lectura.
   * @param reading { t, hands, busy, near } manos vistas, si hay una pinza cerrada o una
   *   ventana agarrada, y si los dedos están a punto de juntarse
   */
  read({ t, hands, busy = false, near = false }) {
    this.#present = hands;
    this.#busy = busy;
    if (hands) this.#seenAt = t;
    if (busy || near) this.#livelyAt = t;
    if (this.#wanted < 2) return;
    if (hands >= 2) {
      this.#alone = 0;
      this.#tries = 0;
      return;
    }
    if (hands === 0) {
      // Buscar una o dos cuesta igual cuando no hay ninguna.
      this.#count = 2;
      this.#tries = 0;
      this.#alone = 0;
      return;
    }
    if (this.#count === 2) {
      this.#alone += 1;
      this.#tries += 1;
      // Con las dos en uso, un parpadeo no es que la otra se haya ido.
      if (this.#tries >= PROBE_READS && this.#alone >= LOST_READS && !this.#full) {
        this.#count = 1;
        this.#probedAt = t;
      }
    }
  }

  /** @param motion rapidez de la mano en la imagen, en anchos por cuadro */
  moving(t, motion) {
    if (motion > 0.004) this.#livelyAt = t;
  }

  /** Lecturas por segundo para ahora mismo. De paso, decide si toca buscar la otra mano. */
  rate(t) {
    if (this.#free) return 30;
    if (this.#count === 1 && this.#wanted === 2) {
      const calm = t - this.#livelyAt > CALM_MS;
      if (!this.#busy && t - this.#probedAt > (calm ? PROBE_STILL_MS : PROBE_MS)) {
        this.#count = 2;
        this.#tries = 0;
        this.#alone = LOST_READS - PROBE_READS;
      }
    }
    const top = this.#slowEngine ? 12 : 24;
    if (this.#full) return top;
    if (!this.#present) return t - this.#seenAt > AWAY_MS ? RATES.away : RATES.empty;
    const base = this.#busy ? RATES.busy : t - this.#livelyAt > CALM_MS ? RATES.still : RATES.live;
    return Math.min(top, Math.max(LEAST_LIVE, Math.round(base * this.#scale)));
  }
}
