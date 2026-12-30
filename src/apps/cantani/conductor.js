import { SongClock } from './position.js';
import { lineAt, nearestLine, plan, progressOf } from './timing.js';

export const COLORS = Object.freeze({ white: ['Blanco', '#ffffff'], blue: ['Azul', '#7fdcff'], pink: ['Rosa', '#ff8fc7'], green: ['Verde', '#8df5b4'], amber: ['Ámbar', '#ffd072'] });

/** Con cuánta antelación asoma la línea siguiente. */
const AHEAD_MS = 1100;
/** Lo que aguanta una línea ya cantada si detrás no viene nada. */
const LINGER_MS = 1600;
/** Se espera un poco a que el reproductor diga la duración: es el mejor filtro. */
const SETTLE_MS = 700;
const REACTION_MS = 180;
/** Un videoclip puede traer más de un minuto de historia antes de la canción. */
const OFFSET_LIMIT = 120_000;
/** Hasta dónde se busca la entrada de la voz en un vídeo que no dura lo que la canción. */
const INTRO_MS = 60_000;
export const OFFSETS_KEY = 'pvos.letra-ajustes';
const RETRY_MS = 20_000;
/** Con menos silencio que esto, es la misma sesión de música: si la persona apagó las letras, siguen apagadas. */
const SILENCE_MS = 45_000;
const SINGING_MS = 5000;

const keyOf = (track) => `${track.artist ?? ''}|${track.title}`.toLowerCase();

/**
 * Quien lleva la batuta: mira qué suena, busca su letra, sabe por dónde va y reparte.
 *
 * @param sources funciones que devuelven lo que suena ahora o null:
 *   { id, title, artist, duration, position, measuredAt, playing, loose, auto } en ms.
 *   `auto`: true si es música seguro; 'check' si puede no serlo y antes hay que ver si tiene letra
 * @param onStart (lo que suena) => void cuando empieza a sonar algo tras un rato en silencio
 */
export function createConductor({ stage, finder, sources, settings, storage = null, now = () => performance.now(), visible = () => true, onChange = () => {}, onStart = () => {}, log = null }) {
  const clock = new SongClock();
  let track = null;
  let since = 0;
  let lines = [];
  let state = { status: 'idle', title: '', artist: '', approx: false, words: false };
  let looking = null;
  let failedAt = -Infinity;
  let offset = 0;
  let position = 0;
  let manual = null;
  let shownKeys = '';
  let quietAt = -Infinity;
  let sungAt = -Infinity;
  let doubt = null;

  function set(patch) {
    const next = { ...state, ...patch };
    if (Object.keys(next).every((key) => next[key] === state[key])) return;
    state = next;
    onChange(state);
  }

  const offsets = () => {
    try {
      return JSON.parse(storage?.getItem(OFFSETS_KEY) ?? '{}');
    } catch {
      return {};
    }
  };
  function keepOffset() {
    if (!track) return;
    try {
      const all = offsets();
      delete all[keyOf(track)];
      if (offset) all[keyOf(track)] = offset;
      storage?.setItem(OFFSETS_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-60))));
    } catch {
      // Se ajusta otra vez la próxima.
    }
  }

  function clear() {
    if (!shownKeys) return;
    shownKeys = '';
    stage.clear();
  }

  async function look(wanted, durationMs) {
    looking?.abort();
    const mine = looking = new AbortController();
    set({ status: 'searching' });
    try {
      const found = await finder.find({ title: wanted.title, artist: wanted.artist, durationMs, loose: wanted.loose }, { signal: mine.signal });
      if (mine.signal.aborted) return;
      lines = found ? plan(found.lines) : [];
      set({ status: lines.length ? 'ready' : 'none', approx: Boolean(found?.approx), words: Boolean(found?.words), ...(found?.title ? { title: found.title, artist: found.artist ?? '' } : {}) });
      log?.info('cantani', lines.length ? 'Letra encontrada' : 'Sin letra', { lineas: lines.length, porPalabra: Boolean(found?.words), aproximada: Boolean(found?.approx) });
    } catch (error) {
      if (mine.signal.aborted) return;
      failedAt = now();
      set({ status: 'offline' });
      log?.warn('cantani', 'No se pudo buscar la letra', error?.message);
    }
  }

  function change(playing, t) {
    looking?.abort();
    clear();
    lines = [];
    track = { id: playing.id, title: playing.title, artist: playing.artist ?? '', loose: Boolean(playing.loose), sought: false };
    since = t;
    offset = offsets()[keyOf(track)] ?? 0;
    failedAt = -Infinity;
    clock.reset(t);
    set({ status: 'waiting', title: track.title, artist: track.artist, approx: false, words: false });
  }

  function current() {
    if (manual) return { ...manual, position: manual.started === null ? 0 : manual.base + (manual.playing ? now() - manual.started : 0), measuredAt: null };
    const found = sources.map((source) => source()).filter((item) => item?.title);
    // Manda lo que suena; en pausa, lo que ya se seguía.
    return found.find((item) => item.playing) ?? found.find((item) => item.id === track?.id) ?? found[0] ?? null;
  }

  /** Empieza la música después de un silencio. */
  function notice(playing, t) {
    if (!playing?.playing) {
      if (quietAt === null) quietAt = t;
    } else if (quietAt !== null) {
      const rested = t - quietAt > SILENCE_MS;
      quietAt = null;
      if (rested && playing.auto === true) onStart(playing);
      else if (rested && playing.auto === 'check') doubt = playing.id;
    }
    if (doubt && playing?.id === doubt && playing.playing && playing.duration > 0) resolve(playing);
  }

  /** Un vídeo cualquiera: solo se encienden las letras si alguien publicó la suya. */
  async function resolve(playing) {
    doubt = null;
    if (settings.get('lyrics') || !settings.get('lyricsAuto')) return;
    try {
      const found = await finder.find({ title: playing.title, artist: playing.artist, durationMs: playing.duration, loose: true });
      if (found && !found.approx && current()?.id === playing.id) onStart(playing);
    } catch {
      // Sin red no se sabe; al siguiente se vuelve a mirar.
    }
  }

  return {
    /** Hay letra a la vista, o la hubo hace un momento: entre línea y línea no cambia. */
    get singing() {
      return now() - sungAt < SINGING_MS;
    },
    get state() {
      return { ...state, offset, position: Math.round(position), lines: lines.length, manual: Boolean(manual), unstarted: manual?.started === null, mode: clock.mode };
    },
    /** Una vez por imagen. */
    frame() {
      const t = now();
      if (!settings.get('lyricsAllowed')) {
        clear();
        return;
      }
      const playing = current();
      notice(playing, t);
      if (!settings.get('lyrics')) {
        clear();
        return;
      }
      if (!playing) {
        if (track) {
          looking?.abort();
          track = null;
          lines = [];
        }
        clear();
        set({ status: 'idle', title: '', artist: '', approx: false, words: false });
        return;
      }
      if (playing.id !== track?.id) change(playing, t);
      if (!track.sought && (playing.duration > 0 || t - since > SETTLE_MS * 4) && t - since > SETTLE_MS) {
        track.sought = true;
        look(track, playing.duration || 0);
      }
      if (state.status === 'offline' && t - failedAt > RETRY_MS) look(track, playing.duration || 0);

      position = clock.read({ position: playing.position, measuredAt: playing.measuredAt ?? null, playing: playing.playing, duration: playing.duration }, t) + offset;
      if (!lines.length || !visible() || (manual && manual.started === null)) {
        clear();
        return;
      }
      const color = COLORS[settings.get('lyricsColor')]?.[1] ?? COLORS.white[1];
      const i = lineAt(lines, position);
      const line = lines[i];
      const next = lines[i + 1];
      const keys = [];
      const id = (n) => `${track.id}:${n}`;
      const sung = line && position > line.end + LINGER_MS && (!next || next.t - position > AHEAD_MS);
      if (line?.words.length && line.text && !/^[♪♫\s]+$/.test(line.text) && !sung) {
        stage.sing(id(i), line, progressOf(line, position), color);
        keys.push(id(i));
      }
      if (next?.text && !/^[♪♫\s]+$/.test(next.text) && next.t - position <= AHEAD_MS) {
        stage.prepare(id(i + 1), next, color);
        keys.push(id(i + 1));
      }
      if (keys.length) sungAt = t;
      const mark = keys.join();
      if (mark !== shownKeys) {
        stage.keep(keys);
        shownKeys = mark;
      }
    },
    /** @param ms positivo si la letra va atrasada */
    nudge(ms) {
      if (!track) throw new Error('No hay ninguna canción sonando');
      offset = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, offset + ms));
      keepOffset();
      onChange(state);
      return offset;
    },
    /** Se pulsa justo cuando se oye empezar una línea: la más cercana pasa a empezar ahora. */
    sync() {
      if (manual?.started === null) {
        manual = { ...manual, started: now(), base: (lines[0]?.t ?? 0) + REACTION_MS, playing: true };
        clock.reset(now());
        onChange(state);
        return { started: true };
      }
      const base = position - offset;
      // Un vídeo con introducción: lo que empieza ahora es la primera línea, no la más cercana.
      const intro = state.approx && !offset && lines.length > 0 && base < lines[0].t + INTRO_MS;
      const at = intro ? 0 : nearestLine(lines, position);
      if (at < 0) throw new Error('Todavía no hay letra que ajustar');
      offset = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, Math.round((lines[at].t + REACTION_MS - base) / 10) * 10));
      keepOffset();
      onChange(state);
      return { offset };
    },
    /** Una canción que suena fuera de la app: la persona dice cuál es y cuándo empieza la voz. */
    follow(query) {
      const [artist, title] = query.includes(' - ') ? query.split(/\s+-\s+/, 2) : ['', query];
      manual = { id: `fuera:${query.toLowerCase()}`, title: title.trim(), artist: artist.trim(), duration: 0, playing: false, started: null, base: 0, loose: true };
      track = null;
    },
    release() {
      if (!manual) return;
      manual = null;
      track = null;
      clear();
    },
    recolor() {
      stage.recolor(COLORS[settings.get('lyricsColor')]?.[1] ?? COLORS.white[1]);
    },
  };
}
