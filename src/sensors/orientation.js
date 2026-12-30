import { Emitter } from '../core/emitter.js';

const RAD = Math.PI / 180;
const wrap360 = (deg) => ((deg % 360) + 360) % 360;
/** Diferencia angular con signo en (-180, 180]. */
export const angleDelta = (from, to) => {
  const d = wrap360(to - from);
  return d > 180 ? d - 360 : d;
};

/**
 * Convierte los ángulos del dispositivo en lo que interesa a un visor: hacia
 * dónde mira la cámara trasera, cuánto sube o baja y cuánto se inclina.
 *
 * Matriz de rotación Z-X'-Y'' del estándar DeviceOrientation. Ejes del mundo:
 * x este, y norte, z arriba. La cámara trasera mira hacia -z del dispositivo.
 *
 * En iOS `alpha` parte de un origen arbitrario; la referencia al norte llega en
 * `webkitCompassHeading`, que describe el borde superior del teléfono. Se resta
 * el rumbo que alpha da a ese mismo borde para obtener la corrección.
 */
export function cameraPose({ alpha, beta, gamma, compassHeading = null, absolute = false, screenAngle = 0 }) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const a = alpha * RAD;
  const b = beta * RAD;
  const g = gamma * RAD;
  const [sa, ca, sb, cb, sg, cg] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(g), Math.cos(g)];

  const camera = {
    x: -(cg * sa * sb + ca * sg),
    y: -(sa * sg - ca * cg * sb),
    z: -(cb * cg),
  };
  const top = { x: -cb * sa, y: ca * cb };

  const pitch = Math.asin(Math.max(-1, Math.min(1, camera.z))) / RAD;

  // "Arriba" del mundo visto en el plano de la pantalla.
  const upX = -cb * sg;
  const upY = sb;
  const s = screenAngle * RAD;
  const screenUpX = upX * Math.cos(s) - upY * Math.sin(s);
  const screenUpY = upX * Math.sin(s) + upY * Math.cos(s);
  const roll = Math.hypot(screenUpX, screenUpY) < 0.2 ? null : Math.atan2(screenUpX, screenUpY) / RAD;

  const relativeHeading = wrap360(Math.atan2(camera.x, camera.y) / RAD);
  let heading = null;
  if (Math.hypot(camera.x, camera.y) > 0.2) {
    if (absolute) {
      heading = relativeHeading;
    } else if (Number.isFinite(compassHeading) && compassHeading >= 0 && Math.hypot(top.x, top.y) > 0.2) {
      const topHeading = wrap360(Math.atan2(top.x, top.y) / RAD);
      heading = wrap360(relativeHeading + compassHeading - topHeading);
    }
  }
  return { heading, pitch, roll, yaw: relativeHeading };
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const NAMES = ['Norte', 'Noreste', 'Este', 'Sureste', 'Sur', 'Suroeste', 'Oeste', 'Noroeste'];

export function cardinalName(heading) {
  return NAMES[Math.round(wrap360(heading) / 45) % 8];
}
export function cardinal(heading) {
  return CARDINALS[Math.round(wrap360(heading) / 45) % 8];
}

/** Suavizado que no da la vuelta larga al pasar por el norte. */
export function smoothAngle(previous, next, factor) {
  if (previous === null) return next;
  return wrap360(previous + angleDelta(previous, next) * factor);
}

/**
 * Sensores de orientación. No se activan hasta que la persona lo pide, porque
 * en iOS el permiso exige un toque y porque la app funciona sin ellos.
 * Estados: "off", "requesting", "waiting", "active", "denied", "unsupported".
 */
export class OrientationSensor extends Emitter {
  #scope;
  #log;
  #granted = false;
  #pose = null;
  #waitTimer = null;
  #type = 'deviceorientation';
  status = 'off';

  constructor({ scope = globalThis, log } = {}) {
    super();
    this.#scope = scope;
    this.#log = log;
    if (!('DeviceOrientationEvent' in scope)) this.status = 'unsupported';
  }

  get pose() {
    return this.#pose;
  }

  /** Debe llamarse desde un toque. */
  async enable() {
    if (this.status === 'unsupported' || this.status === 'active' || this.status === 'waiting') return this.status;
    const Api = this.#scope.DeviceOrientationEvent;
    if (typeof Api.requestPermission === 'function' && !this.#granted) {
      this.#setStatus('requesting');
      try {
        this.#granted = (await Api.requestPermission()) === 'granted';
      } catch (error) {
        this.#log?.warn('sensores', 'Permiso rechazado', error?.name);
        this.#granted = false;
      }
      if (!this.#granted) return this.#setStatus('denied');
    }
    this.#granted = true;
    this.#attach();
    return this.status;
  }

  #attach() {
    this.#type = 'ondeviceorientationabsolute' in this.#scope ? 'deviceorientationabsolute' : 'deviceorientation';
    this.#scope.addEventListener(this.#type, this.#onEvent);
    this.#setStatus('waiting');
    // Un ordenador acepta el oyente pero nunca envía lecturas.
    this.#waitTimer = setTimeout(() => {
      if (this.status !== 'waiting') return;
      this.#detach();
      this.#setStatus('unsupported');
    }, 3000);
  }

  #detach() {
    clearTimeout(this.#waitTimer);
    this.#scope.removeEventListener(this.#type, this.#onEvent);
  }

  /** Pausa sin perder el permiso. */
  pause() {
    if (this.status !== 'active' && this.status !== 'waiting') return;
    this.#detach();
    this.#pose = null;
    this.#setStatus('paused');
  }

  resume() {
    if (this.status === 'paused' && this.#granted) this.#attach();
  }

  #onEvent = (event) => {
    const pose = cameraPose({
      alpha: event.alpha,
      beta: event.beta,
      gamma: event.gamma,
      compassHeading: event.webkitCompassHeading ?? null,
      absolute: event.absolute === true && event.webkitCompassHeading === undefined,
      screenAngle: this.#scope.screen?.orientation?.angle ?? this.#scope.orientation ?? 0,
    });
    if (!pose) return;
    const last = this.#pose;
    this.#pose = {
      heading: pose.heading === null ? null : smoothAngle(last?.heading ?? null, pose.heading, 0.25),
      yaw: smoothAngle(last?.yaw ?? null, pose.yaw, 0.35),
      pitch: last ? last.pitch + (pose.pitch - last.pitch) * 0.35 : pose.pitch,
      roll: pose.roll === null ? null : last?.roll == null ? pose.roll : last.roll + angleDelta(last.roll, pose.roll) * 0.35,
      accuracy: Number.isFinite(event.webkitCompassAccuracy) ? event.webkitCompassAccuracy : null,
    };
    if (this.status !== 'active') {
      clearTimeout(this.#waitTimer);
      this.#setStatus('active');
    }
  };

  #setStatus(status) {
    this.status = status;
    this.emit('status', status);
    return status;
  }
}
