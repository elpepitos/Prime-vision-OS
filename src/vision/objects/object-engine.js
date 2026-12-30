import { blockOutsideRequests, createSurface } from '../hands/hand-engine.js';

/**
 * Reconocedor de objetos: MediaPipe con EfficientDet-Lite0. El mismo código corre en el
 * worker y en la página. Dice qué clase de cosa es, entre ochenta; no quién es nadie.
 */
export async function createObjectEngine({ wasm, model }) {
  const canvas = createSurface();
  blockOutsideRequests();
  const [{ ObjectDetector }, loader] = await Promise.all([
    import('../../../vendor/mediapipe-1.5.0/vision_bundle.js'),
    import('../../../vendor/mediapipe-1.5.0/vision_wasm_module_internal.js'),
  ]);
  globalThis.ModuleFactory = loader.default;
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  let detector;
  try {
    detector = await ObjectDetector.createFromOptions(
      { wasmLoaderPath: '', wasmBinaryPath: wasmUrl },
      { canvas, baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' }, runningMode: 'IMAGE', maxResults: 10, scoreThreshold: 0.22 },
    );
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
  return {
    /** @returns {{ id: string, score: number, x: number, y: number, w: number, h: number }[]} de 0 a 1 sobre la imagen */
    detect(image) {
      return detector.detect(image).detections.map(({ categories: [best], boundingBox: box }) => ({
        id: best.categoryName,
        score: best.score,
        x: box.originX / image.width,
        y: box.originY / image.height,
        w: box.width / image.width,
        h: box.height / image.height,
      }));
    },
    close() {
      detector.close();
    },
  };
}
