import { button, h, icon, setIcon } from '../../ui/dom.js';
import { CHANNELS } from './channels.js';
import { createLibrary } from './library.js';
import { expandShort, parseLink, SITES } from './links.js';
import { createPlayer, trackOf } from './players.js';
import { looksLikeKey, searchYouTube } from './search.js';

/** Tamaño al que se dibuja cada reproductor antes de encajarlo en la ventana. */
const NATURAL = { youtube: { w: 480, h: 270 }, tiktok: { w: 325, h: 578 } };
const CONSENT = { youtube: 'youtubeAllowed', tiktok: 'tiktokAllowed' };
const JUMP_S = 10;
const TAP_PX = 12;

/**
 * Ventana de vídeo de YouTube o TikTok: reproductor oficial, mandos propios y tu lista.
 *
 * Los mandos están fuera del reproductor porque la mano no puede pulsar dentro de él: es
 * de otra web. Con el dedo sí se puede, y la primera vez hace falta para que suene.
 */
export function mountMedia(site, host, { storage, settings, media, toast, desk = {}, clipboard = globalThis.navigator?.clipboard }) {
  const { name, owner, home } = SITES[site];
  const library = createLibrary(storage, site);
  let player = null;
  let current = null;
  let view = null;
  let busy = null;
  let warned = false;
  /** Lo último que se buscó: con ello también se pasa al siguiente. */
  let results = [];
  let asked = '';
  const lookups = new AbortController();

  const screen = h('div', { class: 'media-screen' });
  const play = button({ label: 'Reproducir', iconName: 'play', onClick: () => control('toggle') });
  const next = button({ label: 'Siguiente vídeo', iconName: 'next', onClick: () => control('next') });
  const sound = button({ label: 'Quitar el sonido', iconName: 'sound', onClick: () => control(player?.state.muted ? 'unmute' : 'mute') });
  const list = button({ label: 'Mi lista', iconName: 'list', onClick: () => show(view !== 'player' && current ? 'player' : results.length ? 'results' : 'list') });
  const side = h('div', { class: 'media-side', role: 'toolbar', 'aria-label': `Mandos de ${name}` }, play, next, sound, list);
  const page = h('div', { class: 'media-page' });
  host.classList.add('app-media');
  host.dataset.site = site;
  host.append(screen, page, side);

  // ------------------------------------------------------------- reproductor
  /** El reproductor se dibuja a su tamaño y se reduce: así sus textos caben. */
  const fit = () => {
    const { w, h: tall } = NATURAL[site];
    const scale = Math.min(screen.clientWidth / w, screen.clientHeight / tall);
    if (player && scale > 0) player.element.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  };
  const resize = new ResizeObserver(fit);
  resize.observe(screen);

  function ensurePlayer() {
    if (player) return;
    player = createPlayer(site, { onChange: reflect });
    screen.append(player.element);
    fit();
  }

  let shownError = null;
  function reflect(state) {
    const going = ['playing', 'loading'].includes(state.status);
    const wanted = going ? 'pause' : 'play';
    if (play.dataset.icon !== wanted) {
      play.dataset.icon = wanted;
      setIcon(play, wanted);
      play.setAttribute('aria-label', going ? 'Pausar' : 'Reproducir');
    }
    if (sound.dataset.muted !== String(state.muted)) {
      sound.dataset.muted = String(state.muted);
      setIcon(sound, state.muted ? 'mute' : 'sound');
      sound.setAttribute('aria-label', state.muted ? 'Poner el sonido' : 'Quitar el sonido');
    }
    if (state.item && state.title) library.name(state.item, state.title);
    if (state.error && state.error !== shownError) toast(state.error, { duration: 6000 });
    shownError = state.error;
    // Al terminar uno, el siguiente de la lista.
    if (state.status === 'ended' && state.item?.kind === 'video' && library.items.length > 1 && busy !== 'ended') {
      busy = 'ended';
      control('next').finally(() => { busy = null; });
    }
  }

  const explainSilence = () => toast('Va sin sonido: el navegador pide que toques el vídeo una vez con el dedo', { duration: 7000 });

  /** @returns {Promise<"playing"|"silent"|"touch"|"failed">} */
  async function start() {
    const outcome = await player.play();
    if (outcome === 'silent' && !warned) {
      warned = true;
      explainSilence();
    }
    if (outcome === 'touch') toast('Toca el vídeo una vez con el dedo. Después ya obedece a la mano y a la voz', { duration: 7000 });
    return outcome;
  }

  function open(item, { autoplay = true } = {}) {
    current = item;
    ensurePlayer();
    show('player');
    player.load(item);
    // La ficha de un perfil se ve, pero no se reproduce: de ahí se elige con el dedo.
    if (item.kind === 'profile') return Promise.resolve('idle');
    return autoplay ? start() : Promise.resolve('idle');
  }

  /** Lo que se puede pedir con la mano o con la voz. Devuelve qué ha pasado de verdad. */
  async function control(action) {
    if (action === 'toggle') return control(['playing', 'loading'].includes(player?.state.status) ? 'pause' : 'play');
    if (!settings.get(CONSENT[site])) {
      show('consent');
      return { outcome: 'empty' };
    }
    if (!current) {
      const first = library.beside(null, 1);
      if (!first || !['play', 'next', 'previous'].includes(action)) {
        show('list');
        return { outcome: 'empty' };
      }
      return { outcome: await open(first) };
    }
    if (action === 'play') return { outcome: await start() };
    if (action === 'pause') {
      if (!(await player.pause())) throw new Error('El reproductor no se ha detenido');
      return { outcome: 'paused' };
    }
    if (action === 'mute') player.mute();
    if (action === 'unmute' && !(await player.unmute())) {
      explainSilence();
      return { outcome: 'silent' };
    }
    if (action === 'forward') player.seek(JUMP_S);
    if (action === 'back') player.seek(-JUMP_S);
    if (action === 'next' || action === 'previous') {
      const step = action === 'next' ? 1 : -1;
      if (player.skip(step)) return { outcome: 'moved' };
      const at = results.findIndex((item) => item.id === current.id);
      if (at >= 0 && results.length > 1) return { outcome: await open(results[(at + step + results.length) % results.length]) };
      const other = library.beside(current, step);
      if (!other || (other.id === current.id && other.kind === current.kind)) throw new Error('No hay más vídeos en tu lista. Pega otro enlace');
      return { outcome: await open(other) };
    }
    return { outcome: 'done' };
  }

  // Una pinza quieta sobre el vídeo lo pausa o lo sigue. Con el dedo manda el reproductor.
  let press = null;
  screen.addEventListener('pointerdown', (event) => { press = { x: event.clientX, y: event.clientY }; });
  screen.addEventListener('pointerup', (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < TAP_PX && current) control('toggle').catch((error) => toast(error.message));
    press = null;
  });

  // ------------------------------------------------------------------ lista
  async function add(text) {
    let item = parseLink(text, site);
    if (item.error) return toast(item.error, { duration: 6000 });
    if (item.site !== site) return toast(`Ese enlace es de ${SITES[item.site].name}. Ábrelo en su ventana`, { duration: 5000 });
    if (item.kind === 'short') {
      try {
        item = await expandShort(item.url, { signal: lookups.signal });
      } catch (error) {
        if (lookups.signal.aborted) return undefined;
        return toast(error?.message?.startsWith('TikTok') ? error.message : 'No he podido abrir ese enlace corto. Comprueba la conexión', { duration: 6000 });
      }
    }
    return open(library.add(item));
  }

  async function paste() {
    let text = '';
    try {
      text = await clipboard.readText();
    } catch {
      return toast('No puedo leer lo copiado. Mantén el dedo en el recuadro y elige Pegar', { duration: 6000 });
    }
    return add(text);
  }

  /** «Jarvis, busca gatos en YouTube», o el recuadro de buscar. */
  async function search(query) {
    if (!settings.get(CONSENT[site])) {
      show('consent');
      return { outcome: 'consent' };
    }
    asked = query;
    if (!settings.get('youtubeKey')) {
      show('key');
      return { outcome: 'key' };
    }
    results = await searchYouTube(query, settings.get('youtubeKey'), { signal: lookups.signal });
    if (!results.length) throw new Error(`YouTube no encuentra nada con «${query}»`);
    show('results');
    return { outcome: 'found', count: results.length };
  }

  /** Lo último de un canal. */
  async function playList(id) {
    if (!settings.get(CONSENT[site])) {
      show('consent');
      return { outcome: 'consent' };
    }
    return { outcome: await open(CHANNELS.find((item) => item.id === id) ?? { kind: 'list', id }) };
  }

  /** Lo que solo el dedo puede hacer, con su explicación para la mano. */
  const byFinger = (element, why) => {
    element.dataset.touch = why;
    return element;
  };

  const row = (item, remove = null) => h(
    'li',
    {},
    h(
      'button',
      { type: 'button', class: 'media-item', 'aria-current': current?.id === item.id ? 'true' : null, on: { click: () => open(item) } },
      item.kind === 'video' && site === 'youtube' ? h('img', { class: 'media-thumb', src: `https://i.ytimg.com/vi/${item.id}/default.jpg`, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : icon(item.kind === 'list' ? 'list' : item.kind === 'profile' ? 'user' : 'play'),
      h('span', { text: item.title || (item.kind === 'list' ? 'Lista de reproducción' : `Vídeo ${item.id.slice(-6)}`) }, item.by && h('small', { text: item.by })),
    ),
    remove && button({ label: `Quitar ${item.title || 'este vídeo'}`, iconName: 'close', onClick: remove }),
  );

  /** Un solo recuadro: lo que parece un enlace se abre; lo demás, en YouTube, se busca. */
  function box({ back = false } = {}) {
    const youtube = site === 'youtube';
    const field = byFinger(
      h('input', { type: 'text', inputmode: youtube ? 'search' : 'url', enterkeyhint: youtube ? 'search' : 'go', autocomplete: 'off', autocapitalize: 'off', placeholder: youtube ? 'Buscar o enlace' : 'Enlace o @usuario', 'aria-label': `Enlace de ${name}` }),
      youtube ? 'Para escribir toca el recuadro con el dedo, o di «Jarvis, busca… en YouTube»' : 'Para escribir toca el recuadro con el dedo',
    );
    if (back) field.value = asked;
    field.addEventListener('input', () => {
      const typed = parseLink(field.value, site);
      // Un nombre de usuario se está escribiendo todavía: se espera a Intro.
      if (typed.error || typed.kind === 'profile') return;
      add(field.value);
      field.value = '';
    });
    const paste$ = byFinger(button({ label: 'Pegar enlace', iconName: 'paste', onClick: paste }), 'Para pegar toca con el dedo: iPhone no deja leer lo copiado de otra forma');
    const go = byFinger(h('a', { class: 'btn', 'aria-label': `Ir a ${name}`, href: home, target: '_blank', rel: 'noopener noreferrer' }, icon('external')), `Para ir a ${name} toca con el dedo`);
    return h('form', { class: 'media-search', on: { submit: (event) => {
      event.preventDefault();
      const text = field.value.trim();
      if (!text) return;
      field.blur();
      if (!youtube || !parseLink(text, site).error) add(text);
      else search(text).catch((error) => toast(error.message, { duration: 6000 }));
    } } }, field, paste$, back ? button({ label: 'Volver', iconName: 'left', onClick: () => show('list') }) : go);
  }

  function resultsPage() {
    return [box({ back: true }), h('ul', { class: 'media-list' }, ...results.map((item) => row(item)))];
  }

  /** Sin clave no se puede buscar: YouTube no deja hacerlo a una web sin cuenta. */
  function keyPage() {
    const field = byFinger(h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'AIza…', 'aria-label': 'Tu clave de YouTube' }), 'Para pegar la clave toca el recuadro con el dedo');
    field.addEventListener('input', () => {
      if (!looksLikeKey(field.value)) return;
      settings.set('youtubeKey', field.value.trim());
      if (asked) search(asked).catch((error) => toast(error.message, { duration: 6000 }));
      else show('list');
    });
    const steps = ['Entra en console.cloud.google.com con tu cuenta y crea un proyecto.', 'Busca «YouTube Data API v3» y toca Habilitar.', 'En Credenciales, crea una clave de API y cópiala.', 'Pégala aquí. Se queda en este teléfono.'];
    return [
      h('h2', { text: 'Para buscar hace falta una clave gratis' }),
      h('ol', { class: 'media-steps' }, ...steps.map((text) => h('li', { text }))),
      h('div', { class: 'media-head' }, field, button({ label: 'Volver', iconName: 'left', showLabel: true, className: 'btn-line', onClick: () => show('list') })),
    ];
  }

  function listPage() {
    const { items } = library;
    const rows = items.map((item) => row(item, () => {
      library.remove(item);
      show('list');
    }));
    if (site === 'youtube') {
      const known = new Set(items.map((item) => item.id));
      return [box(), h('ul', { class: 'media-list' }, ...rows, ...CHANNELS.filter((item) => !known.has(item.id)).map((item) => row(item)))];
    }
    return [
      // En la ventana estrecha los mandos se esconden mientras se elige.
      current && button({ label: 'Volver al vídeo', iconName: 'left', showLabel: true, className: 'btn-line', onClick: () => show('player') }),
      box(),
      items.length
        ? h('ul', { class: 'media-list' }, ...rows)
        : h('p', { class: 'media-help', text: 'TikTok no deja sacar el «Para ti» de su app. En TikTok toca Compartir, Copiar enlace; vuelve y pégalo. O escribe un @usuario.' }),
    ];
  }

  function consentPage() {
    return [
      h('h2', { text: `${name} es de ${owner === name ? 'otra empresa' : owner}` }),
      h('p', { text: 'Verán tu dirección de internet y qué vídeos abres. No reciben la cámara, el micrófono ni tus notas.' }),
      button({
        label: `Usar ${name}`,
        showLabel: true,
        className: 'btn-primary',
        onClick: () => {
          settings.set(CONSENT[site], true);
          show('list');
        },
      }),
    ];
  }

  function show(what) {
    view = settings.get(CONSENT[site]) ? what : 'consent';
    host.dataset.view = view;
    screen.hidden = view !== 'player';
    page.hidden = view === 'player';
    side.hidden = view === 'consent';
    const pages = { consent: consentPage, list: listPage, results: resultsPage, key: keyPage };
    if (!page.hidden) page.replaceChildren(...pages[view]().filter(Boolean));
    page.scrollTop = 0;
    list.setAttribute('aria-pressed', String(view === 'list'));
    fit();
  }

  reflect({ status: 'idle', muted: false, title: '', error: null });
  show('list');
  desk[site] = { playList, search, open: add };

  // Si se retira el permiso en Ajustes, el reproductor se va en el acto.
  const revoked = settings.on(`change:${CONSENT[site]}`, (allowed) => {
    if (allowed) return;
    player?.destroy();
    player = null;
    current = null;
    show('consent');
  });
  const off = media.register(site, {
    control,
    get state() {
      if (!player || !current) return null;
      const { status, muted, error } = player.state;
      return { status, muted, trials: player.trials, error, track: trackOf(player.state) };
    },
  });
  return () => {
    off();
    delete desk[site];
    revoked?.();
    lookups.abort();
    resize.disconnect();
    player?.destroy();
  };
}

