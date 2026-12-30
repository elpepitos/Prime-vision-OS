import { Emitter } from '../../core/emitter.js';
import { L } from './lines.js';

/**
 * Una conversación: escuchar, entender, actuar y responder, siempre por turnos.
 *
 * Regla principal: nunca se escucha y se habla a la vez. Así no se oye a sí mismo.
 *
 * Y dos rarezas necesarias en iPhone. En iOS 27, a partir de la segunda escucha el
 * micrófono se abre pero no oye nada (WebKit 321436, sin arreglar). Según quienes lo
 * han medido, solo se evita cumpliendo las dos cosas:
 *  1. Que el sintetizador del sistema hable justo antes de cada escucha. La voz propia no
 *     cuenta: después de ella se le hace decir algo sin volumen. Si aun así sale sorda, la
 *     siguiente vez la frase la dice él, en voz alta.
 *  2. Que ninguna escucha se corte a la fuerza: tiene que acabar sola, al callar.
 * Por eso cancelar en iPhone descarta lo que se diga y deja que el micrófono se
 * cierre por sí mismo, con el aviso a la vista; una segunda pulsación sí lo corta.
 *
 * Con el oído propio (`input.continuous`) nada de eso hace falta: el micrófono se queda
 * abierto, las frases llegan ya cortadas y la palabra «Jarvis» basta para llamarlo.
 *
 * Estados: "off", "prompting", "listening", "processing", "speaking", "closing".
 */
const PAUSE_MS = 250;
const OPEN_LIMIT_MS = 5000;
const LISTEN_LIMIT_MS = 15_000;
/** Cuánto se espera a que cierre solo después de una frase. */
const CLOSE_LIMIT_MS = 1500;
const CLOSE_LIMIT_APPLE_MS = 4000;
const NO_MIC = ['not-allowed', 'service-not-allowed', 'audio-capture'];

export const PROBLEMS = Object.freeze({
  'not-allowed': 'El navegador no ha abierto el micrófono. Toca la esfera con el dedo; si sigue igual, dale permiso en Ajustes, Apps, Safari, Micrófono',
  'service-not-allowed': 'El dictado está apagado. Actívalo en Ajustes del iPhone, General, Teclado, Activar dictado',
  'audio-capture': 'No encuentro ningún micrófono disponible',
  network: 'El reconocimiento de voz necesita conexión y ahora no la hay',
  'language-not-supported': 'El navegador no reconoce español en este dispositivo',
  deaf: 'El micrófono está abierto, pero no me llega ningún sonido. Es un fallo conocido de iOS 27. Cierra la app del todo y ábrela otra vez',
  busy: 'El navegador no abre el micrófono. Cierra otras apps que lo usen y vuelve a probar',
});

export class VoiceSession extends Emitter {
  #source;
  #output;
  #handle;
  #onApple;
  #speakReplies;
  #pick;
  #wait;
  #token = 0;
  #listens = 0;
  #silent = 0;
  #primed = false;
  #expectUntil = 0;
  /** Una escucha salió sorda con el sintetizador en silencio: a partir de ahí, en voz alta. */
  #aloud = false;
  state = 'off';
  /** Veces que el micrófono se ha abierto de verdad. */
  opened = 0;

  /**
   * @param input contrato speechIn, o una función que diga cuál está en uso
   * @param output { supported, say(text), cancel() }
   * @param handle async (alternativas, { onText }) => { text, end?, called? }
   * @param apple iPhone o iPad: activa las precauciones de iOS
   * @param speakReplies () => boolean
   */
  constructor({ input, output, handle, apple = false, speakReplies = () => true, pick = (options) => (Array.isArray(options) ? options[0] : options), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    super();
    this.#source = typeof input === 'function' ? input : () => input;
    this.#output = output;
    this.#handle = handle;
    this.#onApple = apple;
    this.#speakReplies = speakReplies;
    this.#pick = pick;
    this.#wait = wait;
  }

  get #input() {
    return this.#source();
  }

  /** Las precauciones de iOS son para su dictado, no para el oído propio. */
  get #apple() {
    return this.#onApple && !this.#input.continuous;
  }

  get active() {
    return this.state !== 'off';
  }

  /** El micrófono, no la intención: manda sobre el indicador. */
  get micOpen() {
    return this.#input.open;
  }

  /** La palabra clave exige escuchar sin parar, y el dictado de Safari no lo aguanta. */
  get canWake() {
    return !this.#apple;
  }

  /** La próxima frase va para él aunque no diga su nombre. */
  expect(ms = 9000) {
    this.#expectUntil = Date.now() + ms;
    this.emit('expecting', true);
  }

  get expecting() {
    return Date.now() < this.#expectUntil;
  }

  /** @param mode "button" una orden, "chat" varias seguidas, "wake" espera la palabra */
  async start(mode = 'button') {
    if (this.active || (this.#input.open && !this.#input.continuous)) return;
    const token = (this.#token += 1);
    const alive = () => token === this.#token;
    this.#silent = 0;
    // La frase que "despierta" a Safari caduca enseguida: la de la sesión anterior no vale.
    this.#primed = false;
    // El oído propio arranca solo, quizá mientras saluda: no se le corta la palabra.
    if (!this.#input.continuous) this.#output.cancel();
    try {
      if (mode === 'wake' && this.canWake) await this.#waitForName(alive);
      else await this.#talk(mode, alive);
    } catch (error) {
      if (alive()) this.emit('problem', error?.message ?? 'La voz ha fallado');
    }
    if (alive()) this.#set('off');
  }

  /**
   * Calla y olvida lo que estuviera a medias. Pase lo que pase, lo que se diga a
   * partir de aquí no se interpreta.
   * @param force corta el micrófono en el acto, también en iPhone
   */
  cancel({ force = false } = {}) {
    if (!this.active && !this.#input.open) return;
    const again = this.state === 'closing';
    this.#token += 1;
    this.#output.cancel();
    this.#primed = false;
    if (this.#apple && this.#input.open && !force && !again) {
      this.#set('closing');
      return;
    }
    this.#expectUntil = 0;
    this.#input.stop();
    this.#set('off');
  }

  // ---------------------------------------------------------------- interno

  async #talk(mode, alive) {
    let prompt = this.#needsPrompt() ? this.#pick(L.listening) : null;
    for (;;) {
      if (prompt) await this.#prompt(prompt, alive);
      if (!alive()) return;
      await this.#prime(alive);
      if (!alive()) return;
      const heard = await this.#listen(alive);
      if (!alive()) return;
      if (!heard.texts.length) {
        if (!this.#afterSilence(heard)) return;
        prompt = this.#pick(L.again);
        continue;
      }
      this.#silent = 0;
      const reply = await this.#answer(heard.texts, alive);
      if (!alive() || mode !== 'chat' || reply.end) return;
      prompt = this.#needsPrompt() ? this.#pick(L.tellMe) : null;
    }
  }

  /** Bucle de palabra clave. Todo lo que no empiece por el nombre se descarta. */
  async #waitForName(alive) {
    let short = 0;
    while (alive()) {
      const began = Date.now();
      const heard = await this.#listen(alive);
      if (!alive()) return;
      if (heard.error && heard.error !== 'no-speech' && !heard.texts.length) {
        this.emit('problem', PROBLEMS[heard.error] ?? PROBLEMS.busy);
        return;
      }
      // Si el navegador cierra una y otra vez al instante, insistir no lleva a nada.
      short = Date.now() - began < 800 && !heard.texts.length ? short + 1 : 0;
      if (short >= 5) {
        this.emit('problem', PROBLEMS.busy);
        return;
      }
      if (heard.texts.length) {
        const free = this.expecting;
        this.#expectUntil = 0;
        // Solo el nombre, sin orden: la siguiente frase va para él.
        const reply = await this.#answer(heard.texts, alive, { onlyIfCalled: !free });
        if (reply.expecting && alive()) this.expect();
      }
      if (alive() && !this.#input.continuous) await this.#wait(PAUSE_MS);
    }
  }

  #needsPrompt() {
    if (!this.#output.supported) return false;
    // La primera escucha tras abrir la app va directa: conserva el toque, que es lo
    // que iOS pide para enseñar el permiso del micrófono.
    return this.#apple && this.#listens > 0 && !this.#primed;
  }

  async #prompt(text, alive) {
    this.#set('prompting');
    this.emit('say', text);
    if (this.#aloud && this.#output.sayByPhone) await this.#output.sayByPhone(text);
    else await this.#output.say(text);
    if (alive()) await this.#wait(PAUSE_MS);
  }

  /** El sintetizador del sistema tiene que ser lo último que suene antes de escuchar. */
  async #prime(alive) {
    if (!this.#apple || this.#listens === 0 || this.#aloud || !this.#output.prime || !alive()) return;
    await this.#output.prime();
  }

  /** @returns {Promise<{ texts: string[], error: string|null, sound: boolean }>} */
  #listen(alive) {
    this.#listens += 1;
    this.#primed = false;
    return new Promise((resolve) => {
      let texts = [];
      let error = null;
      let sound = false;
      let done = false;
      const timers = new Set();
      const after = (ms, fn) => timers.add(setTimeout(fn, ms));
      const finish = () => {
        if (done) return;
        done = true;
        for (const timer of timers) clearTimeout(timer);
        this.emit('mic', this.#input.open);
        if (this.state === 'closing') this.#set('off');
        resolve({ texts, error, sound });
      };
      // Si ni siquiera avisa de que ha cerrado, no se queda colgado esperando.
      const giveUp = (code) => {
        error ??= code;
        this.#input.stop();
        setTimeout(finish, 600);
      };
      if (!this.#input.continuous) after(OPEN_LIMIT_MS, () => {
        if (!['listening', 'closing'].includes(this.state)) giveUp('busy');
      });
      if (!this.#input.continuous) after(LISTEN_LIMIT_MS, () => giveUp('no-speech'));

      const handlers = {
        lang: 'es-ES',
        onOpen: () => {
          this.opened += 1;
          this.emit('mic', true);
          if (alive()) this.#set('listening');
        },
        onSound: () => {
          sound = true;
          if (alive()) this.emit('sound');
        },
        onPartial: (text) => alive() && this.emit('heard', { text, final: false }),
        onFinal: (alternatives) => {
          texts = alternatives;
          if (alive()) {
            // Con el micrófono siempre abierto se oye de todo: solo se enseña lo que va para él.
            if (!this.#input.continuous) {
              this.emit('heard', { text: alternatives[0], final: true });
              this.#set('processing');
            }
          }
          after(this.#apple ? CLOSE_LIMIT_APPLE_MS : CLOSE_LIMIT_MS, () => giveUp(null));
        },
        onError: (code) => {
          error = code;
        },
        onEnd: finish,
      };
      try {
        this.#input.start(handlers);
      } catch (failure) {
        this.emit('log', failure?.message);
        error = 'busy';
        finish();
      }
    });
  }

  /** @returns true si merece la pena volver a escuchar */
  #afterSilence({ error, sound }) {
    if (NO_MIC.includes(error) || error === 'network' || error === 'language-not-supported' || error === 'busy') {
      this.emit('problem', PROBLEMS[error]);
      return false;
    }
    this.#silent += 1;
    if (this.#apple && !sound) this.#aloud = true;
    if (this.#silent < 2) return true;
    this.emit('problem', this.#apple && !sound ? PROBLEMS.deaf : 'No he oído ninguna orden');
    return false;
  }

  async #answer(texts, alive, { onlyIfCalled = false } = {}) {
    let spoken = Promise.resolve();
    const speak = (text, speech = text) => {
      if (!text || !alive()) return;
      this.#set('speaking');
      this.emit('say', text);
      if (!this.#speakReplies() || !this.#output.supported) return;
      this.#primed = true;
      spoken = this.#output.say(speech, text);
    };
    /** Era para él: ahora sí se enseña lo que se ha oído. */
    const mine = (text) => {
      if (!alive() || !this.#input.continuous) return;
      this.emit('heard', { text, final: true });
      this.#set('processing');
    };
    const reply = await this.#handle(texts, { onText: speak, onlyIfCalled, onMine: mine });
    if (!alive() || !reply) return { end: false };
    speak(reply.text, reply.speech);
    await spoken;
    if (alive()) await this.#wait(PAUSE_MS);
    return reply;
  }

  #set(state) {
    if (state === this.state) return;
    this.state = state;
    this.emit('state', state);
  }
}
