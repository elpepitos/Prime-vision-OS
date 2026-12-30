/**
 * Lo que ocupan la isla de arriba y los controles de abajo, con su aire. En una
 * pantalla baja (Safari con sus barras) la isla baja junto a los controles.
 */
const LOW = 330;
const ISLAND = 58;
export const CONTROLS_PX = 84;

/** Franja libre entre las dos: ahí se abre todo. */
export function room({ width, height }) {
  const top = height < LOW ? 10 : ISLAND;
  const free = height - top - CONTROLS_PX;
  return { width: width * 0.94, height: free, cx: width / 2, cy: top + free / 2 };
}
