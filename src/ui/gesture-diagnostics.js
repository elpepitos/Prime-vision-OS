import { formatNumber, h, readoutList, setText } from './dom.js';

const POSES = { point: 'Señala', palm: 'Palma', fist: 'Puño', other: 'Sin clasificar' };
const SIDES = { left: 'izquierda', right: 'derecha' };
const STATES = {
  point: 'Apuntando', target: 'Objetivo seleccionado', pinch: 'Pinza detectada', click: 'Pulsación ejecutada', drag: 'Arrastrando', lost: 'Seguimiento perdido',
};

/**
 * Panel para ver por qué un gesto funciona o no. Solo aparece si se activa en
 * Ajustes. Todo lo que enseña sale de contadores y medidas reales.
 */
export function createGestureDiagnostics() {
  const view = readoutList([
    ['rate', 'Lecturas'],
    ['hands', 'Manos'],
    ['pose', 'Postura'],
    ['state', 'Estado'],
    ['target', 'Objetivo'],
    ['seen', 'Mano vista'],
    ['pinches', 'Pinzas'],
    ['clicks', 'Pulsaciones'],
  ]);
  const needle = h('i', { class: 'gap-needle' });
  const closeMark = h('i', { class: 'gap-close' });
  const openMark = h('i', { class: 'gap-open' });
  const gapText = h('span', { text: '–' });
  const gap = h('div', { class: 'gap' }, h('div', { class: 'gap-top' }, h('span', { text: 'Separación' }), gapText), h('div', { class: 'gap-track' }, closeMark, openMark, needle));
  const events = h('ol', { class: 'gesture-log' });
  const element = h('section', { class: 'diagnostics', hidden: true, 'aria-label': 'Diagnóstico gestual' }, view.list, gap, events);
  const place = (node, value) => {
    node.style.left = `${Math.min(100, Math.max(0, value * 70))}%`;
  };

  return {
    element,
    show(visible) {
      element.hidden = !visible;
    },
    /** Se guarda aunque el panel esté cerrado: al abrirlo ya hay historia. */
    log(text) {
      const time = new Date().toLocaleTimeString('es', { minute: '2-digit', second: '2-digit' });
      events.prepend(h('li', { text: `${time}  ${text}` }));
      while (events.children.length > 6) events.lastChild.remove();
    },
    update({ frame, counts, pointer, hz, ms, state, target, level }) {
      if (element.hidden) return;
      view.set('rate', hz === null ? '–' : `${formatNumber(hz, 1)} por s, ${formatNumber(ms ?? 0)} ms (pide ${level.hz})`);
      view.set('hands', frame.hands.length
        ? frame.hands.map((hand) => `${SIDES[hand.side]}${hand.lost ? ' (esperando)' : ` ${Math.round(hand.score * 100)} %`}`).join(', ')
        : 'Ninguna');
      view.set('pose', frame.hands.length ? POSES[frame.pose] : '–');
      view.set('state', STATES[state] ?? '–');
      view.set('target', target || '–');
      view.set('seen', counts.readings ? `${Math.round((counts.seen / counts.readings) * 100)} % de ${counts.readings}` : '–');
      view.set('pinches', `${counts.pinches}, ${counts.lostWhilePinching} con la mano perdida`);
      view.set('clicks', `${pointer.clicks}, ${pointer.dwellClicks} por permanencia, ${pointer.slipped} se movieron`);
      if (frame.ratio === null) {
        setText(gapText, '–');
        return;
      }
      setText(gapText, `${formatNumber(frame.ratio, 2)} (cierra en ${formatNumber(frame.closeAt, 2)})`);
      place(needle, frame.ratio);
      place(closeMark, frame.closeAt);
      place(openMark, frame.openAt);
    },
  };
}
