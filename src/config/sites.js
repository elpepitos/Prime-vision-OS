/**
 * Webs que se abren enteras dentro de las gafas. Solo en la app de iPhone: un navegador no deja
 * meter una página ajena dentro de otra, y la app abre cada una en su propia ventana.
 *
 * `width` es el ancho con el que la página cree que se está viendo. `desktop` pide la versión de
 * ordenador, como «Solicitar sitio web para ordenador» en Safari. `plain`: la página solo admite
 * una lista de navegadores y mira el nombre; el motor es el de Safari y con ese se presenta.
 */
export const SITES = Object.freeze([
  { id: 'youtube', name: 'YouTube', icon: 'video', url: 'https://m.youtube.com/', width: 620, find: 'https://m.youtube.com/results?search_query=' },
  { id: 'tiktok', name: 'TikTok', icon: 'short', url: 'https://www.tiktok.com/explore', width: 1000, desktop: true, find: 'https://www.tiktok.com/search?q=' },
  { id: 'whatsapp', name: 'WhatsApp', icon: 'chat', url: 'https://web.whatsapp.com/', width: 940, desktop: true, plain: true },
  { id: 'discord', name: 'Discord', icon: 'headset', url: 'https://discord.com/app', width: 1000, desktop: true },
  { id: 'instagram', name: 'Instagram', icon: 'image', url: 'https://www.instagram.com/', width: 620 },
  { id: 'web', name: 'Internet', icon: 'globe', url: 'https://duckduckgo.com/?kl=xl-es', width: 700, find: 'https://duckduckgo.com/?kl=xl-es&q=' },
]);

export const siteOf = (id) => SITES.find((site) => site.id === id) ?? null;

/** Lo que se dicta: una dirección se abre; lo demás se busca. */
export function addressOf(site, text) {
  const said = text.trim();
  if (site.id === 'web' && /^[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/.test(said)) return `https://${said}`;
  return (site.find ?? siteOf('web').find) + encodeURIComponent(said);
}
