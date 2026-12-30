import { h } from '../../ui/dom.js';

/**
 * Las letras en el aire. Cada línea sale en un sitio distinto alrededor de donde se mira, se
 * queda ahí mientras se canta y se va; la siguiente ya asoma en otro lado.
 *
 * Cada palabra son dos capas, la idea de Cantani que más rendimiento dio: la de abajo lleva la
 * sombra y no cambia nunca; la de arriba es la cantada y solo se recorta. En unas gafas el
 * fondo es la habitación, así que lo que falta por cantar va más tenue, no más oscuro.
 */

/** Por dónde van saliendo con el aire libre, de -1 a 1: izquierda, derecha, arriba… */
export const PATH = Object.freeze([[-1, 0.15], [1, -0.2], [0, 0.95], [-0.9, -0.55], [0.95, 0.55], [0, -0.75], [-1, 0.7], [1, 0.1]]);
/** A qué altura, cuando algo ocupa el centro y solo quedan los lados. */
const HEIGHTS = [0.35, -0.3, -0.7, 0.75, 0, 0.5, -0.45];
const EDGE = 14;
const MIN_WIDE = 150;
/** Una línea sola, como un subtítulo. */
const MIN_TALL = 34;
const SMALLEST = 0.5;

export const slot = (side, left, top, right, bottom) => ({ side, left, top, right, bottom, width: right - left, height: bottom - top });

/** Hasta dónde se puede escribir por cada lado: la muesca del teléfono también tapa. */
const edges = ({ width, safeLeft = 0, safeRight = 0 }) => [Math.max(EDGE, safeLeft + 6), width - Math.max(EDGE, safeRight + 6)];

/**
 * Huecos que deja lo que hay delante. A los lados si caben; si no, debajo o encima.
 * @param box { left, top, right, bottom } de lo que tapa, o null
 * @returns lista de rectángulos libres; vacía si no tapa nada o no deja sitio
 */
export function gaps(stage, box) {
  if (!box) return [];
  const { height } = stage;
  const [from, to] = edges(stage);
  const sides = [slot('left', from, 40, box.left - 10, height - 40), slot('right', box.right + 10, 40, to, height - 40)].filter((one) => one.width >= MIN_WIDE);
  if (sides.length) return sides;
  const [below, above] = [slot('middle', from, box.bottom + 6, to, height - 38), slot('middle', from, 44, to, box.top - 6)];
  return [below, above].filter((one) => one.height >= MIN_TALL).slice(0, 1);
}

const LIGHT_WORDS = new Set('el la los las un una unos unas de del al a ante con contra desde en entre hacia hasta para por sin sobre tras y e o u ni que se me te lo le les nos os su sus mi mis tu tus es the of to in on at for and or but is are my your i you it'.split(' '));
const bare = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Tamaño de cada palabra: la más larga manda, las de apoyo se encogen. */
export function sizes(words) {
  const longest = Math.max(...words.map((word) => bare(word).length));
  let crowned = false;
  return words.map((word) => {
    const plain = bare(word);
    if (!crowned && plain.length === longest && longest > 4 && words.length > 2) {
      crowned = true;
      return 'big';
    }
    return LIGHT_WORDS.has(plain) ? 'small' : 'normal';
  });
}

/** Giro de cada palabra: siempre el mismo para la misma, para que no baile al redibujar. */
function tiltOf(text, i) {
  let seed = i * 7919;
  for (const char of text) seed = (seed * 31 + char.codePointAt(0)) % 9973;
  return ((seed % 7) - 3) * 0.7;
}

/** @param getSlots huecos que reserva el modo, con prioridad sobre los que se calculan */
export function createLyricStage({ space, getStage, getSlots = () => null, getObstacle = () => null, isStill = () => false }) {
  const shown = new Map();
  let turn = 0;

  /** Dónde va la siguiente y cuánto sitio tiene, en píxeles de la pantalla de ahora. */
  function nextSpot() {
    const stage = getStage();
    const { width, height } = stage;
    const [from, to] = edges(stage);
    const free = getSlots() ?? gaps(stage, getObstacle());
    const n = turn;
    turn += 1;
    if (!free.length) {
      const [x, y] = PATH[n % PATH.length];
      const wide = x === 0 ? width * 0.7 : width * 0.38;
      return {
        side: x < 0 ? 'left' : x > 0 ? 'right' : 'middle',
        wide,
        tall: height * 0.62,
        at: (w, tall) => [Math.max(from + w / 2, Math.min(to - w / 2, width / 2 + x * width * 0.31)), height / 2 - y * Math.max(0, (height - tall) / 2 - 40)],
      };
    }
    const slot = free[n % free.length];
    const lift = HEIGHTS[n % HEIGHTS.length];
    return {
      side: slot.side,
      wide: slot.width,
      tall: slot.height,
      at: (w, tall) => {
        const y = (slot.top + slot.bottom) / 2 - lift * Math.max(0, (slot.height - tall) / 2);
        if (slot.side === 'left') return [slot.right - w / 2 - Math.min(18, slot.width - w), y];
        if (slot.side === 'right') return [slot.left + w / 2 + Math.min(18, slot.width - w), y];
        // Debajo de algo ancho también cambian de lado.
        return [(slot.left + slot.right) / 2 + [-0.7, 0.7, 0][n % 3] * ((slot.width - w) / 2), y];
      },
    };
  }

  function show(key, line, color) {
    if (shown.has(key)) return shown.get(key);
    const spot = nextSpot();
    const scale = sizes(line.words.map((word) => word.text));
    const words = line.words.map((word, i) => {
      const fill = h('span', { class: 'lyric-lit', 'aria-hidden': 'true', text: word.text });
      const element = h('span', { class: `lyric-word is-${scale[i]}` }, h('span', { class: 'lyric-base', text: word.text }), fill);
      element.style.setProperty('--tilt', `${tiltOf(word.text, i)}deg`);
      element.style.setProperty('--order', String(i));
      return { element, fill, done: -1 };
    });
    const block = h('p', { class: 'lyric-line' }, ...words.flatMap(({ element }) => [element, ' ']));
    const element = h('div', { class: 'lyric is-coming', data: { side: spot.side } }, block);
    element.style.setProperty('--lyric', color);
    element.style.maxWidth = `${Math.round(spot.wide)}px`;
    element.classList.toggle('is-still', isStill());
    const item = space.add(element, {});
    // La palabra más larga tiene que caber entera, y la línea no puede ser más alta que su hueco.
    const longest = Math.max(1, ...words.map((word) => word.element.offsetWidth));
    let fit = Math.max(SMALLEST, Math.min(1, spot.wide / longest));
    block.style.setProperty('--fit', fit.toFixed(3));
    for (let i = 0; i < 3 && element.offsetHeight > spot.tall && fit > SMALLEST; i += 1) {
      fit = Math.max(SMALLEST, fit * 0.84);
      block.style.setProperty('--fit', fit.toFixed(3));
    }
    space.move(item, { ...space.directionAt(...spot.at(element.offsetWidth, element.offsetHeight)), scale: 1, distance: 1 }, { instant: true });
    // Entra en la imagen siguiente: así el navegador ve el cambio y lo anima.
    requestAnimationFrame(() => element.classList.add('is-in'));
    const entry = { key, element, item, words, leaving: false };
    shown.set(key, entry);
    return entry;
  }

  return {
    get lines() {
      return [...shown.values()].filter((entry) => !entry.leaving).map((entry) => ({
        key: entry.key, side: entry.element.dataset.side, text: entry.words.map(({ fill }) => fill.textContent).join(' '), active: entry.element.classList.contains('is-active'), done: entry.words.map(({ done }) => Math.max(0, done)),
      }));
    },
    /** La siguiente, que ya asoma. */
    prepare: (key, line, color) => void show(key, line, color),
    /** @param progress cuánto se ha cantado de cada palabra, de 0 a 1 */
    sing(key, line, progress, color) {
      const entry = show(key, line, color);
      entry.element.classList.remove('is-coming');
      entry.element.classList.add('is-active');
      progress.forEach((value, i) => {
        const word = entry.words[i];
        // Por debajo de esto no se ve, y escribir el estilo cuesta.
        if (!word || (Math.abs(value - word.done) < 0.012 && value !== 1 && value !== 0) || value === word.done) return;
        word.done = value;
        // Márgenes negativos: el brillo de la palabra no se corta en un rectángulo.
        word.fill.style.clipPath = `inset(-60% ${value === 1 ? -30 : ((1 - value) * 100).toFixed(1)}% -60% -30%)`;
        word.element.classList.toggle('is-sung', value > 0);
      });
    },
    /** Se van todas menos las indicadas. */
    keep(keys) {
      for (const entry of [...shown.values()]) {
        if (keys.includes(entry.key) || entry.leaving) continue;
        entry.leaving = true;
        shown.delete(entry.key);
        entry.element.classList.remove('is-active', 'is-coming');
        entry.element.classList.add('is-leaving');
        setTimeout(() => space.remove(entry.item), isStill() ? 60 : 620);
      }
    },
    recolor(color) {
      for (const { element } of shown.values()) element.style.setProperty('--lyric', color);
    },
    clear() {
      this.keep([]);
      turn = 0;
    },
  };
}
