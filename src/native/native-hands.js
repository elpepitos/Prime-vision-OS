import { visibleSource } from '../core/geometry.js';

/** Por debajo de esto el teléfono está adivinando dónde queda ese dedo. */
const SURE = 0.18;
const KNUCKLES = [5, 9, 13, 17];
/** Lo que tarda el aviso en llegar desde el teléfono. */
const TRIP_MS = 4;
/** Sin noticias en este tiempo ya no hay lectura que valga. */
const OLD_MS = 400;

const mean = (points, ids) => ids.reduce((sum, i) => ({ x: sum.x + points[i].x / ids.length, y: sum.y + points[i].y / ids.length }), { x: 0, y: 0 });

/**
 * Un dedo tapado no se pierde: va donde estaba respecto a los nudillos.
 * @param points [{ x, y, c }] c es lo seguro que está el teléfono, de 0 a 1
 * @param before los de la lectura anterior de esa misma mano, o null
 */
export function fillHidden(points, before) {
  if (!before) return points;
  const [now, then] = [mean(points, KNUCKLES), mean(before, KNUCKLES)];
  return points.map((p, i) => (p.c >= SURE ? p : { x: before[i].x + now.x - then.x, y: before[i].y + now.y - then.y, c: p.c }));
}

/** Las manos que ve el iPhone con su propio chip. Misma forma que `HandTracker`. */
export class NativeHandTracker {
  #native;
  #video;
  #getView;
  #log;
  #count = 2;
  #off = null;
  #fresh = null;
  #before = new Map();
  backend = 'none';
  zoomed = false;

  constructor({ native, video, getView, log }) {
    this.#native = native;
    this.#video = video;
    this.#getView = getView;
    this.#log = log;
  }

  /** Hay una lectura que nadie ha usado todavía. */
  get fresh() {
    return this.#fresh !== null;
  }

  setHands(count) {
    if (count === this.#count) return;
    this.#count = count;
    if (this.#off) this.#native.ask('hands.count', { count }).catch(() => {});
  }

  async load() {
    const answer = await this.#native.ask('hands.start', { count: this.#count });
    if (!answer.ok) throw new Error(answer.message ?? 'El iPhone no puede seguir la mano');
    this.#off = this.#native.on('hands', (reading) => { this.#fresh = { ...reading, at: performance.now() }; });
    this.backend = 'iPhone';
    this.#log?.info('manos', 'Listo', this.backend);
  }

  async run() {
    const reading = this.#fresh;
    this.#fresh = null;
    if (!reading || performance.now() - reading.at > OLD_MS) return null;
    const { videoWidth: w, videoHeight: h } = this.#video;
    const view = this.#getView();
    const seen = w ? visibleSource(w, h, view.width, view.height, view.zoom) : null;
    if (!seen) return null;
    const kept = new Map();
    const hands = reading.hands.map(({ id, s, c, p }) => {
      const raw = Array.from({ length: 21 }, (_, i) => ({ x: p[i * 3], y: p[i * 3 + 1], c: p[i * 3 + 2] }));
      const side = s === 'l' ? 'left' : 'right';
      const points = fillHidden(raw, this.#before.get(id) ?? null);
      kept.set(id, points);
      return { side, score: c, world: null, points: points.map((point) => ({ x: (point.x * w - seen.sx) / seen.sw, y: (point.y * h - seen.sy) / seen.sh, z: 0 })) };
    });
    this.#before = kept;
    const since = TRIP_MS + performance.now() - reading.at;
    // `late`: cuánto hace que se ve esa imagen. La app nueva la guarda hasta tener los puntos.
    return { hands, delay: reading.age + since, late: (reading.late ?? reading.age) + since, spent: reading.ms, image: null };
  }

  dispose() {
    this.#off?.();
    this.#off = null;
    this.#fresh = null;
    this.#before.clear();
    this.#native.ask('hands.stop').catch(() => {});
    this.backend = 'none';
  }
}

/**
 * Los puntos los pinta la app encima de la imagen. Aquí solo se dice qué enseñar y a qué
 * distancia se cierra la pinza, y solo cuando cambia.
 */
export function createPhoneDots(native, getFrame) {
  let sent = '';
  return ({ tips, bones }) => {
    const { closeAt = 0.44, openAt = closeAt + 0.11 } = getFrame() ?? {};
    const look = { tips, bones, close: Math.round(closeAt * 100) / 100, open: Math.round(openAt * 100) / 100 };
    const text = JSON.stringify(look);
    if (text === sent) return;
    sent = text;
    native.ask('hands.look', look).catch(() => { sent = ''; });
  };
}
