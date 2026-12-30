/**
 * Ciclo del asistente: mensaje → modelo → herramientas → modelo → respuesta.
 *
 * No contiene frases preparadas ni reglas del tipo "si oyes X, haz Y". Sin un
 * motor activo lanza `AssistantUnavailable` y la interfaz lo cuenta tal cual.
 */
export class AssistantUnavailable extends Error {
  constructor() {
    super('No hay ningún motor de IA instalado');
    this.name = 'AssistantUnavailable';
  }
}

export class Orchestrator {
  #rack;
  #tools;
  #confirm;
  #maxSteps;

  constructor({ rack, tools, confirm, maxSteps = 6 }) {
    this.#rack = rack;
    this.#tools = tools;
    this.#confirm = confirm;
    this.#maxSteps = maxSteps;
  }

  get available() {
    return this.#rack.get('provider') !== null;
  }

  /** @param onText recibe lo que el motor diga ANTES de ejecutar ("Activando...") */
  async handle(text, { history = [], signal, onText } = {}) {
    const provider = this.#rack.get('provider');
    if (!provider) throw new AssistantUnavailable();

    const messages = [...history, { role: 'user', content: text }];
    const actions = [];

    for (let step = 0; step < this.#maxSteps; step += 1) {
      signal?.throwIfAborted();
      const reply = await provider.complete({ messages, tools: this.#tools.describe(), signal });
      if (!reply?.toolCalls?.length) {
        const answer = typeof reply?.text === 'string' ? reply.text : '';
        // `speech` es lo que se dice en voz alta cuando no coincide con lo escrito.
        return { text: answer, ...(reply?.speech && { speech: reply.speech }), end: Boolean(reply?.end), actions, messages: [...messages, { role: 'assistant', content: answer }] };
      }
      if (reply.text) onText?.(reply.text);
      messages.push({ role: 'assistant', toolCalls: reply.toolCalls });
      for (const call of reply.toolCalls) {
        signal?.throwIfAborted();
        const result = await this.#tools.execute(call.name, call.args ?? {}, {
          source: 'assistant',
          confirm: this.#confirm,
        });
        actions.push({ name: call.name, ok: result.ok });
        messages.push({ role: 'tool', callId: call.id, content: result });
      }
    }
    throw new Error(`El asistente no terminó en ${this.#maxSteps} pasos`);
  }
}
