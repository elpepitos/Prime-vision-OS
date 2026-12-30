import { h, setText } from '../ui/dom.js';
import { evaluate, formatResult } from './calculator-engine.js';

/** Cuatro columnas de teclas grandes: se aciertan mirándolas y con el pulgar. */
const KEYS = ['C', '⌫', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', ',', '='];
const NAMES = { C: 'Borrar todo', '⌫': 'Borrar la última cifra', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Restar', '+': 'Sumar', '=': 'Igual', '%': 'Por ciento', ',': 'Coma decimal' };
const SUM = 'pvos:sum';

/** Una cuenta dicha en voz alta se ve también aquí, si la calculadora está abierta. */
export const showSum = (expression, result) => window.dispatchEvent(new CustomEvent(SUM, { detail: { expression, result } }));

export function mount(host) {
  let expression = '';
  let finished = false;
  const line = h('div', { class: 'calc-line' });
  const result = h('output', { class: 'calc-result', text: '0' });

  /** El resultado se va viendo mientras se escribe, si lo que hay ya es una cuenta. */
  const preview = () => {
    setText(line, expression);
    if (!expression) return setText(result, '0');
    try {
      return setText(result, formatResult(evaluate(expression)));
    } catch {
      return undefined;
    }
  };

  const press = (key) => {
    if (key === 'C') expression = '';
    else if (key === '⌫') expression = finished ? '' : expression.slice(0, -1);
    else if (key === '=') {
      if (!expression) return;
      try {
        const value = formatResult(evaluate(expression));
        setText(line, `${expression} =`);
        setText(result, value);
        expression = value;
        finished = true;
      } catch (error) {
        setText(result, error.message);
      }
      return;
    } else {
      if (finished && /[0-9,]/.test(key)) expression = '';
      // Dos signos seguidos: vale el último, que es el que se quería.
      if (/[÷×−+]/.test(key) && /[÷×−+]$/.test(expression)) expression = expression.slice(0, -1);
      if (expression.length < 60) expression += key;
    }
    finished = false;
    preview();
  };

  const kind = (key) => (/[0-9,]/.test(key) ? 'is-digit' : key === '=' ? 'is-equal' : ['C', '⌫', '%'].includes(key) ? 'is-tool' : 'is-op');
  const pad = h(
    'div',
    { class: 'calc-pad' },
    ...KEYS.map((key) => h('button', { type: 'button', class: `calc-key ${kind(key)}`, text: key, 'aria-label': NAMES[key], data: { key }, on: { click: () => press(key) } })),
  );
  const onSum = ({ detail }) => {
    setText(line, `${detail.expression} =`);
    setText(result, detail.result);
    expression = detail.result;
    finished = true;
  };
  window.addEventListener(SUM, onSum);
  host.classList.add('app-calculator');
  host.append(h('div', { class: 'calc' }, h('div', { class: 'calc-screen' }, line, result), pad));
  return () => window.removeEventListener(SUM, onSum);
}
