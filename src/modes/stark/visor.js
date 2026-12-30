import { phase, pitchMarks, tapeLabel, tapeMarks, wrapDegrees } from './gauges.js';

const RAD = Math.PI / 180;
const TONES = Object.freeze({
  base: '92,214,255',
  ice: '224,247,255',
  deep: '22,104,255',
  warn: '255,198,92',
  ok: '127,240,184',
});
const INK = '2,9,24';
export const arcRadius = (width, height) => Math.min(height * 0.4, width * 0.185);
export const radarRadius = (height) => Math.min(46, height * 0.13);

/**
 * El visor de Stark: todo se dibuja en un lienzo, alrededor de lo que miras.
 *
 * Diseño propio. Dos arcos abrazan el centro (luz a la izquierda, sonido a la derecha),
 * una ceja curva cuenta el giro, y las líneas de inclinación siguen a la habitación.
 *
 * Regla, igual que antes: cada pieza mide algo y lo lleva escrito. Sin dato, no se
 * dibuja. `draw` devuelve lo que ha pintado, y una prueba lo comprueba.
 */
export function createVisor(canvas) {
  const ctx = canvas.getContext('2d');
  let glow = true;
  let size = 1;
  let pieces = [];
  /** De 1 a 0 cuando los rótulos de los lados dejan sitio a la letra de una canción. */
  let labels = 1;
  let card = null;

  const color = (tone, alpha = 1) => `rgba(${TONES[tone]},${alpha})`;
  const note = (id, label, value) => pieces.push({ id, label, value: String(value) });

  /** Borde oscuro para leerse sobre una pared blanca, halo y trazo. */
  function line(path, { width = 1.5, tone = 'base', alpha = 1 } = {}) {
    ctx.lineWidth = width + 2.4;
    ctx.strokeStyle = `rgba(${INK},${0.42 * alpha})`;
    ctx.stroke(path);
    if (glow) {
      ctx.lineWidth = width + 11;
      ctx.strokeStyle = color(tone === 'ice' || tone === 'base' ? 'deep' : tone, 0.17 * alpha);
      ctx.stroke(path);
      ctx.lineWidth = width + 5;
      ctx.strokeStyle = color(tone === 'ice' ? 'base' : tone, 0.24 * alpha);
      ctx.stroke(path);
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color(tone, alpha);
    ctx.stroke(path);
  }

  function arc(cx, cy, r, from, to) {
    const path = new Path2D();
    path.arc(cx, cy, Math.max(0.1, r), from * RAD, to * RAD);
    return path;
  }

  function segment(x1, y1, x2, y2) {
    const path = new Path2D();
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
    return path;
  }

  function text(value, x, y, { px = 13, weight = 600, tone = 'ice', align = 'left', alpha = 1, typed = 1 } = {}) {
    const shown = typed >= 1 ? value : value.slice(0, Math.ceil(value.length * typed));
    if (!shown || alpha <= 0.01) return;
    ctx.font = `${weight} ${px * size}px Saira, system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = `rgba(${INK},${0.62 * alpha})`;
    ctx.strokeText(shown, x, y);
    ctx.fillStyle = color(tone, alpha);
    ctx.fillText(shown, x, y);
  }

  /** Nombre pequeño encima, valor grande debajo. */
  function reading(name, value, x, y, { align = 'left', tone = 'ice', typed = 1 } = {}) {
    text(name, x, y - 9 * size, { px: 12.5, weight: 500, tone: 'base', align, typed });
    text(value, x, y + 8 * size, { px: 16.5, weight: 650, tone, align, typed });
  }

  // ------------------------------------------------------------------ piezas

  /** Rodea el punto de mira. Se cierra a la vez que tus dedos. */
  function iris({ cx, cy }, { closing, pinching, colorAt, pose, watching, looking, puzzled, preparing }, boot) {
    const p = phase('iris', boot);
    if (p <= 0) return;
    const r = (64 - 20 * p) * (1 - closing * 0.24);
    const tilt = pose ? pose.roll : 0;
    const open = 38 - closing * 34;
    for (const start of [-90, 30, 150]) {
      line(arc(cx, cy, r, start + tilt + open / 2, start + tilt + 120 - open / 2), { width: pinching ? 3 : 2, tone: pinching ? 'ok' : 'base', alpha: 0.95 * p });
    }
    if (boot < 700) {
      // Al ponérselo, una onda sale del centro.
      const wave = boot / 700;
      line(arc(cx, cy, 40 + wave * 260, 0, 360), { width: 2.5 * (1 - wave) + 0.4, alpha: (1 - wave) * 0.8 });
    }
    if (watching > 0) line(arc(cx, cy, 55, -90, -90 + 360 * watching), { width: 3.2, tone: 'ice', alpha: 0.95 });
    const words = puzzled ? 'No lo reconozco' : preparing ? 'Preparando la vista' : looking || watching > 0.5 ? 'Mirando' : null;
    if (words) {
      text(words, cx, cy + 55 + 14 * size, { px: 15, weight: 650, align: 'center', tone: puzzled ? 'warn' : 'ice' });
      note('look', 'Lo que miras', words);
    } else if (colorAt) {
      const typed = phase('words', boot);
      const y = cy + 44 + 20 * size;
      ctx.font = `650 ${15 * size}px Saira, system-ui, sans-serif`;
      const wide = ctx.measureText(colorAt.name).width;
      ctx.beginPath();
      ctx.arc(cx - wide / 2 - 5, y, 6 * size * typed, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${colorAt.r},${colorAt.g},${colorAt.b})`;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = color('ice', 0.95 * typed);
      ctx.stroke();
      text(colorAt.name, cx + 7, y, { px: 15, weight: 650, align: 'center', typed });
      note('color', 'Color en el centro', colorAt.name);
    }
    note('iris', 'Pinza', pinching ? 'cerrada' : `${Math.round(closing * 100)} %`);
  }

  /** Cristal tras los medidores: una franja azul que los separa de la habitación. */
  function band(path, width, alpha) {
    ctx.lineCap = 'butt';
    ctx.lineWidth = width;
    ctx.strokeStyle = `rgba(6,40,104,${0.42 * alpha})`;
    ctx.stroke(path);
    ctx.lineCap = 'round';
  }

  /** Barras hacia fuera sobre un arco. `values` va de abajo arriba. */
  function bars({ cx, cy, R }, side, values, p, { tone, long = 25, base = 2.5 }) {
    const spread = 46;
    const step = (2 * spread) / (values.length - 1);
    const thick = Math.max(2, (R * step * RAD) * 0.56);
    const middle = side < 0 ? 180 : 0;
    band(arc(cx, cy, R + 6 + (base + long) / 2, middle - (spread + 2) * p, middle + (spread + 2) * p), base + long + 8, p);
    const lit = new Path2D();
    values.forEach((value, i) => {
      const from = -spread + i * step;
      // Se despliega desde el centro del arco hacia las puntas.
      if (Math.abs(from) > spread * p + 0.01) return;
      // De abajo arriba en los dos lados.
      const a = (side < 0 ? 180 - spread + i * step : spread - i * step) * RAD;
      const reach = R + 6 + (base + value * long) * p;
      lit.moveTo(cx + Math.cos(a) * (R + 6), cy + Math.sin(a) * (R + 6));
      lit.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
    });
    ctx.lineCap = 'butt';
    ctx.lineWidth = thick + 1.6;
    ctx.strokeStyle = `rgba(${INK},.34)`;
    ctx.stroke(lit);
    if (glow) {
      ctx.lineWidth = thick + 5;
      ctx.strokeStyle = color('deep', 0.2);
      ctx.stroke(lit);
    }
    ctx.lineWidth = thick;
    ctx.strokeStyle = color(tone, 0.92);
    ctx.stroke(lit);
    ctx.lineCap = 'round';
    line(arc(cx, cy, R, middle - spread * p - 2, middle + spread * p + 2), { width: 3, tone: 'ice', alpha: 0.95 * p });
  }

  /** Izquierda: cuánta imagen hay de cada claridad, de negro (abajo) a blanco (arriba). */
  function lightArc(at, light, boot) {
    const p = phase('arcs', boot);
    if (!light || p <= 0) return;
    const { cx, cy, R } = at;
    bars(at, -1, light.histogram, p, { tone: light.low ? 'warn' : 'base' });
    // La muesca marca la media.
    const a = (180 - (46 - light.mean * 92)) * RAD;
    const mark = new Path2D();
    const [x, y] = [cx + Math.cos(a) * (R - 5), cy + Math.sin(a) * (R - 5)];
    mark.moveTo(x, y);
    mark.lineTo(x - Math.cos(a - 0.5) * 9, y - Math.sin(a - 0.5) * 9);
    mark.lineTo(x - Math.cos(a + 0.5) * 9, y - Math.sin(a + 0.5) * 9);
    mark.closePath();
    ctx.fillStyle = color(light.low ? 'warn' : 'ice', p);
    ctx.fill(mark);
    reading('Luz', light.name, cx - R - 42, cy, { align: 'right', tone: light.low ? 'warn' : 'ice', typed: phase('words', boot) * labels });
    note('light', 'Luz', light.name);
  }

  /** Derecha: lo que entra por el micrófono, desde el centro hacia las puntas. */
  function soundArc(at, sound, boot) {
    const p = phase('arcs', boot);
    if (!sound || p <= 0) return;
    if (sound.trail) {
      const half = sound.trail.slice(0, 16);
      bars(at, 1, [...[...half].reverse(), ...half], p, { tone: sound.speaking ? 'warn' : 'base', long: 34, base: 2 });
    }
    reading(sound.title, sound.text, at.cx + at.R + 46, at.cy, { typed: phase('words', boot) * labels });
    note('sound', sound.title, sound.text);
  }

  /** La ceja: cuánto has girado. Cada grado cae sobre lo que hay en esa dirección. */
  function tape({ cx, width, top, clear }, { pose, focal, north, yawName }, boot) {
    const p = phase('tape', boot);
    if (!pose || p <= 0) return;
    const reach = width * 0.4;
    const curve = width * 1.02;
    const fall = (x) => curve - Math.sqrt(curve * curve - x * x);
    const normal = (x) => [-x / curve, Math.sqrt(1 - (x / curve) ** 2)];
    const outline = new Path2D();
    for (const side of [-1, 1]) {
      for (let x = clear; x <= Math.max(clear, reach * p); x += 12) {
        const [px, py] = [cx + side * x, top + fall(x)];
        if (x === clear) outline.moveTo(px, py);
        else outline.lineTo(px, py);
      }
    }
    ctx.save();
    ctx.translate(0, 9);
    band(outline, 18, p);
    ctx.restore();
    line(outline, { width: 2.4, tone: 'ice', alpha: 0.95 });
    const [small, big] = [new Path2D(), new Path2D()];
    for (const mark of tapeMarks({ yaw: pose.yaw, focal, reach: reach * p, zero: north ?? 0 })) {
      const far = Math.abs(mark.x);
      if (far < clear + 4) continue;
      const [nx, ny] = normal(mark.x);
      const [px, py] = [cx + mark.x, top + fall(far) + 5];
      const long = mark.label ? 11 : 5;
      const path = mark.label ? big : small;
      path.moveTo(px, py);
      path.lineTo(px + nx * long, py + ny * long);
      if (mark.label) {
        const edge = Math.min(1, (reach - far - 14) / 30, (far - clear) / 14);
        text(tapeLabel(mark.deg, north !== null), px + nx * 23, py + ny * 22 * Math.max(1, size), { px: 12.5, align: 'center', alpha: Math.max(0, edge) * p });
      }
    }
    line(small, { width: 1.3, alpha: 0.75 * p });
    line(big, { width: 2.2, alpha: p });
    note('turn', 'Giro', yawName);
  }

  function turn({ cx, under }, { pose, yawName }, boot) {
    const p = phase('words', boot);
    if (!pose || p <= 0) return;
    const mark = new Path2D();
    mark.moveTo(cx, under + 3);
    mark.lineTo(cx - 6, under + 11);
    mark.lineTo(cx + 6, under + 11);
    mark.closePath();
    ctx.fillStyle = color('ice', p);
    ctx.fill(mark);
    text(yawName, cx, under + 12 + 11 * size, { px: 15, weight: 650, align: 'center', typed: p });
  }

  /** El horizonte de verdad y diez grados por raya. No se mueve con la cabeza: es la habitación. */
  function horizon({ cx, cy, R }, { pose, focal }, boot) {
    const p = phase('horizon', boot);
    if (!pose || p <= 0) return;
    const inner = 62;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R - 8, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(pose.roll * RAD);
    for (const { deg, y } of pitchMarks({ pitch: pose.pitch, focal, reach: R - 16 })) {
      const room = Math.sqrt(Math.max(0, (R - 14) ** 2 - y * y));
      const level = deg === 0;
      const end = Math.min(room, inner + (level ? 200 : 26) * p);
      if (end <= inner + 6) continue;
      for (const side of [-1, 1]) line(segment(side * inner, y, side * end, y), { width: level ? 2 : 1.4, tone: level ? 'ice' : 'base', alpha: (level ? 0.9 : 0.62) * p });
      if (!level) text(`${deg}°`.replace('-', '−'), inner + 34, y, { px: 11.5, alpha: 0.85 * p });
    }
    ctx.restore();
    note('horizon', 'Inclinación', `${Math.round(pose.pitch)}°`);
  }

  /** Arriba es hacia donde miras. Los puntos van en el borde: la distancia no se sabe. */
  function radar({ x, y, r }, { pose, fov, seen, seenName, viewName }, boot) {
    const p = phase('radar', boot);
    if (!pose || p <= 0) return;
    const spin = (1 - p) * 140;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(4,30,74,${0.5 * p})`;
    ctx.fill();
    const wedge = new Path2D();
    wedge.moveTo(x, y);
    wedge.arc(x, y, r - 3, (-90 - (fov / 2) * p) * RAD, (-90 + (fov / 2) * p) * RAD);
    wedge.closePath();
    ctx.fillStyle = color('base', 0.24 * p);
    ctx.fill(wedge);
    line(arc(x, y, r, -90 + spin, -90 + spin + 360 * p), { width: 2, alpha: 0.95 });
    const ticks = new Path2D();
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg - pose.yaw - 90 + spin) * RAD;
      const long = deg === 0 ? 9 : 4;
      ticks.moveTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2));
      ticks.lineTo(x + Math.cos(a) * (r - 2 - long), y + Math.sin(a) * (r - 2 - long));
    }
    line(ticks, { width: 1.5, tone: 'ice', alpha: 0.8 * p });
    for (const { bearing, age } of seen) {
      const a = (wrapDegrees(bearing - pose.yaw) - 90) * RAD;
      const fresh = 1 - age;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13), 3 + 2 * fresh, 0, Math.PI * 2);
      ctx.fillStyle = color('warn', (0.25 + 0.75 * fresh) * p);
      ctx.fill();
    }
    text(viewName, x, y + r * 0.42, { px: 13, align: 'center', alpha: p });
    reading('Movimiento', seenName, x + r + 12, y + r - 22 * size, { typed: phase('words', boot) });
    note('radar', 'Movimiento', seenName);
  }

  /** Aro que se llena hasta su tope, con la cifra dentro. */
  function dial({ name, value, top }, x, y, r, boot) {
    const p = phase('dials', boot) * labels;
    if (p <= 0) return;
    const share = Math.min(1, value / top) * p;
    const low = value / top < 0.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(4,26,64,${0.5 * p})`;
    ctx.fill();
    line(arc(x, y, r, 130, 410), { width: 1.2, alpha: 0.4 * p });
    line(arc(x, y, r, 130, 130 + 280 * share), { width: 3.4, tone: low ? 'warn' : 'base', alpha: p });
    text(String(Math.round(value * p)), x, y + 1, { px: 14.5, weight: 650, align: 'center', alpha: p });
    text(name, x - r - 9, y, { px: 13, weight: 550, tone: 'ice', align: 'right', typed: phase('words', boot) * labels });
    note(`dial-${name}`, name, Math.round(value));
  }

  /** Esquinas que se cierran sobre lo que se mueve. */
  function zone({ x, y, w, h, alpha, lock }) {
    const grow = (1 - lock) * 34;
    const [l, t, r, b] = [x - grow, y - grow, x + w + grow, y + h + grow];
    const c = Math.min(20, w / 3, h / 3);
    const path = new Path2D();
    for (const [px, py, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]]) {
      path.moveTo(px + sx * c, py);
      path.lineTo(px, py);
      path.lineTo(px, py + sy * c);
    }
    line(path, { width: 2.6, tone: lock < 1 ? 'warn' : 'base', alpha });
    text('Se mueve', l, t - 12 * size, { px: 13.5, weight: 650, alpha });
    note('zone', 'Se mueve', `${Math.round(x)},${Math.round(y)}`);
  }

  /** Un aro en cada mano, abierto hacia los dedos, que se llena al ir juntándolos. */
  function gauntlet({ points, name, pinching, near }) {
    const palm = { x: (points[0].x + points[5].x + points[17].x) / 3, y: (points[0].y + points[5].y + points[17].y) / 3 };
    const long = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y);
    const r = Math.max(24, long * 0.78);
    const down = Math.atan2(points[0].y - points[9].y, points[0].x - points[9].x) / RAD;
    const tone = pinching ? 'ok' : 'base';
    line(arc(palm.x, palm.y, r, down - 105, down + 105), { width: 1.4, alpha: 0.55 });
    line(arc(palm.x, palm.y, r, down - 105 * near, down + 105 * near), { width: 4, tone, alpha: 0.95 });
    const [thumb, index] = [points[4], points[8]];
    line(segment(thumb.x, thumb.y, index.x, index.y), { width: 1.6, tone, alpha: 0.3 + near * 0.6 });
    const a = down * RAD;
    text(pinching ? 'Pinza' : name, palm.x + Math.cos(a) * (r + 16), palm.y + Math.sin(a) * (r + 16), { px: 13.5, weight: 650, tone: pinching ? 'ok' : 'ice', align: 'center' });
    note('hand', name, pinching ? 'pinza' : `${Math.round(near * 100)} %`);
  }

  /** Parte una frase en renglones que quepan. */
  function wrap(value, wide) {
    const rows = [''];
    for (const word of value.split(' ')) {
      const next = rows.at(-1) ? `${rows.at(-1)} ${word}` : word;
      if (ctx.measureText(next).width > wide && rows.at(-1)) rows.push(word);
      else rows[rows.length - 1] = next;
    }
    return rows;
  }

  /** Lo reconocido: queda marcado en su sitio de la habitación, con una ficha. */
  function tag({ x, y, w, h, lock, open, name, detail, fact, sure }, { width, height }) {
    const grow = (1 - lock) * 46;
    const [l, t, r, b] = [x - grow, y - grow, x + w + grow, y + h + grow];
    const c = Math.max(10, Math.min(26, w / 3, h / 3));
    const tone = sure ? 'ice' : 'warn';
    const path = new Path2D();
    for (const [px, py, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]]) {
      path.moveTo(px + sx * c, py);
      path.lineTo(px, py);
      path.lineTo(px, py + sy * c);
    }
    line(path, { width: open ? 3 : 1.8, tone, alpha: open ? 1 : 0.7 });
    note('tag', name, detail);
    if (!open) {
      text(name, l + 2, t - 11 * size, { px: 13.5, weight: 650, tone });
      return;
    }
    const wide = 168 * size;
    ctx.font = `500 ${12.5 * size}px Saira, system-ui, sans-serif`;
    const rows = wrap(fact, wide - 22);
    const tall = (50 + rows.length * 16) * size;
    // Al lado, si cabe sin tapar el centro; si no, debajo o encima. Un objeto que llena la vista
    // no deja sitio fuera: la ficha va dentro, en la esquina.
    const [low, high] = [74, height - tall - 64];
    const beside = Math.min(high, Math.max(low, t + Math.min(20, h * 0.2)));
    const under = Math.min(width - wide - 12, Math.max(12, l));
    const [cardX, cardY] = r + 30 + wide < width - 6 && (r > width / 2 + 60 || b < height / 2 - 60 || t > height / 2 + 60 || r + 26 > width / 2 + 70) ? [r + 26, beside]
      : l - 30 - wide > 6 && l - 26 < width / 2 - 70 ? [l - 26 - wide, beside]
        : b + 14 < high + 40 && b > height / 2 + 60 ? [under, b + 14]
          : t - 14 - tall > low - 20 && t < height / 2 - 40 ? [under, t - 14 - tall]
            : [Math.min(width - wide - 12, width / 2 + 78), high];
    const outside = cardX > r || cardX + wide < l || cardY > b || cardY + tall < t;
    if (outside) {
      const lead = new Path2D();
      lead.moveTo(cardX > r ? r : cardX + wide < l ? l : l + 6, cardX > r || cardX + wide < l ? Math.min(b, t + c * 0.5) : cardY > b ? b : t);
      lead.lineTo(cardX > r ? cardX : cardX + wide < l ? cardX + wide : cardX + 20, cardX > r || cardX + wide < l ? cardY + 14 : cardY > b ? cardY : cardY + tall);
      line(lead, { width: 1.4, tone, alpha: 0.9 * lock });
    }
    card = { left: cardX, top: cardY, right: cardX + wide, bottom: cardY + tall };
    const cut = 12;
    const plate = new Path2D();
    plate.moveTo(cardX, cardY);
    plate.lineTo(cardX + wide - cut, cardY);
    plate.lineTo(cardX + wide, cardY + cut);
    plate.lineTo(cardX + wide, cardY + tall);
    plate.lineTo(cardX + cut, cardY + tall);
    plate.lineTo(cardX, cardY + tall - cut);
    plate.closePath();
    ctx.fillStyle = `rgba(4,20,52,${0.9 * lock})`;
    ctx.fill(plate);
    line(plate, { width: 1.4, tone, alpha: 0.85 * lock });
    text(name, cardX + 11, cardY + 17 * size, { px: 18, weight: 700, tone, typed: lock });
    text(detail, cardX + 11, cardY + 36 * size, { px: 13, weight: 600, tone: sure ? 'base' : 'warn', typed: lock });
    rows.forEach((row, i) => text(row, cardX + 11, cardY + (54 + i * 16) * size, { px: 12.5, weight: 500, typed: lock }));
  }

  return {
    get pieces() {
      return pieces;
    },
    /** Dónde está ahora la ficha de lo reconocido, si hay alguna abierta. */
    get card() {
      return card;
    },
    clear() {
      pieces = [];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
    draw(model) {
      const { width, height, ratio, boot, box, sway } = model;
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      pieces = [];
      card = null;
      labels = model.labels ?? 1;
      glow = model.glow;
      size = Math.min(1.3, model.textScale);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const cx = width / 2;
      const cy = height / 2;
      const R = arcRadius(width, height);

      // Pegado a la habitación o al centro: no se balancea.
      for (const item of model.zones) zone(item);
      for (const item of model.tags.filter((one) => !one.open)) tag(item, model);
      for (const hand of model.hands) gauntlet(hand);
      horizon({ cx, cy, R }, model, boot);
      iris({ cx, cy }, model, boot);
      turn({ cx, under: model.island.bottom }, model, boot);

      // El visor va contigo, con algo de peso: se queda atrás al girar.
      ctx.save();
      ctx.translate(sway.x * 0.6, sway.y * 0.6);
      lightArc({ cx, cy, R }, model.light, boot);
      soundArc({ cx, cy, R }, model.sound, boot);
      ctx.restore();

      ctx.save();
      ctx.translate(sway.x, sway.y);
      tape({ cx, width, top: model.island.middle, clear: model.island.half + 12 }, model, boot);
      const r = radarRadius(height);
      if (model.island.above) radar({ x: box.left + r + 6, y: box.bottom - r - 6, r }, model, boot);
      const dialR = Math.min(20, height * 0.056);
      const first = box.top + 108;
      const gap = Math.min(56, (model.stopTop - 16 - first) / Math.max(1, model.dials.length - 0.4));
      if (gap >= dialR * 2 + 2) model.dials.forEach((item, i) => dial(item, box.right - dialR - 6, first + dialR + i * gap, dialR, boot));
      const typed = phase('words', boot) * labels;
      if (labels > 0.02) model.facts.forEach(({ name, value, warn }, i) => {
        reading(name, value, box.left + 6, box.top + 112 + i * 42 * size, { tone: warn ? 'warn' : 'ice', typed });
        note(`fact-${name}`, name, value);
      });
      ctx.restore();
      // La ficha abierta va por delante de todo.
      for (const item of model.tags.filter((one) => one.open)) tag(item, model);
      return pieces;
    },
  };
}
