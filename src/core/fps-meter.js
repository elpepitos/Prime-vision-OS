/**
 * Mide un ritmo a partir de un contador acumulado de fotogramas.
 * Devuelve null cuando no hay datos recientes: la interfaz muestra un guion en
 * vez de conservar la última cifra buena.
 */
export class RateMeter {
  #samples = [];
  #windowMs;
  #staleMs;
  #count = 0;

  constructor({ windowMs = 2000, staleMs = 1500 } = {}) {
    this.#windowMs = windowMs;
    this.#staleMs = staleMs;
  }

  /** Un fotograma más. */
  tick(t) {
    this.#count += 1;
    this.sample(t, this.#count);
  }

  /** Lectura de un contador externo, por ejemplo `presentedFrames`. */
  sample(t, total) {
    const last = this.#samples.at(-1);
    if (last && (total < last.total || t < last.t)) this.#samples = [];
    this.#samples.push({ t, total });
    while (this.#samples.length > 2 && t - this.#samples[0].t > this.#windowMs) this.#samples.shift();
  }

  value(now) {
    if (this.#samples.length < 2) return null;
    const first = this.#samples[0];
    const last = this.#samples.at(-1);
    if (now - last.t > this.#staleMs) return null;
    const span = last.t - first.t;
    if (span < 250) return null;
    return ((last.total - first.total) * 1000) / span;
  }

  /** Mayor hueco entre dos muestras de la ventana, en ms. */
  worstGap() {
    let worst = 0;
    for (let i = 1; i < this.#samples.length; i += 1) {
      worst = Math.max(worst, this.#samples[i].t - this.#samples[i - 1].t);
    }
    return worst;
  }

  reset() {
    this.#samples = [];
    this.#count = 0;
  }
}

/**
 * Cuenta los fotogramas que el vídeo presenta de verdad.
 *  1. requestVideoFrameCallback: exacto, Safari 15.4 o posterior.
 *  2. getVideoPlaybackQuality: contador del navegador, muestreado.
 * No confunde el ritmo del vídeo con el de la interfaz ni con el que la cámara
 * declara en sus ajustes.
 */
export class VideoFrameMeter {
  #video;
  #meter = new RateMeter();
  #handle = null;
  #timer = null;
  #onFrame;
  source = 'none';

  constructor(video, { onFrame } = {}) {
    this.#video = video;
    this.#onFrame = onFrame;
  }

  start() {
    this.stop();
    if (typeof this.#video.requestVideoFrameCallback === 'function') {
      this.source = 'requestVideoFrameCallback';
      const step = (now, meta) => {
        this.#meter.sample(now, meta.presentedFrames);
        this.#onFrame?.(now);
        this.#handle = this.#video.requestVideoFrameCallback(step);
      };
      this.#handle = this.#video.requestVideoFrameCallback(step);
    } else if (typeof this.#video.getVideoPlaybackQuality === 'function') {
      this.source = 'getVideoPlaybackQuality';
      let previous = -1;
      this.#timer = setInterval(() => {
        const total = this.#video.getVideoPlaybackQuality().totalVideoFrames;
        const now = performance.now();
        this.#meter.sample(now, total);
        if (total !== previous) this.#onFrame?.(now);
        previous = total;
      }, 250);
    } else {
      this.source = 'none';
    }
  }

  stop() {
    if (this.#handle !== null) this.#video.cancelVideoFrameCallback?.(this.#handle);
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#handle = null;
    this.#timer = null;
    this.#meter.reset();
  }

  value(now) {
    return this.#meter.value(now);
  }
}
