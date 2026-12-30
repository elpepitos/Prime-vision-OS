/**
 * Qué ofrece este navegador, comprobado en el momento.
 * Lo que la web no puede leer en iOS (batería, temperatura, wifi, Bluetooth)
 * aparece como no disponible. No se estima.
 */
/** @param native la app de iPhone, que sí puede leer lo que la web no */
export function detectCapabilities(scope = globalThis, native = null) {
  const nav = scope.navigator ?? {};
  const doc = scope.document;
  const videoProto = scope.HTMLVideoElement?.prototype ?? {};
  const has = (value) => Boolean(value);

  return Object.freeze({
    secureContext: has(scope.isSecureContext),
    camera: has(native) || has(nav.mediaDevices?.getUserMedia),
    frameCallback: 'requestVideoFrameCallback' in videoProto,
    wakeLock: 'wakeLock' in nav,
    serviceWorker: 'serviceWorker' in nav,
    motionSensors: 'DeviceOrientationEvent' in scope,
    motionNeedsPermission: typeof scope.DeviceOrientationEvent?.requestPermission === 'function',
    battery: has(native) || typeof nav.getBattery === 'function',
    temperature: has(native),
    orientationLock: typeof scope.screen?.orientation?.lock === 'function',
    fullscreen: has(doc?.documentElement?.requestFullscreen),
    webgpu: 'gpu' in nav,
    native: has(native),
    standalone:
      has(native) ||
      nav.standalone === true ||
      has(scope.matchMedia?.('(display-mode: standalone)')?.matches) ||
      has(scope.matchMedia?.('(display-mode: fullscreen)')?.matches),
  });
}

export function isAppleMobile(scope = globalThis) {
  const nav = scope.navigator ?? {};
  return /iPhone|iPad|iPod/.test(nav.userAgent ?? '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/** Aviso para los botones de la brújula: iOS solo da ese permiso a un dedo. */
export function motionTouchNote(scope = globalThis) {
  const asks = typeof scope.DeviceOrientationEvent?.requestPermission === 'function';
  return asks ? 'El permiso de la brújula hay que darlo con el dedo' : undefined;
}
