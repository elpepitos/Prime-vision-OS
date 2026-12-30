import { insideApp } from '../../native/shell.js';
import { h } from '../../ui/dom.js';

/**
 * Los reproductores oficiales, detrás de una sola interfaz.
 *
 * Viven en un marco de otro origen: no se les puede tocar por dentro, solo hablarles
 * por `postMessage` con el lenguaje que publica cada uno. Tampoco ellos ven nada de la
 * app: ni la cámara, ni el micrófono, ni las notas.
 *
 * iOS solo deja sonar un vídeo si la persona lo ha tocado con el dedo, y una pinza en el
 * aire no es un toque. Por eso se prueba con sonido y, si el navegador se niega, sigue en
 * silencio y lo cuenta. Tras un toque real en el vídeo, ya obedece con sonido.
 *
 * Comprobado con los reproductores de verdad en Chrome, el 30 de diciembre de 2026. El de
 * TikTok no atiende a nada hasta que ha empezado a sonar una vez: por eso se le pide que
 * arranque solo, en silencio, y el sonido se intenta después.
 */
const PLAYER = { youtube: 'https://www.youtube-nocookie.com', tiktok: 'https://www.tiktok.com' };
const TRY_MS = 2200;
/** Cada cuánto se repite la orden a un reproductor que sigue parado: recién abierto, a veces no la oye. */
const AGAIN_MS = 700;
/** En la app de iPhone nadie exige un toque: si tarda es la red, y se espera. */
const PATIENT_MS = 12_000;
/** Lo que tarda el navegador en parar un vídeo al que no deja sonar. */
const UNMUTE_MS = 900;

const YOUTUBE_ERRORS = {
  2: 'Ese vídeo no existe',
  5: 'El reproductor de YouTube ha fallado',
  100: 'Ese vídeo ya no está o es privado',
  101: 'Su dueño no deja verlo fuera de YouTube',
  150: 'Su dueño no deja verlo fuera de YouTube',
  153: 'YouTube no reconoce la dirección de esta app',
};
const TIKTOK_ERRORS = { 1001: 'Ese vídeo no existe o es privado', 2001: 'TikTok no responde', 3001: 'TikTok no ha podido reproducirlo' };

/** Traductores: cada uno convierte órdenes en mensajes y mensajes en estado. */
const DIALECTS = {
  youtube: {
    source(item, origin) {
      const query = new URLSearchParams({ enablejsapi: '1', playsinline: '1', rel: '0', hl: 'es', origin });
      if (item.start) query.set('start', String(item.start));
      if (item.kind === 'list') query.set('list', item.id);
      return `${PLAYER.youtube}/embed/${item.kind === 'list' ? 'videoseries' : item.id}?${query}`;
    },
    /** Cambiar de vídeo sin recargar el marco conserva el permiso de sonar. */
    swap: (item) => [item.kind === 'list' ? ['loadPlaylist', [{ list: item.id, listType: 'playlist' }]] : ['loadVideoById', [{ videoId: item.id, startSeconds: item.start ?? 0 }]]],
    hello: () => [JSON.stringify({ event: 'listening', id: 'pvos', channel: 'widget' }), ...['onError', 'onStateChange'].map((name) => JSON.stringify({ event: 'command', func: 'addEventListener', args: [name], id: 'pvos', channel: 'widget' }))],
    send: (func, args = []) => JSON.stringify({ event: 'command', func, args, id: 'pvos', channel: 'widget' }),
    orders: { play: 'playVideo', pause: 'pauseVideo', mute: 'mute', unmute: 'unMute', next: 'nextVideo', previous: 'previousVideo' },
    seek: (at) => ['seekTo', [at, true]],
    read(data) {
      const message = typeof data === 'string' ? JSON.parse(data) : data;
      if (message?.event === 'onError') return { ready: true, error: YOUTUBE_ERRORS[message.info] ?? 'YouTube no ha podido reproducirlo' };
      if (message?.event === 'onStateChange') return { ready: true, ...status(message.info, { 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'idle' }) };
      if (!['initialDelivery', 'infoDelivery', 'onReady', 'alreadyInitialized'].includes(message?.event)) return null;
      const info = message.info && typeof message.info === 'object' ? message.info : {};
      return {
        ready: true,
        ...('playerState' in info ? status(info.playerState, { 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'idle' }) : {}),
        ...(typeof info.currentTime === 'number' ? { time: info.currentTime } : {}),
        ...(typeof info.duration === 'number' ? { duration: info.duration } : {}),
        ...(typeof info.muted === 'boolean' ? { muted: info.muted } : {}),
        ...(info.videoData?.title ? { title: info.videoData.title } : {}),
        ...(info.videoData?.author ? { author: info.videoData.author } : {}),
      };
    },
  },
  tiktok: {
    source: (item) => item.kind === 'profile' ? `${PLAYER.tiktok}/embed/${item.id}` : `${PLAYER.tiktok}/player/v1/${item.id}?controls=0&rel=0&native_context_menu=0&autoplay=1&muted=1`,
    swap: null,
    /** Arranca solo y en silencio. */
    selfStart: true,
    hello: () => [],
    send: (type, value) => ({ 'x-tiktok-player': true, type, ...(value === undefined ? {} : { value }) }),
    orders: { play: 'play', pause: 'pause', mute: 'mute', unmute: 'unMute' },
    seek: (at) => ['seekTo', at],
    read(data) {
      if (!data?.['x-tiktok-player']) return null;
      const { type, value } = data;
      if (type === 'onPlayerReady') return { ready: true };
      if (type === 'onStateChange') return { ready: true, ...status(value, { 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading' }) };
      if (type === 'onCurrentTime') return { time: value?.currentTime ?? 0, duration: value?.duration ?? 0 };
      if (type === 'onMute') return { muted: Boolean(value) };
      // 3002: el navegador no deja sonar sin un toque. No es un fallo del vídeo.
      if (type === 'onPlayerError') return value?.errorCode === 3002 ? { refused: true } : { ready: true, error: TIKTOK_ERRORS[value?.errorCode] ?? 'TikTok no ha podido reproducirlo' };
      return null;
    },
  },
};

const status = (code, names) => (names[code] ? { status: names[code] } : {});

/** Qué suena y por dónde va, en milisegundos. Es lo que necesita quien pone la letra. */
export const trackOf = ({ item, title, author, time, duration, measuredAt }) => (item ? { id: item.id, title, artist: author, duration: duration * 1000, position: time * 1000, measuredAt } : null);

/**
 * @param onChange (estado) => void
 * @returns reproductor con `load`, `play`, `pause`, `mute`, `unmute`, `seek` y `skip`
 */
export function createPlayer(site, { onChange = () => {}, scope = window, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const dialect = DIALECTS[site];
  const origin = PLAYER[site];
  let frame = h('iframe', {
    class: 'media-frame',
    title: site === 'youtube' ? 'Reproductor de YouTube' : 'Reproductor de TikTok',
    allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture',
    // YouTube exige saber desde qué web se abre; solo recibe la dirección, sin la ruta.
    referrerpolicy: site === 'youtube' ? 'strict-origin-when-cross-origin' : 'no-referrer',
  });
  const fresh = () => ({ item: null, ready: false, status: 'idle', muted: false, time: 0, measuredAt: null, duration: 0, title: '', author: '', error: null });
  let state = fresh();
  let refused = false;
  /** Lo que quiere la persona, aunque de momento no se pueda. */
  let wantsSound = true;
  let greeting = null;
  let watchers = new Set();
  let trials = { sound: 0, silent: 0, refused: 0 };
  const patience = insideApp(scope) ? PATIENT_MS : TRY_MS;

  function set(patch) {
    if (patch.refused) {
      refused = true;
      patch = {};
    }
    // Cuándo se supo por dónde va: lo que pase desde entonces hay que sumarlo.
    if ('time' in patch) patch = { ...patch, measuredAt: performance.now() };
    const next = { ...state, ...patch };
    // Con el vídeo en marcha, un error anterior ya no cuenta.
    if (patch.status === 'playing') next.error = null;
    const changed = Object.keys(next).some((key) => key !== 'measuredAt' && next[key] !== state[key]);
    state = next;
    if (changed) onChange(state);
    for (const check of [...watchers]) check();
  }

  function post(...message) {
    frame.contentWindow?.postMessage(message.length === 1 && typeof message[0] !== 'string' ? message[0] : dialect.send(...message), origin);
  }

  const onMessage = (event) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    let patch = null;
    try {
      patch = dialect.read(event.data);
    } catch {
      // Otros mensajes del mismo marco, que no van con esto.
    }
    if (patch) {
      if (patch.ready) stopGreeting();
      set(patch);
    }
  };
  scope.addEventListener('message', onMessage);

  /** YouTube no empieza a contar nada hasta que se le saluda, y puede tardar en oír. */
  function greet() {
    stopGreeting();
    let left = 40;
    const hail = () => {
      for (const text of dialect.hello()) frame.contentWindow?.postMessage(text, origin);
      if ((left -= 1) <= 0) stopGreeting();
    };
    if (dialect.hello().length) {
      hail();
      greeting = setInterval(hail, 250);
    }
  }
  function stopGreeting() {
    clearInterval(greeting);
    greeting = null;
  }
  frame.addEventListener('load', greet);

  /**
   * Otra página pide otro marco. Reaprovechando el mismo, la página vieja seguía contestando un
   * momento, se tomaba por la nueva, y la orden de sonar se la llevaba ella.
   */
  function replaceFrame() {
    const next = frame.cloneNode(false);
    next.removeAttribute('src');
    next.addEventListener('load', greet);
    frame.removeEventListener('load', greet);
    frame.replaceWith(next);
    frame = next;
  }

  /** @returns true si se cumple antes de que acabe el plazo */
  function until(check, ms) {
    if (check()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (value) => {
        watchers.delete(look);
        resolve(value);
      };
      const look = () => check() && done(true);
      watchers.add(look);
      wait(ms).then(() => done(Boolean(check())));
    });
  }

  const running = () => ['playing', 'loading'].includes(state.status);

  /**
   * @param silently si no le dejan sonar, sigue en silencio. Sin eso se queda en su botón de
   *   reproducir: un toque ahí arranca con sonido, que es lo que hace falta para la música
   * @returns {Promise<"playing"|"silent"|"touch"|"failed">}
   */
  async function play({ silently = true } = {}) {
    const { item } = state;
    if (!item) return 'failed';
    await until(() => state.ready || state.error, 8000);
    if (state.error) return 'failed';
    refused = false;
    if (dialect.selfStart && state.muted) {
      if (state.status !== 'playing') post(dialect.orders.play);
      if (!(await until(() => state.status === 'playing' || state.error, TRY_MS * 2))) {
        trials.refused += 1;
        return 'touch';
      }
      if (state.error || state.item !== item) return 'failed';
      return wantsSound ? ((await unmute()) ? 'playing' : 'silent') : 'silent';
    }
    post(dialect.orders.play);
    const asking = setInterval(() => { if (state.status === 'idle' && !refused) post(dialect.orders.play); }, AGAIN_MS);
    await until(() => state.status === 'playing' || refused || state.error || state.item !== item, patience);
    clearInterval(asking);
    if (state.item !== item) return 'failed';
    if (state.status === 'playing') {
      trials.sound += state.muted ? 0 : 1;
      return state.muted ? 'silent' : 'playing';
    }
    if (state.error) return 'failed';
    // Cargando con mala red no es una negativa: se le da más tiempo.
    if (state.status === 'loading' && !refused && (await until(() => state.status === 'playing' || refused, TRY_MS))) {
      if (state.status === 'playing') return state.muted ? 'silent' : 'playing';
    }
    if (!silently) {
      if (state.status === 'loading' && !refused && (await until(() => state.status !== 'loading' || refused || state.error, TRY_MS * 3)) && state.item === item) {
        if (state.error) return 'failed';
        if (state.status === 'playing') return 'playing';
      }
      if (state.item !== item) return 'failed';
      trials.refused += 1;
      return 'touch';
    }
    post(dialect.orders.mute);
    set({ muted: true });
    post(dialect.orders.play);
    const going = await until(() => state.status === 'playing', TRY_MS);
    trials[going ? 'silent' : 'refused'] += 1;
    return going ? 'silent' : 'touch';
  }

  /** @returns {Promise<boolean>} si el navegador lo ha dejado sonar */
  async function unmute() {
    wantsSound = true;
    const going = state.status === 'playing';
    post(dialect.orders.unmute);
    set({ muted: false });
    if (!going) return true;
    // Sin un toque previo, iOS no quita el silencio: para el vídeo.
    const stopped = await until(() => state.status === 'paused' || refused, UNMUTE_MS);
    if (!stopped) {
      trials.sound += 1;
      return true;
    }
    refused = false;
    post(dialect.orders.mute);
    set({ muted: true });
    post(dialect.orders.play);
    trials.silent += 1;
    return false;
  }

  return {
    /** Cambia al abrir otra página: hay que pedirlo cada vez. */
    get element() {
      return frame;
    },
    get state() {
      return state;
    },
    /** Para el diagnóstico: cuántas veces ha dejado sonar el navegador. */
    get trials() {
      return { ...trials };
    },
    load(item) {
      const swap = dialect.swap && state.ready && !state.error ? dialect.swap(item) : null;
      const muted = swap ? state.muted : Boolean(dialect.selfStart);
      state = { ...fresh(), item, muted, ready: Boolean(swap), title: item.title ?? '' };
      onChange(state);
      if (swap) for (const [name, args] of swap) post(name, args);
      else {
        stopGreeting();
        if (frame.hasAttribute('src')) replaceFrame();
        frame.src = dialect.source(item, scope.location.origin);
      }
    },
    play,
    pause() {
      post(dialect.orders.pause);
      return until(() => !running(), TRY_MS);
    },
    mute() {
      wantsSound = false;
      post(dialect.orders.mute);
      set({ muted: true });
    },
    unmute,
    seek(delta) {
      const at = Math.max(0, Math.min(state.duration ? state.duration - 1 : Infinity, state.time + delta));
      post(...dialect.seek(at));
      set({ time: at });
    },
    /** Dentro de una lista de YouTube. En lo demás decide quien guarda los vídeos. */
    skip(step) {
      const order = dialect.orders[step > 0 ? 'next' : 'previous'];
      if (!order || state.item?.kind !== 'list') return false;
      post(order);
      return true;
    },
    destroy() {
      stopGreeting();
      scope.removeEventListener('message', onMessage);
      watchers = new Set();
      frame.removeAttribute('src');
      frame.remove();
    },
  };
}
