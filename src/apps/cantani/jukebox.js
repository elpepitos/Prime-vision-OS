import { parseLink } from '../media/links.js';
import { findSongVideos, searchYouTube } from '../media/search.js';

/**
 * De «pon Marea alta de Los Inventados» a un vídeo que se pueda reproducir aquí, sin
 * laptop, sin cuenta y sin servidor propio.
 *
 * Primero se averigua qué canción es, preguntando a LRCLIB: si no tiene su letra, Cantani no
 * pinta nada. Después, en qué vídeo suena. Con la clave gratuita de YouTube se encuentra
 * casi cualquiera y se elige el que dura lo mismo que la letra. Sin clave responden dos
 * catálogos abiertos, TheAudioDB y Wikidata, que conocen los éxitos y poco más.
 */

/** «123» es la clave pública que TheAudioDB da a todo el mundo: no es un secreto. */
export const AUDIODB = 'https://www.theaudiodb.com/api/v1/json/123/searchtrack.php';
export const WIKIDATA = 'https://www.wikidata.org/w/api.php';
export const SONGS_KEY = 'pvos.canciones';
const KEPT = 30;

export const norm = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** El primero de «A & B», «A, B», «A feat. B»: con los demás los catálogos no encuentran nada. */
export const leadArtist = (artist) => String(artist ?? '').split(/\s*(?:,|&|;|\/(?=\s)|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\sx\s|\scon\s)\s*/i)[0].trim() || String(artist ?? '').trim();
/** Sin los añadidos que cada catálogo escribe a su manera. */
export const plainTitle = (title) => String(title ?? '').replace(/\s*[([][^)\]]*\b(?:feat|ft|with|con|remaster(?:ed)?|remasterizado|official|oficial|explicit|album version)\b[^)\]]*[)\]]/gi, '').replace(/\s+-\s+(?:\d{4}\s+)?remaster(?:ed)?.*$/i, '').trim();
/** «In The End - Linkin Park», de Linkin Park: hay quien mete el artista en el título. */
export function ownTitle(title, artist) {
  const clean = plainTitle(title).replace(/\s+/g, ' ');
  const parts = clean.split(/\s+[-–—|]\s+/);
  if (parts.length < 2) return clean;
  const names = [norm(artist), norm(leadArtist(artist))];
  const rest = parts.filter((part) => !names.includes(norm(part)));
  return rest.length && rest.length < parts.length ? rest.join(' - ') : clean;
}
const ODD = /\b(?:live|en vivo|en directo|remix|rmx|karaoke|cover|instrumental|acoustic|ac[uú]stic[oa]|slowed|sped up|nightcore|demo|version|versi[oó]n|edit|mix|8d)\b/i;

/** «propuesta de amor de Fulano» → las maneras de partirlo, de la más probable a la menos. */
export function readings(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const dashed = /^(.+?)\s+[-–—]\s+(.+)$/.exec(clean);
  if (dashed) return [{ q: `${dashed[1]} ${dashed[2]}` }, { track_name: dashed[2], artist_name: dashed[1] }];
  const spoken = /^(.+)\s+(?:de|por|by)\s+(.+)$/i.exec(clean);
  return spoken ? [{ q: `${spoken[1]} ${spoken[2]}` }, { track_name: spoken[1], artist_name: spoken[2] }, { q: clean }] : [{ q: clean }];
}

/** Las mil fichas de una misma canción, juntas; y delante la que más se parece a lo pedido. */
export function rank(records, asked) {
  const wanted = new Set(norm(asked).split(' ').filter((word) => word.length > 1 && !['de', 'del', 'la', 'el', 'los', 'las', 'por', 'by', 'the'].includes(word)));
  const groups = new Map();
  records.forEach((record, order) => {
    const artist = String(record.artistName ?? '').trim();
    const title = ownTitle(record.trackName, artist);
    if (!title || !artist) return;
    const key = `${norm(leadArtist(artist))}|${norm(title)}`;
    const group = groups.get(key) ?? { title, artist, count: 0, order, lengths: new Map() };
    group.count += 1;
    const length = Math.round(record.duration ?? 0);
    if (length) group.lengths.set(length, (group.lengths.get(length) ?? 0) + 1);
    // Cuantos menos nombres, más limpio queda en pantalla y mejor se busca.
    if (artist.length < group.artist.length) group.artist = artist;
    groups.set(key, group);
  });
  return [...groups.values()].map((group) => {
    const words = new Set(norm(`${group.title} ${group.artist}`).split(' '));
    const hits = [...wanted].filter((word) => words.has(word)).length;
    const spare = norm(group.title).split(' ').filter((word) => word.length > 2 && !wanted.has(word)).length;
    const odd = ODD.test(group.title) && !ODD.test(asked) ? 0.6 : 0;
    const score = (wanted.size ? hits / wanted.size : 0) * 2 - Math.min(0.5, spare * 0.08) - odd + Math.min(0.4, Math.log2(group.count) * 0.12) - group.order * 0.001;
    const [duration = 0] = [...group.lengths].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [];
    return { title: group.title, artist: group.artist, duration, score };
  }).sort((a, b) => b.score - a.score).map(({ score, ...song }) => song);
}

/** De un enlace cualquiera de YouTube, el identificador del vídeo. */
const videoOf = (url) => {
  const found = parseLink(url);
  return found.kind === 'video' && found.site === 'youtube' ? found.id : null;
};

/**
 * @param finder el buscador de letras, que ya habla con LRCLIB
 * @param getKey () => clave de YouTube de la persona, o ''
 */
export function createJukebox({ finder, request = (...args) => fetch(...args), storage = null, getKey = () => '', log = null }) {
  const keyOf = (song) => `${norm(leadArtist(song.artist))}|${norm(plainTitle(song.title))}`;
  const valid = (item) => item && typeof item.title === 'string' && item.title && /^[\w-]{11}$/.test(item.video ?? '');
  let kept = [];
  try {
    const saved = JSON.parse(storage?.getItem(SONGS_KEY) ?? '[]');
    kept = (Array.isArray(saved) ? saved : []).filter(valid).slice(0, KEPT);
  } catch {
    // Lista ilegible: se empieza otra.
  }
  const recall = (song) => kept.find((item) => keyOf(item) === keyOf(song))?.video ?? null;
  const save = () => {
    try {
      storage?.setItem(SONGS_KEY, JSON.stringify(kept));
    } catch {
      // Sin sitio, la lista vale mientras la app siga abierta.
    }
  };

  const json = async (url, query, signal) => {
    const response = await request(`${url}?${new URLSearchParams(query)}`, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`${new URL(url).hostname} respondió ${response.status}`);
    return response.json();
  };

  async function fromAudioDb({ title, artist }, signal) {
    const wanted = norm(plainTitle(title));
    // «Wisin & Yandel» es un nombre; «Fulano & Mengano», una colaboración. Se prueban los dos.
    for (const name of new Set([artist, leadArtist(artist)])) {
      const { track } = await json(AUDIODB, { s: name, t: plainTitle(title) }, signal);
      const found = (Array.isArray(track) ? track : []).filter((item) => norm(plainTitle(item.strTrack)) === wanted).map((item) => videoOf(item.strMusicVid)).filter(Boolean);
      if (found.length) return found;
    }
    return [];
  }

  async function fromWikidata({ title, artist }, signal) {
    const wanted = norm(plainTitle(title));
    const found = await json(WIKIDATA, { action: 'query', list: 'search', format: 'json', origin: '*', srlimit: '4', srprop: '', srsearch: `haswbstatement:P1651 ${wanted} ${norm(leadArtist(artist))}` }, signal);
    const ids = (found.query?.search ?? []).map((item) => item.title).filter((id) => /^Q\d+$/.test(id));
    if (!ids.length) return [];
    const { entities = {} } = await json(WIKIDATA, { action: 'wbgetentities', format: 'json', origin: '*', ids: ids.join('|'), props: 'labels|aliases|claims', languages: 'es|en|mul' }, signal);
    return ids.flatMap((id) => {
      const { labels = {}, aliases = {}, claims = {} } = entities[id] ?? {};
      const names = [...Object.values(labels), ...Object.values(aliases).flat()].map((item) => norm(plainTitle(item.value)));
      if (!names.includes(wanted)) return [];
      return [...(claims.P1651 ?? [])].filter((claim) => claim.rank !== 'deprecated').sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred')).map((claim) => claim.mainsnak?.datavalue?.value).filter((video) => /^[\w-]{11}$/.test(video ?? ''));
    });
  }

  return {
    /** Lo que ya ha sonado, lo último delante. */
    get kept() {
      return kept.map((item) => ({ ...item }));
    },
    songOf: (video) => kept.find((item) => item.video === video) ?? null,

    /** @returns {Promise<Array<{ title, artist, duration, video? }>>} la primera, la más probable */
    async search(text, { signal } = {}) {
      let last = null;
      for (const query of readings(text)) {
        try {
          const songs = rank(await finder.names(query, { signal }), text).slice(0, 12);
          if (songs.length) return songs.map((song) => ({ ...song, ...(recall(song) ? { video: recall(song) } : {}) }));
        } catch (error) {
          if (signal?.aborted) throw error;
          last = error;
        }
      }
      // Mal dicha o mal oída: YouTube perdona las faltas, LRCLIB no.
      if (getKey()) {
        const videos = await searchYouTube(text, getKey(), { signal, fetcher: request, music: true });
        return videos.slice(0, 12).map(({ id, title, by }) => ({ title, artist: by, duration: 0, video: id }));
      }
      if (last) throw new Error('No llego a lrclib.net. Comprueba la conexión');
      return [];
    },

    /** Vídeos donde suena, de mejor a peor. Vacía si no se sabe de ninguno. */
    async videos(song, { signal } = {}) {
      const known = song.video ?? recall(song);
      if (getKey()) {
        try {
          const found = await findSongVideos(song, getKey(), { signal, fetcher: request });
          if (found.length) return [...new Set([known, ...found].filter(Boolean))];
        } catch (error) {
          if (signal?.aborted) throw error;
          log?.warn('cantani', 'YouTube no ha buscado', error?.message);
        }
      }
      if (known) return [known];
      const answers = await Promise.allSettled([fromAudioDb(song, signal), fromWikidata(song, signal)]);
      signal?.throwIfAborted?.();
      const found = [...new Set(answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : [])))];
      if (!found.length && answers.every((answer) => answer.status === 'rejected')) throw new Error('No he podido preguntar en qué vídeo está. Comprueba la conexión');
      return found;
    },

    recall,
    remember({ title, artist, duration = 0 }, video) {
      const song = { title, artist, duration, video };
      if (!valid(song)) return;
      kept = [song, ...kept.filter((item) => keyOf(item) !== keyOf(song) && item.video !== video)].slice(0, KEPT);
      save();
    },
    forget(song) {
      kept = kept.filter((item) => keyOf(item) !== keyOf(song));
      save();
    },
  };
}
