import { button, h, setIcon, setText } from '../ui/dom.js';

export const NOTES_KEY = 'pvos.notes';
const CHANGED = 'pvos:notes-changed';
const join = (before, text) => (before.trim() ? `${before.replace(/\s+$/, '')}\n${text}` : text);

export function readNotes(storage) {
  try {
    return storage?.getItem(NOTES_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Todo cambio pasa por aquí: la ventana, si está abierta, se entera. */
function writeNotes(storage, text) {
  storage.setItem(NOTES_KEY, text);
  window.dispatchEvent(new CustomEvent(CHANGED));
  return readNotes(storage) === text;
}

/** Añade una línea, esté la ventana abierta o no. Devuelve si quedó guardada. */
export const appendNote = (storage, text) => writeNotes(storage, join(readNotes(storage), text));

/** @returns {string|null} la línea que ha quitado */
export function undoNote(storage) {
  const lines = readNotes(storage).replace(/\s+$/, '').split('\n');
  const removed = lines.pop();
  if (!removed) return null;
  return writeNotes(storage, lines.join('\n')) ? removed : null;
}

/**
 * Bloc de notas. Se llena hablando: «Jarvis, toma nota», y lo que se diga va cayendo
 * aquí. También se puede escribir con el dedo. Se guarda solo, en el teléfono.
 */
export function mount(host, { storage, store = null, run = null }) {
  let timer = null;
  const status = h('p', { class: 'app-status', 'aria-live': 'polite' });
  const area = h('textarea', { 'aria-label': 'Texto de la nota', placeholder: 'Di «Jarvis, toma nota» y habla. También puedes escribir con el dedo.' });
  // Una pinza no abre el teclado: el navegador solo lo muestra con un toque real.
  area.dataset.touch = 'Para escribir toca la nota con el dedo, o di «Jarvis, toma nota»';
  const dictate = button({ label: 'Dictar', iconName: 'mic', showLabel: true, className: 'btn-primary', pressed: false, onClick: () => run?.('notes.dictate', { on: !store?.get().dictating }) });
  const undo = button({ label: 'Borrar la última línea', iconName: 'undo', onClick: () => run?.('notes.undo') });

  const save = () => {
    clearTimeout(timer);
    timer = null;
    try {
      storage.setItem(NOTES_KEY, area.value);
      setText(status, 'Guardada');
    } catch {
      setText(status, 'No se pudo guardar');
    }
  };
  area.addEventListener('input', () => {
    setText(status, 'Guardando');
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  const refresh = () => {
    if (timer !== null) save();
    area.value = readNotes(storage);
    area.scrollTop = area.scrollHeight;
  };
  window.addEventListener(CHANGED, refresh);
  area.value = readNotes(storage);

  const off = store?.watch(['dictating'], ({ dictating }) => {
    host.classList.toggle('is-dictating', dictating);
    dictate.setAttribute('aria-pressed', String(dictating));
    setIcon(dictate, dictating ? 'stop' : 'mic');
    setText(dictate.querySelector('.btn-label'), dictating ? 'Terminar' : 'Dictar');
    setText(status, dictating ? 'Te escucho. Di «fin de la nota» para acabar' : '');
  }, { immediate: true });

  host.classList.add('app-notes');
  host.append(area, h('div', { class: 'app-tools' }, run && dictate, run && undo, status));
  return () => {
    off?.();
    window.removeEventListener(CHANGED, refresh);
    if (timer !== null) save();
  };
}
