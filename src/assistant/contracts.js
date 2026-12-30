/**
 * Piezas intercambiables del asistente. Este archivo fija la forma que deben tener
 * y comprueba que la cumplen al registrarlas.
 *
 * Hoy hay tres instaladas: un motor de órdenes local (no es IA), el dictado
 * del navegador y las voces del teléfono. Memoria y visión siguen vacías.
 *
 * provider  Motor que decide qué hacer
 *   id, name, local: boolean
 *   complete({ messages, tools, signal }) => { text, end? } | { text?, toolCalls: [{ id, name, args }] }
 *
 * speechIn  Reconocimiento de voz
 *   id, name, local, start({ lang, onOpen, onSound, onPartial, onFinal, onError, onEnd }), stop()
 *
 * speechOut Síntesis de voz
 *   id, name, local, say(text) => Promise, cancel()
 *
 * memory    Memoria persistente
 *   id, name, local, remember(entry), recall(query, { limit }), forget(id), clear()
 *
 * vision    Reconocimiento de imágenes
 *   id, name, local, describe(imageBitmap, { signal })
 *
 * `local: false` significa que los datos pueden salir del teléfono: la interfaz debe
 * pedir permiso explícito antes de activarla. El dictado del navegador es así: el
 * audio lo gestiona el propio navegador, no esta app. Un proveedor de IA externo
 * necesitará además abrir su dominio en la política de seguridad de index.html y
 * _headers, que hoy bloquea cualquier conexión ajena.
 */
export const SLOTS = Object.freeze({
  provider: { name: 'Motor de órdenes', methods: ['complete'] },
  speechIn: { name: 'Reconocimiento de voz', methods: ['start', 'stop'] },
  speechOut: { name: 'Síntesis de voz', methods: ['say', 'cancel'] },
  memory: { name: 'Memoria', methods: ['remember', 'recall', 'forget', 'clear'] },
  vision: { name: 'Reconocimiento de imágenes', methods: ['describe'] },
});

export class ModuleRack {
  #installed = new Map();
  #active = new Map();

  install(slot, module) {
    const contract = SLOTS[slot];
    if (!contract) throw new Error(`Hueco desconocido: ${slot}`);
    if (!module?.id || !module?.name || typeof module.local !== 'boolean') {
      throw new Error(`El módulo de ${slot} debe declarar id, name y local`);
    }
    const missing = contract.methods.filter((method) => typeof module[method] !== 'function');
    if (missing.length) throw new Error(`Al módulo ${module.id} le falta: ${missing.join(', ')}`);
    if (!this.#installed.has(slot)) this.#installed.set(slot, new Map());
    this.#installed.get(slot).set(module.id, module);
  }

  activate(slot, id, { consent = false } = {}) {
    const module = this.#installed.get(slot)?.get(id);
    if (!module) throw new Error(`No está instalado: ${slot}/${id}`);
    if (!module.local && !consent) throw new Error(`${module.name} envía datos fuera del teléfono: falta el permiso`);
    this.#active.set(slot, module);
  }

  deactivate(slot) {
    this.#active.delete(slot);
  }

  get(slot) {
    return this.#active.get(slot) ?? null;
  }

  status() {
    return Object.entries(SLOTS).map(([slot, { name }]) => ({
      slot,
      name,
      installed: this.#installed.get(slot)?.size ?? 0,
      active: this.#active.get(slot)?.name ?? null,
    }));
  }
}
