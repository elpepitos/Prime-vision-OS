const HUSH_LIMIT_MS = 18_000;
/** Pausa que cierra una frase. Dictando se deja pensar más. */
const PAUSE_MS = 700;

/**
 * El oído de JARVIS cuando lo pone el iPhone: el reconocedor de Apple, siempre abierto. Mismo
 * contrato que `createLocalEar`, sin nada que bajar y casi sin gasto.
 */
export function createNativeEar({ native, onMic = () => {}, onSound = () => {}, onHeard = () => {}, onLost = () => {}, onInterrupt = () => {}, log = null, now = () => performance.now() } = {}) {
  let open = false;
  let wanted = false;
  let handlers = null;
  let hushed = 0;
  let release = null;
  let level = { db: -100, at: -Infinity };
  let frames = 0;
  let heard = null;
  let last = { ms: null, seconds: null, heap: null, count: 0, noise: 0, spared: 0, reopened: 0, interrupted: 0, error: null, inPhone: null, locale: null };
  const ready = [];

  function deliver(options) {
    const { onFinal, onEnd } = handlers;
    handlers = null;
    onFinal?.(options);
    onEnd?.();
  }

  native.on('ear', (event) => {
    if (event.type === 'level') {
      level = { db: event.db, at: now() };
      frames += 1;
    } else if (event.type === 'sound') {
      onSound();
      handlers?.onSound?.();
    } else if (event.type === 'interrupt') {
      last = { ...last, interrupted: last.interrupted + 1 };
      if (wanted) onInterrupt();
    } else if (event.type === 'partial') {
      handlers?.onPartial?.(event.text);
    } else if (event.type === 'phrase') {
      last = { ...last, ms: Math.round(event.ms ?? 0), seconds: event.seconds ?? null, count: last.count + 1 };
      heard = { text: event.text, at: now(), ms: last.ms };
      if (!event.text || !wanted) return;
      onHeard(event.text);
      const options = event.options?.length ? event.options : [event.text];
      if (handlers) deliver(options);
      else ready.push({ options, at: now() });
    } else if (event.type === 'again') {
      last = { ...last, reopened: last.reopened + 1, error: event.message ?? last.error };
      log?.warn('oído', 'El iPhone lo ha vuelto a abrir', event.message);
    } else if (event.type === 'lost') {
      last = { ...last, error: event.message };
      open = false;
      onMic(false);
      if (wanted) onLost(event.message);
    }
  });

  function close() {
    wanted = false;
    ready.length = 0;
    if (open) onMic(false);
    open = false;
    native.ask('ear.stop').catch(() => {});
  }

  return {
    id: 'oido',
    name: 'Oído del iPhone',
    local: true,
    continuous: true,
    supported: true,
    get open() {
      return open;
    },
    get ready() {
      return open;
    },
    get stats() {
      return { ...last, frames, hushed: hushed > 0 };
    },
    get heard() {
      return heard;
    },
    get loudness() {
      return open && now() - level.at < 600 ? level.db : null;
    },
    /** Los permisos de micrófono y de voz los pide el sistema aquí. */
    async listen() {
      wanted = true;
      const answer = await native.ask('ear.start');
      if (!answer.ok) {
        wanted = false;
        throw Object.assign(new Error(answer.message ?? 'El iPhone no abre el oído'), { name: answer.name ?? 'Error' });
      }
      if (!wanted) return false;
      last = { ...last, inPhone: answer.onDevice, locale: answer.locale, error: null };
      log?.info('oído', answer.onDevice ? 'Todo se entiende dentro del teléfono' : 'Este idioma lo entienden los servidores de Apple', answer.locale);
      open = true;
      onMic(true);
      return true;
    },
    close,
    dispose: close,
    /** Mientras suena su voz el teléfono solo atiende a su nombre: si no, se obedecería a sí mismo. */
    hush(on) {
      const before = hushed > 0;
      hushed = Math.max(0, hushed + (on ? 1 : -1));
      clearTimeout(release);
      if (hushed) {
        // La voz a veces no avisa de que ha acabado: el oído no puede quedarse tapado.
        release = setTimeout(() => {
          hushed = 0;
          native.ask('ear.hush', { on: false }).catch(() => {});
        }, HUSH_LIMIT_MS);
        release?.unref?.();
      }
      if (before !== hushed > 0) native.ask('ear.hush', { on: hushed > 0 }).catch(() => {});
    },
    setPause: (ms) => void native.ask('ear.pause', { ms: ms ?? PAUSE_MS }).catch(() => {}),

    // -------------------------------------------------- contrato speechIn
    start(next = {}) {
      if (handlers) throw new Error('Ya hay una escucha en marcha');
      handlers = next;
      if (!open) {
        handlers = null;
        next.onError?.('audio-capture');
        next.onEnd?.();
        return;
      }
      next.onOpen?.();
      while (ready.length && now() - ready[0].at > 6000) ready.shift();
      if (ready.length) {
        const { options } = ready.shift();
        queueMicrotask(() => handlers === next && deliver(options));
      }
    },
    stop() {
      const mine = handlers;
      handlers = null;
      mine?.onEnd?.();
    },
  };
}
