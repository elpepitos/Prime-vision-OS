/**
 * Registro del service worker y aviso de versión nueva.
 *  - En la pantalla inicial se actualiza sola: todavía no hay nada que perder.
 *  - En uso, pregunta: recargar a mitad apagaría la cámara.
 */
export async function registerServiceWorker({ toast, log, inUse }) {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  let accepted = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (accepted) location.reload();
  });

  const activate = (worker) => {
    accepted = true;
    worker.postMessage({ type: 'activate' });
  };
  const offer = (worker) => {
    if (!inUse()) activate(worker);
    else toast('Hay una versión nueva', { duration: 0, action: { label: 'Actualizar', run: () => activate(worker) } });
  };

  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  } catch (error) {
    log.warn('pwa', 'Sin modo sin conexión', error?.message);
  }
}
