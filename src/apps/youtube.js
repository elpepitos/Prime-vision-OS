import { mountMedia } from './media/window.js';

/** YouTube con su reproductor oficial, en la variante sin seguimiento. */
export const mount = (host, context) => mountMedia('youtube', host, context);
