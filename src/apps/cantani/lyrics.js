/**
 * Encuentra la letra de esa grabación concreta. Adaptado de Cantani (`lyrics.js`), MIT,
 * © 2026 Cantani contributors. Aquí solo se usa LRCLIB: es la única de sus fuentes que deja
 * que la llame una página web.
 *
 * El orden importa más que nada: 1) esta versión exacta, si el título dice que es una; 2) la
 * original estirada, si es una versión acelerada o ralentizada; 3) con tiempo por palabra;
 * 4) la de duración más parecida.
 */
export const LRCLIB = 'https://lrclib.net/api/';
export const CACHE_KEY = 'pvos.letras';
/** Súbela al cambiar cómo se elige: si no, se siguen sirviendo las malas elecciones de antes. */
const CACHE_VERSION = 1;
const CACHE_MAX = 25;
const BETWEEN_MS = 250;

const STAMP = String.raw`(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?`;
const toMs = (match, at = 1) => Number(match[at]) * 60_000 + Number(match[at + 1]) * 1000 + (match[at + 2] ? Number(match[at + 2].padEnd(3, '0').slice(0, 3)) : 0);

/** LRC → [{ t, text, words? }], ordenado. Respeta `offset` y las marcas por palabra. */
export function parseLrc(source) {
  const text = String(source ?? '');
  const offset = Number(/^\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] ?? 0);
  const shift = (t) => Math.max(0, t - offset);
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(new RegExp(String.raw`\[${STAMP}\]`, 'g'))];
    if (!stamps.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    const words = [...body.matchAll(new RegExp(String.raw`<${STAMP}>([^<]*)`, 'g'))].map((match) => ({ t: shift(toMs(match)), text: match[4].trim() })).filter((word) => word.text);
    const plain = body.replace(new RegExp(String.raw`<${STAMP}>`, 'g'), '').replace(/\s+/g, ' ').trim();
    for (const stamp of stamps) lines.push({ t: shift(toMs(stamp)), text: plain, ...(words.length > 1 ? { words } : {}) });
  }
  return lines.sort((a, b) => a.t - b.t);
}

/** Un valor de YAML escrito en una línea. */
function scalar(raw) {
  const value = raw.trim();
  if (value.startsWith("'")) return value.slice(1, value.lastIndexOf("'")).replace(/''/g, "'");
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value.slice(0, value.lastIndexOf('"') + 1));
    } catch {
      return value.slice(1, -1);
    }
  }
  return value;
}

/**
 * Las líneas con tiempo por palabra de un Lyricsfile 1.0. No es un lector de YAML: entiende
 * solo la forma en que LRCLIB lo escribe, y ante cualquier otra cosa devuelve null.
 */
export function parseLyricsfile(source) {
  const rows = String(source ?? '').split(/\r?\n/);
  if (!rows.some((row) => /^version:\s*['"]?1\.0['"]?\s*$/.test(row))) return null;
  const from = rows.findIndex((row) => /^lines:\s*$/.test(row));
  if (from < 0) return null;
  const lines = [];
  let line = null;
  let word = null;
  for (const row of rows.slice(from + 1)) {
    if (/^[a-z_]+:/.test(row)) break;
    const match = /^(\s*)(- )?([a-z_]+):(.*)$/.exec(row);
    if (!match) continue;
    const [, indent, dash, key, rest] = match;
    if (dash) {
      if (line?.inWords && indent.length > line.indent) line.words.push(word = {});
      else {
        lines.push(line = { indent: indent.length, words: [], inWords: false });
        word = null;
      }
    }
    if (key === 'words' && !rest.trim()) line.inWords = true;
    else if (line) (word ?? line)[key] = scalar(rest);
  }
  const out = lines.filter((item) => /^\d+$/.test(item.start_ms ?? '')).map((item) => {
    const words = item.words.filter((one) => /^\d+$/.test(one.start_ms ?? '') && one.text?.trim())
      .map((one) => ({ t: Number(one.start_ms), text: one.text.trim(), ...(/^\d+$/.test(one.end_ms ?? '') ? { d: Number(one.end_ms) - Number(one.start_ms) } : {}) }));
    return { t: Number(item.start_ms), text: (item.text ?? words.map((one) => one.text).join(' ')).trim(), ...(words.length > 1 ? { words } : {}) };
  });
  return out.some((item) => item.words) ? out.sort((a, b) => a.t - b.t) : null;
}

// -------------------------------------------------------------- los títulos
export const cleanArtist = (artist) => String(artist ?? '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s+/g, ' ').trim();

export function cleanTitle(title) {
  return String(title ?? '')
    .replace(/\s*[([{][^)\]}]*(official|oficial|video|v[ií]deo|audio|lyrics?|letra|visualizer|\bhd\b|\bhq\b|4k|remaster(ed)?|\bmv\b|explicit)[^)\]}]*[)\]}]/gi, '')
    .replace(/\s*[-–|]\s*(official.*|video oficial.*|lyrics?.*|letra.*)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Artista y canción a probar. YouTube suele traer «Artista - Canción» en el título. */
export function candidates({ artist, title }) {
  const clean = cleanTitle(title);
  const list = [{ artist: cleanArtist(artist), title: clean }];
  const split = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (split) list.unshift({ artist: cleanArtist(split[1]), title: cleanTitle(split[2]) });
  const seen = new Set();
  return list.filter((item) => {
    const key = `${item.artist}|${item.title}`.toLowerCase();
    if (!item.title || seen.has(key)) return false;
    return seen.add(key);
  });
}

const SPEED = /\b(slowed|slow(ed)? ?(down|\+ ?reverb|and reverb)?|ralentizad[ao]|sped ?up|speed ?up|acelerad[ao]|nightcore|daycore)\b/i;
const VERSION = /\b(symphonic|sinf[oó]nic[ao]?|live|en vivo|en directo|ac[uú]stic[ao]?|acoustic|unplugged|slowed|sped ?up|speed ?up|remix|rmx|version|versi[oó]n|edit|mix|instrumental|karaoke|demo|sessions?|tiny desk|mtv|extended|reverb)\b/i;
const tail = (title) => (String(title ?? '').match(/\s[-–—]\s(.+)$/) ?? String(title ?? '').match(/[([{]([^)\]}]+)[)\]}]\s*$/))?.[1] ?? '';
export const hasVersionTag = (title) => VERSION.test(tail(title));

export function baseTitle(title) {
  return String(title ?? '')
    .replace(/\s*[([{][^)\]}]*\b(slowed|sped ?up|speed ?up|nightcore|daycore|reverb)\b[^)\]}]*[)\]}]/gi, '')
    .replace(/\s*[-–—]\s*[^-–—]*\b(slowed|sped ?up|speed ?up|nightcore|daycore|reverb)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
export const isSpeedVariant = (title) => SPEED.test(tail(title)) && baseTitle(title).length > 1;

/** Una versión ralentizada es la original con todos los tiempos multiplicados. */
export const rescale = (lines, factor) => lines.map((line) => ({
  ...line,
  t: Math.round(line.t * factor),
  ...(line.words ? { words: line.words.map((word) => ({ ...word, t: Math.round(word.t * factor), ...(word.d ? { d: Math.round(word.d * factor) } : {}) })) } : {}),
}));

const norm = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const synced = (item) => typeof item?.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0;

/** @returns {{ lines, words: boolean } | null} */
function read(record) {
  const byWord = record.hasWordSync ? parseLyricsfile(record.lyricsfile) : null;
  const lines = byWord ?? (synced(record) ? parseLrc(record.syncedLyrics) : []);
  return lines.length ? { lines, words: lines.some((line) => line.words) } : null;
}

/**
 * @param track { title, artist, durationMs, loose } `loose` si la duración es la de un vídeo,
 *   que lleva intro y final
 * @param request (url) => Promise<Response>
 */
export function createLyricsFinder({ storage = null, request = (url, options) => fetch(url, options), client = 'PRIME VISION OS', wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  let last = -Infinity;

  async function ask(path, query, signal) {
    // Una petición cada vez y con calma, como pide LRCLIB.
    const pause = last + BETWEEN_MS - Date.now();
    if (pause > 0) await wait(pause);
    const url = new URL(path, LRCLIB);
    for (const [key, value] of Object.entries(query)) if (value) url.searchParams.set(key, String(value));
    for (let attempt = 0; ; attempt += 1) {
      const response = await request(url.href, { headers: { 'Lrclib-Client': client }, signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      last = Date.now();
      if (response.status === 404) return null;
      if ((response.status === 429 || response.status === 503) && attempt === 0) {
        await wait((Number(response.headers.get('Retry-After')) || 1) * 1000 * (1 + Math.random() * 0.3));
        continue;
      }
      if (!response.ok) throw new Error(`LRCLIB respondió ${response.status}`);
      return response.json();
    }
  }

  function remember(key, value) {
    try {
      const saved = JSON.parse(storage?.getItem(CACHE_KEY) ?? '{}');
      delete saved[key];
      saved[key] = value;
      const keys = Object.keys(saved);
      for (const old of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete saved[old];
      storage?.setItem(CACHE_KEY, JSON.stringify(saved));
    } catch {
      // Sin sitio, la próxima vez se vuelve a pedir.
    }
  }
  function recall(key) {
    try {
      const found = JSON.parse(storage?.getItem(CACHE_KEY) ?? '{}')[key];
      return Array.isArray(found?.lines) ? found : null;
    } catch {
      return null;
    }
  }

  async function search(track, signal) {
    const seconds = track.durationMs > 0 ? track.durationMs / 1000 : 0;
    const tolerance = track.loose ? 25 : 6;
    const far = (item) => (seconds && item.duration ? Math.abs(item.duration - seconds) : 0);
    const nearest = (list) => [...list].sort((a, b) => far(a) - far(b));
    const list = async (query) => {
      const found = await ask('search', query, signal);
      return Array.isArray(found) ? found.filter((item) => synced(item) || item.hasWordSync) : [];
    };
    const result = (item, extra = {}) => {
      const lyrics = read(item);
      return lyrics && { ...lyrics, approx: far(item) > 3, title: item.trackName, artist: item.artistName, ...extra };
    };

    if (seconds && hasVersionTag(cleanTitle(track.title))) {
      const title = cleanTitle(track.title);
      const same = nearest(await list({ track_name: title, artist_name: cleanArtist(track.artist) })).find((item) => norm(item.trackName) === norm(title) && far(item) <= 3);
      const found = same && result(same);
      if (found) return found;
    }
    if (seconds && isSpeedVariant(cleanTitle(track.title))) {
      const base = baseTitle(cleanTitle(track.title));
      const same = (await list({ track_name: base, artist_name: cleanArtist(track.artist) })).filter((item) => norm(item.trackName) === norm(base) && item.duration > 30);
      // La original es la duración que más se repite, no la más larga.
      const votes = new Map();
      for (const item of same) votes.set(Math.round(item.duration), (votes.get(Math.round(item.duration)) ?? 0) + 1);
      const [usual] = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [];
      const original = same.find((item) => Math.round(item.duration) === usual);
      const factor = original ? seconds / original.duration : 0;
      const lyrics = original && read(original);
      if (lyrics && factor >= 0.6 && factor <= 1.6 && Math.abs(factor - 1) > 0.02) return { ...lyrics, lines: rescale(lyrics.lines, factor), approx: false, title: original.trackName, artist: original.artistName };
    }

    let spare = null;
    const queries = candidates(track).map((item) => ({ track_name: item.title, artist_name: item.artist }));
    const whole = candidates(track)[0];
    if (whole) queries.push({ q: `${whole.artist} ${whole.title}`.trim() });
    for (const query of queries) {
      const found = nearest(await list(query));
      if (!found.length) continue;
      const fits = found.filter((item) => far(item) <= tolerance);
      const best = fits.find((item) => item.hasWordSync && far(item) <= 3 && read(item)?.words) ?? fits[0];
      const lyrics = best && result(best);
      if (lyrics) return lyrics;
      spare ??= result(found[0], { approx: true });
    }
    return spare;
  }

  return {
    /** Fichas con letra a tiempo para lo que se pide: solo sirven para saber qué canción es. */
    async names(query, { signal } = {}) {
      const found = await ask('search', query, signal);
      return Array.isArray(found) ? found.filter((item) => synced(item) || item.hasWordSync) : [];
    },
    /** @returns {Promise<{ lines, words, approx, title, artist } | null>} null si no la tiene nadie */
    async find(track, { signal } = {}) {
      const key = `v${CACHE_VERSION}|${norm(track.artist)}|${norm(track.title)}|${Math.round((track.durationMs || 0) / 5000)}`;
      const known = recall(key);
      if (known) return known;
      // Si falla la red se lanza el error y no se guarda nada: «no la tiene» y «falló» son dos cosas.
      const found = await search(track, signal);
      if (found) remember(key, found);
      return found;
    },
  };
}
