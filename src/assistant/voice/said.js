import { clipName } from './lines.js';

export const SAID_KEY = 'pvos.dichas';
/** Cuántas frases atrás se recuerda. Son huellas de sus propias frases, no de lo que tú dices. */
const KEEP = 220;

/**
 * Elige cómo decir algo sin repetirse. Entre las maneras posibles descarta las que ya se
 * han oído hace poco, también en otros días, y saca una al azar de las que quedan. Con
 * todas gastadas, vuelve la que hace más tiempo que no se oye.
 */
export function createSaid({ storage = null, roll = Math.random } = {}) {
  let recent = [];
  try {
    const stored = JSON.parse(storage?.getItem(SAID_KEY) ?? '[]');
    if (Array.isArray(stored)) recent = stored.filter((item) => typeof item === 'string').slice(-KEEP);
  } catch {
    // Dato dañado o sin permiso para leer: se empieza de cero.
  }

  /** @param options una frase o una lista de maneras de decir lo mismo */
  return function pick(options) {
    if (!Array.isArray(options)) return options;
    if (options.length < 2) return options[0];
    const marked = options.map((text) => ({ text, id: clipName(text) }));
    const fresh = marked.filter(({ id }) => !recent.includes(id));
    const chosen = fresh.length
      ? fresh[Math.floor(roll() * fresh.length) % fresh.length]
      : marked.reduce((oldest, item) => (recent.indexOf(item.id) < recent.indexOf(oldest.id) ? item : oldest));
    recent = [...recent.filter((id) => id !== chosen.id), chosen.id].slice(-KEEP);
    try {
      storage?.setItem(SAID_KEY, JSON.stringify(recent));
    } catch {
      // Sin sitio donde guardar, la memoria dura lo que la app abierta.
    }
    return chosen.text;
  };
}
