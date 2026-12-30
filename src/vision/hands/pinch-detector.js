import { pinchRatio as ratioOf } from './hand-features.js';

/** Se conserva el nombre de la V0.2 para quien ya lo importaba. */
export const pinchRatio = ratioOf;

/**
 * Punto de partida hasta que la persona calibre. Sale de dos medidas a la vez: nueve pinzas
 * de una mano real, grabadas, y 107 de una mano 3D vista desde la cabeza —por el dorso, de
 * lado, de frente y por la palma—, que es como la ve el visor. Las reales nunca bajan tanto
 * como las simuladas, así que con las simuladas solas el umbral salía demasiado estricto.
 *
 * A 15 lecturas por segundo: las reales, todas. De las simuladas, la V0.6 reconocía 66 y
 * pulsaba 15 veces de más mientras la mano hacía otras cosas; esta, 97 y 6.
 */
export const DEFAULT_PROFILE = Object.freeze({
  close: 0.34,
  open: 0.48,
  /** Todo el peso a la imagen: la profundidad estimada confundía más de lo que ayudaba. */
  mix: 1,
  /** Cuánto se mueve la mano sin querer al pulsar, en palmas. */
  slack: 0.35,
  /** Antelación con la que se mira adónde se apuntaba, en ms. */
  aimMs: 170,
});

/**
 * Lo mismo para los puntos que da el iPhone, que marca las yemas algo más separadas: dedos
 * juntos, de 0,02 a 0,35 palmas; abiertos o en reposo, de 0,60 para arriba.
 */
export const APPLE_PROFILE = Object.freeze({ ...DEFAULT_PROFILE, close: 0.44, open: 0.55 });

/** Lo más que se tarda en ir de un umbral al otro queriendo pellizcar. Una mano que se relaja va más despacio. */
const CLOSING_MS = 600;

/**
 * Decide cuándo empieza y acaba la pinza.
 *  - Una lectura claramente cerrada basta; una dudosa necesita otra que la confirme.
 *  - Solo cuenta un cierre: los dedos tienen que venir de estar abiertos hace un momento.
 *    Una mano que descansa con el pulgar cerca del índice ronda el umbral sin querer.
 *  - Llevando algo, ni una lectura suelta ni unos dedos apenas separados sueltan.
 *  - Tras soltar hay una pausa breve: un temblor en el umbral no pulsa dos veces.
 */
export class PinchDetector {
  #close = DEFAULT_PROFILE.close;
  #open = DEFAULT_PROFILE.open;
  #restMs;
  #doubt = 0;
  #endedAt = -Infinity;
  #openedAt = -Infinity;
  pinching = false;

  constructor({ close, open, restMs = 140 } = {}) {
    this.#restMs = restMs;
    if (close) this.setThresholds(close, open ?? close + 0.14);
  }

  get closeAt() {
    return this.#close;
  }

  get openAt() {
    return this.#open;
  }

  setThresholds(close, open) {
    this.#close = close;
    // Sin separación entre los dos umbrales la pinza parpadearía.
    this.#open = Math.max(open, close + 0.06);
  }

  setClose(value) {
    this.setThresholds(value, value + 0.14);
  }

  /** De 0, mano abierta, a 1, pinza cerrada. Para que el cursor avise antes. */
  progress(ratio) {
    const far = this.#close + 0.4;
    return Math.min(1, Math.max(0, (far - ratio) / (far - this.#close)));
  }

  /**
   * @param allowed false si ahora no puede ser una pinza: puño, mano girando o recién vista
   * @param carrying true si se está arrastrando algo
   * @returns {"start"|"end"|null}
   */
  update(ratio, t, allowed = true, carrying = false) {
    if (ratio >= this.#open) this.#openedAt = t;
    if (this.pinching) {
      if (ratio <= this.#open + (carrying ? 0.1 : 0)) {
        this.#doubt = 0;
        return null;
      }
      this.#doubt += ratio > this.#open + 0.15 ? 2 : 1;
      if (this.#doubt < (carrying ? 3 : 2)) return null;
      this.#doubt = 0;
      this.pinching = false;
      this.#endedAt = t;
      return 'end';
    }
    if (!allowed || ratio >= this.#close || t - this.#endedAt < this.#restMs || t - this.#openedAt > CLOSING_MS) {
      this.#doubt = 0;
      return null;
    }
    this.#doubt += ratio < this.#close * 0.75 ? 2 : 1;
    if (this.#doubt < 2) return null;
    this.#doubt = 0;
    this.pinching = true;
    return 'start';
  }

  /**
   * La mano ha desaparecido justo cuando una primera lectura ya la daba por
   * cerrada. Los dedos juntos son lo que más despista al modelo: se da por buena.
   * @returns {"start"|null}
   */
  confirmByLoss() {
    if (this.pinching || this.#doubt === 0) return null;
    this.#doubt = 0;
    this.pinching = true;
    return 'start';
  }

  reset() {
    this.#doubt = 0;
    const was = this.pinching;
    this.pinching = false;
    return was;
  }
}
