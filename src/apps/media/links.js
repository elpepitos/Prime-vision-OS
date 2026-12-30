/**
 * De un enlace copiado a algo que un reproductor oficial sabe abrir.
 *
 * Se acepta el texto tal como sale de «Compartir, Copiar enlace», aunque lleve más
 * cosas alrededor. Lo que no se puede abrir se dice, con el motivo.
 */
export const SITES = Object.freeze({
  youtube: { name: 'YouTube', owner: 'Google', home: 'https://m.youtube.com/' },
  tiktok: { name: 'TikTok', owner: 'TikTok', home: 'https://www.tiktok.com/' },
});

const VIDEO = /^[\w-]{11}$/;
const LIST = /^[A-Za-z][\w-]{9,63}$/;
const POST = /^\d{15,21}$/;

function seconds(text) {
  if (!text) return 0;
  if (/^\d+s?$/.test(text)) return parseInt(text, 10);
  const [, h = 0, m = 0, s = 0] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text) ?? [];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function youtube(url) {
  const [first, second] = url.pathname.split('/').filter(Boolean);
  const list = url.searchParams.get('list');
  const id = url.hostname === 'youtu.be' ? first : ['shorts', 'live', 'embed', 'v'].includes(first) ? second : url.searchParams.get('v');
  if (id && VIDEO.test(id)) return { site: 'youtube', kind: 'video', id, start: seconds(url.searchParams.get('t') ?? url.searchParams.get('start')) };
  // Las mezclas (RD…) y «ver más tarde» son de cada cuenta: el reproductor no las abre.
  if (list && /^(?:RD|WL|LL)/.test(list)) return { error: 'Esa lista es privada de tu cuenta y YouTube no deja abrirla aquí. Prueba con una lista pública o con un vídeo' };
  if (list && LIST.test(list)) return { site: 'youtube', kind: 'list', id: list };
  // Los vídeos subidos por un canal son una lista: la misma clave con otra inicial.
  if (first === 'channel' && /^UC[\w-]{22}$/.test(second ?? '')) return { site: 'youtube', kind: 'list', id: `UU${second.slice(2)}` };
  return { error: first?.startsWith('@') ? 'De un canal con @ no puedo sacar la lista. Copia el enlace de un vídeo o de una lista de reproducción' : 'Ese enlace de YouTube no lleva a ningún vídeo' };
}

function tiktok(url) {
  const parts = url.pathname.split('/').filter(Boolean);
  const at = parts.findIndex((part) => ['video', 'photo', 'v1', 'v2'].includes(part));
  const id = parts[at + 1];
  if (at >= 0 && POST.test(id ?? '')) return { site: 'tiktok', kind: 'video', id };
  if (parts.length === 1 && /^@[\w.]{2,24}$/.test(parts[0])) return { site: 'tiktok', kind: 'profile', id: parts[0], title: parts[0] };
  // El enlace corto del botón Compartir: TikTok dice a qué vídeo lleva.
  if (['vm.tiktok.com', 'vt.tiktok.com'].includes(url.hostname) && parts[0]) return { site: 'tiktok', kind: 'short', url: `https://${url.hostname}/${parts[0]}/` };
  if (parts[0] === 't' && parts[1]) return { site: 'tiktok', kind: 'short', url: `https://www.tiktok.com/t/${parts[1]}/` };
  return { error: 'Ese enlace de TikTok no lleva a un vídeo. Usa Compartir y Copiar enlace desde el propio vídeo' };
}

/**
 * @param site la ventana desde la que se pega: en la de TikTok vale también un @usuario
 * @returns {{ site, kind, id?, url?, start? } | { error: string }}
 */
export function parseLink(text, site = null) {
  const user = site === 'tiktok' && /^\s*(@[\w.]{2,24})\s*$/.exec(String(text ?? ''));
  if (user) return { site: 'tiktok', kind: 'profile', id: user[1], title: user[1] };
  const found = /(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be|tiktok\.com)\/[^\s"'<>]*/i.exec(String(text ?? ''));
  if (!found) return { error: 'Eso no es un enlace de YouTube ni de TikTok' };
  let url;
  try {
    url = new URL(/^https?:/i.test(found[0]) ? found[0] : `https://${found[0]}`);
  } catch {
    return { error: 'Ese enlace está incompleto' };
  }
  return /tiktok\.com$/.test(url.hostname) ? tiktok(url) : youtube(url);
}

/** A qué vídeo lleva un enlace corto. Es la única petición que la app hace a TikTok. */
export async function expandShort(url, { fetcher = (...args) => fetch(...args), signal } = {}) {
  const response = await fetcher(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('TikTok no reconoce ese enlace');
  const data = await response.json();
  const id = String(data.embed_product_id ?? /player\/v1\/(\d+)/.exec(data.html ?? '')?.[1] ?? '');
  if (!POST.test(id)) throw new Error('TikTok no reconoce ese enlace');
  return { site: 'tiktok', kind: 'video', id, title: typeof data.title === 'string' ? data.title.slice(0, 90) : '' };
}
