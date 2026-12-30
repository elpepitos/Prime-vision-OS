import { BRAND } from '../../config/brand.js';
import { createBridge } from './bridge.js';
import { createConductor } from './conductor.js';
import { createJukebox } from './jukebox.js';
import { createLyricsFinder } from './lyrics.js';
import { createLyricStage } from './stage.js';

/** Modos con habitación detrás, que es donde flotan las letras. */
const MODES = ['spatial', 'stark', 'reality'];

/**
 * Cantani montado entero: qué suena, su letra, el puente con la laptop y el aire. Vive fuera
 * de la ventana: las letras siguen aunque se cierre.
 *
 * @param getSlots () => huecos que el modo reserva para la letra, o null
 * @param openWindow () => void abre la ventana de Cantani si hay escritorio
 * @param onLaptop (canción) => void la laptop ha puesto música y las letras se encienden solas
 */
export function createCantani({ space, getStage, getWindows, getSlots, isStill, settings, storage, store, music, media, isBusy = () => false, openWindow, onLaptop = () => {}, log, request = (...args) => fetch(...args), makeStream }) {
  const listeners = new Set();
  const tell = () => { for (const fn of listeners) fn(); };

  /** La caja que forman las ventanas y los iconos que hay ahora en pantalla. */
  function getObstacle() {
    const { width, height } = getStage();
    let all = null;
    for (const element of getWindows()) {
      const box = element.getBoundingClientRect();
      const seen = { left: Math.max(0, box.left), top: Math.max(0, box.top), right: Math.min(width, box.right), bottom: Math.min(height, box.bottom) };
      // Una esquina que asoma no cuenta.
      if (seen.right - seen.left < 30 || seen.bottom - seen.top < 30) continue;
      all = all ? { left: Math.min(all.left, seen.left), top: Math.min(all.top, seen.top), right: Math.max(all.right, seen.right), bottom: Math.max(all.bottom, seen.bottom) } : seen;
    }
    return all;
  }

  const ownSong = () => {
    const { item, status } = music.state;
    if (item?.kind !== 'song') return null;
    // Las canciones propias se llaman como su archivo: «Artista - Canción».
    const [artist, title] = item.title.includes(' - ') ? item.title.split(/\s+-\s+/, 2) : ['', item.title];
    return { id: `propia:${item.id}`, title, artist, duration: music.duration * 1000, position: music.time * 1000, measuredAt: null, playing: status === 'playing', loose: false, auto: true };
  };
  /** Lo que suena en un reproductor de YouTube: el de Cantani o el de su propia ventana. */
  const video = () => {
    const { app, status, track } = media.state() ?? {};
    if (!['cantani', 'youtube'].includes(app) || !track) return null;
    const known = track.song ?? jukebox.songOf(track.id);
    if (!known && !track.title) return null;
    const { duration, position, measuredAt } = track;
    const base = { id: `youtube:${track.id}`, duration, position, measuredAt, playing: status === 'playing' };
    if (!known) return { ...base, title: track.title, artist: track.artist ?? '', loose: true, auto: 'check' };
    return { ...base, title: known.title, artist: known.artist, loose: !known.duration || Math.abs(duration / 1000 - known.duration) > 3, auto: true };
  };

  const finder = createLyricsFinder({ storage, request, client: `${BRAND.product.replace(/ /g, '-')}/${BRAND.version}` });
  const jukebox = createJukebox({ finder, request, storage, getKey: () => settings.get('youtubeKey'), log });
  const bridge = createBridge({ ...(makeStream ? { makeStream } : {}), onChange: tell, log });
  const conductor = createConductor({
    stage: createLyricStage({ space, getStage, getSlots, getObstacle, isStill }),
    finder,
    sources: [ownSong, video, () => bridge.source()],
    settings,
    storage,
    visible: () => MODES.includes(store.get().mode) && !store.get().clean && !isBusy(),
    onChange: tell,
    onStart(song) {
      if (!settings.get('lyricsAuto')) return;
      settings.set('lyrics', true);
      openWindow();
      if (song.app) onLaptop(song);
      tell();
    },
    log,
  });

  const link = () => bridge.use(settings.get('lyricsAllowed') ? settings.get('laptopCode') : '').catch((error) => log?.warn('cantani', 'No se pudo preparar el puente', error?.message));
  settings.on('change:laptopCode', link);
  settings.on('change:lyricsAllowed', link);
  settings.on('change:lyricsColor', () => conductor.recolor());
  settings.on('change:lyrics', tell);
  link();

  return {
    jukebox,
    get state() {
      return { ...conductor.state, on: settings.get('lyrics'), laptop: bridge.status, heard: bridge.heard };
    },
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get singing() {
      return conductor.singing;
    },
    frame: conductor.frame,
    nudge: conductor.nudge,
    sync: conductor.sync,
    follow: conductor.follow,
    release: conductor.release,
    /** En segundo plano no hace falta oír a la laptop. */
    sleep: bridge.sleep,
    wake: bridge.wake,
  };
}
