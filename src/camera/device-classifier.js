/**
 * Clasifica cámaras por su etiqueta. Safari traduce las etiquetas al idioma del
 * sistema ("Back Ultra Wide Camera", "Cámara trasera ultra gran angular") y
 * solo las revela después de conceder el permiso.
 *
 * "dual" son cámaras virtuales: iOS cambia de lente por su cuenta. Se pueden
 * elegir, pero no se usan por defecto porque el salto entre lentes marea.
 */
export const LENS_NAMES = Object.freeze({
  wide: 'Gran angular',
  ultra: 'Ultra gran angular',
  dual: 'Doble automática',
  tele: 'Teleobjetivo',
  front: 'Frontal',
  unknown: 'Sin identificar',
});

const ORDER = ['wide', 'ultra', 'tele', 'dual', 'front', 'unknown'];

export function classifyLabel(label) {
  const text = String(label ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!text) return 'unknown';
  if (/front|frontal|delantera|facetime|selfie|user/.test(text)) return 'front';
  if (/dual|doble|triple/.test(text)) return 'dual';
  if (/ultra/.test(text)) return 'ultra';
  if (/tele/.test(text)) return 'tele';
  if (/back|rear|trasera|posterior|environment/.test(text)) return 'wide';
  return 'unknown';
}

export function listCameras(devices) {
  return devices
    .filter((device) => device.kind === 'videoinput')
    .map((device) => ({
      deviceId: device.deviceId,
      label: device.label,
      lens: classifyLabel(device.label),
    }))
    .sort((a, b) => ORDER.indexOf(a.lens) - ORDER.indexOf(b.lens));
}

/** Primera cámara de la lente pedida. No sustituye por otra: devuelve null. */
export function pickCamera(cameras, lens) {
  return cameras.find((camera) => camera.lens === lens && camera.deviceId) ?? null;
}

/**
 * Siguiente cámara al pulsar "cambiar lente". Recorre las físicas traseras y
 * solo ofrece la frontal o las virtuales si no hay otra cosa.
 */
export function nextCamera(cameras, currentId) {
  const physical = cameras.filter((camera) => ['wide', 'ultra', 'tele'].includes(camera.lens));
  const pool = physical.length > 1 ? physical : cameras;
  if (pool.length < 2) return null;
  const index = pool.findIndex((camera) => camera.deviceId === currentId);
  return pool[(index + 1) % pool.length];
}
