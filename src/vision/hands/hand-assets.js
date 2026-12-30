/**
 * Descarga y guarda los dos archivos pesados del seguimiento de manos.
 *
 * Se piden solo cuando se usa la función, se comprueba su huella SHA-256 y se
 * guardan en el teléfono: la segunda vez no hay descarga y funciona sin red.
 */
export const HANDS_FOLDER = new URL('../../../vendor/mediapipe-1.5.0/', import.meta.url);
export const HANDS_CACHE = 'mediapipe-1.5.0';

export const HAND_FILES = Object.freeze({
  wasm: Object.freeze({
    name: 'vision_wasm_module_internal.wasm',
    bytes: 13_793_942,
    sha256: '9551169cf8ba633aef26ce709ec4fc9084540b119706440f66ce8f967418cf1a',
  }),
  model: Object.freeze({
    name: 'hand_landmarker.task',
    bytes: 7_819_105,
    sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  }),
});

const TOTAL = HAND_FILES.wasm.bytes + HAND_FILES.model.bytes;

async function digest(buffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function openStore(name = HANDS_CACHE) {
  try {
    return await caches.open(name);
  } catch {
    return null; // Navegación privada: se descarga cada vez.
  }
}

async function download(url, bytes, onBytes) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo descargar ${url.split('/').pop()} (${response.status})`);
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onBytes(buffer.byteLength);
    return buffer;
  }
  // El tamaño se conoce de antemano: se reserva una vez en lugar de unir trozos.
  const data = new Uint8Array(bytes);
  const reader = response.body.getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes) throw new Error('El archivo descargado no es el esperado');
    data.set(value, offset);
    offset += value.length;
    onBytes(value.length);
  }
  if (offset !== bytes) throw new Error('La descarga quedó incompleta');
  return data.buffer;
}

/** Un archivo grande: del teléfono si ya está; si no, se descarga, se comprueba y se guarda. */
export async function obtain(file, { folder = HANDS_FOLDER, cache = null, onBytes = () => {} } = {}) {
  const url = new URL(file.name, folder).href;
  const hit = await cache?.match(url);
  if (hit) {
    const buffer = await hit.arrayBuffer();
    if (buffer.byteLength === file.bytes) {
      onBytes(file.bytes);
      return buffer;
    }
    await cache.delete(url);
  }
  const buffer = await download(url, file.bytes, onBytes);
  if ((await digest(buffer)) !== file.sha256) throw new Error('El archivo descargado no es el esperado');
  // Sin espacio para guardarlo se usa igual; la próxima vez se descargará.
  await cache?.put(url, new Response(buffer)).catch(() => {});
  return buffer;
}

/** @returns {Promise<{ wasm: ArrayBuffer, model: ArrayBuffer }>} */
export async function loadHandAssets({ onProgress = () => {} } = {}) {
  const cache = await openStore();
  let received = 0;
  const onBytes = (count) => {
    received += count;
    onProgress(Math.min(1, received / TOTAL));
  };
  const wasm = await obtain(HAND_FILES.wasm, { cache, onBytes });
  const model = await obtain(HAND_FILES.model, { cache, onBytes });
  return { wasm, model };
}
