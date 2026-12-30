import { visibleSource } from '../../core/geometry.js';
import { HAND_FILES, obtain, openStore } from '../hands/hand-assets.js';
import { atCenter, verdict } from './judge.js';

export const OBJECT_MODEL = Object.freeze({
  name: 'objetos.tflite',
  bytes: 4_563_519,
  sha256: '2e04c53bfeac0ac2a30c057c7e2a777594ce39baaac35a92f74fb1e8c4fc4e0b',
});
const FOLDER = new URL('../../../vendor/efficientdet-lite0/', import.meta.url);
const SIDE = 320;
const LOAD_MS = 40_000;
const LOOK_MS = 5000;
/** De lo que se ve, la parte del recorte de cerca. Lo pequeño solo se distingue ahí. */
const CLOSE = 0.6;

/**
 * Reconoce lo que hay en el centro de la imagen, dentro del teléfono. Se carga al hacer
 * falta y se suelta cuando deja de usarse: ocupa memoria.
 */
export function createObjectEye({ video, getView, log = null, makeWorker = () => new Worker(new URL('./object.worker.js', import.meta.url), { type: 'module' }) }) {
  let loading = null;
  let worker = null;
  let engine = null;
  let pending = null;
  let serial = 0;
  let status = 'off';

  function settle(error, found = null) {
    if (!pending) return;
    const { resolve, reject, timer } = pending;
    pending = null;
    clearTimeout(timer);
    if (error) reject(error);
    else resolve(found);
  }

  function startWorker(files) {
    return new Promise((resolve, reject) => {
      worker = makeWorker();
      const timer = setTimeout(() => reject(new Error('sin respuesta al cargar')), LOAD_MS);
      worker.onerror = (event) => {
        event.preventDefault?.();
        clearTimeout(timer);
        const error = new Error(event.message || 'el worker falló');
        reject(error);
        settle(error);
      };
      worker.onmessage = ({ data }) => {
        if (data.type === 'seen' && data.id === pending?.id) settle(data.error ? new Error(data.error) : null, data.found);
        else if (data.type === 'ready' || data.type === 'failed') {
          clearTimeout(timer);
          if (data.type === 'ready') resolve();
          else reject(new Error(data.message));
        }
      };
      worker.postMessage({ type: 'load', ...files });
    });
  }

  async function load() {
    const cache = await openStore();
    const wasm = await obtain(HAND_FILES.wasm, { cache });
    const model = await obtain(OBJECT_MODEL, { cache, folder: FOLDER });
    try {
      await startWorker({ wasm, model });
    } catch (error) {
      log?.warn('objetos', 'El worker no arrancó; se usa la página', error?.message);
      worker?.terminate();
      worker = null;
      const { createObjectEngine } = await import('./object-engine.js');
      engine = await createObjectEngine({ wasm, model });
    }
  }

  function prepare() {
    if (!loading) {
      status = 'loading';
      const mine = load();
      loading = mine;
      mine.then(() => {
        if (loading !== mine) return;
        status = 'ready';
        log?.info('objetos', 'Listo', worker ? 'worker' : 'página');
      }, (error) => {
        if (loading !== mine) return;
        log?.warn('objetos', 'No arrancó', error?.message);
        dispose();
        status = 'failed';
      });
    }
    return loading;
  }

  function dispose() {
    settle(null);
    worker?.terminate();
    worker = null;
    engine?.close();
    engine = null;
    loading = null;
    status = 'off';
  }

  /** Una mirada. Devuelve lo que hay en el centro, en fracción de pantalla, o null. */
  async function look() {
    await prepare();
    const view = getView();
    await video.refresh?.({ width: 1280 });
    const { videoWidth, videoHeight } = video;
    const visible = video.readyState >= 2 && visibleSource(videoWidth, videoHeight, view.width, view.height, view.zoom);
    if (!visible || pending) return null;
    // Dos cuadrados del centro. El grande coge también lo que la pantalla recorta por arriba y
    // por abajo: un objeto entero se reconoce mejor que un trozo.
    const sides = [Math.min(videoWidth, videoHeight) / Math.max(1, view.zoom), Math.min(visible.sw, visible.sh) * CLOSE];
    const frames = await Promise.all(sides.map((size) => {
      const canvas = document.createElement('canvas');
      canvas.width = SIDE;
      canvas.height = SIDE;
      canvas.getContext('2d', { alpha: false }).drawImage(video, (videoWidth - size) / 2, (videoHeight - size) / 2, size, size, 0, 0, SIDE, SIDE);
      return engine ? canvas : createImageBitmap(canvas);
    }));
    let found;
    if (engine) found = frames.map((frame) => engine.detect(frame));
    else {
      if (!worker) return null;
      found = await new Promise((resolve, reject) => {
        const id = (serial += 1);
        pending = { id, resolve, reject, timer: setTimeout(() => settle(new Error('sin respuesta')), LOOK_MS) };
        worker.postMessage({ type: 'look', id, frames }, frames);
      });
    }
    if (!found) return null;
    const seen = found.flatMap((list, i) => {
      const [w, h] = [sides[i] / visible.sw, sides[i] / visible.sh];
      return list.map((item) => ({ ...item, x: 0.5 - w / 2 + item.x * w, y: 0.5 - h / 2 + item.y * h, w: item.w * w, h: item.h * h }));
    });
    return atCenter(seen, view);
  }

  return {
    get status() {
      return status;
    },
    prepare,
    look,
    dispose,
    /** Varias miradas seguidas y un veredicto. Para cuando lo preguntan en voz alta. */
    async ask(times = 3) {
      const looks = [];
      for (let i = 0; i < times; i += 1) looks.push(await look());
      return verdict(looks);
    },
  };
}
