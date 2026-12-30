/**
 * Buscar en YouTube con la clave de la propia persona. Google la da gratis y con ella
 * caben unas cien búsquedas al día. Se guarda en el teléfono; en el código no va ninguna.
 */
const API = 'https://www.googleapis.com/youtube/v3/search';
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

export async function searchYouTube(query, key, { fetcher = (...args) => fetch(...args), signal, decode = plain } = {}) {
  const ask = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '20', safeSearch: 'moderate', relevanceLanguage: 'es', q: query.slice(0, 120), key: key.trim() });
  const response = await fetcher(`${API}?${ask}`, { signal, credentials: 'omit' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reasons = [data.error?.errors?.[0]?.reason, ...(data.error?.details ?? []).map((item) => item.reason)];
    throw new Error(reasons.map((reason) => REASONS[reason]).find(Boolean) ?? 'YouTube no ha querido buscar. Prueba en un momento');
  }
  return (data.items ?? []).flatMap((item) => (item.id?.videoId ? [{ kind: 'video', id: item.id.videoId, title: decode(item.snippet?.title), by: decode(item.snippet?.channelTitle) }] : []));
}
