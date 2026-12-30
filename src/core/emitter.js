/**
 * Emisor mínimo. Un oyente que falla no impide que se ejecuten los demás.
 */
export class Emitter {
  #listeners = new Map();

  on(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    this.#listeners.get(type)?.delete(fn);
  }

  emit(type, payload) {
    const listeners = this.#listeners.get(type);
    if (!listeners) return;
    for (const fn of [...listeners]) {
      try {
        fn(payload);
      } catch (error) {
        console.error(`[emitter] fallo en un oyente de "${type}"`, error);
      }
    }
  }

  removeAll() {
    this.#listeners.clear();
  }
}
