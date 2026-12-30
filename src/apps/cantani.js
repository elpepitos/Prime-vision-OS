import { button, h, icon, setIcon, setText } from '../ui/dom.js';
import { showCode, tidyCode } from './cantani/bridge.js';
import { COLORS } from './cantani/conductor.js';
import { createDeck } from './cantani/deck.js';
import { norm } from './cantani/jukebox.js';
import { parseLink } from './media/links.js';
import { looksLikeKey } from './media/search.js';

const SAYS = {
  idle: 'No suena nada todavía.',
  waiting: 'Escuchando qué suena',
  searching: 'Buscando la letra',
  none: 'Nadie ha publicado la letra de esta con sus tiempos.',
  offline: 'No llego a lrclib.net. Lo intento otra vez en un momento.',
};
const STEP_MS = 300;
const TOUCH = 'Toca el vídeo con el dedo. Solo esta vez: lo pide iPhone.';
/** Directo a «Habilitar» y a «Crear credenciales»: sin buscar nada por la consola de Google. */
const KEY_LINKS = ['https://console.cloud.google.com/flows/enableapi?apiid=youtube.googleapis.com', 'https://console.cloud.google.com/apis/credentials'];

/**
 * Cantani: se pide una canción, suena aquí mismo y su letra flota por la habitación. Todo en
 * el teléfono. Las letras van por el aire, no en esta ventana.
 */
export function mount(host, { settings, toast, cantani, desk, media, music, songs, run }) {
  const { jukebox } = cantani;
  let page = 'find';
  /** Lo que enseña la lista: lo ya puesto, o lo encontrado. */
  let found = null;
  let own = [];
  let missing = null;
  let wanted = null;
  let busy = false;
  let hunt = null;

  const fail = (error) => {
    if (error?.name !== 'AbortError') toast(error.message, { duration: 6000 });
    return null;
  };
  const act = (work) => {
    try {
      return work();
    } catch (error) {
      return fail(error);
    }
  };
  const go = (next) => {
    page = next;
    render();
  };
  /** Lo que solo el dedo puede hacer, con su explicación para la mano. */
  const byFinger = (element, why) => {
    element.dataset.touch = why;
    return element;
  };
  const back = (to = 'find') => button({ label: 'Volver', iconName: 'left', onClick: () => go(to) });

  // ------------------------------------------------------------ lo que suena
  const screen = h('div', { class: 'media-screen cantani-screen', hidden: true });
  const deck = createDeck({
    screen,
    jukebox,
    onChange: () => render(),
    onMissing: (song, why) => {
      missing = { song, why };
      go('missing');
    },
  });

  const title = h('strong', { class: 'cantani-title' });
  const artist = h('span', { class: 'cantani-artist' });
  const status = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const order = (action) => () => deck.control(action).catch(fail);
  const play = button({ label: 'Reproducir', iconName: 'play', className: 'btn-round', onClick: order('toggle') });
  const previous = button({ label: 'Canción anterior', iconName: 'previous', onClick: order('previous') });
  const next = button({ label: 'Canción siguiente', iconName: 'next', onClick: order('next') });
  const transport = h('div', { class: 'cantani-row', role: 'group', 'aria-label': 'Reproductor' }, previous, play, next);
  const power = h('button', { type: 'button', class: 'btn cantani-power', role: 'switch', 'aria-label': 'Letras en el aire', on: { click: () => settings.set('lyrics', !settings.get('lyrics')) } }, icon('lyrics'));

  const later = button({ label: 'Atrasar la letra', iconName: 'minus', onClick: () => act(() => cantani.nudge(-STEP_MS)) });
  const sooner = button({ label: 'Adelantar la letra', iconName: 'plus', onClick: () => act(() => cantani.nudge(STEP_MS)) });
  const now = button({ label: 'Empieza ahora', showLabel: true, onClick: () => act(() => cantani.sync()) });
  const tuning = h('div', { class: 'cantani-tuning', role: 'group', 'aria-label': 'Ajustar el tiempo de la letra' }, later, sooner, now);
  /** Un solo botón que va pasando de color: cinco puntos pequeños no se aciertan con la mano. */
  const color = h('button', { type: 'button', class: 'btn cantani-color', on: { click: () => {
    const ids = Object.keys(COLORS);
    settings.set('lyricsColor', ids[(ids.indexOf(settings.get('lyricsColor')) + 1) % ids.length]);
    render();
  } } });
  const release = button({ label: 'Dejar esta canción', iconName: 'close', onClick: () => cantani.release() });
  const toFind = button({ label: 'Poner otra canción', iconName: 'search', onClick: () => { found = null; go('find'); } });
  const main = h('div', { class: 'cantani-page is-main' }, screen, h('div', { class: 'cantani-song' }, title, artist, status, transport), h('div', { class: 'cantani-foot' }, tuning, power, color, release, toFind));

  // ------------------------------------------------------------ elegir canción
  const query = byFinger(h('input', { type: 'text', inputmode: 'search', enterkeyhint: 'search', class: 'cantani-field', placeholder: 'Canción y artista', 'aria-label': 'Canción que quieres oír', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxLength: 120 }), 'Para escribir toca con el dedo, o di «Jarvis, pon la canción…»');
  const list = h('ul', { class: 'media-list cantani-list' });
  const hint = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const toMain = button({ label: 'Volver a lo que suena', iconName: 'left', onClick: () => go('main') });
  const find = h('form', { class: 'cantani-page is-find', on: { submit: (event) => {
    event.preventDefault();
    const text = query.value.trim();
    if (!text) return;
    query.blur();
    put(text).catch(fail);
  } } }, h('div', { class: 'cantani-head' }, toMain, query, button({ label: 'Buscar la canción', iconName: 'search', type: 'submit' })), hint, list);

  const row = (item, choose, remove = null) => h(
    'li',
    {},
    h('button', { type: 'button', class: 'media-item', 'aria-current': String(Boolean(deck.song && item.title === deck.song.title && item.artist === deck.song.artist)), on: { click: () => choose().catch(fail) } }, icon(item.own ? 'music' : 'play'), h('span', { text: item.title }, h('small', { text: item.artist || (item.own ? 'En este teléfono' : '') }))),
    remove && button({ label: `Quitar ${item.title}`, iconName: 'close', onClick: remove }),
  );
  let drawn = '';
  function rows() {
    const items = found ?? jukebox.kept;
    // El reproductor avisa varias veces por segundo: rehacer la lista cada vez quitaría el botón de debajo de la mano.
    const mark = JSON.stringify([busy, Boolean(found), own.map((item) => item.id), items.map((item) => [item.title, item.artist]), deck.song?.title, deck.song?.artist]);
    if (mark === drawn) return;
    drawn = mark;
    const mine = own.map((item) => row(item, () => playOwn(item)));
    list.replaceChildren(...mine, ...items.map((item) => row(item, () => start(item, items), found ? null : () => {
      jukebox.forget(item);
      rows();
    })));
    setText(hint, busy ? 'Buscando la canción' : items.length + mine.length ? '' : 'Di «Jarvis, pon la canción…» y su artista, o escríbela aquí. Suena en el teléfono y la letra sale sola.');
    hint.hidden = !hint.textContent;
  }

  /** Los archivos propios suenan sin internet y sin ningún toque: van primero. */
  async function ownLike(text) {
    const words = norm(text).split(' ').filter((word) => word.length > 2);
    if (!words.length) return [];
    return (await songs.all()).filter((item) => words.every((word) => norm(item.title).includes(word))).slice(0, 4).map((item) => ({ ...item, kind: 'song', own: true, artist: '' }));
  }
  async function playOwn(item) {
    settings.set('lyrics', true);
    deck.control('pause').catch(() => {});
    await run('windows.open', { app: 'music' });
    const outcome = await music.play(item, [item]);
    if (outcome === 'failed') throw new Error('No se puede abrir ese archivo');
    return { outcome, title: item.title };
  }

  async function start(song, among = [song]) {
    settings.set('lyrics', true);
    cantani.release();
    if (['playing', 'loading'].includes(music.state.status)) music.pause();
    missing = null;
    go('main');
    return { outcome: await deck.play(song, among), title: song.title };
  }

  /**
   * «Pon esta canción». Suena la que más se parece; las demás quedan en la lista.
   * @returns {Promise<{ outcome, title? }>}
   */
  async function put(text) {
    if (!settings.get('songsAllowed') || !settings.get('lyricsAllowed')) {
      wanted = text;
      render();
      return { outcome: 'consent' };
    }
    hunt?.abort();
    const mine = hunt = new AbortController();
    page = 'find';
    busy = true;
    found = [];
    own = [];
    render();
    try {
      own = await ownLike(text);
      if (own.length) {
        found = null;
        return await playOwn(own[0]);
      }
      found = await jukebox.search(text, { signal: mine.signal });
    } finally {
      if (hunt === mine) {
        busy = false;
        render();
      }
    }
    if (mine.signal.aborted) return { outcome: 'moved' };
    if (!found.length) {
      found = null;
      render();
      throw new Error(`No encuentro la letra de «${text}». Dime también quién la canta`);
    }
    return start(found[0], found);
  }

  // ------------------------------------------------ cuando no se sabe el vídeo
  const lost = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const link = byFinger(h('input', { type: 'text', inputmode: 'url', class: 'cantani-field', placeholder: 'Pega aquí su enlace', 'aria-label': 'Enlace de YouTube de la canción', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), 'Para pegar toca con el dedo');
  link.addEventListener('input', () => {
    const item = parseLink(link.value, 'youtube');
    if (item.kind !== 'video' || item.site !== 'youtube' || !missing) return;
    link.value = '';
    link.blur();
    jukebox.remember(missing.song, item.id);
    start({ ...missing.song, video: item.id }).catch(fail);
  });
  const lookUp = byFinger(h('a', { class: 'btn btn-line', target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'btn-label', text: 'Verla en YouTube' })), 'Para ir a YouTube toca con el dedo');
  const onlyWords = button({ label: 'Solo la letra', showLabel: true, className: 'btn-line', onClick: () => {
    const { song } = missing;
    cantani.follow(song.artist ? `${song.artist} - ${song.title}` : song.title);
    go('main');
  } });
  const toKey = button({ label: 'Clave gratis', showLabel: true, className: 'btn-primary', onClick: () => go('key') });
  const lack = h('div', { class: 'cantani-page' }, h('div', { class: 'cantani-head' }, back(), lost), link, h('div', { class: 'cantani-row is-choice' }, toKey, lookUp, onlyWords));

  // ------------------------------------------------------- la clave de YouTube
  const keyField = byFinger(h('input', { type: 'text', class: 'cantani-field', placeholder: 'AIza…', 'aria-label': 'Tu clave de YouTube', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), 'Para pegar la clave toca con el dedo');
  keyField.addEventListener('input', () => {
    if (!looksLikeKey(keyField.value)) return;
    settings.set('youtubeKey', keyField.value.trim());
    keyField.value = '';
    keyField.blur();
    toast('Clave guardada en este teléfono. Ya puedo encontrar cualquier canción', { duration: 5000 });
    const song = missing?.song;
    if (song) start(song).catch(fail);
    else go('find');
  });
  const step = (text, href, name) => h('li', {}, byFinger(h('a', { href, target: '_blank', rel: 'noopener noreferrer', text: name }), 'Toca con el dedo'), ` ${text}`);
  const key = h('div', { class: 'cantani-page' }, h('div', { class: 'cantani-head' }, back(), h('strong', { text: 'Una clave gratis, una sola vez' })), h('ol', { class: 'media-steps' }, step('con tu cuenta de Google.', KEY_LINKS[0], 'Activa YouTube'), step('crea una clave de API y cópiala.', KEY_LINKS[1], 'En Credenciales'), h('li', { text: 'Pégala aquí. No sale de este teléfono.' })), keyField);

  // ------------------------------------------------------------------ laptop
  const code = byFinger(h('input', { type: 'text', class: 'cantani-field is-code', placeholder: 'XXXXX-XXXXX', 'aria-label': 'Código que enseña Cantani en la laptop', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxLength: 14 }), 'Para escribir el código toca con el dedo');
  code.addEventListener('input', () => {
    const clean = tidyCode(code.value);
    if (!clean) return;
    settings.set('laptopCode', clean);
    code.value = '';
    code.blur();
    render();
  });
  const linked = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const unlink = button({ label: 'Desconectar', showLabel: true, onClick: () => { settings.set('laptopCode', ''); render(); } });
  const laptop = h('div', { class: 'cantani-page' }, h('div', { class: 'cantani-head' }, back(), h('strong', { text: 'Laptop, solo si quieres' })), code, linked, unlink);

  // ----------------------------------------------------------------- permisos
  const consent = h('div', { class: 'cantani-page is-consent' }, h('p', { text: 'Pides una canción y suena aquí. La letra viene de lrclib.net; el vídeo se busca en TheAudioDB y Wikidata y lo pone YouTube, que es de Google. Ven tu dirección de internet y el título. Ni la cámara ni el micrófono.' }), button({ label: 'Usar Cantani', showLabel: true, className: 'btn-primary', onClick: () => {
    for (const name of ['lyrics', 'lyricsAllowed', 'songsAllowed']) settings.set(name, true);
    const text = wanted;
    wanted = null;
    render();
    if (text) put(text).catch(fail);
  } }));

  function saying(state) {
    if (deck.waiting) return TOUCH;
    if (deck.state?.status === 'loading') return 'Cargando el vídeo';
    if (!state.on) return 'Las letras están apagadas.';
    if (state.status === 'ready') {
      if (state.unstarted) return 'Pulsa «Empieza ahora» cuando entre la voz.';
      if (state.approx && !state.offset) return 'Al entrar la voz, pulsa «Empieza ahora».';
      return state.offset ? `Letra movida ${state.offset > 0 ? '+' : '−'}${Math.abs(state.offset / 1000).toFixed(1).replace('.', ',')} s.` : '';
    }
    return SAYS[state.status];
  }

  function render() {
    const allowed = settings.get('lyricsAllowed') && settings.get('songsAllowed');
    const { state } = cantani;
    const sounding = Boolean(deck.song) || state.manual || Boolean(state.title);
    // Lo de fuera, la laptop o un vídeo, lleva solo a su mando; elegir canción es de la persona.
    const shown = !allowed ? 'consent' : page === 'main' && !sounding ? 'find' : page;
    for (const [name, element] of Object.entries({ main, find, missing: lack, key, laptop, consent })) element.hidden = name !== shown;
    const { song } = deck;
    screen.hidden = !song;
    main.classList.toggle('has-video', Boolean(song));
    setText(title, song?.title ?? (state.title || 'Cantani'));
    setText(artist, song?.artist ?? state.artist ?? '');
    setText(status, song && !deck.state ? 'Buscando el vídeo' : saying(state));
    status.hidden = !status.textContent;
    artist.hidden = !artist.textContent || (Boolean(song) && !status.hidden);
    transport.hidden = !song;
    previous.hidden = next.hidden = !deck.many;
    const going = ['playing', 'loading'].includes(deck.state?.status);
    const face = going ? 'pause' : 'play';
    if (play.dataset.icon !== face) {
      play.dataset.icon = face;
      setIcon(play, face);
      play.setAttribute('aria-label', going ? 'Pausar' : 'Reproducir');
    }
    power.setAttribute('aria-checked', String(state.on));
    tuning.hidden = !state.on || state.status !== 'ready';
    release.hidden = !state.manual;
    toMain.hidden = !sounding;
    const [name, value] = COLORS[settings.get('lyricsColor')] ?? COLORS.white;
    color.style.setProperty('--dot', value);
    color.setAttribute('aria-label', `Color de la letra: ${name}`);
    if (shown === 'find') rows();
    if (missing) {
      setText(lost, missing.why ? `«${missing.song.title}»: ${missing.why.charAt(0).toLowerCase()}${missing.why.slice(1).replace(/\.$/, '')}.` : `No sé en qué vídeo está «${missing.song.title}».`);
      lookUp.href = `https://m.youtube.com/results?search_query=${encodeURIComponent(`${missing.song.artist} ${missing.song.title}`)}`;
      toKey.hidden = Boolean(settings.get('youtubeKey'));
    }
    const saved = settings.get('laptopCode');
    unlink.hidden = !saved;
    code.hidden = Boolean(saved);
    setText(linked, !saved ? 'Las gafas no la necesitan. Sirve para poner la letra de lo que suene en Spotify allí: en Cantani de la laptop, Ajustes, «Enviar a las gafas», y copia aquí su código. Viaja cifrado por ntfy.sh.'
      : `Código ${showCode(saved)}. ${state.laptop !== 'listening' ? 'Conectando.' : state.heard ? 'Conectada: la laptop responde.' : 'Esperando a que la laptop diga algo. Pon una canción allí.'}`);
  }

  host.classList.add('app-cantani');
  host.append(main, find, lack, key, laptop, consent);
  desk.cantani = { open: go, put };
  const offs = [
    cantani.on(render),
    media.register('cantani', { control: deck.control, get state() { return deck.state; } }),
    // Si se retira el permiso en Ajustes, el reproductor se va en el acto.
    settings.on('change:songsAllowed', (allowed) => {
      if (!allowed) deck.destroy();
      render();
    }),
  ];
  if (cantani.state.title) page = 'main';
  render();
  return () => {
    hunt?.abort();
    for (const off of offs) off?.();
    deck.destroy();
    delete desk.cantani;
  };
}
