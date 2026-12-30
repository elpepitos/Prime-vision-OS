/**
 * Radio en directo, gratis y sin cuenta. La lista de emisoras la mantiene la comunidad
 * de radio-browser.info; el sonido viene de cada emisora. Solo se piden las que emiten
 * con cifrado, porque a las otras Safari no las deja sonar en una página segura.
 */
export const DIRECTORY = 'https://all.api.radio-browser.info';
const MIRRORS = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];

export const GENRES = Object.freeze([
  { id: 'near', name: 'De aquí' },
  { id: 'reggaeton', name: 'Reguetón', tag: 'reggaeton', heard: /^(?:reggaeton|regueton|reggeton|regeton|perreo)$/ },
  { id: 'bachata', name: 'Bachata', tag: 'bachata', heard: /^bachatas?$/ },
  { id: 'merengue', name: 'Merengue', tag: 'merengue', heard: /^(?:merengue|merengues|tipico)$/ },
  { id: 'salsa', name: 'Salsa', tag: 'salsa', heard: /^salsa$/ },
  { id: 'urban', name: 'Urbana', tag: 'urban', heard: /^(?:urbana|dembow|trap)$/ },
  { id: 'hiphop', name: 'Rap', tag: 'hip hop', heard: /^(?:rap|hip ?hop)$/ },
  { id: 'pop', name: 'Pop', tag: 'pop', heard: /^pop$/ },
  { id: 'rock', name: 'Rock', tag: 'rock', heard: /^rock$/ },
  { id: 'electronic', name: 'Electrónica', tag: 'electronic', heard: /^(?:electronica|house|techno|tecno)$/ },
  { id: 'chill', name: 'Relax', tag: 'chillout', heard: /^(?:relax|chill|chillout|relajante|tranquila|suave)$/ },
  { id: 'classical', name: 'Clásica', tag: 'classical', heard: /^clasica$/ },
  { id: 'news', name: 'Noticias', tag: 'news', spanish: true, heard: /^(?:noticias por radio|radio noticias)$/ },
].map(Object.freeze));

export const genreNamed = (clean) => GENRES.find((item) => item.heard?.test(clean)) ?? null;

/** Del huso horario al país, para empezar por las emisoras de cerca. Sin preguntar la ubicación. */
const ZONES = {
  'America/Santo_Domingo': 'DO', 'America/Puerto_Rico': 'PR', 'America/Havana': 'CU', 'America/Bogota': 'CO', 'America/Caracas': 'VE', 'America/Mexico_City': 'MX',
  'America/Panama': 'PA', 'America/Costa_Rica': 'CR', 'America/Guatemala': 'GT', 'America/El_Salvador': 'SV', 'America/Tegucigalpa': 'HN', 'America/Managua': 'NI',
  'America/Guayaquil': 'EC', 'America/Lima': 'PE', 'America/La_Paz': 'BO', 'America/Asuncion': 'PY', 'America/Santiago': 'CL', 'America/Montevideo': 'UY',
  'America/Argentina/Buenos_Aires': 'AR', 'America/Buenos_Aires': 'AR', 'Europe/Madrid': 'ES', 'America/New_York': 'US',
};
export function countryHere(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, language = globalThis.navigator?.language ?? '') {
  return ZONES[zone] ?? /-([A-Z]{2})\b/.exec(language)?.[1] ?? 'ES';
}

const tidy = (name) => String(name).replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').trim().slice(0, 48);

/** De la respuesta del directorio a emisoras que este teléfono puede tocar. */
export function usable(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).flatMap((item) => {
    const url = item.url_resolved || item.url;
    const name = tidy(item.name);
    const key = name.toLowerCase();
    if (!name || !/^https:\/\//.test(url ?? '') || seen.has(key) || !['MP3', 'AAC', 'AAC+'].includes(item.codec) || item.lastcheckok === 0) return [];
    seen.add(key);
    return [{ kind: 'radio', id: String(item.stationuuid), title: name, url }];
  });
}

/** @returns {Promise<{ kind, id, title, url }[]>} */
export async function findStations(genre, { fetcher = (...args) => fetch(...args), signal, country = countryHere(), limit = 40 } = {}) {
  const kind = GENRES.find((item) => item.id === genre) ?? GENRES[0];
  const query = new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: String(limit) });
  if (kind.tag) query.set('tag', kind.tag);
  else query.set('countrycode', country);
  if (kind.spanish) query.set('language', 'spanish');
  let failure = null;
  for (const server of [DIRECTORY, ...MIRRORS]) {
    try {
      const response = await fetcher(`${server}/json/stations/search?${query}`, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error(String(response.status));
      const found = usable(await response.json());
      if (found.length) return found;
      failure = new Error('No hay emisoras de ese estilo ahora mismo');
    } catch (error) {
      if (signal?.aborted) throw error;
      failure = error;
    }
  }
  throw /^No hay/.test(failure?.message ?? '') ? failure : new Error('No he podido traer la lista de emisoras. Comprueba la conexión');
}
