import { Emitter } from '../core/emitter.js';
import { validate } from './schema.js';

/**
 * Catálogo de acciones del sistema.
 *
 * Los botones, el teclado y el futuro asistente ejecutan exactamente las mismas
 * herramientas. Así el día que haya un modelo no habrá que inventar una segunda
 * forma de controlar la app: solo elegirá de esta lista.
 *
 * `risk: "sensitive"` exige confirmación cuando la orden viene del asistente.
 */
export class ToolRegistry extends Emitter {
  #tools = new Map();
  #log;

  constructor({ log } = {}) {
    super();
    this.#log = log;
  }

  register({ name, title, description, parameters = { type: 'object', properties: {} }, risk = 'safe', run }) {
    if (!/^[a-z]+\.[a-z_]+$/.test(name ?? '')) throw new Error(`Nombre de herramienta no válido: ${name}`);
    if (this.#tools.has(name)) throw new Error(`Herramienta repetida: ${name}`);
    if (!title || !description || typeof run !== 'function') throw new Error(`Herramienta incompleta: ${name}`);
    if (!['safe', 'sensitive'].includes(risk)) throw new Error(`Riesgo no válido en ${name}`);
    this.#tools.set(name, Object.freeze({ name, title, description, parameters, risk, run }));
  }

  has(name) {
    return this.#tools.has(name);
  }

  /** Descripción sin código, lista para enviarse a un modelo. */
  describe() {
    return [...this.#tools.values()].map(({ name, title, description, parameters, risk }) => ({
      name,
      title,
      description,
      parameters,
      risk,
    }));
  }

  /**
   * Nunca lanza: devuelve { ok, value } o { ok:false, code, message }.
   * @param options.source "touch" | "keyboard" | "assistant" | "system"
   * @param options.confirm (tool, args) => Promise<boolean>
   */
  async execute(name, args = {}, { source = 'touch', confirm = null } = {}) {
    const tool = this.#tools.get(name);
    if (!tool) return this.#reject(name, 'unknown_tool', `No existe la herramienta ${name}`);

    const errors = validate(tool.parameters, args);
    if (errors.length) return this.#reject(name, 'invalid_arguments', errors.join('; '));

    if (source === 'assistant' && tool.risk === 'sensitive') {
      const allowed = confirm ? await confirm(tool, args) : false;
      if (allowed !== true) return this.#reject(name, 'not_confirmed', 'La persona no lo ha confirmado');
    }

    try {
      const value = await tool.run(args, { source });
      this.emit('executed', { name, source });
      return { ok: true, value: value ?? null };
    } catch (error) {
      return this.#reject(name, 'failed', error?.message ?? 'Fallo desconocido');
    }
  }

  #reject(name, code, message) {
    this.#log?.warn('herramientas', `${name}: ${message}`, code);
    return { ok: false, code, message };
  }
}
