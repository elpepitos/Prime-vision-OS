import { OBJECTS } from './names.js';

/** Desde aquí se afirma; entre las dos, se dice «parece»; por debajo, no se dice nada. */
export const SURE = 0.52;
export const MAYBE = 0.36;

const NEAR_CENTER = 0.03;

/**
 * Qué se está mirando: lo que hay en el centro. Si hay varias cosas una encima de otra, gana la
 * más pequeña, salvo que el modelo la vea mucho peor: se mira la taza, no la mesa.
 * @param seen detecciones en fracción de pantalla
 * @param shape ancho y alto de la pantalla, para medir áreas de verdad
 */
export function atCenter(seen, { width, height }) {
  let best = null;
  for (const item of seen) {
    if (!OBJECTS[item.id]) continue;
    const inside = item.x - NEAR_CENTER < 0.5 && item.x + item.w + NEAR_CENTER > 0.5 && item.y - NEAR_CENTER < 0.5 && item.y + item.h + NEAR_CENTER > 0.5;
    if (!inside) continue;
    const share = Math.min(1, (Math.max(0, item.w) * width * Math.max(0, item.h) * height) / (height * height));
    const value = item.score * (1.2 - 0.45 * Math.sqrt(share));
    if (!best || value > best.value) best = { ...item, value };
  }
  return best;
}

/**
 * Junta varias miradas seguidas. Una sola se equivoca más: la que se repite pesa más.
 * @param looks lo que devolvió `atCenter` cada vez, con null donde no vio nada
 * @returns {{ id: string, score: number, sure: boolean, x, y, w, h } | null}
 */
export function verdict(looks) {
  const votes = new Map();
  for (const look of looks) {
    if (!look) continue;
    const vote = votes.get(look.id) ?? { sum: 0, count: 0, last: null };
    votes.set(look.id, { sum: vote.sum + look.score, count: vote.count + 1, last: look });
  }
  let best = null;
  for (const [id, { sum, last }] of votes) {
    // Entre todas las miradas: no verlo también cuenta.
    const score = sum / looks.length;
    if (!best || score > best.score) best = { id, score, x: last.x, y: last.y, w: last.w, h: last.h };
  }
  if (!best || best.score < MAYBE) return null;
  return { ...best, sure: best.score >= SURE };
}

/** Dos segundos con la vista quieta en algo. */
export class Dwell {
  #from = null;
  #done = false;
  #holdMs;
  #drift;

  constructor({ holdMs = 2000, drift = 3.2 } = {}) {
    this.#holdMs = holdMs;
    this.#drift = drift;
  }

  /**
   * @param at { yaw, pitch } en grados, o null si no se sabe hacia dónde se mira
   * @param blocked no contar ahora: la cabeza gira, una mano tapa el centro…
   * @returns {{ progress: number, fresh: boolean }} `fresh` es true una sola vez, al llegar
   */
  update(t, at, blocked = false) {
    const gap = this.#from && at ? Math.hypot(at.yaw - this.#from.yaw, at.pitch - this.#from.pitch) : 0;
    if (blocked || !this.#from || gap > this.#drift) {
      // Ya dicho: hay que apartar la vista para volver a preguntar.
      if (blocked && this.#done && gap <= this.#drift) return { progress: 0, fresh: false };
      this.#from = blocked ? null : { yaw: at?.yaw ?? 0, pitch: at?.pitch ?? 0, t };
      this.#done = false;
      return { progress: 0, fresh: false };
    }
    if (this.#done) return { progress: 0, fresh: false };
    const progress = Math.min(1, (t - this.#from.t) / this.#holdMs);
    if (progress < 1) return { progress, fresh: false };
    this.#done = true;
    return { progress: 1, fresh: true };
  }

  reset() {
    this.#from = null;
    this.#done = false;
  }
}
