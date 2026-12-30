import { visibleSource } from '../../core/geometry.js';
import { loadHandAssets } from './hand-assets.js';
import { SearchWindow } from './search-window.js';

const LOAD_TIMEOUT_MS = 40_000;
const DETECT_TIMEOUT_MS = 6_000;
/** El modelo la reduce por su cuenta: con menos no va más deprisa, solo ve peor. */
const WIDTH = 640;

/**
 * Lleva el fotograma de la cámara a MediaPipe y devuelve las manos en fracción de
 * pantalla, así que la punta del dedo cae justo donde la persona la ve.
 *
 * Analiza el fotograma ENTERO, no solo lo visible. La pantalla del teléfono es más
 * alargada que el vídeo y recorta arriba y abajo: la V0.2 analizaba ese recorte y
 * perdía la mano en cuanto la palma salía por debajo, aunque la cámara la viera.
 * Por eso hay puntos con valores menores que 0 o mayores que 1: están fuera de la
 * pantalla, pero son buenos.
 *
 * Trabaja en un worker; si el teléfono no lo permite, en la página.
 */
export class HandTracker {
  #video;
  #getView;
  #log;
  #onProgress;
  #count = 1;
  #search = new SearchWindow();
  #canvas = null;
  #context = null;
  #worker = null;
  #engine = null;
  #pending = null;
  #nextId = 1;
  backend = 'none';

  constructor({ video, getView, log, onProgress = () => {}, createWorker }) {
    this.#video = video;
    this.#getView = getView;
    this.#log = log;
    this.#onProgress = onProgress;
    this.createWorker = createWorker ?? (() => new Worker(new URL('./hand.worker.js', import.meta.url), { type: 'module' }));
  }

  /** Cuántas manos buscar: 1 o 2. */
  setHands(count) {
    this.#count = count;
  }

  get zoomed() {
    return this.#search.current.w < 1;
  }

  async load() {
    const assets = await loadHandAssets({ onProgress: this.#onProgress });
    this.#canvas = document.createElement('canvas');
    this.#context = this.#canvas.getContext('2d', { alpha: false });
    try {
      await this.#startWorker(assets);
      this.backend = 'worker';
    } catch (error) {
      this.#log?.warn('manos', 'El worker no arrancó; se usa la página', error?.message);
      this.#worker?.terminate();
      this.#worker = null;
      const { createHandEngine } = await import('./hand-engine.js');
      this.#engine = await createHandEngine(assets);
      this.backend = 'página';
    }
    this.#log?.info('manos', 'Listo', this.backend);
  }

  #startWorker({ wasm, model }) {
    return new Promise((resolve, reject) => {
      const worker = this.createWorker();
      this.#worker = worker;
      const timer = setTimeout(() => reject(new Error('sin respuesta al cargar')), LOAD_TIMEOUT_MS);
      const settle = (fn, value) => {
        clearTimeout(timer);
        fn(value);
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        const error = new Error(event.message || 'el worker falló');
        settle(reject, error);
        this.#finish(error);
      };
      worker.onmessage = ({ data }) => {
        if (data.type === 'ready') settle(resolve);
        else if (data.type === 'failed') settle(reject, new Error(data.message));
        else if (data.type === 'hands' && data.id === this.#pending?.id) {
          this.#finish(data.error ? new Error(data.error) : null, { hands: data.hands, ms: data.ms ?? 0 });
        }
      };
      // Copia, no traspaso: si el worker falla, la página necesita los mismos datos.
      worker.postMessage({ type: 'load', wasm, model });
    });
  }

  /** @returns {Promise<{ hands: object[], delay: number } | null>} null si aún no hay imagen */
  async run(time) {
    const video = this.#video;
    const { videoWidth: fullW, videoHeight: fullH } = video;
    if (video.readyState < 2 || !fullW) return null;
    const view = this.#getView();
    const visible = visibleSource(fullW, fullH, view.width, view.height, view.zoom);
    if (!visible) return null;

    const window = this.#search.current;
    const width = WIDTH;
    const height = Math.max(64, Math.round((width * window.h * fullH) / (window.w * fullW)));
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
    const started = performance.now();
    this.#context.drawImage(
      video, window.x * fullW, window.y * fullH, window.w * fullW, window.h * fullH, 0, 0, width, height,
    );
    const answer = await this.#detect(time);
    if (!answer) return null;
    const { hands: found, ms } = answer;

    const inFrame = found.map((hand) => ({ ...hand, points: hand.points.map((p) => this.#search.toFrame(p, window)) }));
    this.#search.report(inFrame);
    const hands = inFrame.map((hand) => ({
      ...hand,
      points: hand.points.map((p) => ({
        x: (p.x * fullW - visible.sx) / visible.sw,
        y: (p.y * fullH - visible.sy) / visible.sh,
        z: p.z,
      })),
    }));
    // El fotograma que vio el modelo sigue en el lienzo: sirve para recortar la mano
    // con la misma imagen de la que salieron los puntos.
    const image = {
      canvas: this.#canvas,
      x: (window.x * fullW - visible.sx) / visible.sw,
      y: (window.y * fullH - visible.sy) / visible.sh,
      w: (window.w * fullW) / visible.sw,
      h: (window.h * fullH) / visible.sh,
    };
    return { hands, delay: performance.now() - started, spent: ms, image };
  }

  async #detect(time) {
    if (this.#engine) {
      await this.#engine.setHands(this.#count);
      const began = performance.now();
      const hands = this.#engine.detect(this.#canvas, time);
      return { hands, ms: performance.now() - began };
    }
    const frame = await createImageBitmap(this.#canvas);
    if (!this.#worker) {
      frame.close();
      return null;
    }
    return this.#ask(frame, time);
  }

  #ask(frame, time) {
    return new Promise((resolve, reject) => {
      const id = this.#nextId;
      this.#nextId += 1;
      const timer = setTimeout(() => this.#finish(new Error('sin respuesta')), DETECT_TIMEOUT_MS);
      this.#pending = { id, resolve, reject, timer };
      this.#worker.postMessage({ type: 'detect', id, frame, time, count: this.#count }, [frame]);
    });
  }

  #finish(error, answer = null) {
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = null;
    clearTimeout(pending.timer);
    if (error) pending.reject(error);
    else pending.resolve(answer);
  }

  dispose() {
    this.#finish(null);
    this.#worker?.terminate();
    this.#worker = null;
    this.#engine?.close();
    this.#engine = null;
    this.#search.reset();
    if (this.#canvas) {
      this.#canvas.width = 0;
      this.#canvas.height = 0;
    }
    this.#canvas = null;
    this.#context = null;
    this.backend = 'none';
  }
}
