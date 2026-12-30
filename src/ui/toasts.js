import { button, h } from './dom.js';

/**
 * Avisos breves, arriba y de uno en uno: dos apilados taparían la ventana que se está
 * usando. El que trae un botón cede el sitio a una respuesta inmediata y vuelve
 * después, para que no se pierda.
 */
export function createToasts(host) {
  let current = null;
  const waiting = [];
  // La isla cede su sitio mientras haya algo que decir.
  const mark = () => host.ownerDocument.documentElement.classList.toggle('is-notifying', current !== null);

  function remove() {
    if (!current) return;
    clearTimeout(current.timer);
    current.element.remove();
    current = null;
  }

  function close() {
    remove();
    const next = waiting.shift();
    if (next) show(next);
    else mark();
  }

  function show(entry) {
    remove();
    const { message, action, duration } = entry;
    const element = h('div', { class: 'toast' }, h('span', { text: message }));
    if (action) {
      element.append(
        button({
          label: action.label,
          showLabel: true,
          className: 'btn-text',
          onClick: () => {
            close();
            action.run();
          },
        }),
      );
    }
    host.append(element);
    current = { ...entry, element, timer: duration ? setTimeout(close, duration) : null };
    mark();
  }

  return function toast(message, { action = null, duration = 4200 } = {}) {
    const entry = { message, action, duration };
    const again = waiting.findIndex((item) => item.message === message);
    if (again >= 0) waiting.splice(again, 1);
    if (current?.action && current.message !== message) {
      if (action) {
        waiting.push(entry);
        return;
      }
      waiting.unshift({ message: current.message, action: current.action, duration: current.duration });
    } else if (action && current && current.message !== message) {
      waiting.push(entry);
      return;
    }
    show(entry);
  };
}
