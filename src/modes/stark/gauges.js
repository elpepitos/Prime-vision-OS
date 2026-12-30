/**
 * Cuentas del visor de Stark. Sin pantalla: solo de lo medido a dónde va cada marca.
 */
const RAD = Math.PI / 180;

export const clamp01 = (value) => Math.min(1, Math.max(0, value));
export const wrapDegrees = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** Cuándo se arma cada pieza al ponerse el visor, en milisegundos. */
export const BOOT = Object.freeze({
  iris: [0, 420],
  arcs: [140, 900],
  tape: [320, 1050],
  horizon: [600, 1200],
  radar: [720, 1350],
  dials: [820, 1550],
  words: [950, 1650],
});
export const BOOT_MS = 1650;

/** Avance de una pieza, de 0 a 1, llegando despacio. */
export function phase(name, elapsed) {
  const [from, to] = BOOT[name];
  const p = clamp01((elapsed - from) / (to - from));
  return 1 - (1 - p) ** 3;
}

/**
 * Marcas de la regla de giro. Cada una cae sobre lo que hay en esa dirección de la
 * habitación: 30° es lo que verías de frente al girar 30°.
 * @param zero grados que se restan para rotular; con la brújula, el rumbo del giro 0
 */
export function tapeMarks({ yaw, focal, reach, zero = 0 }) {
  const limit = Math.min(80, Math.atan(reach / focal) / RAD);
  const perDegree = focal * RAD;
  const label = [5, 10, 15, 30, 45].find((step) => step * perDegree >= 62) ?? 90;
  const step = label === 5 ? 1 : 5;
  const at = yaw + zero;
  const marks = [];
  for (let deg = Math.ceil((at - limit) / step) * step; deg <= at + limit; deg += step) {
    marks.push({ deg, x: focal * Math.tan((deg - at) * RAD), label: deg % label === 0 });
  }
  return marks;
}

/** Líneas de inclinación, cada diez grados. `y` es la altura en pantalla antes de ladear la cabeza. */
export function pitchMarks({ pitch, focal, reach }) {
  const marks = [];
  for (let deg = -80; deg <= 80; deg += 10) {
    const gap = deg - pitch;
    if (Math.abs(gap) > 70) continue;
    const y = -focal * Math.tan(gap * RAD);
    if (Math.abs(y) <= reach) marks.push({ deg, y });
  }
  return marks;
}

/** Hacia dónde mira la cabeza, sacado de la matriz mundo → cámara (por filas). */
export function poseOf(view) {
  // Tercera fila: el mundo visto en la dirección contraria a la que se mira.
  const [x, y, z] = [-view[6], -view[7], -view[8]];
  return {
    yaw: Math.atan2(x, -z) / RAD,
    pitch: Math.asin(Math.min(1, Math.max(-1, y))) / RAD,
    // Dónde queda «arriba» en la pantalla.
    roll: Math.atan2(view[1], view[4]) / RAD,
  };
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
/** Rótulo de la regla. Con la brújula pedida, letras donde las hay. */
export function tapeLabel(deg, north) {
  if (!north) return `${wrapDegrees(deg)}°`.replace('-', '−');
  const heading = ((deg % 360) + 360) % 360;
  return heading % 45 === 0 ? CARDINALS[heading / 45] : `${heading}°`;
}

/** Cuánto has girado desde donde empezaste, dicho con palabras. */
export function turnName(yaw) {
  const turn = Math.round(wrapDegrees(yaw));
  if (Math.abs(turn) < 2) return 'Al frente';
  return `${Math.abs(turn)}° ${turn > 0 ? 'derecha' : 'izquierda'}`;
}

/**
 * Dónde se ha visto movimiento hace poco. Guarda la dirección y el momento, nada más: una
 * cámara sola no sabe la distancia, y el radar no la inventa.
 */
export class Sightings {
  #items = [];
  #keepMs;

  constructor({ keepMs = 20_000 } = {}) {
    this.#keepMs = keepMs;
  }

  add(bearing, t) {
    const near = this.#items.find((item) => Math.abs(wrapDegrees(item.bearing - bearing)) < 7);
    if (near) Object.assign(near, { bearing, t });
    else this.#items.push({ bearing, t });
  }

  /** @returns {Array<{ bearing: number, age: number }>} `age` de 0, ahora, a 1, a punto de olvidarse */
  list(t) {
    this.#items = this.#items.filter((item) => t - item.t < this.#keepMs);
    return this.#items.map((item) => ({ bearing: item.bearing, age: (t - item.t) / this.#keepMs }));
  }

  last(t) {
    return this.#items.length ? Math.round((t - Math.max(...this.#items.map((item) => item.t))) / 1000) : null;
  }

  clear() {
    this.#items = [];
  }
}

/** Lo que ha sonado en el último segundo y medio, para las barras del arco derecho. */
export class SoundTrail {
  values;
  #next = 0;

  constructor(count = 32) {
    this.values = new Array(count).fill(0);
  }

  /** Una barra cada 45 ms: la más nueva, en el centro. */
  push(level, t) {
    if (t < this.#next) {
      this.values[0] = Math.max(this.values[0], level);
      return;
    }
    this.#next = t + 45;
    this.values.pop();
    this.values.unshift(level);
  }
}

/** Del sonido en decibelios a una barra de 0 a 1. */
export const loudness = (db) => clamp01((db + 60) / 42);
