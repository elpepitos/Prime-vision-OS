/**
 * Aplicaciones del escritorio Spatial. Solo está lo que funciona: nada de iconos que abren
 * una disculpa.
 */
export const APPS = Object.freeze([
  {
    id: 'notes',
    name: 'Notas',
    icon: 'note',
    size: { w: 360, h: 250 },
    compact: { w: 380, h: 200 },
    load: () => import('../apps/notes.js'),
  },
  {
    id: 'calculator',
    name: 'Calculadora',
    icon: 'calculator',
    size: { w: 272, h: 372 },
    compact: { w: 420, h: 236 },
    load: () => import('../apps/calculator.js'),
  },
  {
    id: 'system',
    name: 'Sistema',
    icon: 'pulse',
    size: { w: 330, h: 236 },
    load: () => import('../apps/system.js'),
  },
  { id: 'settings', name: 'Ajustes', icon: 'sliders', opensSettings: true },
  {
    id: 'youtube',
    name: 'YouTube',
    icon: 'video',
    size: { w: 428, h: 232 },
    compact: { w: 368, h: 194 },
    load: () => import('../apps/youtube.js'),
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    icon: 'short',
    size: { w: 210, h: 260 },
    compact: { w: 173, h: 194 },
    minWidth: 150,
    load: () => import('../apps/tiktok.js'),
  },
  {
    id: 'spotify',
    name: 'Spotify',
    icon: 'disc',
    size: { w: 400, h: 268 },
    compact: { w: 384, h: 204 },
    load: () => import('../apps/spotify.js'),
  },
  {
    id: 'music',
    name: 'Música',
    icon: 'music',
    size: { w: 380, h: 290 },
    compact: { w: 400, h: 214 },
    load: () => import('../apps/music.js'),
  },
  {
    id: 'cantani',
    name: 'Cantani',
    icon: 'lyrics',
    size: { w: 412, h: 250 },
    compact: { w: 408, h: 208 },
    load: () => import('../apps/cantani.js'),
  },
  {
    id: 'photos',
    name: 'Fotos',
    icon: 'image',
    size: { w: 400, h: 300 },
    compact: { w: 340, h: 212 },
    load: () => import('../apps/photos.js'),
  },
  { id: 'estela', name: 'Estela', icon: 'spark', opensGame: true },
]);

export function getApp(id) {
  return APPS.find((app) => app.id === id) ?? null;
}
