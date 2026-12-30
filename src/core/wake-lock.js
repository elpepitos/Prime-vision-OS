/**
 * Evita que la pantalla se apague mientras se usa el visor.
 * En apps instaladas requiere iOS 18.4 o posterior; antes de esa versión la
 * petición falla y la pantalla se apaga según los ajustes del teléfono.
 */
export class WakeLock {
  #sentinel = null;
  #wanted = false;
  #requesting = false;
  #log;
  #api;

  constructor({ log, api = globalThis.navigator?.wakeLock } = {}) {
    this.#log = log;
    this.#api = api;
  }

  get active() {
    return this.#sentinel !== null;
  }

  async set(wanted) {
    this.#wanted = wanted;
    if (!wanted) {
      const sentinel = this.#sentinel;
      this.#sentinel = null;
      await sentinel?.release().catch(() => {});
      return;
    }
    await this.refresh();
  }

  /** El navegador suelta el bloqueo al ocultar la app: hay que volver a pedirlo. */
  async refresh() {
    if (!this.#wanted || this.#sentinel || this.#requesting || !this.#api) return;
    this.#requesting = true;
    try {
      const sentinel = await this.#api.request('screen');
      if (!this.#wanted) {
        await sentinel.release();
        return;
      }
      this.#sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.#sentinel === sentinel) this.#sentinel = null;
      });
    } catch (error) {
      this.#log?.warn('energía', 'No se pudo mantener la pantalla encendida', error?.name);
    } finally {
      this.#requesting = false;
    }
  }
}
