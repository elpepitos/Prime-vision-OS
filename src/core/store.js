/**
 * Estado compartido de la aplicación. Una sola fuente de verdad en memoria.
 * `set` fusiona un nivel y solo avisa a quien observa claves que cambiaron.
 */
export function createStore(initial) {
  let state = Object.freeze({ ...initial });
  const watchers = new Set();

  return {
    get() {
      return state;
    },

    set(patch) {
      const changed = Object.keys(patch).filter((key) => !Object.is(state[key], patch[key]));
      if (changed.length === 0) return;
      const previous = state;
      state = Object.freeze({ ...state, ...patch });
      for (const watcher of [...watchers]) {
        if (!watcher.keys.some((key) => changed.includes(key))) continue;
        try {
          watcher.fn(state, previous);
        } catch (error) {
          console.error('[store] fallo en un observador', error);
        }
      }
    },

    /** Observa una lista de claves. Devuelve la función para dejar de observar. */
    watch(keys, fn, { immediate = false } = {}) {
      const watcher = { keys, fn };
      watchers.add(watcher);
      if (immediate) fn(state, state);
      return () => watchers.delete(watcher);
    },
  };
}
