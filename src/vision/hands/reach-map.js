/**
 * De la punta del dedo al cursor.
 *
 * Con el cursor exactamente en la yema, llegar a un botón de abajo obliga a sacar
 * la palma del encuadre, y sin palma el modelo pierde la mano. Medido: con el
 * dedo por debajo del 80 % de la pantalla la V0.2 no veía la mano nunca.
 *
 * La solución es que el cursor se adelante: arriba va en el dedo y, al bajar, se
 * separa poco a poco hasta tocar el borde inferior cuando el dedo está al 60 %.
 * La curva es suave, sin escalones, y a los lados hace lo mismo en pequeño.
 *
 * reach = 0 desactiva el efecto; 1 lo aplica entero.
 */
const BOTTOM = 0.6;
const SIDE = 0.44;

/**
 * @param x,y posición del dedo en fracción de pantalla; puede salirse de 0 a 1
 * @returns {{ x:number, y:number }} posición del cursor, siempre dentro
 */
export function reachMap(x, y, reach = 1) {
  const bottom = 1 - (1 - BOTTOM) * reach;
  const side = 0.5 - (0.5 - SIDE) * reach;

  // y + a·y² vale y arriba y llega a 1 justo en `bottom`.
  const a = (1 - bottom) / bottom ** 2;
  const down = y <= 0 ? y : y + a * y * y;

  const u = x - 0.5;
  const b = (0.5 / side - 1) / side ** 2;
  const across = 0.5 + u * (1 + b * u * u);

  const limit = (value) => Math.min(1, Math.max(0, value));
  return { x: limit(across), y: limit(down) };
}
