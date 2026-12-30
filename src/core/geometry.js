/**
 * Recorte del vídeo que se ve en pantalla con `object-fit: cover` y zoom digital.
 * El análisis trabaja sobre este recorte, así que mide lo mismo que se ve y sus
 * coordenadas normalizadas son directamente coordenadas de pantalla.
 */
export function visibleSource(videoW, videoH, stageW, stageH, zoom = 1) {
  if (!(videoW > 0 && videoH > 0 && stageW > 0 && stageH > 0)) return null;
  const scale = Math.max(stageW / videoW, stageH / videoH) * Math.max(1, zoom);
  const sw = stageW / scale;
  const sh = stageH / scale;
  return { sx: (videoW - sw) / 2, sy: (videoH - sh) / 2, sw, sh };
}

/**
 * Rectángulo de la interfaz: zona segura menos el margen elegido, más el
 * desplazamiento. El tamaño se divide entre la escala para que al agrandar los
 * elementos sigan pegados a los bordes en lugar de salirse.
 */
export function layoutRect({ width, height, safe, margin, scale, x, y }) {
  const mx = (width * margin) / 100;
  const my = (height * margin) / 100;
  const left = Math.max(safe.left, 0) + mx;
  const top = Math.max(safe.top, 0) + my;
  const usableW = Math.max(120, width - left - Math.max(safe.right, 0) - mx);
  const usableH = Math.max(120, height - top - Math.max(safe.bottom, 0) - my);
  return {
    left: left + x,
    top: top + y,
    width: usableW / scale,
    height: usableH / scale,
    scale,
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
