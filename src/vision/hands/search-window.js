/**
 * Qué parte del fotograma se enseña al modelo.
 *
 * El detector de palmas trabaja a 192 píxeles de ancho: una mano que ocupa menos
 * de una quinta parte del alto es invisible para él. Cuando no hay mano a la
 * vista se alterna el fotograma entero con ampliaciones; al encontrarla en una, se
 * sigue ahí mientras quepa con holgura.
 */
export const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
const ZOOMS = [
  Object.freeze({ x: 0.225, y: 0.1, w: 0.55, h: 0.7 }),
  Object.freeze({ x: 0, y: 0.15, w: 0.55, h: 0.7 }),
  Object.freeze({ x: 0.45, y: 0.15, w: 0.55, h: 0.7 }),
];
const MARGIN = 0.03;

export class SearchWindow {
  #window = FULL;
  #misses = 0;

  get current() {
    return this.#window;
  }

  /** Pasa un punto de la ventana analizada a fracción del fotograma entero. */
  toFrame({ x, y, z }, window = this.#window) {
    return { x: window.x + x * window.w, y: window.y + y * window.h, z };
  }

  /** @param hands puntos ya en fracción del fotograma entero */
  report(hands) {
    if (hands.length === 0) {
      this.#misses += 1;
      // Dos turnos al fotograma entero por cada ampliación: es donde suele estar.
      if (this.#misses < 3 || this.#misses % 3 !== 0) this.#window = FULL;
      else this.#window = ZOOMS[(this.#misses / 3 - 1) % ZOOMS.length];
      return;
    }
    this.#misses = 0;
    if (this.#window === FULL) return;
    const { x, y, w, h } = this.#window;
    const inside = hands.every((hand) =>
      hand.points.every((p) => p.x > x + MARGIN && p.x < x + w - MARGIN && p.y > y + MARGIN && p.y < y + h - MARGIN),
    );
    if (!inside) this.#window = FULL;
  }

  reset() {
    this.#window = FULL;
    this.#misses = 0;
  }
}
