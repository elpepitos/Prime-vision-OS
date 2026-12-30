/**
 * Cuándo empieza y cuándo acaba una frase. Sin modelo: mide la energía y la compara con
 * el ruido de fondo, que va aprendiendo. Función pura sobre trozos de 20 ms a 16 kHz.
 *
 * Solo sirve para no molestar al reconocedor con silencio: quién habla y si le hablan a
 * él lo decide después el texto.
 */
export const RATE = 16_000;
export const FRAME = 320;
const FRAME_MS = 20;

/** Cuánto por encima del fondo tiene que sonar una voz, en decibelios. */
const START_DB = 9;
const STAY_DB = 5;
/** Por debajo de esto no hay voz, por silenciosa que esté la habitación. */
const QUIET_DB = -58;
/** Lo que se guarda de antes: la jota de «Jarvis» no tiene fuerza y se perdía. */
const BEFORE_MS = 380;
const AFTER_MS = 620;
const MIN_MS = 260;
/** Al dictar, una frase más larga se corta aquí y sigue en la siguiente. */
const MAX_MS = 12_000;
/**
 * Nadie da una orden de siete segundos sin respirar: eso es música, la tele o una conversación
 * al lado. No se le pasa al reconocedor, que es lo que más trabajo da, y se toma por fondo.
 */
const ORDER_MS = 7000;
/** Al abrir el micrófono, lo que se tarda en saber cómo suena la habitación. */
const LEARN_FRAMES = 20;
const KEEP_FRAMES = 12;

const level = (frame) => {
  let sum = 0;
  let last = frame[0];
  // La diferencia entre muestras quita los graves: ventiladores, coches, golpes.
  for (let i = 1; i < frame.length; i += 1) {
    const d = frame[i] - 0.9 * last;
    last = frame[i];
    sum += d * d;
  }
  return 10 * Math.log10(sum / frame.length + 1e-10);
};

/** Al mismo volumen para todas: el micrófono de un visor queda lejos de la boca. */
export function evenOut(samples) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  if (peak < 1e-4) return samples;
  const gain = Math.min(24, 0.6 / peak);
  return samples.map((value) => value * gain);
}

export class PhraseDetector {
  #floor = -50;
  #before = [];
  #frames = null;
  #loud = 0;
  #quiet = 0;
  #voiced = 0;
  #heard = 0;
  #sum = 0;
  #afterMs = AFTER_MS;

  get speaking() {
    return this.#frames !== null;
  }

  /** Al dictar se respira entre frases: se espera un poco más. */
  setPause(ms) {
    this.#afterMs = ms ?? AFTER_MS;
  }

  /**
   * @param frame Float32Array de 320 muestras
   * @returns {null | "start" | "noise" | Float32Array} la frase entera cuando termina
   */
  push(frame) {
    const db = level(frame);
    if (this.#heard < LEARN_FRAMES) {
      this.#heard += 1;
      this.#floor += (Math.max(-75, db) - this.#floor) * 0.2;
      this.#before.push(frame);
      return null;
    }
    // El fondo baja deprisa y sube despacio: una voz no lo arrastra.
    const speed = db < this.#floor ? 0.25 : this.#frames ? 0.0015 : 0.012;
    this.#floor = Math.max(-80, this.#floor + (db - this.#floor) * speed);

    if (!this.#frames) {
      this.#before.push(frame);
      if (this.#before.length > BEFORE_MS / FRAME_MS) this.#before.shift();
      this.#loud = db > Math.max(QUIET_DB, this.#floor + START_DB) ? this.#loud + 1 : Math.max(0, this.#loud - 1);
      if (this.#loud < 3) return null;
      this.#frames = this.#before;
      this.#before = [];
      this.#quiet = 0;
      this.#voiced = 3;
      this.#sum = 0;
      return 'start';
    }
    this.#frames.push(frame);
    this.#sum += db;
    if (db > Math.max(QUIET_DB, this.#floor + STAY_DB)) {
      this.#quiet = 0;
      this.#voiced += 1;
    } else this.#quiet += 1;
    const length = this.#frames.length * FRAME_MS;
    if (this.#afterMs === AFTER_MS && length >= ORDER_MS) {
      const mean = this.#sum / this.#frames.length;
      this.reset();
      this.#floor = Math.max(this.#floor, mean - 3);
      return 'noise';
    }
    if (this.#quiet * FRAME_MS < this.#afterMs && length < MAX_MS) return null;
    // El silencio del final solo da trabajo: se deja un poco, para no morder la última letra.
    const frames = this.#frames.slice(0, this.#frames.length - Math.max(0, this.#quiet - KEEP_FRAMES));
    const voiced = this.#voiced;
    this.reset();
    if (voiced * FRAME_MS < MIN_MS) return null;
    const phrase = new Float32Array(frames.length * FRAME);
    frames.forEach((item, i) => phrase.set(item, i * FRAME));
    return phrase;
  }

  reset() {
    this.#frames = null;
    this.#before = [];
    this.#loud = 0;
    this.#quiet = 0;
    this.#voiced = 0;
  }
}
