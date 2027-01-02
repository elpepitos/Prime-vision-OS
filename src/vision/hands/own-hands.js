/**
 * Solo las manos de quien lleva las gafas.
 *
 * No se reconoce a nadie: se mira dónde puede estar una mano propia. El brazo no llega a más de
 * 85 cm de los ojos y sale de abajo o de un lado; una palma más pequeña, o que cuelga con los
 * dedos hacia abajo, es de otra persona o de una pantalla. El lado no sirve de pista: el
 * reconocedor confunde izquierda y derecha en una de cada tres.
 *
 * La app de iPhone aplica la misma regla antes de dibujar nada (`HandFinder.mine`). Esto es para
 * la versión anterior de la app, que no la trae.
 */

/** Una palma de 9,5 cm a un metro, en anchos de imagen, con la cámara 0,5×. */
const METER = 0.0358;
/** Lecturas seguidas pareciendo de otro antes de soltar una mano que ya se seguía. */
const PATIENCE = 6;

const far = (a, b, tall) => Math.hypot(a.x - b.x, (a.y - b.y) * tall);

/** La palma, en anchos de imagen, y cuánto queda la muñeca por debajo de los nudillos (1, recta; -1, colgando). */
export function palmOf(points, tall) {
  const size = Math.max(0.005, far(points[0], points[9], tall), far(points[5], points[17], tall) * 1.25);
  return { size, rise: ((points[0].y - points[9].y) * tall) / size, x: points[9].x, y: points[9].y * tall };
}

/**
 * @param meter lo que mide una palma a un metro
 * @param known ya se seguía: se le perdona más, para no soltarla al estirar el brazo
 * @param other la otra mano, ya dada por propia, o null
 */
export function isOwn(palm, { meter, known = false, other = null }) {
  if (palm.size < meter / (known ? 1.1 : 0.85) || palm.size > meter / 0.06) return false;
  if (palm.rise < (known ? -0.85 : -0.5)) return false;
  return !other || palm.size > other.size * (known ? 0.3 : 0.4);
}

/** @param getView () => { width, height, view } con `view` en aumentos: 0,5, 1, 2… */
export function createOwnHands({ enabled = () => true, getView }) {
  let kept = [];

  return {
    /** @param hands [{ points }] en fracción de pantalla */
    filter(hands) {
      const { width, height, view } = getView();
      if (!enabled() || height > width || !hands.length) {
        if (!hands.length) kept = [];
        return hands;
      }
      const tall = height / width;
      const meter = METER * (view / 0.5);
      const next = [];
      const mine = hands
        .map((hand) => ({ hand, palm: palmOf(hand.points, tall) }))
        .sort((a, b) => b.palm.size - a.palm.size)
        .filter(({ palm }) => {
          const before = kept.find((item) => Math.hypot(item.palm.x - palm.x, item.palm.y - palm.y) < 1.4 * Math.max(item.palm.size, palm.size));
          const own = isOwn(palm, { meter, known: Boolean(before), other: next[0]?.palm ?? null });
          const strange = own ? 0 : (before?.strange ?? PATIENCE) + 1;
          if (strange >= PATIENCE) return false;
          next.push({ palm, strange });
          return true;
        })
        .map(({ hand }) => hand);
      kept = next;
      // En el orden en que llegaron: quien sigue las manos cuenta con él.
      return hands.filter((hand) => mine.includes(hand));
    },
  };
}
