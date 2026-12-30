/**
 * Evalúa una expresión aritmética sin `eval`. Admite + − × ÷, decimales con coma
 * o punto, paréntesis, signo y porcentaje.
 */
const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3 };

export function tokenize(text) {
  const source = text.replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/,/g, '.');
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    // Un espacio separa: "2 3" es un error, no 23.
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      const match = /^(\d+\.?\d*|\.\d+)/.exec(source.slice(i));
      if (!match) throw new Error('Número mal escrito');
      tokens.push(Number(match[0]));
      i += match[0].length;
      continue;
    }
    if (!'+-*/()%'.includes(char)) throw new Error(`Símbolo no admitido: ${char}`);
    const previous = tokens.at(-1);
    const unary = previous === undefined || (typeof previous === 'string' && previous !== ')' && previous !== '%');
    if (char === '-' && unary) tokens.push('neg');
    else if (!(char === '+' && unary)) tokens.push(char);
    i += 1;
  }
  return tokens;
}

export function evaluate(text) {
  const output = [];
  const operators = [];
  const apply = () => {
    const operator = operators.pop();
    if (operator === 'neg') {
      if (output.length < 1) throw new Error('Falta un número');
      output.push(-output.pop());
      return;
    }
    if (output.length < 2) throw new Error('Falta un número');
    const b = output.pop();
    const a = output.pop();
    if (operator === '/' && b === 0) throw new Error('No se puede dividir entre 0');
    output.push(operator === '+' ? a + b : operator === '-' ? a - b : operator === '*' ? a * b : a / b);
  };

  let previous = null;
  for (const token of tokenize(text)) {
    if (typeof token === 'number') {
      if (typeof previous === 'number' || previous === ')' || previous === '%') throw new Error('Falta un signo');
      output.push(token);
    } else if (token === '%') {
      if (output.length === 0 || (typeof previous === 'string' && previous !== ')')) throw new Error('Falta un número');
      output.push(output.pop() / 100);
    } else if (token === '(') {
      if (typeof previous === 'number' || previous === ')' || previous === '%') throw new Error('Falta un signo');
      operators.push(token);
    } else if (token === ')') {
      while (operators.length && operators.at(-1) !== '(') apply();
      if (operators.pop() !== '(') throw new Error('Sobra un paréntesis');
    } else {
      while (
        token !== 'neg' &&
        operators.length &&
        operators.at(-1) !== '(' &&
        PRECEDENCE[operators.at(-1)] >= PRECEDENCE[token]
      ) {
        apply();
      }
      operators.push(token);
    }
    previous = token;
  }
  while (operators.length) {
    if (operators.at(-1) === '(') throw new Error('Falta cerrar un paréntesis');
    apply();
  }
  if (output.length !== 1) throw new Error('Expresión incompleta');
  // 12 cifras: esconde el error binario de 0,1 + 0,2 sin perder precisión útil.
  return Number(output[0].toPrecision(12));
}

export function formatResult(value) {
  const size = Math.abs(value);
  const text = size !== 0 && (size >= 1e12 || size < 1e-9) ? value.toExponential(6) : String(value);
  return text.replace('.', ',').replace('-', '−');
}
