import { toMatrix } from '../core/rotation.js';
import { direction, itemMatrix, localPoint, project } from './projection.js';

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** Rigidez del muelle, en 1/s. Llega en un cuarto de segundo, sin rebotar. */
const STIFF = 17;

/** Vistas recientes que se recuerdan: medio segundo. */
const PAST = 32;

const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;

/**
 * El espacio alrededor de la persona. Guarda dónde está cada elemento, en grados, y
 * en cada fotograma lo coloca según hacia dónde mira la cabeza.
 *
 * Todo cambio de sitio pasa por un muelle: nada salta. Lo que se agarra lleva uno
 * más rígido para que no se note retraso.
 */
export class Space {
  #layer;
  #getFocal;
  #head;
  #anchored;
  #items = new Set();
  #view = IDENTITY;
  #focal = 600;
  #past = [];

  /**
   * @param getFocal () => distancia focal en píxeles
   * @param anchored () => boolean, si la persona quiere las ventanas fijas
   */
  constructor({ layer, getFocal, head, anchored = () => true }) {
    this.#layer = layer;
    this.#getFocal = getFocal;
    this.#head = head;
    this.#anchored = anchored;
  }

  get view() {
    return this.#view;
  }

  get focal() {
    return this.#focal;
  }

  /** Las ventanas se quedan en la habitación al girar la cabeza. */
  get anchored() {
    return this.#anchored() && this.#head.active;
  }

  add(element, { yaw = 0, pitch = 0, distance = 1, scale = 1 } = {}) {
    const at = { yaw, pitch, distance, scale };
    const item = { element, now: { ...at, scale: scale * 0.9 }, target: at, speed: { yaw: 0, pitch: 0, distance: 0, scale: 0 }, held: false, shown: true };
    element.classList.add('space-item');
    this.#layer.append(element);
    this.#items.add(item);
    this.#place(item);
    return item;
  }

  remove(item) {
    this.#items.delete(item);
    item.element.remove();
  }

  move(item, target, { instant = false } = {}) {
    Object.assign(item.target, target);
    if (instant) Object.assign(item.now, target);
  }

  /**
   * Coordenadas de pantalla → dirección en la habitación.
   * @param at instante de la imagen de la que sale el punto. La mano se lee con retraso: hay
   *   que situarla con la cabeza de entonces, no con la de ahora
   */
  directionAt(x, y, at = null) {
    const { cx, cy } = this.#center();
    const view = at === null ? this.#view : (this.#past.findLast((item) => item.t <= at) ?? this.#past[0])?.view ?? this.#view;
    return direction(view, x - cx, y - cy, this.#focal);
  }

  /** Dirección en la habitación → punto de pantalla, o null si queda detrás. */
  pointOf(yaw, pitch) {
    const at = project(this.#view, yaw, pitch, this.#focal);
    const { cx, cy } = this.#center();
    return at && { x: at.x + cx, y: at.y + cy };
  }

  localAt(item, x, y) {
    const { cx, cy } = this.#center();
    return localPoint(this.#view, item.now, x - cx, y - cy, this.#focal);
  }

  /** Lo que hay delante pasa a ser el centro. */
  recenter() {
    this.#head.recenter();
  }

  frame(t, dt) {
    const rotation = this.#anchored() ? this.#head.rotation(t) : null;
    // La vista es el giro contrario al de la cabeza.
    this.#view = rotation ? toMatrix([-rotation[0], -rotation[1], -rotation[2], rotation[3]]) : IDENTITY;
    // Sin giro no hay habitación que imitar: se mira de más lejos, con menos escorzo.
    this.#focal = rotation ? this.#getFocal() : Math.max(this.#getFocal(), this.#layer.clientWidth * 1.15);
    this.#past.push({ t, view: this.#view });
    if (this.#past.length > PAST) this.#past.shift();
    const step = Math.min(dt, 48) / 1000;
    for (const item of this.#items) {
      this.#spring(item, step);
      this.#place(item);
    }
  }

  #center() {
    return { cx: this.#layer.clientWidth / 2, cy: this.#layer.clientHeight / 2 };
  }

  /** Muelle con amortiguación crítica: lo más rápido que se puede ir sin pasarse. */
  #spring({ now, target, speed, held }, dt) {
    const w = held ? STIFF * 2.6 : STIFF;
    const decay = Math.exp(-w * dt);
    for (const key of ['yaw', 'pitch', 'distance', 'scale']) {
      const gap = key === 'yaw' ? wrap(now.yaw - target.yaw) : now[key] - target[key];
      if (Math.abs(gap) < 1e-5 && Math.abs(speed[key]) < 1e-5) {
        now[key] = target[key];
        speed[key] = 0;
        continue;
      }
      const push = (speed[key] + w * gap) * dt;
      now[key] = target[key] + (gap + push) * decay;
      speed[key] = (speed[key] - w * push) * decay;
    }
  }

  #place(item) {
    const { css, ahead } = itemMatrix(this.#view, item.now, this.#focal);
    // Detrás de la cabeza no se dibuja: ahorra trabajo y evita imágenes del revés.
    const shown = ahead > 0.12;
    if (shown !== item.shown) {
      item.shown = shown;
      item.element.classList.toggle('is-behind', !shown);
    }
    if (shown) item.element.style.transform = `translate(-50%, -50%) ${css}`;
  }
}
