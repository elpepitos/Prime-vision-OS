import { button, h, icon, setIcon } from '../ui/dom.js';

const HOME = 'https://open.spotify.com';
export const SPOTIFY_KEY = 'pvos.spotify';
/** Listas oficiales, comprobadas el 30 de diciembre de 2026. Cambian solas. */
const STARTERS = [
  { kind: 'playlist', id: '37i9dQZEVXbKAbrMR8uuf7', title: 'Top 50, República Dominicana' },
  { kind: 'playlist', id: '37i9dQZEVXbMDoHDwVN2tF', title: 'Top 50, mundo' },
  { kind: 'playlist', id: '37i9dQZF1DWY7IeIP1cdjF', title: 'Baila Reggaeton' },
];
const KINDS = { track: 'Canción', album: 'Álbum', playlist: 'Lista', artist: 'Artista', episode: 'Episodio', show: 'Pódcast' };

/** De un enlace copiado en Spotify a lo que su reproductor sabe abrir. */
export function parseSpotify(text) {
  const found = /(?:open\.spotify\.com\/(?:intl-[a-z]+\/)?(?:embed\/)?|spotify:)(track|album|playlist|artist|episode|show)[/:]([A-Za-z0-9]{22})/.exec(String(text ?? ''));
  return found ? { kind: found[1], id: found[2] } : null;
}

/**
 * Spotify con su reproductor oficial. Dos límites que no pone esta app: en iPhone, fuera
 * de su app, Spotify solo deja sonar 30 segundos de cada canción (los pódcast, enteros);
 * y el marco es suyo, así que por dentro solo se maneja con el dedo.
 */
export function mount(host, { storage, settings, media, toast, desk, run = () => {}, clipboard = globalThis.navigator?.clipboard }) {
  let frame = null;
  let current = null;
  let paused = true;
  const read = () => {
    try {
      const list = JSON.parse(storage?.getItem(SPOTIFY_KEY) ?? '[]');
      return (Array.isArray(list) ? list : []).filter((item) => item?.kind in KINDS && /^[A-Za-z0-9]{22}$/.test(item.id));
    } catch {
      return [];
    }
  };
  let own = read();
  const save = () => {
    try {
      storage?.setItem(SPOTIFY_KEY, JSON.stringify(own.slice(0, 40)));
    } catch {
      // Sin sitio, valen mientras la ventana siga abierta.
    }
  };

  const screen = h('div', { class: 'media-screen' });
  const page = h('div', { class: 'media-page' });
  const play = button({ label: 'Reproducir', iconName: 'play', onClick: () => control(paused ? 'play' : 'pause') });
  const list = button({ label: 'Mi lista', iconName: 'list', onClick: () => show(host.dataset.view === 'list' && current ? 'player' : 'list') });
  const lyrics = button({ label: 'Letras con Cantani', iconName: 'lyrics', onClick: () => run('windows.open', { app: 'cantani' }) });
  const go = h('a', { class: 'btn', 'aria-label': 'Abrir entera en Spotify', href: HOME, target: '_blank', rel: 'noopener noreferrer' }, icon('external'));
  go.dataset.touch = 'Para abrir la app de Spotify toca con el dedo';
  host.classList.add('app-media');
  host.dataset.site = 'spotify';
  host.append(screen, page, h('div', { class: 'media-side', role: 'toolbar', 'aria-label': 'Mandos de Spotify' }, play, go, lyrics, list));

  const send = (message) => frame?.contentWindow?.postMessage(message, HOME);
  const onMessage = (event) => {
    if (event.origin !== HOME || event.source !== frame?.contentWindow) return;
    const update = event.data?.payload;
    if (event.data?.type === 'playback_update' && typeof update?.isPaused === 'boolean') {
      paused = update.isPaused;
      reflect();
    }
  };
  window.addEventListener('message', onMessage);
  const reflect = () => {
    setIcon(play, paused ? 'play' : 'pause');
    play.setAttribute('aria-label', paused ? 'Reproducir' : 'Pausar');
  };

  function open(item) {
    current = item;
    paused = true;
    frame?.remove();
    frame = h('iframe', { class: 'media-frame', title: 'Reproductor de Spotify', allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin' });
    frame.src = `${HOME}/embed/${item.kind}/${item.id}?utm_source=iframe-api&theme=0`;
    screen.append(frame);
    go.href = `${HOME}/${item.kind}/${item.id}`;
    show('player');
    reflect();
  }

  async function control(action) {
    if (!current) {
      show('list');
      return { outcome: 'empty' };
    }
    if (action === 'play' || action === 'pause') {
      send({ command: action === 'play' ? 'resume' : 'pause' });
      const before = paused;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      if (paused === before && action === 'play') {
        toast('Toca el botón de Spotify una vez con el dedo: el iPhone no lo deja sonar de otra forma', { duration: 7000 });
        return { outcome: 'touch' };
      }
      return { outcome: action === 'play' ? 'playing' : 'paused' };
    }
    if (action === 'next' || action === 'previous') {
      const all = [...own, ...STARTERS];
      const at = all.findIndex((item) => item.id === current.id);
      open(all[(at + (action === 'next' ? 1 : -1) + all.length) % all.length]);
      return { outcome: 'moved' };
    }
    throw new Error('Eso Spotify solo lo permite dentro de su app');
  }

  function add(text) {
    const item = parseSpotify(text);
    if (!item) return toast('Eso no es un enlace de Spotify. En Spotify toca Compartir y Copiar enlace', { duration: 6000 });
    own = [{ ...item, title: `${KINDS[item.kind]} guardada` }, ...own.filter((other) => other.id !== item.id)];
    save();
    return open(own[0]);
  }
  async function paste() {
    try {
      add(await clipboard.readText());
    } catch {
      toast('No puedo leer lo copiado. Mantén el dedo en el recuadro y elige Pegar', { duration: 6000 });
    }
  }

  function listPage() {
    const field = h('input', { type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'Pega aquí un enlace', 'aria-label': 'Enlace de Spotify' });
    field.dataset.touch = 'Para escribir toca el recuadro con el dedo';
    field.addEventListener('input', () => {
      if (!parseSpotify(field.value)) return;
      add(field.value);
      field.value = '';
    });
    const copy = button({ label: 'Pegar enlace', iconName: 'paste', onClick: paste });
    copy.dataset.touch = 'Para pegar toca con el dedo';
    const row = (item, mine) => h(
      'li',
      {},
      h('button', { type: 'button', class: 'media-item', 'aria-current': current?.id === item.id ? 'true' : null, on: { click: () => open(item) } }, icon('music'), h('span', { text: item.title })),
      mine && button({ label: `Quitar ${item.title}`, iconName: 'close', onClick: () => {
        own = own.filter((other) => other.id !== item.id);
        save();
        show('list');
      } }),
    );
    return [
      h('div', { class: 'media-search' }, field, copy),
      h('p', { class: 'media-help', text: 'Aquí Spotify solo deja 30 segundos de cada canción; los pódcast van enteros. Entera y con su letra flotando: ponla en la laptop y conecta Cantani.' }),
      h('ul', { class: 'media-list' }, ...own.map((item) => row(item, true)), ...STARTERS.map((item) => row(item, false))),
    ];
  }
  const consentPage = () => [
    h('h2', { text: 'Spotify es de otra empresa' }),
    h('p', { text: 'Verán tu dirección de internet y qué abres. No reciben la cámara, el micrófono ni tus notas.' }),
    button({ label: 'Usar Spotify', showLabel: true, className: 'btn-primary', onClick: () => {
      settings.set('spotifyAllowed', true);
      show('list');
    } }),
  ];

  function show(what) {
    const view = settings.get('spotifyAllowed') ? what : 'consent';
    host.dataset.view = view;
    screen.hidden = view !== 'player';
    page.hidden = view === 'player';
    play.parentElement.hidden = view === 'consent';
    if (!page.hidden) page.replaceChildren(...(view === 'consent' ? consentPage() : listPage()));
    list.setAttribute('aria-pressed', String(view === 'list'));
  }
  show('list');
  desk.spotify = { open: add };
  const revoked = settings.on('change:spotifyAllowed', (allowed) => {
    if (allowed) return;
    frame?.remove();
    frame = null;
    current = null;
    show('consent');
  });
  const off = media.register('spotify', { control, get state() { return current ? { status: paused ? 'paused' : 'playing', muted: false, error: null } : null; } });
  return () => {
    off();
    revoked?.();
    delete desk.spotify;
    window.removeEventListener('message', onMessage);
    frame?.remove();
  };
}
