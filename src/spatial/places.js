import { angleDelta } from '../sensors/orientation.js';

export const PLACES_KEY = 'pvos.sitios';

const inRange = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const valid = (place) => place && inRange(place.yaw, -360, 720) && inRange(place.pitch, -90, 90) && inRange(place.distance, 0.3, 8) && inRange(place.zoom, 0.3, 3.4);

/**
 * Dónde dejó la persona cada ventana fijada, para que siga ahí otro día.
 *
 * Dentro de una sesión basta el giroscopio. Entre sesiones no: cada vez que se enciende
 * cuenta los grados desde donde se mira. Por eso se guarda el rumbo de la brújula, que es
 * el mismo mañana. Dentro de una casa puede desviarse unos cuantos grados.
 *
 * No sabe en qué sitio está la persona, solo hacia dónde mira: la ventana vuelve a su
 * lugar si se usa la app desde el mismo punto de la habitación.
 *
 * @param north () => Promise<number|null>, rumbo que corresponde al giro 0
 */
export function createPlaces({ storage, north }) {
  let saved = {};
  try {
    const stored = JSON.parse(storage?.getItem(PLACES_KEY) ?? '{}');
    saved = Object.fromEntries(Object.entries(stored ?? {}).filter(([, place]) => valid(place)));
  } catch {
    // Dato dañado: se empieza sin sitios.
  }
  const save = () => {
    try {
      storage?.setItem(PLACES_KEY, JSON.stringify(saved));
    } catch {
      // La ventana sigue fija mientras la app esté abierta.
    }
  };

  /** Pasa el sitio guardado a los grados de esta sesión. */
  const here = (place, base) => ({ ...place, yaw: place.heading === undefined || base === null ? place.yaw : angleDelta(base, place.heading) });

  return {
    get ids() {
      return Object.keys(saved);
    },
    async keep(id, place) {
      saved[id] = { ...place };
      save();
      const base = await north();
      if (base === null || !saved[id]) return;
      saved[id].heading = (((base + saved[id].yaw) % 360) + 360) % 360;
      save();
    },
    forget(id) {
      delete saved[id];
      save();
    },
    /** @returns {Promise<Array<[string, object]>>} cada ventana fijada y su sitio de hoy */
    async recall() {
      if (!Object.keys(saved).length) return [];
      const base = await north();
      return Object.entries(saved).map(([id, place]) => [id, here(place, base)]);
    },
  };
}

/** Media de rumbos: 350° y 10° son 0°, no 180°. */
export function meanHeading(values) {
  if (!values.length) return null;
  const [x, y] = values.reduce(([a, b], deg) => [a + Math.cos((deg * Math.PI) / 180), b + Math.sin((deg * Math.PI) / 180)], [0, 0]);
  // Si se contradicen entre sí, mejor ninguno que uno inventado.
  if (Math.hypot(x, y) / values.length < 0.8) return null;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
