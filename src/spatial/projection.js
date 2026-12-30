import { apply, multiplyMatrix, transpose } from '../core/rotation.js';

const RAD = Math.PI / 180;

/**
 * Campo de visión horizontal del vídeo por lente, en grados. Son valores de
 * fabricante para fotografía, ajustados a vídeo 16:9; el navegador no los da. Si
 * las ventanas resbalan al girar, Ajustes permite corregirlo.
 */
export const LENS_FOV = Object.freeze({ ultra: 102, wide: 64, dual: 64, tele: 36, front: 64, unknown: 64 });

/**
 * Distancia focal en píxeles de pantalla: une ángulos del mundo con la imagen.
 * El vídeo cubre la pantalla, así que manda el lado que se ve entero.
 * @param tune corrección a mano: con más, las ventanas se mueven más al girar
 */
export function focalLength({ width, height, videoWidth = 16, videoHeight = 9, lens = 'wide', zoom = 1, tune = 1, fov: exact = null }) {
  const scale = Math.max(width / videoWidth, height / videoHeight);
  const shownWidth = videoWidth * scale;
  // La app de iPhone lo sabe con exactitud; el navegador, no.
  const fov = exact ?? LENS_FOV[lens] ?? LENS_FOV.unknown;
  return (shownWidth / 2 / Math.tan((fov / 2) * RAD)) * zoom * tune;
}

/** Giro de un objeto colocado a `yaw` grados a la derecha y `pitch` arriba, de cara a ti. */
export function placement(yaw, pitch) {
  const [sy, cy] = [Math.sin(-yaw * RAD), Math.cos(-yaw * RAD)];
  const [sp, cp] = [Math.sin(pitch * RAD), Math.cos(pitch * RAD)];
  return [cy, sy * sp, sy * cp, 0, cp, -sp, -sy, cy * sp, cy * cp];
}

/** Cuánto se inclina una ventana respecto a lo que pediría la óptica: 0 plana, 1 exacta. */
const TILT = 0.5;
/** Distancia desde la que se dibuja cada ventana, en píxeles. Cuanta más, menos deforme. */
const EYE = 1000;

/** Giro más corto que lleva la vista al frente hasta `d`, reducido a `share`. Matriz 3×3. */
function lean(d, share) {
  const angle = Math.acos(Math.max(-1, Math.min(1, -d[2])));
  const sin = Math.hypot(d[0], d[1]);
  if (sin < 1e-6) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // El eje es perpendicular a los dos: (0,0,−1) × d.
  const [kx, ky] = [d[1] / sin, -d[0] / sin];
  const [s, c] = [Math.sin(angle * share), Math.cos(angle * share)];
  const v = 1 - c;
  return [c + kx * kx * v, kx * ky * v, ky * s, kx * ky * v, c + ky * ky * v, -kx * s, -ky * s, kx * s, c];
}

/**
 * De un punto del elemento a la pantalla, como homografía 3×3 por filas.
 *
 * El centro cae exactamente donde está en la habitación. La inclinación se suaviza: con
 * la cámara 0,5× la perspectiva exacta estira tanto lo que queda a un lado que no se lee.
 */
function homography(view, { yaw, pitch, distance = 1, scale = 1 }, focal) {
  const m = multiplyMatrix(view, placement(yaw, pitch));
  const d = apply(m, [0, 0, -1]);
  const ahead = -d[2];
  const depth = Math.max(0.02, ahead);
  const [cx, cy] = [(focal * d[0]) / depth, (-focal * d[1]) / depth];
  const level = multiplyMatrix(transpose(lean(d, 1)), m);
  const r = multiplyMatrix(lean(d, TILT), level);
  const k = scale / distance;
  const [wx, wy] = [(-r[6] * k) / EYE, (r[7] * k) / EYE];
  return { ahead, h: [r[0] * k + cx * wx, -r[1] * k + cx * wy, cx, -r[3] * k + cy * wx, r[4] * k + cy * wy, cy, wx, wy, 1] };
}

/**
 * Matriz CSS que lleva un elemento centrado en pantalla a su sitio en el mundo.
 *
 * La perspectiva va dentro de la matriz y la profundidad que resulta es siempre cero.
 * Es imprescindible: Safari cruza entre sí los elementos hermanos que tienen
 * profundidades distintas, aunque nadie se lo pida, y los corta por la línea de cruce.
 * Con todos en el mismo plano solo manda el orden.
 *
 * @param view matriz mundo → cámara
 * @param distance 1 es tamaño natural; 2, el doble de lejos y la mitad de grande
 * @returns {{ css: string, ahead: number }} `ahead` baja de 0 si queda detrás
 */
export function itemMatrix(view, item, focal) {
  const { h, ahead } = homography(view, item, focal);
  const n = (value) => (Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(9)));
  const css = [n(h[0]), n(h[3]), 0, n(h[6]), n(h[1]), n(h[4]), 0, n(h[7]), 0, 0, 1, 0, n(h[2]), n(h[5]), 0, 1].join(',');
  return { css: `matrix3d(${css})`, ahead };
}

/** Punto de pantalla (desde el centro, y hacia abajo) de una dirección del mundo. */
export function project(view, yaw, pitch, focal) {
  const [cp, sp] = [Math.cos(pitch * RAD), Math.sin(pitch * RAD)];
  const [x, y, z] = apply(view, [Math.sin(yaw * RAD) * cp, sp, -Math.cos(yaw * RAD) * cp]);
  if (z > -0.05) return null;
  return { x: (focal * x) / -z, y: (-focal * y) / -z };
}

/** Dirección del mundo que hay bajo un punto de pantalla. */
export function direction(view, x, y, focal) {
  const [wx, wy, wz] = apply(transpose(view), [x, -y, -focal]);
  const length = Math.hypot(wx, wy, wz);
  return { yaw: Math.atan2(wx, -wz) / RAD, pitch: Math.asin(wy / length) / RAD };
}

/** Punto de pantalla → coordenadas dentro del elemento, desde su centro. */
export function localPoint(view, item, x, y, focal) {
  const { h: [a, b, c, d, e, f, g, i], ahead } = homography(view, item, focal);
  if (ahead <= 0.05) return null;
  // Inversa de la homografía, sin dividir por el determinante: se cancela.
  const lx = (e - f * i) * x + (c * i - b) * y + (b * f - c * e);
  const ly = (f * g - d) * x + (a - c * g) * y + (c * d - a * f);
  const lw = (d * i - e * g) * x + (b * g - a * i) * y + (a * e - b * d);
  return { x: lx / lw, y: ly / lw };
}
