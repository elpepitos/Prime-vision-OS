/**
 * Buscar en YouTube con la clave de la propia persona. Google la da gratis y con ella
 * caben unas cien búsquedas al día. Se guarda en el teléfono; en el código no va ninguna.
 */
const API = 'https://www.googleapis.com/youtube/v3/search';
const DETAILS = 'https://www.googleapis.com/youtube/v3/videos';
export const looksLikeKey = (text) => /^AIza[\w-]{35}$/.test(text.trim());

const REASONS = {
  quotaExceeded: 'Se han acabado las búsquedas de hoy. Vuelven mañana',
  keyInvalid: 'Google no reconoce esa clave. Cópiala otra vez',
  API_KEY_INVALID: 'Google no reconoce esa clave. Cópiala otra vez',
  accessNotConfigured: 'La clave vale, pero falta activar «YouTube Data API v3» en Google',
  SERVICE_DISABLED: 'La clave vale, pero falta activar «YouTube Data API v3» en Google',
};

/** Google devuelve los títulos con las comillas y los «&» en clave. */
const plain = (text) => new DOMParser().parseFromString(String(text ?? ''), 'text/html').documentElement.textContent.slice(0, 90);

/** @param music solo la categoría de música */
export async function searchYouTube(query, key, { fetcher = (...args) => fetch(...args), signal, decode = plain, music = false } = {}) {
  const ask = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '20', safeSearch: 'moderate', relevanceLanguage: 'es', ...(music ? { videoCategoryId: '10' } : {}), q: query.slice(0, 120), key: key.trim() });
  const response = await fetcher(`${API}?${ask}`, { signal, credentials: 'omit' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reasons = [data.error?.errors?.[0]?.reason, ...(data.error?.details ?? []).map((item) => item.reason)];
    throw new Error(reasons.map((reason) => REASONS[reason]).find(Boolean) ?? 'YouTube no ha querido buscar. Prueba en un momento');
  }
  return (data.items ?? []).flatMap((item) => (item.id?.videoId ? [{ kind: 'video', id: item.id.videoId, title: decode(item.snippet?.title), by: decode(item.snippet?.channelTitle) }] : []));
}

/** «PT4M13S» en segundos. */
export function isoSeconds(text) {
  const [, h = 0, m = 0, s = 0] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(text ?? '') ?? [];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

const OTHER = /\b(?:live|en vivo|en directo|concierto|remix|karaoke|cover|instrumental|reacci[oó]n|reaction|tutorial|slowed|sped up|nightcore|8d|1 hora|1 hour|loop)\b/i;

/**
 * Los vídeos de una canción, y delante el que dura lo que la grabación: en un videoclip con
 * introducción la letra iría tarde; en el audio solo, va clavada.
 */
export async function findSongVideos({ title, artist, duration = 0 }, key, { fetcher = (...args) => fetch(...args), signal, decode } = {}) {
  const found = await searchYouTube(`${artist} ${title}`, key, { fetcher, signal, music: true, ...(decode ? { decode } : {}) });
  if (!found.length) return [];
  const lengths = new Map();
  try {
    const response = await fetcher(`${DETAILS}?${new URLSearchParams({ part: 'contentDetails', id: found.map((item) => item.id).join(','), key: key.trim() })}`, { signal, credentials: 'omit' });
    if (response.ok) for (const item of (await response.json()).items ?? []) lengths.set(item.id, isoSeconds(item.contentDetails?.duration));
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  const cost = (item, place) => {
    const length = lengths.get(item.id);
    const far = duration && length ? Math.abs(length - duration) : 12;
    return (far <= 2.5 ? 0 : Math.min(far, 90)) + place * 0.8 + (OTHER.test(item.title) && !OTHER.test(title) ? 120 : 0);
  };
  return found.map((item, place) => ({ id: item.id, cost: cost(item, place) })).sort((a, b) => a.cost - b.cost).map(({ id }) => id).slice(0, 4);
}
