import { BRAND } from '../config/brand.js';
import { h, setText } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attributes, ...children) => {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
};

/** Lo que tarda como poco: menos no da tiempo a leer el nombre. */
const SHOW_MS = 3400;
const OPEN_MS = 1100;

/**
 * El encendido. Un solo toque, que es lo que iOS exige para dar cámara, movimiento y
 * sonido, y a partir de ahí el sistema arranca solo.
 *
 * El aro no es un adorno: se llena con lo que de verdad va quedando listo. Al terminar,
 * la pantalla se abre como unos párpados y detrás está la habitación.
 */
export function createStartScreen({ standalone, appleMobile, animate = () => true, ear = null, onStart, onSkip }) {
  const ring = node('circle', { class: 'power-ring', cx: 60, cy: 60, r: 52, pathLength: 1 });
  const emblem = node(
    'svg',
    { class: 'power-emblem', viewBox: '0 0 120 120', 'aria-hidden': 'true' },
    node('defs', {}, node('linearGradient', { id: 'prisma', x1: 0, y1: 0, x2: 0, y2: 1 }, node('stop', { offset: 0, 'stop-color': '#c9bfff' }), node('stop', { offset: 1, 'stop-color': '#6fe3ff' }))),
    ring,
    node('path', { class: 'power-prism', d: 'M38 43h44a4 4 0 0 1 3.500 6L63.500 86.500a4 4 0 0 1-7 0L34.500 49a4 4 0 0 1 3.500-6z' }),
  );
  const line = h('p', { class: 'power-line', 'aria-live': 'polite', text: 'Toca para encender' });
  // Cada sistema, con su nombre. Se ilumina cuando responde y se tacha si no lo hace.
  const systems = Object.fromEntries(Object.entries({ camera: 'Visión', motion: 'Movimiento', hands: 'Manos', voice: 'Voz' }).map(([key, text]) => [key, h('li', { text })]));
  const list = h('ul', { class: 'power-systems', 'aria-hidden': 'true' }, ...Object.values(systems));
  const power = h(
    'button',
    { type: 'button', class: 'power', 'aria-label': `Encender ${BRAND.product}`, on: { click: () => (element.dataset.state === 'off' ? onStart() : hurry?.()) } },
    emblem,
    h('h1', { class: 'power-name', id: 'start-title', text: BRAND.product }),
    line,
    list,
  );
  // El micrófono abierto se elige aquí, antes de encender y con lo que hace dicho al lado.
  const listens = ear && h('input', { type: 'checkbox', role: 'switch', checked: ear.on(), on: { change: () => ear.set(listens.checked) } });
  const size = h('span', { text: '' });
  ear?.stored().then((stored) => { if (!stored) setText(size, ' La primera vez baja 82 MB: mejor con wifi.'); });
  const foot = h(
    'div',
    { class: 'power-foot' },
    h('p', { text: 'Úsalo sentado: la imagen llega con retraso y recorta tu visión lateral. No camines, no conduzcas y no lo uses en situaciones peligrosas. Pedirá la cámara y el movimiento; nada se graba ni se envía.' }),
    ear && h('label', { class: 'power-ear' }, listens, h('span', {}, h('strong', { text: `Oír «${BRAND.assistant}» todo el rato. ` }), ear.note ?? 'El micrófono queda abierto y lo que dices se entiende dentro del teléfono: no sale de él.', size)),
    appleMobile && !standalone
      ? h('p', { class: 'start-hint' }, h('strong', { text: 'Sin la barra de Safari: ' }), 'Compartir, Añadir a pantalla de inicio, y ábrelo desde el icono.')
      : null,
    h('div', { class: 'power-row' }, h('span', { class: 'power-version', text: `Versión ${BRAND.version}` }), h('button', { type: 'button', class: 'power-skip', text: 'Entrar sin cámara', on: { click: onSkip } })),
  );
  const element = h('section', { class: 'start', 'aria-labelledby': 'start-title', data: { state: 'off' } }, h('i', { class: 'lid lid-top' }), h('i', { class: 'lid lid-bottom' }), power, foot);

  let hurry = null;
  let startedAt = 0;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  return {
    element,
    /** Tapa la pantalla: apagado o arrancando. */
    get active() {
      return element.isConnected && element.dataset.state !== 'open';
    },
    /** Empieza a encenderse. */
    boot() {
      startedAt = performance.now();
      if (!animate()) {
        element.remove();
        return;
      }
      element.dataset.state = 'booting';
      setText(line, '');
    },
    /** @param share de 0 a 1, lo que ya está listo; @param text qué se está preparando */
    progress(share, text) {
      ring.style.strokeDashoffset = String(1 - Math.min(1, Math.max(0.04, share)));
      setText(line, text);
    },
    /** @param name camera, motion, hands o voice; @param state "on", "off" o "failed" */
    system(name, state) {
      systems[name].dataset.on = state;
    },
    /**
     * Espera a que se haya podido leer y a lo que falte, y abre. Un toque lo adelanta.
     * @param ready promesa de lo que conviene tener antes de abrir
     * @param onOpen justo cuando empieza a verse la habitación
     */
    async open(ready = Promise.resolve(), onOpen = () => {}) {
      if (!element.isConnected) return;
      const tapped = new Promise((resolve) => { hurry = resolve; });
      await Promise.race([Promise.all([ready, pause(SHOW_MS - (performance.now() - startedAt))]), tapped]);
      ring.style.strokeDashoffset = '0';
      setText(line, '');
      await Promise.race([pause(420), tapped]);
      element.dataset.state = 'open';
      onOpen();
      await pause(OPEN_MS);
      element.remove();
    },
  };
}
