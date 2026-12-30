/**
 * Análisis de imagen clásico, sin modelos de IA. Funciones puras: entran
 * píxeles, salen números. Corre igual en el worker, en la página y en las pruebas.
 *
 * Qué mide: luz, contraste, detalle, color central, desplazamiento de la cámara
 * y zonas donde algo se mueve por su cuenta.
 * Qué NO hace: reconocer personas u objetos, ni calcular distancias.
 */
export const HISTOGRAM_BINS = 32;
export const CELL = 10;

export function toLuma(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j += 1) {
    out[j] = (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) >> 8;
  }
  return out;
}

export function lightStats(luma) {
  const counts = new Uint32Array(256);
  for (let i = 0; i < luma.length; i += 1) counts[luma[i]] += 1;

  let sum = 0;
  let squares = 0;
  for (let v = 0; v < 256; v += 1) {
    sum += v * counts[v];
    squares += v * v * counts[v];
  }
  const n = luma.length;
  const mean = sum / n;
  const deviation = Math.sqrt(Math.max(0, squares / n - mean * mean));

  const histogram = new Array(HISTOGRAM_BINS).fill(0);
  const width = 256 / HISTOGRAM_BINS;
  for (let v = 0; v < 256; v += 1) histogram[Math.floor(v / width)] += counts[v];
  const peak = Math.max(...histogram, 1);

  return {
    mean: mean / 255,
    // La desviación máxima posible es 127,5: mitad negro, mitad blanco.
    contrast: Math.min(1, deviation / 127.5),
    histogram: histogram.map((count) => count / peak),
    clippedDark: counts.slice(0, 6).reduce((a, b) => a + b, 0) / n,
    clippedLight: counts.slice(250).reduce((a, b) => a + b, 0) / n,
  };
}

/** Varianza del laplaciano. Alta con bordes nítidos, baja con desenfoque o paredes lisas. */
export function detail(luma, w, h) {
  let sum = 0;
  let squares = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const v = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w];
      sum += v;
      squares += v * v;
      n += 1;
    }
  }
  const mean = sum / n;
  return squares / n - mean * mean;
}

/** Color medio del cuadro central (12 % de la altura). */
export function centerColor(rgba, w, h) {
  const half = Math.max(1, Math.round(h * 0.06));
  const cx = w >> 1;
  const cy = h >> 1;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = cy - half; y <= cy + half; y += 1) {
    for (let x = cx - half; x <= cx + half; x += 1) {
      const i = (y * w + x) * 4;
      r += rgba[i];
      g += rgba[i + 1];
      b += rgba[i + 2];
      n += 1;
    }
  }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}

export function colorName({ r, g, b }) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 510;
  const chroma = max - min;
  const saturation = chroma === 0 ? 0 : chroma / (255 * (1 - Math.abs(2 * light - 1)) || 1);
  if (light < 0.12) return 'Negro';
  if (light > 0.92) return 'Blanco';
  if (chroma < 22 || saturation < 0.12) return light < 0.4 ? 'Gris oscuro' : light < 0.72 ? 'Gris' : 'Gris claro';

  let hue;
  if (max === r) hue = ((g - b) / chroma + 6) % 6;
  else if (max === g) hue = (b - r) / chroma + 2;
  else hue = (r - g) / chroma + 4;
  hue *= 60;

  if (hue >= 15 && hue < 45 && light < 0.42) return 'Marrón';
  if (hue < 15 || hue >= 345) return 'Rojo';
  if (hue < 45) return 'Naranja';
  if (hue < 70) return 'Amarillo';
  if (hue < 165) return 'Verde';
  if (hue < 200) return 'Cian';
  if (hue < 255) return 'Azul';
  if (hue < 290) return 'Violeta';
  return 'Rosa';
}

export function projections(luma, w, h) {
  const cols = new Float32Array(w);
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const v = luma[y * w + x];
      cols[x] += v;
      rows[y] += v;
    }
  }
  const center = (values, length) => {
    let mean = 0;
    for (const v of values) mean += v;
    mean /= values.length;
    for (let i = 0; i < values.length; i += 1) values[i] = (values[i] - mean) / length;
    return values;
  };
  return { cols: center(cols, h), rows: center(rows, w) };
}

function bestShift(previous, current, max) {
  let best = 0;
  let bestCost = Infinity;
  for (let s = -max; s <= max; s += 1) {
    const from = Math.max(0, s);
    const to = Math.min(current.length, current.length + s);
    let cost = 0;
    for (let i = from; i < to; i += 1) cost += Math.abs(current[i] - previous[i - s]);
    // Un empujón mínimo hacia "quieto" evita saltos en imágenes sin textura.
    cost = cost / (to - from) + Math.abs(s) * 0.01;
    if (cost < bestCost) {
      bestCost = cost;
      best = s;
    }
  }
  return best;
}

/** Cuánto se ha desplazado toda la escena, en píxeles de análisis. */
export function sceneShift(previous, current, max = 14) {
  return {
    dx: bestShift(previous.cols, current.cols, max),
    dy: bestShift(previous.rows, current.rows, Math.min(max, Math.floor(current.rows.length / 4))),
  };
}

/**
 * Rejilla de celdas que cambian después de descontar el movimiento de la cámara
 * y los cambios globales de exposición.
 */
export function motionGrid(previous, current, w, h, shift, { threshold = 22, ratio = 0.3 } = {}) {
  const cols = Math.floor(w / CELL);
  const rows = Math.floor(h / CELL);
  const { dx, dy } = shift;
  const x0 = Math.max(0, dx);
  const x1 = Math.min(w, w + dx);
  const y0 = Math.max(0, dy);
  const y1 = Math.min(h, h + dy);

  let bias = 0;
  let n = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      bias += current[y * w + x] - previous[(y - dy) * w + (x - dx)];
      n += 1;
    }
  }
  bias = n ? bias / n : 0;

  const counts = new Uint16Array(cols * rows);
  for (let y = y0; y < Math.min(y1, rows * CELL); y += 1) {
    const row = Math.floor(y / CELL) * cols;
    for (let x = x0; x < Math.min(x1, cols * CELL); x += 1) {
      const diff = current[y * w + x] - previous[(y - dy) * w + (x - dx)] - bias;
      if (diff > threshold || diff < -threshold) counts[row + Math.floor(x / CELL)] += 1;
    }
  }

  const active = new Uint8Array(cols * rows);
  let total = 0;
  const needed = CELL * CELL * ratio;
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i] >= needed) {
      active[i] = 1;
      total += 1;
    }
  }
  return { cols, rows, active, energy: total / active.length };
}

/**
 * Celdas activas en las dos rejillas. Al comparar con un solo fotograma, un
 * objeto marca donde está y donde estaba; exigir que también difiera del
 * anterior deja solo la posición actual.
 */
export function bothActive(a, b) {
  const active = new Uint8Array(a.active.length);
  for (let i = 0; i < active.length; i += 1) active[i] = a.active[i] & b.active[i];
  return { cols: a.cols, rows: a.rows, active };
}

/** Agrupa celdas vecinas. Devuelve rectángulos normalizados de 0 a 1. */
export function regions({ cols, rows, active }, { minCells = 2, limit = 3 } = {}) {
  const seen = new Uint8Array(active.length);
  const found = [];
  for (let start = 0; start < active.length; start += 1) {
    if (!active[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    let cells = 0;
    let minX = cols;
    let minY = rows;
    let maxX = 0;
    let maxY = 0;
    while (queue.length) {
      const index = queue.pop();
      const x = index % cols;
      const y = (index - x) / cols;
      cells += 1;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(cols - 1, x + 1); nx += 1) {
          const next = ny * cols + nx;
          if (active[next] && !seen[next]) {
            seen[next] = 1;
            queue.push(next);
          }
        }
      }
    }
    if (cells >= minCells) {
      found.push({
        x: minX / cols,
        y: minY / rows,
        w: (maxX - minX + 1) / cols,
        h: (maxY - minY + 1) / rows,
        share: cells / active.length,
      });
    }
  }
  return found.sort((a, b) => b.share - a.share).slice(0, limit);
}

/**
 * Analizador con memoria de los dos fotogramas anteriores.
 * Si la cámara se mueve deprisa o cambia casi toda la imagen, no declara zonas
 * en movimiento: en ese caso la diferencia no significa nada.
 */
export function createAnalyzer() {
  let history = [];
  let size = '';

  function measureMotion(luma, projection, w, h) {
    const [last, older] = history;
    if (!last) return { status: 'first', energy: null, regions: [], shift: { x: 0, y: 0 } };

    const shift = sceneShift(last.projection, projection);
    const grid = motionGrid(last.luma, luma, w, h, shift);
    const normalized = { x: shift.dx / w, y: shift.dy / h };
    if (Math.hypot(shift.dx, shift.dy) > 6 || grid.energy > 0.55) {
      return { status: 'camera', energy: grid.energy, regions: [], shift: normalized };
    }
    const current = older
      ? bothActive(grid, motionGrid(older.luma, luma, w, h, sceneShift(older.projection, projection)))
      : grid;
    return { status: 'ok', energy: grid.energy, regions: regions(current), shift: normalized };
  }

  return {
    reset() {
      history = [];
    },

    analyze(rgba, w, h) {
      if (rgba.length !== w * h * 4) throw new Error('Tamaño de imagen incorrecto');
      if (size !== `${w}x${h}`) {
        history = [];
        size = `${w}x${h}`;
      }
      const luma = toLuma(rgba, new Uint8Array(w * h));
      const projection = projections(luma, w, h);
      const color = centerColor(rgba, w, h);
      const motion = measureMotion(luma, projection, w, h);
      history = [{ luma, projection }, ...history].slice(0, 2);
      return {
        light: lightStats(luma),
        detail: detail(luma, w, h),
        color: { ...color, name: colorName(color) },
        motion,
      };
    },
  };
}
