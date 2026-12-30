/**
 * El calor. Safari no dice la temperatura, así que se deduce de tres señales:
 *
 *  1. iOS corta el dibujo a la mitad cuando el teléfono está muy caliente. Si iba a 60 y se
 *     clava en 30, es eso (o el modo de bajo consumo, que pide lo mismo: gastar menos).
 *  2. La misma cuenta tarda mucho más que al empezar: el procesador va frenado. Con poco trabajo
 *     también se frena solo, para ahorrar, así que esta señal por sí sola solo afloja un poco.
 *  3. La interfaz pierde imágenes de forma sostenida.
 *
 * Hasta la V0.8 el caso 1 se tomaba por normal y no se bajaba nada; y en cuanto algo mejoraba,
 * se volvía a subir. El teléfono no llegaba a enfriarse nunca. Ahora se baja pronto y se sube
 * despacio, y cada recaída alarga la espera.
 */
export const HEAT_LEVELS = Object.freeze([
  Object.freeze({ name: 'fresco', smoothVideo: true, blur: true, handInFront: true, autoLook: true, interface: 60, visor: 30, hands: 1, analysis: 5, sphere: 15 }),
  Object.freeze({ name: 'templado', smoothVideo: false, blur: false, handInFront: true, autoLook: true, interface: 60, visor: 24, hands: 0.85, analysis: 4, sphere: 10 }),
  Object.freeze({ name: 'caliente', smoothVideo: false, blur: false, handInFront: false, autoLook: false, interface: 30, visor: 15, hands: 0.7, analysis: 2, sphere: 4 }),
  Object.freeze({ name: 'muy caliente', smoothVideo: false, blur: false, handInFront: false, autoLook: false, interface: 30, visor: 10, hands: 0.6, analysis: 1, sphere: 2 }),
]);

const SETTLE_MS = 8000;
const BAD_NEEDED = 4;
const HALVED_NEEDED = 4;
/** Lo que se espera, yendo bien, para volver a subir un escalón. */
const COOL_MS = 120_000;
const COOL_MAX_MS = 900_000;
/** Cuánto más tiene que tardar la misma cuenta para llamarlo freno. */
const SLOWER = 1.8;
const LEARN = 40;

export class HeatGovernor {
  #level = 0;
  #floor = 0;
  #bad = 0;
  #halved = 0;
  #fullSpeed = 0;
  #slow = 0;
  #goodSince = null;
  #restUntil = -Infinity;
  #wait = COOL_MS;
  #changes = [];
  /** De cada tipo de cuenta: lo que tardaba en frío y lo que tarda ahora. */
  #work = new Map();
  /** Lo dice el propio teléfono: con eso no hay nada que deducir. */
  #told = null;

  get level() {
    return Math.max(this.#level, this.#floor);
  }

  get now() {
    return HEAT_LEVELS[this.level];
  }

  get smoothVideo() {
    return this.now.smoothVideo;
  }

  get blur() {
    return this.now.blur;
  }

  get handInFront() {
    return this.now.handInFront;
  }

  /** Cuánto más tarda ahora lo mismo que al empezar. 1 es igual. */
  get slowdown() {
    let worst = 1;
    for (const { cold, warm, count } of this.#work.values()) if (count >= LEARN && cold > 0) worst = Math.max(worst, warm / cold);
    return worst;
  }

  /** Ha llegado a ir a toda velocidad en esta sesión. */
  get wasFast() {
    return this.#fullSpeed >= 5;
  }

  /** Para el diagnóstico: cuándo cambió y por qué. */
  get history() {
    return this.#changes;
  }

  /** Escalón mínimo: el de quien ha pedido ahorro. */
  setFloor(level) {
    this.#floor = level;
  }

  /**
   * La temperatura que da iOS: 0 normal, 1 algo caliente, 2 caliente, 3 al límite.
   * @returns el cambio, o null
   */
  report(level, t) {
    this.#told = level;
    return level === this.#level ? null : this.#move(level, t, level > this.#level ? 'lo dice iOS' : 'se ha enfriado');
  }

  /** Una cuenta hecha. Solo se comparan entre sí las del mismo tipo. */
  spent(kind, ms) {
    const work = this.#work.get(kind) ?? { cold: Infinity, warm: ms, count: 0, best: [] };
    work.count += 1;
    work.warm += (ms - work.warm) * 0.05;
    if (work.count <= LEARN) {
      work.best.push(ms);
      if (work.count === LEARN) {
        // Un tercio de las primeras, de las mejores: al arrancar hay de todo a la vez.
        work.cold = work.best.sort((a, b) => a - b)[Math.floor(LEARN / 3)];
        work.best = [];
      }
    } else if (work.warm < work.cold) work.cold = work.warm;
    this.#work.set(kind, work);
  }

  /**
   * Cada dos segundos.
   * @param reading { t, renderFps, cap } `cap` es el tope que ha puesto la app
   * @returns {null | { from, to, why }} si ha cambiado
   */
  sample({ t, renderFps, cap = 60 }) {
    if (renderFps === null || this.#told !== null) return null;
    const halved = cap > 30 && renderFps > 28 && renderFps < 31.5;
    if (renderFps > 48) this.#fullSpeed += 1;
    // Clavado en 30 desde el primer momento es bajo consumo, no calor. Aun así se afloja.
    this.#halved = halved ? this.#halved + 1 : 0;
    if (t < this.#restUntil) return null;

    if (this.#halved >= HALVED_NEEDED) {
      const wanted = this.wasFast ? 2 : 1;
      if (this.#level < wanted) return this.#move(wanted, t, wanted === 2 ? 'iOS ha cortado el dibujo a la mitad' : 'bajo consumo');
    }
    const limit = cap <= 30 || halved ? 25 : 48;
    this.#bad = renderFps < limit ? this.#bad + 1 : 0;
    this.#slow = this.slowdown > SLOWER ? this.#slow + 1 : 0;
    if (this.#bad >= BAD_NEEDED && this.#level < HEAT_LEVELS.length - 1) return this.#move(this.#level + 1, t, 'pierde imágenes');
    if (this.#slow >= BAD_NEEDED * 2 && this.#level < 1) return this.#move(1, t, 'el procesador va frenado');

    const fine = !this.#bad && !this.#slow && !(this.#halved && this.wasFast);
    if (!fine) {
      this.#goodSince = null;
      return null;
    }
    this.#goodSince ??= t;
    if (this.#level > 0 && t - this.#goodSince > this.#wait) return this.#move(this.#level - 1, t, 'se ha enfriado');
    return null;
  }

  #move(to, t, why) {
    const from = this.#level;
    // Si al subir vuelve a caer, la próxima vez se espera el doble.
    if (to > from && this.#changes.some((change) => change.to < change.from)) this.#wait = Math.min(COOL_MAX_MS, this.#wait * 2);
    this.#level = to;
    this.#bad = 0;
    this.#slow = 0;
    this.#halved = 0;
    this.#goodSince = null;
    this.#restUntil = t + SETTLE_MS;
    const change = { t: Math.round(t / 1000), from, to, why };
    this.#changes = [...this.#changes, change].slice(-20);
    return change;
  }
}
