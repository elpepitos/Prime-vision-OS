import { evenOut, PhraseDetector } from './phrase-detector.js';
import { loadEarFiles } from './ear-files.js';

/** Lo que tarda en apagarse el eco de su propia voz en la habitación. */
const TAIL_MS = 280;
/**
 * Lo más que puede estar tapado. La voz del sistema de iOS a veces no avisa de que ha acabado, y
 * entonces el oído se quedaba tapado para siempre: hablarle no servía de nada.
 */
const HUSH_LIMIT_MS = 18_000;
/** El motor guarda memoria que no devuelve. En cuanto pide más de la inicial, se cambia por uno nuevo. */
const HEAP_LIMIT = 540e6;
/** Cada cuánto se comprueba que sigue llegando sonido de verdad. iOS lo corta sin avisar. */
const STALL_MS = 2500;
/** Por debajo de esto no es silencio: es un micrófono que no da nada. */
const DEAD_DB = -92;
/** Sin respuesta en este tiempo, algo se ha roto. */
const ANSWER_LIMIT_MS = 45_000;
/** Una frase más larga que esto se prueba antes por el principio: si no está el nombre, no era para él. */
const TASTE_S = 3.4;
const HEAD_S = 2.4;
/** Lo dicho mientras el motor arranca se guarda y se atiende si no ha pasado demasiado. */
const EARLY_MS = 9000;

/**
 * El oído de JARVIS. Cumple el contrato `speechIn`, pero al contrario que el dictado de
 * Safari todo ocurre en el teléfono: el micrófono se queda abierto, las frases se cortan
 * por los silencios y las entiende un modelo que corre aquí. Ni audio ni texto salen.
 *
 * Mientras JARVIS habla no se escucha (`hush`): si no, se obedecería a sí mismo.
 */
export function createLocalEar({
  scope = globalThis,
  load = loadEarFiles,
  makeWorker = () => new Worker(new URL('./ear.worker.js', import.meta.url)),
  openMicrophone = browserMicrophone,
  onProgress = () => {},
  onMic = () => {},
  onSound = () => {},
  onHeard = () => {},
  onLost = () => {},
  onStall = () => {},
  /** ¿Hace falta que lo llamen por su nombre? No, si se acaba de tocar la esfera o se dicta. */
  needsName = () => false,
  isCalled = () => true,
  log = null,
} = {}) {
  const detector = new PhraseDetector();
  let engine = null;
  let loading = null;
  let microphone = null;
  let wanted = false;
  let handlers = null;
  let hushed = 0;
  let hushedAt = 0;
  let resumeAt = 0;
  let frames = 0;
  let loudest = -100;
  let guard = null;
  let reopening = false;
  let serial = 0;
  let early = null;
  let sound = { db: -100, at: 0 };
  let last = { ms: null, seconds: null, heap: null, count: 0, noise: 0, spared: 0, reopened: 0, error: null };
  /** Lo último que ha entendido. Solo en memoria, para la prueba del oído. */
  let heard = null;
  /** Lo ya entendido que nadie ha recogido todavía. */
  const ready = [];
  const waiting = new Map();

  async function startEngine() {
    const { wasm, files } = await load({ onProgress });
    const worker = makeWorker();
    await new Promise((resolve, reject) => {
      worker.onerror = (event) => reject(new Error(event.message || 'El oído no arrancó'));
      worker.onmessage = ({ data }) => (data.type === 'ready' ? resolve() : reject(new Error(data.message)));
      worker.postMessage({ type: 'load', wasm, files }, [wasm, ...Object.values(files)]);
    });
    worker.onmessage = ({ data }) => settle(data);
    worker.onerror = (event) => fail(event.message || 'El oído se ha parado');
    return worker;
  }

  function prepare() {
    loading ??= startEngine().then((worker) => {
      engine = worker;
      if (early && wanted && scope.performance.now() - early.at < EARLY_MS) understand(early.samples);
      early = null;
      return worker;
    }, (error) => {
      loading = null;
      throw error;
    });
    return loading;
  }

  function dropEngine() {
    engine?.terminate();
    engine = null;
    loading = null;
    waiting.clear();
  }

  function fail(message) {
    log?.warn('oído', message);
    last.error = message;
    dropEngine();
    // Una vez se levanta solo; si vuelve a caer, se dice.
    if (last.failed) {
      close();
      onLost(message);
      return;
    }
    last = { ...last, failed: true };
    if (wanted) prepare().catch((error) => onLost(error.message));
  }

  function settle(data) {
    const asked = waiting.get(data.id);
    waiting.delete(data.id);
    clearTimeout(asked?.timer);
    if (data.type === 'error') {
      fail(data.message);
      return;
    }
    last = { ...last, failed: false, ms: Math.round(data.ms), seconds: asked?.seconds ?? null, heap: data.heap, count: last.count + 1 };
    if (asked?.whole) {
      if (isCalled(data.text ?? '')) ask(asked.whole);
      else last.spared += 1;
      return;
    }
    if (data.heap > HEAP_LIMIT && !waiting.size) {
      dropEngine();
      if (wanted) prepare().catch((error) => onLost(error.message));
    }
    heard = { text: data.text || '', at: scope.performance.now(), ms: last.ms };
    // Lo que se dijo antes de que él empezara a hablar sigue valiendo.
    if (!data.text || !wanted) return;
    onHeard(data.text);
    if (handlers) deliver(data.text);
    else ready.push({ text: data.text, at: scope.performance.now() });
  }

  function deliver(text) {
    const { onFinal, onEnd } = handlers;
    handlers = null;
    onFinal?.([text]);
    onEnd?.();
  }

  function measure(frame) {
    let sum = 0;
    for (const value of frame) sum += value * value;
    sound = { db: 10 * Math.log10(sum / frame.length + 1e-10), at: scope.performance.now() };
  }

  function understand(samples) {
    // Con ruido continuo no se acumula trabajo: solo interesa lo último.
    if (waiting.size > 1) return;
    const long = samples.length > TASTE_S * 16_000 && needsName();
    if (long) ask(samples.slice(0, HEAD_S * 16_000), samples);
    else ask(samples);
  }

  function ask(samples, whole = null) {
    const id = (serial += 1);
    const timer = setTimeout(() => waiting.has(id) && fail('sin respuesta'), ANSWER_LIMIT_MS);
    waiting.set(id, { timer, seconds: samples.length / 16_000, whole });
    engine.postMessage({ type: 'phrase', id, samples }, [samples.buffer]);
  }

  function onFrame(frame) {
    frames += 1;
    measure(frame);
    loudest = Math.max(loudest, sound.db);
    if (hushed && scope.performance.now() - hushedAt > HUSH_LIMIT_MS) {
      log?.warn('oído', 'Seguía tapado: lo destapo');
      hushed = 0;
    }
    if (hushed || scope.performance.now() < resumeAt) {
      if (detector.speaking) detector.reset();
      return;
    }
    const event = detector.push(frame);
    if (event === null) return;
    if (event === 'noise') {
      last.noise += 1;
      return;
    }
    if (event === 'start') {
      onSound();
      handlers?.onSound?.();
      return;
    }
    const samples = evenOut(event);
    if (engine) understand(samples);
    else early = { samples, at: scope.performance.now() };
  }

  /**
   * El sonido se corta al abrir otra cámara, al volver de otra app o cuando un vídeo se queda el
   * audio, y Safari no lo dice. Primero se despierta; si no basta, se abre de nuevo.
   */
  function watch() {
    clearInterval(guard);
    let before = frames;
    let misses = 0;
    guard = setInterval(async () => {
      if (!microphone || reopening || scope.document?.hidden) return;
      const dead = frames === before || (frames - before > 50 && loudest < DEAD_DB);
      before = frames;
      loudest = -100;
      misses = dead ? misses + 1 : 0;
      if (misses === 1) microphone.wake?.();
      if (misses === 2 || misses === 6) {
        reopening = true;
        last.reopened += 1;
        log?.warn('oído', 'Sin sonido: abro el micrófono otra vez');
        try {
          microphone.stop();
          microphone = await openMicrophone({ onFrame, onLost: lost });
          if (!wanted) close();
        } catch (error) {
          microphone = null;
          onMic(false);
          onLost(error?.message ?? 'El micrófono no vuelve');
        } finally {
          reopening = false;
        }
      }
      if (misses === 4) onStall();
    }, STALL_MS);
    // Solo en las pruebas: que no mantenga vivo el proceso.
    guard?.unref?.();
  }

  function lost() {
    if (reopening) return;
    microphone = null;
    onMic(false);
    if (wanted) onLost('El micrófono se ha cerrado');
  }

  function close() {
    wanted = false;
    clearInterval(guard);
    detector.reset();
    ready.length = 0;
    early = null;
    microphone?.stop();
    if (microphone) onMic(false);
    microphone = null;
  }

  return {
    id: 'oido',
    name: 'Oído dentro del teléfono',
    local: true,
    continuous: true,
    supported: Boolean(scope.AudioWorkletNode && scope.Worker && scope.WebAssembly && scope.navigator?.mediaDevices),

    get open() {
      return microphone !== null;
    },
    get ready() {
      return engine !== null;
    },
    get stats() {
      return { ...last, frames, hushed: hushed > 0 };
    },
    /** Lo último que ha entendido, fuera o no para él. No sale del teléfono ni al diagnóstico. */
    get heard() {
      return heard;
    },
    /** Lo fuerte que suena ahora, en decibelios, o null con el micrófono cerrado. */
    get loudness() {
      return microphone && scope.performance.now() - sound.at < 250 ? sound.db : null;
    },

    /** Abre el micrófono y prepara el motor. El permiso lo pide el sistema aquí. */
    async listen() {
      wanted = true;
      const engine$ = prepare();
      engine$.catch(() => {});
      if (!microphone) {
        const opened = await openMicrophone({ onFrame, onLost: lost });
        if (!wanted) {
          opened.stop();
          return false;
        }
        microphone = opened;
        frames = 0;
        onMic(true);
        watch();
      }
      await engine$;
      return true;
    },
    close,
    /** Además del micrófono, suelta la memoria del motor. */
    dispose() {
      close();
      dropEngine();
    },
    /** @param on true mientras suena su voz */
    hush(on) {
      hushed = Math.max(0, hushed + (on ? 1 : -1));
      if (on) hushedAt = scope.performance.now();
      if (on) detector.reset();
      else resumeAt = scope.performance.now() + TAIL_MS;
    },
    setPause: (ms) => detector.setPause(ms),

    // -------------------------------------------------- contrato speechIn
    start(next = {}) {
      if (handlers) throw new Error('Ya hay una escucha en marcha');
      handlers = next;
      if (!microphone) {
        handlers = null;
        next.onError?.('audio-capture');
        next.onEnd?.();
        return;
      }
      next.onOpen?.();
      // Lo dicho hace demasiado ya no viene a cuento.
      while (ready.length && scope.performance.now() - ready[0].at > 6000) ready.shift();
      if (ready.length) {
        const { text } = ready.shift();
        queueMicrotask(() => handlers === next && deliver(text));
      }
    },
    /** Deja de atender, sin cerrar el micrófono: eso lo decide `close`. */
    stop() {
      const now = handlers;
      handlers = null;
      now?.onEnd?.();
    },
  };
}

/** Micrófono real: pista de audio, filtro a 16 kHz y trozos de 20 ms. */
async function browserMicrophone({ onFrame, onLost }) {
  // Sin esto el iPhone baja todo el sonido o lo manda al auricular de llamadas.
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';
  } catch {
    // Navegadores sin esa opción.
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  const [track] = stream.getAudioTracks();
  const context = new AudioContext();
  let node = null;
  let closed = false;
  const stop = () => {
    closed = true;
    document.removeEventListener('pointerdown', wake);
    node?.port.close();
    track.stop();
    context.close().catch(() => {});
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'auto';
    } catch {
      // Igual que arriba.
    }
  };
  // Si el sistema lo deja en pausa, el siguiente toque lo despierta.
  const wake = () => { if (!closed && context.state !== 'running') context.resume().catch(() => {}); };
  try {
    await context.audioWorklet.addModule(new URL('./microphone.worklet.js', import.meta.url));
    const source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, 'microfono', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = ({ data }) => onFrame(data);
    // Safari solo hace trabajar lo que acaba en la salida; el nodo no emite nada.
    source.connect(node).connect(context.destination);
    document.addEventListener('pointerdown', wake);
    context.onstatechange = () => { if (!closed && context.state === 'interrupted') setTimeout(wake, 600); };
    wake();
    track.addEventListener('ended', () => {
      if (closed) return;
      stop();
      onLost();
    });
  } catch (error) {
    stop();
    throw error;
  }
  return { stop, wake };
}
