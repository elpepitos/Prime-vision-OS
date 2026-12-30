import { evaluate, formatResult } from '../../apps/calculator-engine.js';

/**
 * «¿Cuánto es 12 por 34?» → una cuenta. El reconocedor escribe las cifras como quiere:
 * «12 por 34», «doce por treinta y cuatro», «0,5», «1.200». Si sobra una palabra que no
 * sea de la cuenta, no es una cuenta.
 */
const UNITS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400,
  quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};
const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const ASKS = /^(?:(?:dime |calcula(?:me)? |y )?(?:cuant[oa]s?|que)(?: es| son| da| dan| hace| hacen| seria)?|calcula(?:me)?|resultado de|suma|resta|multiplica|divide)\b/;
const SIGNS = [
  [/\bdividid[oa]s? (?:entre|por|para)\b|\bentre\b|÷|\//g, ' / '],
  [/\bmultiplicad[oa]s? por\b|\bpor\b|×|\bx\b|\*/g, ' * '],
  [/\bmas\b|\+/g, ' + '],
  [/\bmenos\b|−|–|(?<=\d) ?- ?(?=\d)/g, ' - '],
];

/** Palabras seguidas que forman un número: «treinta y cuatro», «dos mil quinientos». */
function numbers(words) {
  const out = [];
  let total = null;
  let part = 0;
  const flush = () => {
    if (total !== null) out.push(String(total + part));
    total = null;
    part = 0;
  };
  words.forEach((word, i) => {
    if (word in UNITS) {
      total ??= 0;
      part += UNITS[word];
    } else if (word === 'mil') {
      total = ((total ?? 0) + (part || 1)) * 1000;
      part = 0;
    } else if (['millon', 'millones'].includes(word)) {
      total = ((total ?? 0) + (part || 1)) * 1e6;
      part = 0;
    } else if (!(word === 'y' && total !== null && words[i + 1] in UNITS)) {
      flush();
      out.push(word);
    }
  });
  flush();
  return out;
}

/** @returns {{ expression: string, value: number, text: string } | null} */
export function arithmetic(text) {
  let line = plain(text).replace(/[¿?¡!;:"«»]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,]$/, '');
  const asked = ASKS.exec(line);
  if (asked) line = line.slice(asked[0].length);
  // Punto y tres cifras son miles; la coma, decimales.
  line = line.replace(/\b(\d{1,3})\.(\d{3})\b(?!\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2').replace(/,/g, ' ');
  const percent = /^\s*(?:el )?([\d.]+|[a-z ]+?) ?(?:%|por ?ciento) de (.+)$/.exec(line);
  if (percent) line = `${percent[1]} % por ${percent[2]}`;
  line = line.replace(/\bpor ?ciento\b/g, '%').replace(/\b(\w+) (?:coma|punto) (\w+)\b/g, (whole, a, b) => {
    const [x, y] = [a, b].map((word) => (/^\d+$/.test(word) ? word : word in UNITS ? String(UNITS[word]) : null));
    return x === null || y === null ? whole : `${x}.${y}`;
  });
  for (const [pattern, sign] of SIGNS) line = line.replace(pattern, sign);
  const words = numbers(line.replace(/%/g, ' % ').split(/\s+/).filter((word) => word && !['de', 'el', 'la', 'a', 'es', 'por'].includes(word)));
  if (!words.length || !words.every((word) => /^(?:\d+(?:\.\d+)?|[-+*/%])$/.test(word))) return null;
  // Un número suelto no es una cuenta.
  if (!words.some((word) => /^[-+*/%]$/.test(word))) return null;
  const expression = words.join(' ').replace(/ %/g, '%');
  try {
    const value = evaluate(expression);
    const shown = expression.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/\./g, ',');
    return { expression: shown, value, text: formatResult(value) };
  } catch {
    return null;
  }
}
