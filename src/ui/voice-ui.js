import { BRAND } from '../config/brand.js';
import { button, h, setText } from './dom.js';

const HIDE_AFTER_MS = 4500;
const WAITING = { prompting: 'Un momento', listening: 'Te escucho', processing: 'Interpretando', speaking: '', closing: 'Ya no te hago caso. Se cierra al callar; pulsa otra vez para cortarlo' };

/**
 * Lo que oye y lo que responde, escrito. Mientras el micrófono está abierto esta
 * barra está a la vista en todos los modos, también en el limpio, y pulsarla lo
 * cierra.
 */
export function createVoiceBar({ store, run }) {
  const text = h('span', { class: 'voice-text' });
  const mic = h('span', { class: 'voice-mic', text: 'Micrófono abierto' });
  const element = button({ label: 'Cerrar el micrófono', iconName: 'mic', className: 'voice-bar', onClick: () => run('voice.toggle') });
  element.append(h('span', { class: 'voice-lines', 'aria-live': 'polite' }, mic, text));
  element.hidden = true;
  let timer = null;

  store.watch(['voice', 'ear', 'dictating'], ({ voice, ear, dictating }) => {
    clearTimeout(timer);
    // Con el oído propio el micrófono está abierto siempre: de eso avisa su luz, no esta barra.
    const always = ear.state === 'ready';
    const active = !['off', 'waiting'].includes(voice.state) || (voice.mic && !always);
    setText(mic, dictating ? 'Dictando en tus notas' : 'Micrófono abierto');
    mic.hidden = !voice.mic || (always && !dictating);
    element.classList.toggle('is-open', voice.mic);
    element.dataset.state = voice.state;
    element.disabled = !active;
    const quote = voice.from === 'user' && voice.text ? `«${voice.text}»` : voice.text;
    const fresh = voice.state === 'closing' || (voice.state === 'listening' && (always ? !dictating : voice.from === 'assistant'));
    // Al dictar, lo dicho ya se ve en la nota: la barra se queda en un renglón y no la tapa.
    const inNote = dictating && voice.from === 'user';
    const said = inNote ? '' : (!fresh && quote) || WAITING[voice.state] || '';
    setText(text, said);
    text.hidden = inNote;
    const show = (visible) => {
      element.hidden = !visible;
      document.documentElement.classList.toggle('is-talking', visible);
    };
    // Sin nada que leer, una barra vacía solo taparía la hora.
    const empty = !said && mic.hidden;
    if (active && !empty) show(true);
    else if (!element.hidden) timer = setTimeout(show, empty ? 0 : HIDE_AFTER_MS, false);
  });
  return element;
}

/**
 * Luz de micrófono. Encendida siempre que esté abierto, en cualquier modo y también con la
 * interfaz oculta. Tocarla lo cierra.
 */
export function createMicLight({ store, run }) {
  const element = h('button', { type: 'button', class: 'mic-light', 'aria-label': 'Micrófono abierto. Toca para cerrarlo', hidden: true, on: { click: () => run('voice.close') } });
  store.watch(['voice'], ({ voice }) => {
    element.hidden = !voice.mic;
    element.dataset.state = voice.state;
  }, { immediate: true });
  return element;
}

/** En modo limpio la esfera no se ve: queda este botón para pedir la interfaz de vuelta. */
export function createVoiceButton({ store, settings, run }) {
  const element = button({ label: `Hablar con ${BRAND.assistant}`, iconName: 'mic', className: 'voice-button', onClick: () => run('voice.toggle') });
  const render = () => {
    const { started, clean, playing, voice } = store.get();
    element.hidden = !(started && (clean || playing) && settings.get('voiceCommands') && voice.state === 'off' && !voice.mic);
  };
  store.watch(['started', 'clean', 'playing', 'voice'], render, { immediate: true });
  settings.on('change:voiceCommands', render);
  return element;
}

/** Permiso explícito, con el destino del audio dicho antes y no después. */
export function createVoiceConsent({ appleMobile, onAccept }) {
  const company = appleMobile ? 'Apple' : 'la empresa que hace tu navegador (Google en Chrome, Apple en Safari)';
  const accept = button({
    label: 'Permitir y hablar',
    iconName: 'mic',
    showLabel: true,
    className: 'btn-primary',
    onClick: () => {
      close();
      onAccept();
    },
  });
  accept.dataset.touch = 'El permiso del micrófono hay que darlo con el dedo';
  const element = h(
    'section',
    { class: 'consent', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Permiso de voz', hidden: true },
    h('h2', { text: `Hablar con ${BRAND.assistant}` }),
    h('p', { text: `Para entenderte se usa el dictado del navegador. Tu voz puede enviarse a los servidores de ${company}, que la convierte en texto. ${BRAND.product} no la recibe, no la graba y no la envía a nadie más.` }),
    h('p', { text: 'El micrófono solo se abre cuando pulsas la esfera. Verás un aviso mientras esté abierto y se cierra al salir de la app.' }),
    h('div', { class: 'consent-actions' }, accept, button({ label: 'Ahora no', showLabel: true, className: 'btn-text', onClick: () => close() })),
  );
  function close() {
    element.hidden = true;
  }
  return {
    element,
    open() {
      element.hidden = false;
    },
    close,
  };
}
