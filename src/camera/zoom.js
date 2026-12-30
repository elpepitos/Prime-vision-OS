import { clamp } from '../core/geometry.js';

const DIGITAL = Object.freeze({ mode: 'digital', min: 1, max: 4 });
/** Por encima de 6 aumentos la imagen de una web no aporta detalle. */
const NATIVE_LIMIT = 6;

/**
 * Zoom de la cámara si el navegador lo expone; si no, ampliación digital.
 * La interfaz dice siempre cuál de los dos se está usando.
 */
export function zoomModel(capabilities) {
  const range = capabilities?.zoom;
  if (
    range &&
    Number.isFinite(range.min) &&
    Number.isFinite(range.max) &&
    range.max > range.min &&
    // Algunas webcams usan otra escala (100 a 400): ahí "1×" no significaría nada.
    range.min > 0 &&
    range.min <= 1 &&
    range.max > 1
  ) {
    return Object.freeze({
      mode: 'native',
      min: range.min,
      max: Math.min(range.max, NATIVE_LIMIT),
    });
  }
  return DIGITAL;
}

/**
 * Nunca se envía a la cámara un valor fuera de rango: en Safari 17.4 eso
 * tumbaba el proceso gráfico (WebKit 270777).
 */
export function clampZoom(model, value) {
  if (!Number.isFinite(value)) return model.min;
  return Math.round(clamp(value, model.min, model.max) * 100) / 100;
}

/** Saltos proporcionales: se perciben iguales a 1x que a 4x. */
export function stepZoom(model, value, direction) {
  return clampZoom(model, value * (direction > 0 ? 1.25 : 0.8));
}
