import { BRAND } from './brand.js';

/**
 * Catálogo de modos.
 *  - level "completo": alcance de V0.1 terminado.
 *  - level "básico": hace algo real, pero no todo lo previsto.
 * El código de cada modo se descarga solo cuando se entra en él.
 */
export const MODES = Object.freeze([
  {
    id: 'reality',
    icon: 'camera',
    level: 'completo',
    usesCamera: true,
    summary: 'Cámara con interfaz mínima',
    load: () => import('../modes/reality.js'),
  },
  {
    id: 'spatial',
    icon: 'layers',
    level: 'básico',
    usesCamera: true,
    summary: 'Ventanas flotantes sobre la cámara',
    load: () => import('../modes/spatial.js'),
  },
  {
    id: 'stark',
    icon: 'reticle',
    level: 'completo',
    usesCamera: true,
    summary: 'Lecturas medidas de la imagen',
    load: () => import('../modes/stark.js'),
  },
  {
    id: 'cinema',
    icon: 'film',
    level: 'básico',
    usesCamera: false,
    summary: 'Vídeo local ampliado',
    load: () => import('../modes/cinema.js'),
  },
  {
    id: 'immersive',
    icon: 'horizon',
    level: 'básico',
    usesCamera: false,
    summary: 'Entorno virtual con giro de cabeza',
    load: () => import('../modes/immersive.js'),
  },
].map((mode) => Object.freeze({ ...mode, name: BRAND.modeNames[mode.id] })));

export const MODE_IDS = Object.freeze(MODES.map((mode) => mode.id));

export function getMode(id) {
  return MODES.find((mode) => mode.id === id) ?? null;
}
