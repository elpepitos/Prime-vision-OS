/**
 * Contrato de señales del módulo experimental de análisis de movimiento.
 *
 * Una señal describe algo observado en la imagen, con su método. No admite
 * campos sobre intenciones, amenazas, probabilidad de ataque ni tiempo de
 * reacción: con una cámara sin profundidad no hay forma honrada de calcularlos.
 * `createSignal` los rechaza, así que tampoco pueden colarse por error.
 *
 * Este módulo NO es una herramienta de seguridad física.
 */
export const SIGNAL_KINDS = Object.freeze({
  motion: 'Algo se mueve en esta zona',
  growing: 'Algo ocupa cada vez más imagen',
  body: 'Se ven puntos de una postura humana',
});

const FORBIDDEN =
  /threat|amenaza|attack|ataque|intent|intenci|probab|confidenceofattack|riesgo|danger|peligro|reaction|reacci|aggress|agresi|distance|distancia|meters|metros|identity|identidad/i;

const ALLOWED = new Set(['kind', 'region', 'method', 'measured', 'time']);

export function createSignal(input) {
  for (const key of [...Object.keys(input), ...Object.keys(input.measured ?? {})]) {
    if (FORBIDDEN.test(key)) throw new Error(`Campo no permitido en una señal: ${key}`);
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED.has(key)) throw new Error(`Campo desconocido en una señal: ${key}`);
  }
  if (!(input.kind in SIGNAL_KINDS)) throw new Error(`Tipo de señal desconocido: ${input.kind}`);
  if (typeof input.method !== 'string' || !input.method) throw new Error('Toda señal debe decir cómo se obtuvo');
  return Object.freeze({
    kind: input.kind,
    text: SIGNAL_KINDS[input.kind],
    region: input.region ?? null,
    method: input.method,
    measured: Object.freeze({ ...(input.measured ?? {}) }),
    time: input.time,
  });
}

/** Única señal disponible en V0.1: las zonas que ya mide el análisis de imagen. */
export function signalsFromMotion(motion, time) {
  if (motion?.status !== 'ok') return [];
  return motion.regions.map((region) =>
    createSignal({
      kind: 'motion',
      region: { x: region.x, y: region.y, w: region.w, h: region.h },
      method: 'diferencia entre fotogramas con compensación de cámara',
      measured: { share: region.share },
      time,
    }),
  );
}
