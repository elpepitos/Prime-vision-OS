import { Emitter } from './emitter.js';
import { MODE_IDS } from '../config/modes.js';
import { DEFAULT_PROFILE } from '../vision/hands/pinch-detector.js';

export const SETTINGS_KEY = 'pvos.settings';
export const SETTINGS_VERSION = 5;

/** Cada ajuste declara tipo, valor inicial y límites. Nada entra sin pasar por aquí. */
export const SCHEMA = Object.freeze({
  uiScale: { type: 'number', initial: 1, min: 0.7, max: 1.4, step: 0.05 },
  uiMargin: { type: 'number', initial: 0, min: 0, max: 18, step: 1 },
  uiX: { type: 'number', initial: 0, min: -120, max: 120, step: 4 },
  uiY: { type: 'number', initial: 0, min: -90, max: 90, step: 4 },
  textScale: { type: 'number', initial: 1, min: 0.85, max: 1.5, step: 0.05 },
  panelOpacity: { type: 'number', initial: 0.4, min: 0.1, max: 0.95, step: 0.05 },
  visibleModes: { type: 'list', initial: [...MODE_IDS], options: MODE_IDS, minItems: 1 },
  selectorHidden: { type: 'boolean', initial: true },
  selectorAutoCollapse: { type: 'boolean', initial: true },
  showFps: { type: 'boolean', initial: false },
  startupVoice: { type: 'boolean', initial: true },
  bootSequence: { type: 'boolean', initial: true },
  showClock: { type: 'boolean', initial: true },
  lens: { type: 'enum', initial: 'ultra', options: ['wide', 'ultra', 'dual', 'tele', 'front'] },
  quality: { type: 'enum', initial: 'auto', options: ['auto', 'low', 'medium', 'high', 'max'] },
  powerSave: { type: 'boolean', initial: false },
  analysis: { type: 'boolean', initial: true },
  hands: { type: 'boolean', initial: true },
  pinch: { type: 'number', initial: 0.3, min: 0.2, max: 0.45, step: 0.05 },
  handsLearned: { type: 'boolean', initial: false },
  /** Con la mirada: se apunta con la cabeza y se pulsa juntando los dedos. */
  aimWith: { type: 'enum', initial: 'gaze', options: ['gaze', 'finger'] },
  /** Las manos de otras personas, y las que salen en una pantalla, no cuentan. */
  onlyMine: { type: 'boolean', initial: true },
  handCount: { type: 'enum', initial: 'two', options: ['one', 'two'] },
  fingertips: { type: 'boolean', initial: true },
  dominantHand: { type: 'enum', initial: 'auto', options: ['auto', 'right', 'left'] },
  handReach: { type: 'number', initial: 0, min: 0, max: 1, step: 0.25 },
  steadiness: { type: 'number', initial: 0.4, min: 0, max: 1, step: 0.1 },
  // Lo que aprende la calibración. Hasta entonces, valores medidos con otras manos.
  calibrated: { type: 'boolean', initial: false },
  pinchClose: { type: 'number', initial: DEFAULT_PROFILE.close, min: 0.12, max: 0.9 },
  pinchOpen: { type: 'number', initial: DEFAULT_PROFILE.open, min: 0.16, max: 1.4 },
  pinchMix: { type: 'number', initial: DEFAULT_PROFILE.mix, min: 0, max: 1 },
  pinchSlack: { type: 'number', initial: DEFAULT_PROFILE.slack, min: 0.2, max: 0.8 },
  pinchAimMs: { type: 'number', initial: DEFAULT_PROFILE.aimMs, min: 80, max: 340 },
  gesturePinch: { type: 'boolean', initial: true },
  gestureDrag: { type: 'boolean', initial: true },
  gestureScroll: { type: 'boolean', initial: true },
  gestureScale: { type: 'boolean', initial: true },
  gesturePalm: { type: 'boolean', initial: false },
  gestureFist: { type: 'boolean', initial: false },
  dwell: { type: 'boolean', initial: false },
  dwellSeconds: { type: 'number', initial: 1.1, min: 0.6, max: 3, step: 0.1 },
  handSkeleton: { type: 'boolean', initial: false },
  cursorLabel: { type: 'boolean', initial: true },
  gestureDebug: { type: 'boolean', initial: false },
  // Ventanas fijas en la habitación, con el giroscopio.
  anchor: { type: 'boolean', initial: true },
  anchorTune: { type: 'number', initial: 1, min: 0.75, max: 1.3, step: 0.05 },
  /** Cámara a 60: más suave y mucho más calor. A petición. */
  smoothVideo: { type: 'boolean', initial: false },
  /** En la app de iPhone, la cámara a 60 por segundo. Baja a 30 si iOS dice que está caliente. */
  steady60: { type: 'boolean', initial: true },
  glassBlur: { type: 'boolean', initial: true },
  handInFront: { type: 'boolean', initial: true },
  // Solo aparece si se pide.
  compass: { type: 'boolean', initial: false },
  /** Micrófono siempre abierto y entendido en el propio teléfono: basta con decir «Jarvis». */
  ear: { type: 'boolean', initial: true },
  earLearned: { type: 'boolean', initial: false },
  /** También obedece órdenes enteras sin su nombre delante. De fábrica, no: solo si la frase empieza por «Jarvis». */
  freeOrders: { type: 'boolean', initial: false },
  // Apagado hasta que la persona lea a dónde va su voz y lo acepte: es el dictado del navegador.
  voiceCommands: { type: 'boolean', initial: false },
  voiceMode: { type: 'enum', initial: 'button', options: ['button', 'chat', 'wake'] },
  voiceReplies: { type: 'boolean', initial: true },
  /** 'jarvis' es la voz incluida; vacío, la del teléfono que mejor encaje; si no, su nombre. */
  voiceName: { type: 'text', initial: 'jarvis', max: 80 },
  humor: { type: 'boolean', initial: true },
  windowsLearned: { type: 'boolean', initial: false },
  typingLearned: { type: 'boolean', initial: false },
  whatsappSeen: { type: 'boolean', initial: false },
  discordSeen: { type: 'boolean', initial: false },
  // Cada uno se conecta a otra empresa: hasta que la persona lo acepte, no se carga nada.
  youtubeAllowed: { type: 'boolean', initial: false },
  tiktokAllowed: { type: 'boolean', initial: false },
  spotifyAllowed: { type: 'boolean', initial: false },
  radioAllowed: { type: 'boolean', initial: false },
  // Cantani: letras por el aire. Lo primero dice si se ven; lo segundo, si puede buscarlas fuera.
  lyrics: { type: 'boolean', initial: false },
  lyricsAllowed: { type: 'boolean', initial: false },
  /** Poner canciones: pregunta en qué vídeo están y las pone YouTube. */
  songsAllowed: { type: 'boolean', initial: false },
  /** Se enciende solo cuando empieza a sonar algo. */
  lyricsAuto: { type: 'boolean', initial: true },
  lyricsColor: { type: 'enum', initial: 'white', options: ['white', 'blue', 'pink', 'green', 'amber'] },
  /** Código que une las gafas con Cantani para Windows. Descifra sus avisos: no sale en el diagnóstico. */
  laptopCode: { type: 'text', initial: '', max: 10 },
  /** Clave gratuita de la propia persona. Nunca sale en el diagnóstico. */
  youtubeKey: { type: 'text', initial: '', max: 60 },
  identify: { type: 'boolean', initial: true },
  /** Ya sabe salir de un modo sin buscar ningún botón. */
  exitLearned: { type: 'boolean', initial: false },
  /** Ya sabe que mirar algo dos segundos dice qué es. */
  lookLearned: { type: 'boolean', initial: false },
  gameSound: { type: 'boolean', initial: true },
  estelaBest: { type: 'number', initial: 0, min: 0, max: 999_990 },
  reduceMotion: { type: 'boolean', initial: false },
  lastMode: { type: 'enum', initial: 'spatial', options: MODE_IDS },
  safetyAccepted: { type: 'boolean', initial: false },
});

export function defaults() {
  return Object.fromEntries(
    Object.entries(SCHEMA).map(([key, rule]) => [
      key,
      Array.isArray(rule.initial) ? [...rule.initial] : rule.initial,
    ]),
  );
}

/**
 * La V0.4 cambia el punto de partida: cámara 0,5×, escritorio espacial y pantalla
 * despejada. Quien venga de antes guardó los valores viejos sin haberlos elegido:
 * se sustituyen una sola vez. Lo demás se respeta.
 */
const REPLACED_IN_2 = ['lens', 'lastMode', 'showFps', 'handSkeleton', 'panelOpacity', 'selectorHidden'];

/** La V0.5: pulsar por quedarse quieto venía encendido y pulsaba sin querer, y hay voz propia. */
const REPLACED_IN_3 = ['dwell', 'voiceName'];

/**
 * La V0.7 apunta con la cabeza, sigue las dos manos y mide la pinza de otra manera: lo que
 * se calibró con la anterior ya no significa lo mismo. La palma abierta deja de ser un gesto
 * de fábrica porque se disparaba al descansar la mano.
 */
const REPLACED_IN_4 = ['handCount', 'handReach', 'steadiness', 'pinch', 'calibrated', 'pinchClose', 'pinchOpen', 'pinchMix', 'pinchSlack', 'pinchAimMs', 'gesturePalm', 'dwell'];

/**
 * La V0.8.1 no se funde: la cámara a 60 por segundo deja de venir puesta. Y el oído vuelve a
 * encenderse: antes se apagaba solo, para siempre, con cerrar la app deprisa una vez.
 */
const REPLACED_IN_5 = ['smoothVideo', 'ear'];

export function migrate(stored) {
  const values = { ...(stored?.values ?? {}) };
  if ((stored?.version ?? 1) < 2) for (const key of REPLACED_IN_2) delete values[key];
  if ((stored?.version ?? 1) < 3) for (const key of REPLACED_IN_3) delete values[key];
  if ((stored?.version ?? 1) < 4) for (const key of REPLACED_IN_4) delete values[key];
  if ((stored?.version ?? 1) < 5) for (const key of REPLACED_IN_5) delete values[key];
  return values;
}

/** Devuelve un valor válido para la clave, o el inicial si lo recibido no sirve. */
export function sanitizeValue(key, value) {
  const rule = SCHEMA[key];
  if (!rule) return undefined;
  switch (rule.type) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return rule.initial;
      const clamped = Math.min(rule.max, Math.max(rule.min, value));
      return Math.round(clamped * 1000) / 1000;
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : rule.initial;
    case 'enum':
      return rule.options.includes(value) ? value : rule.initial;
    case 'text':
      return typeof value === 'string' && value.length <= rule.max ? value : rule.initial;
    case 'list': {
      if (!Array.isArray(value)) return [...rule.initial];
      const clean = rule.options.filter((option) => value.includes(option));
      return clean.length >= rule.minItems ? clean : [...rule.initial];
    }
    default:
      return rule.initial;
  }
}

export function sanitize(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const key of Object.keys(SCHEMA)) {
    result[key] = key in source ? sanitizeValue(key, source[key]) : defaults()[key];
  }
  return result;
}

/**
 * Ajustes persistentes. localStorage puede lanzar (modo privado, cuota llena o
 * datos borrados por Safari): en ese caso la app sigue con valores en memoria.
 */
export class Settings extends Emitter {
  #values;
  #storage;
  #log;
  persistent = true;

  constructor({ storage, log } = {}) {
    super();
    this.#storage = storage ?? null;
    this.#log = log;
    this.#values = this.#read();
  }

  #read() {
    try {
      const text = this.#storage?.getItem(SETTINGS_KEY);
      if (!text) return defaults();
      const parsed = JSON.parse(text);
      return sanitize(migrate(parsed));
    } catch (error) {
      this.#log?.warn('ajustes', 'No se pudieron leer; se usan los iniciales', error?.name);
      return defaults();
    }
  }

  #write() {
    try {
      if (!this.#storage) throw new Error('sin almacenamiento');
      this.#storage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ version: SETTINGS_VERSION, values: this.#values }),
      );
      this.persistent = true;
    } catch (error) {
      if (this.persistent) this.#log?.warn('ajustes', 'No se pueden guardar en este navegador', error?.name);
      this.persistent = false;
    }
  }

  get(key) {
    return this.#values[key];
  }

  all() {
    return { ...this.#values };
  }

  set(key, value) {
    if (!(key in SCHEMA)) throw new Error(`Ajuste desconocido: ${key}`);
    const clean = sanitizeValue(key, value);
    if (JSON.stringify(clean) === JSON.stringify(this.#values[key])) return clean;
    this.#values = { ...this.#values, [key]: clean };
    this.#write();
    this.emit('change', { key, value: clean });
    this.emit(`change:${key}`, clean);
    return clean;
  }

  /** Vuelve a los valores iniciales sin olvidar que el aviso de seguridad se aceptó. */
  reset() {
    const accepted = this.#values.safetyAccepted;
    this.#values = { ...defaults(), safetyAccepted: accepted };
    this.#write();
    for (const key of Object.keys(SCHEMA)) {
      this.emit('change', { key, value: this.#values[key] });
      this.emit(`change:${key}`, this.#values[key]);
    }
  }
}
