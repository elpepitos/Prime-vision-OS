/**
 * Archivos que la persona trae al teléfono: canciones y fotos. Se quedan en la base de
 * datos de esta app y no salen de ella.
 */
export const FILES_DB = 'pvos-archivos';
const STORES = ['songs', 'photos'];

function open(scope) {
  return new Promise((resolve, reject) => {
    const request = scope.indexedDB.open(FILES_DB, 1);
    request.onupgradeneeded = () => {
      for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** @param store "songs" o "photos" */
export function createShelf(store, { scope = globalThis } = {}) {
  let db = null;
  const use = async (mode, work) => {
    db ??= open(scope).catch((error) => {
      db = null;
      throw error;
    });
    const transaction = (await db).transaction(store, mode);
    const request = work(transaction.objectStore(store));
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  };
  return {
    /** @param item { title, blob } @returns con su número */
    add: async (item) => ({ ...item, id: await use('readwrite', (shelf) => shelf.add(item)) }),
    all: () => use('readonly', (shelf) => shelf.getAll()).catch(() => []),
    remove: (id) => use('readwrite', (shelf) => shelf.delete(id)),
    clear: () => use('readwrite', (shelf) => shelf.clear()),
  };
}

/** Abre el selector del teléfono. Hace falta un toque de verdad: lo exige el navegador. */
export function chooseFiles(accept) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple: true });
    input.hidden = true;
    document.body.append(input);
    const done = (files) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => done([...input.files]));
    input.addEventListener('cancel', () => done([]));
    input.click();
  });
}
