/** La mano recorre poco y la ventana, más: cruzar la habitación no debe cansar el brazo. */
const GAIN = 1.6;
/** Al juntar los dedos la cabeza se mueve un poco: se apunta a donde se miraba antes. */
const BEFORE_MS = 70;
/** Más lejos que esto del centro ya no es un temblor, es que se ha girado la cabeza. */
const RECALL_PX = 60;
/** Lo que se puede mover la mano sin que una pulsación pase a ser un arrastre. */
const SLACK_PX = 34;
/** Buscar qué botón hay delante cuesta: con esto basta y no roba tiempo al dibujo. */
const AIM_EVERY_MS = 30;

const turn = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;

/**
 * Apuntar con la cabeza y actuar con los dedos.
 *
 * El centro de la pantalla es el puntero. Lo mueve el giroscopio, que no tiembla ni se
 * retrasa, así que no hay nada que perseguir: se mira lo que se quiere y se pellizca, con
 * la mano donde esté cómoda. La mano solo dice cuándo y, al arrastrar, cuánto.
 *
 * Al agarrar algo se guarda en qué dirección de la habitación estaba y en qué dirección
 * estaba la mano. Desde ahí lo agarrado sigue a la mano, aunque la cabeza también gire.
 */
export class GazePointer {
  #pointer;
  #space;
  #getStage;
  #active = false;
  #trail = [];
  #grab = null;
  #aimedAt = -Infinity;

  constructor({ pointer, space, getStage }) {
    this.#pointer = pointer;
    this.#space = space;
    this.#getStage = getStage;
  }

  get active() {
    return this.#active;
  }

  setActive(on) {
    if (on === this.#active) return;
    this.#active = on;
    this.#trail = [];
    this.#aimedAt = -Infinity;
    if (!on) {
      if (this.#grab) this.cancel();
      this.#pointer.hide();
    }
  }

  /** Cada fotograma, después de que el espacio sepa hacia dónde se mira. */
  frame(t, dt) {
    if (!this.#active) return;
    const { width, height } = this.#getStage();
    if (this.#grab) {
      this.#follow(dt);
      return;
    }
    this.#trail.push({ t, ...this.#space.directionAt(width / 2, height / 2) });
    while (this.#trail.length > 30) this.#trail.shift();
    if (t - this.#aimedAt < AIM_EVERY_MS) return;
    this.#aimedAt = t;
    this.#pointer.move(width / 2, height / 2);
  }

  /**
   * Los dedos se han juntado.
   * @param hand punto de la mano en pantalla; @param at instante de esa imagen
   */
  down(hand, at, options = {}) {
    const { width, height } = this.#getStage();
    const center = { x: width / 2, y: height / 2 };
    const looked = this.#trail.findLast((item) => item.t <= at - BEFORE_MS);
    const seen = looked && this.#space.pointOf(looked.yaw, looked.pitch);
    const point = seen && Math.hypot(seen.x - center.x, seen.y - center.y) < RECALL_PX ? seen : center;
    const from = this.#space.directionAt(point.x, point.y);
    const palm = this.#space.directionAt(hand.x, hand.y, at);
    this.#grab = { from, palm, wanted: { yaw: 0, pitch: 0 }, now: { yaw: 0, pitch: 0 } };
    this.#pointer.move(point.x, point.y);
    this.#pointer.down({ slack: SLACK_PX, ...options });
  }

  /** Nueva lectura de la mano que agarra. */
  hold(hand, at) {
    if (!this.#grab) return;
    const palm = this.#space.directionAt(hand.x, hand.y, at);
    this.#grab.wanted = { yaw: turn(palm.yaw - this.#grab.palm.yaw) * GAIN, pitch: (palm.pitch - this.#grab.palm.pitch) * GAIN };
  }

  up() {
    if (!this.#grab) return;
    this.#grab = null;
    this.#pointer.up();
  }

  cancel(options) {
    this.#grab = null;
    this.#pointer.cancel(options);
  }

  /** Entre lectura y lectura se avanza hacia la última: nada va a saltos. */
  #follow(dt) {
    const { from, wanted, now } = this.#grab;
    const k = 1 - Math.exp(-Math.min(dt, 60) / 55);
    now.yaw += (wanted.yaw - now.yaw) * k;
    now.pitch += (wanted.pitch - now.pitch) * k;
    const point = this.#space.pointOf(from.yaw + now.yaw, Math.max(-80, Math.min(80, from.pitch + now.pitch)));
    if (point) this.#pointer.move(point.x, point.y);
  }
}
