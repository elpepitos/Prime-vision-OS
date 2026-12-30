import { createPlayer, trackOf } from '../media/players.js';

const JUMP_S = 10;
const NATURAL = { w: 480, h: 270 };
const TAP_PX = 12;

/**
 * El tocadiscos de Cantani: el reproductor oficial de YouTube, a la vista, con una cola de
 * canciones. Cambiar de canción no recarga el marco, así que el permiso para sonar que da
 * el primer toque vale para todas las que vengan detrás.
 *
 * @param screen dónde va el reproductor
 * @param onMissing (canción, motivo) => void no hay vídeo que poner
 */
export function createDeck({ screen, jukebox, onChange = () => {}, onMissing = () => {}, makePlayer = createPlayer }) {
  let player = null;
  let song = null;
  let queue = [];
  let turn = 0;
  let looking = null;
  let ending = false;
  /** Falta el toque del dedo que pide iOS. Solo pasa una vez por reproductor. */
  let waiting = false;

  const fit = () => {
    const scale = Math.min(screen.clientWidth / NATURAL.w, screen.clientHeight / NATURAL.h);
    if (player && scale > 0) player.element.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  };
  const resize = new ResizeObserver(fit);

  function reflect(state) {
    if (state.status === 'playing') waiting = false;
    onChange();
    if (state.status !== 'ended' || queue.length < 2 || ending) return;
    ending = true;
    skip(1).catch(() => {}).finally(() => { ending = false; });
  }

  function ensure() {
    if (player) return;
    player = makePlayer('youtube', { onChange: reflect });
    screen.append(player.element);
    resize.observe(screen);
    fit();
  }

  function tell(outcome) {
    waiting = outcome === 'touch';
    onChange();
    return outcome;
  }

  /** @returns {Promise<"playing"|"touch"|"missing"|"moved">} */
  async function play(next, list = null) {
    const mine = (turn += 1);
    looking?.abort();
    looking = new AbortController();
    const { signal } = looking;
    if (list) queue = list;
    song = next;
    player?.pause();
    onChange();
    let ids = [];
    try {
      ids = await jukebox.videos(next, { signal });
    } catch (error) {
      if (mine !== turn) return 'moved';
      onMissing(next, error.message);
      return 'missing';
    }
    if (mine !== turn) return 'moved';
    let why = '';
    for (const id of ids) {
      ensure();
      player.load({ kind: 'video', id, title: next.title });
      const outcome = await player.play({ silently: false });
      if (mine !== turn) return 'moved';
      if (outcome !== 'failed') {
        jukebox.remember(next, id);
        return tell(outcome);
      }
      why = player.state.error ?? 'YouTube no responde';
      // Borrado o cerrado fuera de YouTube: la próxima vez se busca otro.
      if (player.state.error) jukebox.forget(next);
    }
    player?.pause();
    onMissing(next, why);
    return 'missing';
  }

  function skip(step) {
    if (queue.length < 2) throw new Error('No hay más canciones en la lista');
    const at = queue.findIndex((item) => item.title === song?.title && item.artist === song?.artist);
    return play(queue[(at + step + queue.length) % queue.length]);
  }

  let press = null;
  screen.addEventListener('pointerdown', (event) => { press = { x: event.clientX, y: event.clientY }; });
  screen.addEventListener('pointerup', (event) => {
    if (press && player && Math.hypot(event.clientX - press.x, event.clientY - press.y) < TAP_PX) control('toggle').catch(() => {});
    press = null;
  });

  /** Lo que se pide con la mano o con la voz. Devuelve qué ha pasado de verdad. */
  async function control(action) {
    if (!player || !song) return { outcome: 'empty' };
    if (action === 'toggle') return control(['playing', 'loading'].includes(player.state.status) ? 'pause' : 'play');
    if (action === 'play') return { outcome: tell(await player.play({ silently: false })) };
    if (action === 'pause') {
      if (!(await player.pause())) throw new Error('El reproductor no se ha detenido');
      return { outcome: 'paused' };
    }
    if (action === 'next' || action === 'previous') return { outcome: await skip(action === 'next' ? 1 : -1) };
    if (action === 'mute') player.mute();
    if (action === 'unmute' && !(await player.unmute())) return { outcome: 'silent' };
    if (action === 'forward') player.seek(JUMP_S);
    if (action === 'back') player.seek(-JUMP_S);
    return { outcome: 'done' };
  }

  return {
    play,
    control,
    get song() {
      return song;
    },
    get many() {
      return queue.length > 1;
    },
    get loaded() {
      return Boolean(player);
    },
    get waiting() {
      return waiting;
    },
    /** Lo que ve la voz, el diagnóstico y quien pone la letra. */
    get state() {
      if (!player?.state.item || !song) return null;
      const { status, muted, error } = player.state;
      return { status, muted, error, trials: player.trials, track: { ...trackOf(player.state), song } };
    },
    destroy() {
      turn += 1;
      looking?.abort();
      resize.disconnect();
      player?.destroy();
      player = null;
      song = null;
    },
  };
}
