/**
 * Los archivos del reconocedor: se bajan una vez, se comprueban y se quedan en el
 * teléfono. Son grandes, así que van en trozos: si se corta, se sigue por donde iba.
 */
export const EAR_CACHE = 'jarvis-oido-1';
const ROOT = new URL('../../../../', import.meta.url);
const WASM = 'vendor/sherpa-onnx-2.0.4/runtime.wasm';

/** @returns {{ name, path, size, sha256 }[]} lo que hay que traer, en orden */
export function plan(listing) {
  return [
    { name: null, path: WASM, ...listing.runtime },
    ...Object.entries(listing.model).flatMap(([name, { parts }]) => parts.map((part) => ({ name, path: `ear/${part.file}`, size: part.size, sha256: part.sha256 }))),
  ];
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

async function openCache(scope) {
  try {
    for (const name of await scope.caches.keys()) if (name.startsWith('jarvis-oido-') && name !== EAR_CACHE) await scope.caches.delete(name);
    return await scope.caches.open(EAR_CACHE);
  } catch {
    return null; // Navegación privada: se baja cada vez.
  }
}

/** ¿Está ya en el teléfono? Para no avisar de una descarga que no va a haber. */
export async function earIsStored({ scope = globalThis } = {}) {
  try {
    const cache = await scope.caches.open(EAR_CACHE);
    return (await cache.keys()).length >= 7;
  } catch {
    return false;
  }
}

/** @returns {Promise<{ wasm: ArrayBuffer, files: Record<string, ArrayBuffer> }>} */
export async function loadEarFiles({ onProgress = () => {}, scope = globalThis } = {}) {
  const cache = await openCache(scope);
  const listing = await (await scope.fetch(new URL('ear/files.json', ROOT))).json();
  const pieces = plan(listing);
  const total = pieces.reduce((sum, piece) => sum + piece.size, 0);
  let received = 0;
  const files = Object.fromEntries(Object.entries(listing.model).map(([name, { size }]) => [name, new Uint8Array(size)]));
  const at = Object.fromEntries(Object.keys(files).map((name) => [name, 0]));
  let wasm = null;

  for (const { name, path, size, sha256 } of pieces) {
    const url = new URL(path, ROOT).href;
    const before = received;
    let data = await (await cache?.match(url))?.arrayBuffer();
    if (data?.byteLength !== size) {
      data = await download(url, size, (count) => {
        received += count;
        onProgress(received / total);
      }, scope);
      if (hex(await scope.crypto.subtle.digest('SHA-256', data)) !== sha256) throw new Error('El oído descargado no es el esperado');
      await cache?.put(url, new Response(data)).catch(() => {});
    }
    received = before + size;
    onProgress(received / total);
    if (name === null) wasm = data;
    else {
      files[name].set(new Uint8Array(data), at[name]);
      at[name] += size;
    }
  }
  return { wasm, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, bytes.buffer])) };
}

async function download(url, size, onBytes, scope) {
  const response = await scope.fetch(url);
  if (!response.ok) throw new Error(`No se pudo descargar el oído (${response.status})`);
  if (!response.body?.getReader) {
    const buffer = await response.arrayBuffer();
    onBytes(buffer.byteLength);
    return buffer;
  }
  const data = new Uint8Array(size);
  const reader = response.body.getReader();
  let offset = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (offset + part.value.length > size) throw new Error('El oído descargado no es el esperado');
    data.set(part.value, offset);
    offset += part.value.length;
    onBytes(part.value.length);
  }
  if (offset !== size) throw new Error('La descarga del oído quedó incompleta');
  return data.buffer;
}
