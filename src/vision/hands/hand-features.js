/**
 * Medidas de una mano a partir de sus 21 puntos. Funciones puras.
 *
 * `points` en píxeles de pantalla (la pantalla no es cuadrada: normalizados
 * darían distancias falsas). `world` en metros, con origen en la propia mano.
 *
 * Los umbrales salen de medir manos reales con el modelo, no de suposiciones:
 *  - Con los dedos tocándose la separación NO es cero. El modelo marca el centro
 *    de la uña, no la yema: en contacto se miden hasta 0,2 palmas.
 *  - Dedo estirado: su punta queda a más de 1,5 veces la distancia nudillo-muñeca.
 *  - Dedo recogido: a menos de 1.
 *  - Palma relajada: el pulgar queda a 0,83 palmas del meñique; con el pulgar
 *    metido, a 0,66 como mucho.
 */
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const deep = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

const FINGERS = [[8, 5], [12, 9], [16, 13], [20, 17]];

/** Tamaño de la mano en píxeles. Con la palma de canto, el ancho corrige. */
export function handSize(points) {
  return Math.max(flat(points[0], points[9]), flat(points[5], points[17]) * 1.25, 1e-6);
}

/**
 * Largo de la palma en píxeles, se vea de cara, de canto o apuntando hacia delante.
 *
 * Desde el visor la mano se ve casi de punta y su silueta encoge a la mitad: medida así,
 * unos dedos juntos parecían separados. La postura en metros dice cuánto mide de verdad, y
 * comparar las dos nubes de puntos dice a cuántos píxeles equivale.
 */
export function palmLength(points, world) {
  if (!world) return handSize(points);
  const mean = (list, key) => list.reduce((sum, p) => sum + p[key], 0) / list.length;
  const [px, py, wx, wy] = [mean(points, 'x'), mean(points, 'y'), mean(world, 'x'), mean(world, 'y')];
  let seen = 0;
  let real = 0;
  for (let i = 0; i < points.length; i += 1) {
    seen += (points[i].x - px) ** 2 + (points[i].y - py) ** 2;
    real += (world[i].x - wx) ** 2 + (world[i].y - wy) ** 2;
  }
  if (real < 1e-9) return handSize(points);
  return Math.max(1e-6, Math.sqrt(seen / real) * deep(world[0], world[9]));
}

/** Los dos nudillos junto al índice. No se mueven al abrir o cerrar los dedos. */
export function knuckles(points) {
  return { x: (points[5].x + points[9].x) / 2, y: (points[5].y + points[9].y) / 2 };
}

/**
 * Separación entre pulgar e índice, en palmas, por dos caminos: sobre la imagen
 * y en el espacio. Ninguno es fiable solo. La imagen engaña cuando un dedo pasa
 * por delante del otro; la profundidad estimada tiembla más.
 */
export function pinchGap(points, world = null) {
  const image = flat(points[4], points[8]) / palmLength(points, world);
  const space = world ? deep(world[4], world[8]) / Math.max(1e-6, deep(world[0], world[9])) : image;
  return { image, space };
}

/** @param mix peso de la medida sobre la imagen; lo ajusta la calibración */
export function pinchRatio(points, world = null, mix = 1) {
  const gap = pinchGap(points, world);
  return gap.image * mix + gap.space * (1 - mix);
}

/** Cuánto se estira cada dedo, de índice a meñique. */
export function fingerReach(world) {
  return FINGERS.map(([tip, base]) => deep(world[tip], world[0]) / Math.max(1e-6, deep(world[base], world[0])));
}

/**
 * Postura general: "point", "palm", "fist" u "other". Ante la duda, "other": un
 * gesto que no se reconoce molesta menos que uno que se dispara solo.
 */
export function handPose(world) {
  if (!world) return 'other';
  const [index, middle, ring, little] = fingerReach(world);
  const palm = Math.max(1e-6, deep(world[0], world[9]));
  const thumbOut = deep(world[4], world[17]) / palm;
  const indexCurl = deep(world[8], world[5]) / palm;

  if (index > 1.5 && middle > 1.5 && ring > 1.45 && little > 1.4 && thumbOut > 0.74) return 'palm';
  if (index < 1 && middle < 1 && ring < 1 && little < 1 && indexCurl < 0.42) return 'fist';
  if (index > 1.4) return 'point';
  return 'other';
}

const FRONT = [0.55, 1];

/** Estirados o recogidos, medidos sobre la imagen. Solo vale si la palma o el dorso miran a la cámara. */
function flatFingers(points) {
  const palm = Math.max(1e-6, flat(points[0], points[9]));
  const width = flat(points[5], points[17]) / palm;
  if (width < FRONT[0] || width > FRONT[1]) return null;
  const reach = FINGERS.map(([tip, base]) => flat(points[tip], points[0]) / Math.max(1e-6, flat(points[base], points[0])));
  return { reach, thumbOut: flat(points[4], points[17]) / palm, curl: flat(points[8], points[5]) / palm };
}

/**
 * La postura sin profundidad: el reconocedor del iPhone da puntos planos. En la imagen el
 * pulgar se ve más cerca del meñique de lo que está (0,60 en palmas abiertas; 0,46 como mucho
 * con el pulgar metido).
 */
export function flatPose(points) {
  const hand = flatFingers(points);
  if (!hand) return 'other';
  const [index, middle, ring, little] = hand.reach;
  if (index > 1.5 && middle > 1.5 && ring > 1.45 && little > 1.4 && hand.thumbOut > 0.55) return 'palm';
  if (isFlatFist(points)) return 'fist';
  return index > 1.4 ? 'point' : 'other';
}

/** Puño visto en la imagen. Una pinza desde la cabeza llega a 0,99 en el índice; un puño, a 0,71. */
export function isFlatFist(points) {
  const hand = flatFingers(points);
  if (!hand) return false;
  const [index, middle, ring, little] = hand.reach;
  return index < 0.86 && middle < 1 && ring < 1 && little < 1 && hand.curl < 0.42;
}

/**
 * ¿Los dedos están separados en el espacio aunque en la imagen parezcan juntos? Pasa cuando
 * uno cruza por delante del otro y cuando la mano descansa a medio cerrar. La profundidad
 * estimada no sirve para medir una pinza, pero sí para descartar la que no puede ser; y si en
 * la imagen se tocan de verdad, manda la imagen.
 */
export function isApart(image, world) {
  if (!world) return false;
  const space = deep(world[4], world[8]) / Math.max(1e-6, deep(world[0], world[9]));
  return space > 1.1 || (image > 0.22 && space > 0.5);
}

/** Hacia dónde mira el dorso, para saber si la mano se está dando la vuelta. */
export function facing(world) {
  const from = (p) => [p.x - world[0].x, p.y - world[0].y, p.z - world[0].z];
  const [a, b] = [from(world[5]), from(world[17])];
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = Math.hypot(...n) || 1;
  return n.map((value) => value / length);
}

/**
 * Puño de verdad: los cuatro dedos recogidos. Con solo el índice recogido no basta, porque
 * vista desde la cabeza así es una pinza corriente.
 */
export function isFist(world) {
  if (!world) return false;
  const [, middle, ring, little] = fingerReach(world);
  return middle < 1.05 && ring < 1.05 && little < 1.05 && !canPinch(world);
}

/**
 * Al cerrar el puño el índice también pasa junto al pulgar. Si está recogido
 * contra la palma no es una pinza.
 */
export function canPinch(world) {
  if (!world) return true;
  const palm = Math.max(1e-6, deep(world[0], world[9]));
  return deep(world[8], world[5]) / palm > 0.42;
}
