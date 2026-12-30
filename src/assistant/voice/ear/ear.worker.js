/* global importScripts, Module, OfflineRecognizer */
/**
 * El reconocedor, en su propio hilo. Recibe una frase, devuelve texto. No abre el
 * micrófono, no usa la red salvo para leer sus propios archivos y no guarda nada.
 */
const VENDOR = new URL('../../../../vendor/sherpa-onnx-2.0.4/', self.location.href);
let engine = null;
let recognizer = null;

async function load({ wasm, files }) {
  importScripts(new URL('runtime.js', VENDOR).href, new URL('sherpa-onnx-asr.js', VENDOR).href);
  engine = { wasmBinary: wasm, print() {}, printErr() {} };
  await Module(engine);
  for (const [name, data] of Object.entries(files)) engine.FS_createDataFile('/', name, new Uint8Array(data), true, true, true);
  recognizer = new OfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: {
      moonshine: { encoder: '/encoder_model.ort', mergedDecoder: '/decoder_model_merged.ort' },
      tokens: '/tokens.txt',
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
    },
    decodingMethod: 'greedy_search',
  }, engine);
  // Ya están dentro del motor: esta copia sobra.
  for (const name of Object.keys(files)) engine.FS_unlink(`/${name}`);
}

function understand(samples) {
  const stream = recognizer.createStream();
  try {
    stream.acceptWaveform(16_000, samples);
    recognizer.decode(stream);
    return recognizer.getResult(stream).text.trim();
  } finally {
    stream.free();
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load(data);
      self.postMessage({ type: 'ready' });
    } else {
      const began = performance.now();
      const text = understand(data.samples);
      self.postMessage({ type: 'text', id: data.id, text, ms: performance.now() - began, heap: engine.HEAPU8.length });
    }
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id ?? null, message: error?.message ?? String(error) });
  }
};
