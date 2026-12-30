import { PINCHES_NEEDED, PinchCalibration } from '../vision/hands/pinch-calibration.js';
import { button, h, setText } from './dom.js';

const CLOSE_AFTER_MS = { done: 2400, failed: 5500 };

/**
 * Asistente de calibración. No hay que pulsar nada mientras dura: justo lo que se
 * está arreglando es que pulsar no funciona. Empieza solo al ver la mano y se
 * cierra solo al terminar.
 */
export function createCalibrationPanel({ onSave, onEnd = () => {} }) {
  const title = h('h2', { text: 'Calibrar la pinza' });
  const text = h('p', {});
  const dots = h('div', { class: 'calibration-dots', role: 'img' }, ...Array.from({ length: PINCHES_NEEDED }, () => h('i', {})));
  const cancel = button({ label: 'Cancelar', showLabel: true, className: 'btn-text', onClick: () => stop('cancelled') });
  const element = h('section', { class: 'calibration', role: 'status', hidden: true, 'aria-label': 'Calibración de la pinza' }, title, text, dots, cancel);

  let session = null;
  let timer = null;
  let settle = null;

  function stop(outcome) {
    clearTimeout(timer);
    session = null;
    element.hidden = true;
    settle?.(outcome);
    settle = null;
    onEnd(outcome);
  }

  function paint() {
    const { step, count } = session;
    element.dataset.step = step;
    dots.setAttribute('aria-label', `${Math.min(count, PINCHES_NEEDED)} de ${PINCHES_NEEDED} pinzas`);
    [...dots.children].forEach((dot, i) => dot.classList.toggle('is-done', i < count));
    if (step === 'waiting') setText(text, 'Pon la mano delante de la cámara, con el índice y el pulgar separados.');
    if (step === 'open') setText(text, 'Así. Mantén los dedos separados un momento.');
    if (step === 'pinch') setText(text, 'Junta y separa el índice y el pulgar cinco veces, sin prisa, como si pulsaras un botón.');
    if (step === 'done') {
      setText(title, 'Calibrado');
      setText(text, session.result.quality >= 4 ? 'Distingo tu pinza con claridad.' : 'Distingo tu pinza, aunque por poco. Con más luz o la mano más cerca saldrá mejor.');
    }
    if (step === 'failed') {
      setText(title, 'No ha salido');
      setText(text, `${session.problem}.`);
    }
  }

  return {
    element,
    get active() {
      return session !== null;
    },
    /** @returns {Promise<"done"|"failed"|"cancelled">} */
    start() {
      if (session) return Promise.resolve('cancelled');
      clearTimeout(timer);
      session = new PinchCalibration();
      setText(title, 'Calibrar la pinza');
      element.hidden = false;
      paint();
      return new Promise((resolve) => {
        settle = resolve;
      });
    },
    stop: () => session && stop('cancelled'),
    /** @param hand { points, world } en píxeles, o null */
    update(hand, t) {
      if (!session || ['done', 'failed'].includes(session.step)) return;
      const step = session.update(hand, t);
      paint();
      if (step !== 'done' && step !== 'failed') return;
      if (step === 'done') onSave(session.result);
      timer = setTimeout(() => stop(step), CLOSE_AFTER_MS[step]);
    },
  };
}
