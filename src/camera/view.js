/** Aumentos de cada lente respecto a la principal, como los rotula el iPhone. */
const LENS_FACTOR = { ultra: 0.5 };

/** Los pasos que ofrece la interfaz. */
export const VIEWS = Object.freeze([0.5, 1, 2, 4]);

/** Aumentos reales de lo que se ve: la lente por el zoom. */
export function viewFactor({ lens }, zoom) {
  return Math.round((LENS_FACTOR[lens] ?? 1) * zoom * 100) / 100;
}

export const viewLabel = (factor) => `${String(factor).replace('.', ',')}×`;

/** Qué pasos puede dar esta cámara. Sin ultra gran angular no se ofrece 0,5×. */
export function availableViews(cameras) {
  return cameras.some((camera) => camera.lens === 'ultra') ? VIEWS : VIEWS.slice(1);
}
