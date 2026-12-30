import { visibleSource } from '../core/geometry.js';
import { CELL, createAnalyzer } from './frame-analysis.js';

const WIDTH = 160;
const WORKER_TIMEOUT_MS = 2_000;

/**
 * Lleva fotogramas reducidos (160 px de ancho) al analizador.
 *
 * El trabajo va en un worker para no robar tiempo a la interfaz. Si el worker no
 * arranca, el mismo código corre en la página. Ningún píxel sale del teléfono ni
 * se guarda: el búfer se descarta en cuanto se obtienen los números.
 */
export class AnalysisService {
  #video;
  #getView;
  #log;
  #canvas = null;
  #context = null;
  #worker = null;
  #local = null;
  #pending = null;
  #nextId = 1;
  #viewKey = '';
  backend = 'none';
  latest = null;

  /** @param getView () => ({ width, height, zoom }) de lo que se ve en pantalla */
  constructor({ video, getView, log, createWorker } = {}) {
    this.#video = video;
    this.#getView = getView;
    this.#log = log;
    this.createWorker =
      createWorker ?? (() => new Worker(new URL('./analysis.worker.js', import.meta.url), { type: 'module' }));
  }

  async load() {
    this.#canvas = document.createElement('canvas');
    this.#context = this.#canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    if (!this.#context) throw new Error('Sin lienzo 2D para el análisis');
    try {
      this.#worker = this.createWorker();
      this.#worker.onmessage = ({ data }) => this.#settle(data);
      this.#worker.onerror = (event) => {
        event.preventDefault?.();
        this.#fallBack(event.message);
      };
      this.backend = 'worker';
    } catch (error) {
      this.#fallBack(error?.message);
    }
  }

  #fallBack(reason) {
    this.#log?.warn('análisis', 'El worker no está disponible; se analiza en la página', reason);
    this.#worker?.terminate();
    this.#worker = null;
    this.#local = createAnalyzer();
    this.backend = 'página';
    this.#pending?.reject(new Error('worker caído'));
    this.#pending = null;
  }

  reset() {
    this.#worker?.postMessage({ type: 'reset' });
    this.#local?.reset();
    this.latest = null;
  }

  /** Analiza el fotograma actual. Devuelve null si todavía no hay imagen. */
  async run() {
    const video = this.#video;
    if (video.readyState < 2 || !video.videoWidth) return null;
    // En la app de iPhone la imagen se pide; en el navegador ya está.
    if (video.refresh && !(await video.refresh())) return null;
    const view = this.#getView();
    const source = visibleSource(video.videoWidth, video.videoHeight, view.width, view.height, view.zoom);
    if (!source) return null;

    const height = Math.min(160, Math.max(60, Math.round((WIDTH * view.height) / view.width / CELL) * CELL));
    if (this.#canvas.width !== WIDTH || this.#canvas.height !== height) {
      this.#canvas.width = WIDTH;
      this.#canvas.height = height;
    }
    const key = `${video.videoWidth}x${video.videoHeight}@${view.zoom}/${height}`;
    if (key !== this.#viewKey) {
      this.#viewKey = key;
      this.reset();
    }

    this.#context.drawImage(video, source.sx, source.sy, source.sw, source.sh, 0, 0, WIDTH, height);
    const pixels = this.#context.getImageData(0, 0, WIDTH, height).data;
    const result = this.#worker
      ? await this.#askWorker(pixels.buffer, WIDTH, height)
      : this.#local.analyze(pixels, WIDTH, height);
    this.latest = result;
    return result;
  }

  #askWorker(buffer, width, height) {
    return new Promise((resolve, reject) => {
      const id = this.#nextId;
      this.#nextId += 1;
      const timer = setTimeout(() => this.#fallBack('sin respuesta'), WORKER_TIMEOUT_MS);
      this.#pending = {
        id,
        resolve: (value) => (clearTimeout(timer), resolve(value)),
        reject: (error) => (clearTimeout(timer), reject(error)),
      };
      this.#worker.postMessage({ type: 'analyze', id, buffer, width, height }, [buffer]);
    });
  }

  #settle({ id, result, error }) {
    const pending = this.#pending;
    if (!pending || pending.id !== id) return;
    this.#pending = null;
    if (error) pending.reject(new Error(error));
    else pending.resolve(result);
  }

  dispose() {
    this.#pending?.resolve(null);
    this.#pending = null;
    this.#worker?.terminate();
    this.#worker = null;
    this.#local = null;
    if (this.#canvas) {
      // Safari conserva la memoria del lienzo hasta que se reduce a cero.
      this.#canvas.width = 0;
      this.#canvas.height = 0;
    }
    this.#canvas = null;
    this.#context = null;
    this.latest = null;
    this.backend = 'none';
  }
}
