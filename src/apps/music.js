import { button, h, icon, setIcon, setText } from '../ui/dom.js';
import { chooseFiles } from '../core/files.js';
import { findStations, GENRES } from './music/stations.js';

const tidy = (name) => name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 80) || 'Canción';

/**
 * Música que suena: radio en directo por estilos y las canciones que la persona tenga
 * en el teléfono. Sin cuenta, sin anuncios de la app y sin pagar.
 */
export function mount(host, { settings, media, toast, music, songs, desk }) {
  let page = 'near';
  let shown = [];
  let looking = null;
  const list = h('ul', { class: 'media-list' });
  const note = h('p', { class: 'media-help', 'aria-live': 'polite' });
  const now = h('span', { class: 'music-title', 'aria-live': 'polite' });
  const play = button({ label: 'Reproducir', iconName: 'play', className: 'btn-round', onClick: () => act(() => control(['playing', 'loading'].includes(music.state.status) ? 'pause' : 'play')) });
  const back = button({ label: 'Anterior', iconName: 'previous', onClick: () => act(() => control('previous')) });
  const next = button({ label: 'Siguiente', iconName: 'next', onClick: () => act(() => control('next')) });
  const tabs = h('div', { class: 'music-tabs', role: 'group', 'aria-label': 'Estilos' });
  const act = (work) => work().catch((error) => toast(error.message, { duration: 5000 }));

  function tab(id, name) {
    const element = h('button', { type: 'button', class: 'chip', text: name, 'aria-pressed': String(id === page), data: { page: id }, on: { click: () => act(() => show(id)) } });
    return element;
  }
  const mark = () => {
    for (const item of tabs.children) item.setAttribute('aria-pressed', String(item.dataset.page === page));
    for (const item of list.querySelectorAll('.media-item')) item.setAttribute('aria-current', String(item.dataset.id === String(music.state.item?.id)));
  };

  function rows() {
    list.replaceChildren(...shown.map((item) => h(
      'li',
      {},
      h('button', { type: 'button', class: 'media-item', data: { id: String(item.id) }, on: { click: () => act(() => start(item)) } }, icon(item.kind === 'radio' ? 'radio' : 'music'), h('span', { text: item.title })),
      item.kind === 'song' && button({ label: `Quitar ${item.title}`, iconName: 'close', onClick: () => act(async () => {
        await songs.remove(item.id);
        await show('mine');
      }) }),
    )));
    mark();
  }

  async function start(item) {
    const outcome = await music.play(item, shown.length ? shown : [item]);
    if (outcome === 'touch') toast('Toca el botón de reproducir una vez con el dedo. Después ya obedece a la mano y a la voz', { duration: 7000 });
    if (outcome === 'failed') throw new Error('Esa emisora no responde. Prueba con otra');
    return outcome;
  }

  async function show(id) {
    page = id;
    mark();
    looking?.abort();
    if (id === 'mine') {
      shown = (await songs.all()).map((item) => ({ ...item, kind: 'song' })).reverse();
      const add = button({ label: 'Añadir canciones', iconName: 'plus', showLabel: true, className: 'btn-primary', onClick: () => act(pickSongs) });
      add.dataset.touch = 'Para elegir canciones toca con el dedo';
      note.replaceChildren(add, h('span', { text: shown.length ? '' : ' De Archivos: MP3 o M4A. Las de Apple Music están protegidas y no valen.' }));
      rows();
      return;
    }
    if (!settings.get('radioAllowed')) {
      shown = [];
      rows();
      note.replaceChildren(
        h('span', { text: 'La radio llega por internet: el directorio radio-browser.info y cada emisora verán tu dirección, como en cualquier web. No reciben nada más.' }),
        button({ label: 'Usar la radio', iconName: 'radio', showLabel: true, className: 'btn-primary', onClick: () => {
          settings.set('radioAllowed', true);
          act(() => show(page));
        } }),
      );
      return;
    }
    looking = new AbortController();
    const { signal } = looking;
    shown = [];
    rows();
    note.replaceChildren('Buscando emisoras');
    try {
      const found = await findStations(id, { signal });
      if (signal.aborted) return;
      shown = found;
      note.replaceChildren();
      rows();
    } catch (error) {
      if (!signal.aborted) note.replaceChildren(error.message);
      throw error;
    }
  }

  async function pickSongs() {
    const files = await chooseFiles('audio/*,.mp3,.m4a,.aac,.wav');
    for (const file of files) await songs.add({ title: tidy(file.name), blob: file });
    if (files.length) await show('mine');
  }

  async function control(action) {
    if (action === 'pause') {
      music.pause();
      return { outcome: 'paused' };
    }
    if (action === 'play') return { outcome: music.state.item ? await music.play() : (await playGenre()).outcome };
    if (action === 'next' || action === 'previous') {
      if (music.queue.length < 2) return playGenre();
      const outcome = await music.skip(action === 'next' ? 1 : -1);
      if (outcome === 'failed') throw new Error('Ninguna de esas emisoras responde');
      return { outcome };
    }
    if (action === 'mute' || action === 'unmute') music.mute(action === 'mute');
    if (action === 'forward' || action === 'back') music.seek(action === 'forward' ? 10 : -10);
    return { outcome: 'done' };
  }

  /** «Pon música», «pon bachata»: lo que pida, o lo último que sonó. */
  async function playGenre(genre = null) {
    const last = genre ? null : music.last();
    if (!settings.get('radioAllowed')) {
      const own = await songs.all();
      if (!genre && own.length) {
        await show('mine');
        return { outcome: await start(shown[0]), title: shown[0].title };
      }
      // Lo ha pedido con su propia voz, pero el aviso va antes que la conexión.
      await show(genre ?? page);
      throw new Error('Antes toca «Usar la radio» en la ventana de Música');
    }
    if (genre || page === 'mine' || !shown.length) await show(genre ?? (page === 'mine' ? 'near' : page));
    const item = last ?? shown[0];
    const outcome = await start(item);
    return { outcome, title: music.state.item?.title ?? item.title };
  }

  const reflect = (state) => {
    const going = ['playing', 'loading'].includes(state.status);
    setIcon(play, going ? 'pause' : 'play');
    play.setAttribute('aria-label', going ? 'Pausar' : 'Reproducir');
    setText(now, state.error ?? (state.item ? `${state.item.title}${state.status === 'loading' ? ', conectando' : ''}` : 'Elige algo'));
    host.classList.toggle('is-playing', state.status === 'playing');
    mark();
  };

  tabs.append(...GENRES.map((item) => tab(item.id, item.name)), tab('mine', 'Mis canciones'));
  host.classList.add('app-music');
  host.append(h('div', { class: 'music-now' }, h('i', { class: 'music-wave', 'aria-hidden': 'true' }), now, back, play, next), tabs, h('div', { class: 'music-list' }, note, list));
  const off = music.on(reflect);
  reflect(music.state);
  show(page).catch(() => {});
  desk.music = { play: playGenre };
  const leave = media.register('music', {
    control,
    duck: (on) => !music.state.muted && music.duck(on),
    get state() {
      return music.state.item ? { status: music.state.status, muted: music.state.muted, error: music.state.error } : null;
    },
  });
  return () => {
    looking?.abort();
    off();
    leave();
    delete desk.music;
    music.stop();
  };
}
