/** Perfiles de captura, de menor a mayor coste. */
export const PROFILES = Object.freeze({
  low: Object.freeze({ id: 'low', name: 'Baja', width: 640, height: 360, fps: 30 }),
  medium: Object.freeze({ id: 'medium', name: 'Media', width: 960, height: 540, fps: 30 }),
  high: Object.freeze({ id: 'high', name: 'Alta', width: 1280, height: 720, fps: 30 }),
  max: Object.freeze({ id: 'max', name: 'Máxima', width: 1920, height: 1080, fps: 30 }),
});

/** Escalera del modo automático. 1080p queda fuera: solo si se pide a mano. */
export const AUTO_LADDER = Object.freeze(['low', 'medium', 'high']);

/** @param fps sustituye al del perfil: 60 cuando hay luz y potencia */
export function videoConstraints(profile, extra = {}, fps = profile.fps) {
  return {
    width: { ideal: profile.width },
    height: { ideal: profile.height },
    frameRate: { ideal: fps, max: fps },
    ...extra,
  };
}
