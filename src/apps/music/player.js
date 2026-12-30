/** Lo que se espera a una emisora antes de probar otra. */
const START_MS = 9000;
export const LAST_KEY = 'pvos.music';

/**
 * Lo que suena. Vive fuera de la ventana para que la voz pueda poner música sin abrirla
 * primero, y se desbloquea con el toque de encendido: iOS no deja sonar nada sin él.
 */
export function createMusicPlayer({ storage = null, makeAudio = () => new Audio(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const listeners = new Set();
  let audio = null;
  let queue = [];
  let state = { status: 'idle', item: null, muted: false, error: null };
  let turn = 0;
  let url = null;

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
  };

  function element() {
    if (audio) return audio;
    audio = makeAudio();
    audio.preload = 'none';
    audio.addEventListener('playing', () => set({ status: 'playing', error: null }));
    audio.addEventListener('waiting', () => state.status === 'playing' && set({ status: 'loading' }));
    audio.addEventListener('pause', () => state.status !== 'loading' && set({ status: 'paused' }));
    audio.addEventListener('ended', () => skip(1).catch(() => set({ status: 'paused' })));
    return audio;
  }

  /** @returns {Promise<"playing"|"touch"|"failed">} */
  async function start(item) {
    const mine = (turn += 1);
    const player = element();
    if (url) URL.revokeObjectURL(url);
    url = item.blob ? URL.createObjectURL(item.blob) : null;
    set({ item, status: 'loading', error: null });
    player.src = url ?? item.url;
    const played = Promise.resolve(player.play()).then(() => 'playing', (error) => (error?.name === 'NotAllowedError' ? 'touch' : 'failed'));
    const outcome = await Promise.race([played, wait(START_MS).then(() => 'failed')]);
    if (mine !== turn) return 'moved';
    if (outcome === 'playing') {
      set({ status: 'playing' });
      remember(item);
    } else {
      player.pause();
      set({ status: 'paused', error: outcome === 'touch' ? null : `${item.title} no responde` });
    }
    return outcome;
  }

  function remember(item) {
    try {
      if (item.kind === 'radio') storage?.setItem(LAST_KEY, JSON.stringify({ id: item.id, title: item.title, url: item.url }));
    } catch {
      // Sin sitio, la próxima vez se elige de nuevo.
    }
  }

  /** Pasa a otra de la lista. Una emisora caída no detiene la música: se prueba la siguiente. */
  async function skip(step, tries = 4) {
    if (queue.length < 2) throw new Error('No hay nada más en la lista');
    let at = queue.findIndex((item) => item.id === state.item?.id && item.kind === state.item?.kind);
    for (let i = 0; i < Math.min(tries, queue.length); i += 1) {
      at = (at + step + queue.length) % queue.length;
      const outcome = await start(queue[at]);
      if (outcome !== 'failed') return outcome;
    }
    return 'failed';
  }

  return {
    get state() {
      return state;
    },
    /** Segundos, o 0 si no se sabe: una radio no tiene principio ni fin. */
    get time() {
      return audio && state.item?.kind === 'song' ? audio.currentTime || 0 : 0;
    },
    get duration() {
      return audio && state.item?.kind === 'song' && Number.isFinite(audio.duration) ? audio.duration : 0;
    },
    get queue() {
      return queue;
    },
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    last() {
      try {
        const item = JSON.parse(storage?.getItem(LAST_KEY) ?? 'null');
        return /^https:\/\//.test(item?.url ?? '') ? { kind: 'radio', ...item } : null;
      } catch {
        return null;
      }
    },
    /** @param list lo que habrá alrededor: con ello se pasa a la siguiente */
    async play(item = state.item, list = null) {
      if (list) queue = list;
      if (!item) return 'empty';
      const outcome = await start(item);
      return outcome === 'failed' && item.kind === 'radio' && queue.length > 1 ? skip(1) : outcome;
    },
    pause() {
      turn += 1;
      audio?.pause();
      set({ status: state.item ? 'paused' : 'idle' });
      // Una emisora en pausa sigue bajando datos: se suelta.
      if (state.item?.kind === 'radio' && audio) audio.removeAttribute?.('src');
    },
    skip,
    mute(on) {
      element().muted = on;
      set({ muted: on });
    },
    /** Calla un momento sin perder la conexión. */
    duck(on) {
      if (audio && !state.muted) audio.muted = on;
    },
    seek(seconds) {
      if (state.item?.blob && audio) audio.currentTime = Math.max(0, audio.currentTime + seconds);
    },
    /** Dentro de un toque real. */
    unlock(silence) {
      const player = element();
      if (state.item) return;
      player.src = silence;
      Promise.resolve(player.play()).then(() => player.pause()).catch(() => {});
    },
    stop() {
      this.pause();
      set({ item: null, status: 'idle' });
    },
  };
}
