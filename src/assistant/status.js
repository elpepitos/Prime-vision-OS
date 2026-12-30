/**
 * Estado visible de la esfera, calculado solo a partir del estado real del
 * sistema. Función pura: mismos datos, mismo resultado.
 *
 * "listening", "thinking" y "speaking" solo aparecen con una sesión de voz en
 * marcha: escuchar significa que el micrófono está abierto de verdad.
 */
export const SPHERE_STATES = Object.freeze([
  'standby',
  'requesting',
  'active',
  'analyzing',
  'saving',
  'paused',
  'recovering',
  'error',
  'listening',
  'thinking',
  'speaking',
]);

export const VOICE_STATES = Object.freeze(['listening', 'thinking', 'speaking']);

const VOICE = Object.freeze({
  prompting: { state: 'speaking', message: 'Un momento' },
  listening: { state: 'listening', message: 'Le escucho' },
  closing: { state: 'listening', message: 'Cerrando el micrófono' },
  processing: { state: 'thinking', message: 'Interpretando la orden' },
  speaking: { state: 'speaking', message: 'Respondiendo' },
});

export function sphereStatus({ camera, analysisHz, powerSave, visible, modeUsesCamera, modeName, voice = 'off', dark = false }) {
  if (!visible) return { state: 'paused', message: 'En segundo plano' };
  if (VOICE[voice]) return VOICE[voice];
  switch (camera.state) {
    case 'error':
      return { state: 'error', message: camera.error?.title ?? 'La cámara ha fallado' };
    case 'requesting':
      return { state: 'requesting', message: 'Encendiendo la cámara' };
    case 'interrupted':
      return { state: 'recovering', message: 'Imagen interrumpida, recuperando' };
    case 'suspended':
      return modeUsesCamera
        ? { state: 'paused', message: 'Cámara en pausa' }
        : { state: 'standby', message: `${modeName}, cámara apagada`, brief: true };
    case 'live':
      break;
    default:
      return modeUsesCamera
        ? { state: 'standby', message: 'Cámara apagada' }
        : { state: 'standby', message: modeName, brief: true };
  }
  if (dark) return { state: 'active', message: 'Poca luz: me cuesta verte la mano', keep: true };
  if (!modeUsesCamera) return { state: 'active', message: `${modeName} activo, la cámara sigue tu mano` };
  if (analysisHz !== null) {
    // Sin cifra: cambiaría a cada rato y la isla se abriría sola una y otra vez.
    return { state: 'analyzing', message: 'Analizando la imagen' };
  }
  if (powerSave) return { state: 'saving', message: 'Cámara activa, ahorro de energía' };
  const size = camera.width ? `, ${camera.width}×${camera.height}` : '';
  return { state: 'active', message: `Cámara activa${size}` };
}
