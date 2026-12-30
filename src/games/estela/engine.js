/**
 * Reglas de Estela, sin pantalla: qué luces hay, por dónde van y qué corta la mano.
 *
 * Todo se mide en pasos, y media pantalla de alto son 30, sea cual sea la cámara. Quien lo
 * dibuja los pasa a grados de la habitación. El tiempo va en segundos, así que el juego es
 * igual a 30 que a 60 imágenes por segundo.
 */
export const RULES = Object.freeze({
  seconds: 60,
  points: 10,
  /** Segundos que quita una roja. */
  penalty: 5,
  /** Más de esto entre dos cortes y la racha empieza de nuevo. */
  streakS: 0.6,
  maxStreak: 5,
  /** Una mano parada no corta: hay que barrer. Pasos por segundo. */
  minSpeed: 16,
  /** Margen a favor de la persona: la mano se lee con retraso. */
  reach: 1.4,
  /** A los lados se llega sin girar el cuerpo. */
  spread: 34,
});

const FLOOR = -36;

/** Distancia del punto `p` al segmento de `a` a `b`. */
export function toSegment(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const t = length ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

export class Estela {
  #roll;
  #next = 0.4;
  #id = 0;
  #lastCut = -Infinity;
  time = 0;
  left = RULES.seconds;
  score = 0;
  streak = 0;
  best = 0;
  lights = [];
  counts = { thrown: 0, cut: 0, red: 0, missed: 0 };
  over = false;

  /** @param roll números de 0 a 1; con otros fijos, la partida es siempre la misma */
  constructor({ roll = Math.random } = {}) {
    this.#roll = roll;
  }

  /** De 0 al empezar a 1 al final. */
  get pace() {
    return 1 - this.left / RULES.seconds;
  }

  /** Dónde está una luz ahora. */
  static at(light, time) {
    const t = time - light.born;
    return { x: light.x + light.vx * t, y: FLOOR + light.vy * t - (light.g * t * t) / 2 };
  }

  /** @returns lo que ha pasado: [{ type: "throw" | "miss" | "over", light? }] */
  step(dt) {
    if (this.over) return [];
    const events = [];
    this.time += dt;
    this.left = Math.max(0, this.left - dt);
    if (this.time >= this.#next && this.left > 1.2) {
      for (const light of this.#wave()) events.push({ type: 'throw', light });
      this.#next = this.time + 1.55 - 0.7 * this.pace + this.#roll() * 0.35;
    }
    this.lights = this.lights.filter((light) => {
      if (this.time - light.born < light.life) return true;
      if (!light.red) {
        this.counts.missed += 1;
        events.push({ type: 'miss', light });
      }
      return false;
    });
    if (this.time - this.#lastCut > RULES.streakS) this.streak = 0;
    if (this.left === 0) {
      this.over = true;
      this.lights = [];
      events.push({ type: 'over' });
    }
    return events;
  }

  /**
   * La mano ha ido de `from` a `to` en `dt` segundos.
   * @returns los cortes: [{ light, at, points, streak }]
   */
  sweep(from, to, dt) {
    if (this.over || !(dt > 0)) return [];
    const speed = Math.hypot(to.x - from.x, to.y - from.y) / dt;
    if (speed < RULES.minSpeed) return [];
    const cuts = [];
    this.lights = this.lights.filter((light) => {
      const at = Estela.at(light, this.time);
      // Con las rojas no hay margen: solo cuentan si se tocan de verdad.
      if (toSegment(at, from, to) > light.r + (light.red ? -0.6 : RULES.reach)) return true;
      if (light.red) {
        this.counts.red += 1;
        this.streak = 0;
        this.left = Math.max(0, this.left - RULES.penalty);
        cuts.push({ light, at, points: 0, streak: 0 });
        return false;
      }
      this.streak = this.time - this.#lastCut <= RULES.streakS ? this.streak + 1 : 1;
      this.#lastCut = this.time;
      this.best = Math.max(this.best, this.streak);
      const points = RULES.points * Math.min(RULES.maxStreak, this.streak);
      this.score += points;
      this.counts.cut += 1;
      cuts.push({ light, at, points, streak: this.streak });
      return false;
    });
    return cuts;
  }

  /** De 0 a 1: qué parte de las luces buenas se ha cortado. */
  get share() {
    const total = this.counts.cut + this.counts.missed;
    return total ? this.counts.cut / total : 0;
  }

  #wave() {
    const roll = this.#roll;
    const count = 1 + Math.floor(roll() * (1.6 + 2.6 * this.pace));
    const center = (roll() * 2 - 1) * RULES.spread * 0.7;
    const wave = Array.from({ length: count }, (_, i) => {
      const apex = roll() * 20;
      const life = 2.7 - 0.5 * this.pace + roll() * 0.4;
      const h = apex - FLOOR;
      const x = Math.max(-RULES.spread, Math.min(RULES.spread, center + (i - (count - 1) / 2) * 14 + (roll() - 0.5) * 5));
      return {
        id: (this.#id += 1),
        born: this.time + i * 0.09,
        life,
        x,
        // Hacia el centro: así no se escapan por los lados.
        vx: ((-x * 0.25 + (roll() - 0.5) * 9) / life),
        vy: (4 * h) / life,
        g: (8 * h) / (life * life),
        r: 5.4 + roll() * 1.4,
        hue: Math.floor(roll() * 4),
        red: false,
      };
    });
    // Nunca una roja sola ni todas rojas: siempre hay algo que cortar.
    if (this.time > 6 && roll() < 0.22 + 0.33 * this.pace) {
      if (wave.length === 1) wave.push({ ...wave[0], id: (this.#id += 1), x: wave[0].x + (wave[0].x > 0 ? -16 : 16), vx: 0 });
      const red = wave[Math.floor(roll() * wave.length)];
      red.red = true;
      red.r = 5.4;
    }
    this.counts.thrown += wave.filter((light) => !light.red).length;
    this.lights.push(...wave);
    return wave;
  }
}
