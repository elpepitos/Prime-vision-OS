import { angleBetween, anglesOf, aroundY, cameraRotation, conjugate, multiply, slerp } from '../core/rotation.js';

/**
 * Hacia dónde mira la cabeza, con el giroscopio del teléfono.
 *
 * Solo giro: un navegador en iPhone no da la posición. Si te mueves de sitio, las
 * ventanas van contigo; si giras, se quedan donde estaban.
 *
 * La imagen de la cámara llega a la pantalla con retraso y el giroscopio casi no.
 * Usar el giro del momento haría que las ventanas se adelantaran al mundo. Por eso
 * se guarda el historial y se consulta el giro que había cuando se tomó la imagen
 * que se está viendo. Al estar entre dos lecturas se interpola: el movimiento va a
 * la velocidad de la pantalla, no a la del sensor.
 */
const KEEP_MS = 400;
const STALE_MS = 600;
/** Retraso supuesto entre la escena y la pantalla. Sin medir en un iPhone. */
export const VIDEO_DELAY_MS = 60;
/** Por debajo de esto es temblor del pulso o ruido del sensor. */
const CALM_DEG = 0.6;

export class HeadTracker {
  #scope;
  #delay = VIDEO_DELAY_MS;
  #now;
  #samples = [];
  #origin = null;
  #smooth = null;
  #last = null;
  #listening = false;
  #speed = { yaw: 0, pitch: 0 };

  constructor({ scope = globalThis, now = () => performance.now() } = {}) {
    this.#scope = scope;
    this.#now = now;
  }

  /** Hay lecturas recientes: se puede anclar. */
  get active() {
    const last = this.#samples.at(-1);
    return last !== undefined && this.#now() - last.t < STALE_MS;
  }

  start() {
    if (this.#listening || !('DeviceOrientationEvent' in this.#scope)) return;
    this.#listening = true;
    this.#scope.addEventListener('deviceorientation', this.#onEvent);
  }

  stop() {
    this.#listening = false;
    this.#scope.removeEventListener('deviceorientation', this.#onEvent);
    this.#samples = [];
    this.#last = null;
    this.#smooth = null;
  }

  /** Lo que tarda la imagen en verse, cuando el teléfono lo mide. Sin saltos: va hacia ello. */
  setDelay(ms) {
    if (ms > 5) this.#delay += (Math.min(140, Math.max(20, ms)) - this.#delay) * 0.3;
  }

  /** Lo que tienes delante ahora pasa a ser el centro. El horizonte no se toca. */
  recenter() {
    const last = this.#samples.at(-1);
    this.#origin = last ? aroundY(-anglesOf(last.q).yaw) : null;
    this.#smooth = null;
  }

  /**
   * Giro de la cámara respecto al centro, como cuaternión. Se llama una vez por
   * fotograma. Sin sensor devuelve null.
   */
  rotation(t = this.#now()) {
    if (!this.active) {
      this.#speed = { yaw: 0, pitch: 0 };
      return null;
    }
    if (!this.#origin) this.recenter();
    const raw = multiply(conjugate(this.#origin), this.#at(t - this.#delay));
    if (!this.#smooth) this.#smooth = raw;
    else {
      // Quieto, calma el temblor; en cuanto se gira de verdad, deja de frenar.
      const gap = angleBetween(this.#smooth, raw);
      const k = Math.min(1, 0.12 + (gap / CALM_DEG) ** 2 * 0.88);
      this.#smooth = slerp(this.#smooth, raw, k);
    }
    this.#measure(t);
    return this.#smooth;
  }

  /** Grados por segundo. El HUD lo usa para dar sensación de peso. */
  get speed() {
    return this.#speed;
  }

  #measure(t) {
    const now = anglesOf(this.#smooth);
    const last = this.#last;
    this.#last = { ...now, t };
    if (!last || t <= last.t || t - last.t > 200) return;
    const dt = (t - last.t) / 1000;
    let turn = now.yaw - last.yaw;
    if (turn > 180) turn -= 360;
    if (turn < -180) turn += 360;
    this.#speed = {
      yaw: this.#speed.yaw * 0.7 + (turn / dt) * 0.3,
      pitch: this.#speed.pitch * 0.7 + ((now.pitch - last.pitch) / dt) * 0.3,
    };
  }

  #at(t) {
    const samples = this.#samples;
    let after = samples.length - 1;
    while (after > 0 && samples[after - 1].t > t) after -= 1;
    const b = samples[after];
    const a = samples[after - 1];
    if (!a || t >= b.t) return b.q;
    return slerp(a.q, b.q, Math.max(0, (t - a.t) / (b.t - a.t)));
  }

  #onEvent = (event) => {
    if (![event.alpha, event.beta, event.gamma].every(Number.isFinite)) return;
    const angle = this.#scope.screen?.orientation?.angle ?? this.#scope.orientation ?? 0;
    const t = this.#now();
    const q = cameraRotation(event, angle);
    const last = this.#samples.at(-1);
    // El teléfono ha girado de vertical a horizontal: el centro anterior no vale.
    if (last && last.angle !== angle) {
      this.#samples = [];
      this.#origin = null;
    }
    this.#samples.push({ t, q, angle });
    while (this.#samples.length > 2 && t - this.#samples[0].t > KEEP_MS) this.#samples.shift();
  };
}
