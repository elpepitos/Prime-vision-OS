/**
 * Giros en tres dimensiones. Cuaterniones [x, y, z, w] y matrices 3×3 por filas.
 *
 * Ejes de la cámara: x a la derecha de la pantalla, y hacia arriba, z hacia quien
 * mira. La cámara apunta a −z. El mundo usa los mismos, con y contra la gravedad.
 */
const RAD = Math.PI / 180;
const HALF = Math.SQRT1_2;

export function multiply(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export const conjugate = ([x, y, z, w]) => [-x, -y, -z, w];

export function normalize(q) {
  const length = Math.hypot(...q) || 1;
  return q.map((v) => v / length);
}

/** Camino más corto entre dos giros. `k` de 0 a 1. */
export function slerp(a, b, k) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const target = dot < 0 ? b.map((v) => -v) : b;
  dot = Math.abs(dot);
  if (dot > 0.9995) return normalize(a.map((v, i) => v + (target[i] - v) * k));
  const angle = Math.acos(dot);
  const sin = Math.sin(angle);
  const [ka, kb] = [Math.sin((1 - k) * angle) / sin, Math.sin(k * angle) / sin];
  return a.map((v, i) => v * ka + target[i] * kb);
}

/** Ángulo entre dos giros, en grados. */
export function angleBetween(a, b) {
  const dot = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return (2 * Math.acos(dot)) / RAD;
}

export const aroundY = (degrees) => [0, Math.sin((degrees * RAD) / 2), 0, Math.cos((degrees * RAD) / 2)];

/**
 * Orientación de la cámara trasera a partir de los ángulos del navegador
 * (DeviceOrientation, giros Z-X'-Y'') y del giro de la pantalla.
 */
export function cameraRotation({ alpha, beta, gamma }, screenAngle = 0) {
  const [x, y, z] = [(beta * RAD) / 2, (alpha * RAD) / 2, (-gamma * RAD) / 2];
  const [c1, c2, c3, s1, s2, s3] = [Math.cos(x), Math.cos(y), Math.cos(z), Math.sin(x), Math.sin(y), Math.sin(z)];
  const device = [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3,
  ];
  // La cámara mira por detrás del teléfono y la imagen gira con la pantalla.
  const back = [-HALF, 0, 0, HALF];
  const turn = (-screenAngle * RAD) / 2;
  return multiply(multiply(device, back), [0, 0, Math.sin(turn), Math.cos(turn)]);
}

export function toMatrix([x, y, z, w]) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

export const apply = (m, [x, y, z]) => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];

export const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export function multiplyMatrix(a, b) {
  const out = new Array(9);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6];
  }
  return out;
}

/** Hacia dónde mira la cámara: rumbo a la derecha, elevación e inclinación, en grados. */
export function anglesOf(q) {
  const m = toMatrix(q);
  const forward = [-m[2], -m[5], -m[8]];
  const pitch = Math.asin(Math.max(-1, Math.min(1, forward[1]))) / RAD;
  const yaw = Math.atan2(forward[0], -forward[2]) / RAD;
  // "Arriba" del mundo sobre el plano de la imagen.
  const roll = Math.atan2(m[3], m[4]) / RAD;
  return { yaw, pitch, roll };
}
