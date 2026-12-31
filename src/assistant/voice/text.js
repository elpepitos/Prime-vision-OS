/** Minúsculas, sin tildes ni signos. La eñe se conserva: "ano" no es "año". */
export function normalize(text) {
  return text
    .toLowerCase()
    .replace(/ñ/g, '\u0001')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0001/g, 'ñ')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distancia de edición con tope: por encima de `limit` ya no interesa cuánto. */
export function distance(a, b, limit = 2) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...row) > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length];
}

/** Una palabra corta debe ser exacta; una larga admite algún error del dictado. */
export function sameWord(heard, expected) {
  if (heard === expected) return true;
  if (expected.length < 6 || heard.length < 5 || heard[0] !== expected[0]) return false;
  return distance(heard, expected, 2) <= (expected.length >= 9 ? 2 : 1);
}

const WAKE = ['jarvis', 'yarvis', 'jarbis', 'yarbis', 'harvis', 'jervis', 'charvis', 'garbis', 'llarvis', 'jarvi', 'yarvi', 'travis', 'charles vis'];
/**
 * «Jarvis» no es una palabra española y cada reconocedor la escribe a su manera: Garvis,
 * Carbis, Yardis, Harvish, Arbis… Todas acaban sonando a -arvis.
 */
const SOUNDS_LIKE = '(?:j|y|g|c|k|h|ch|sh|ll|tr)?[ae]rr?(?:e?[bv]|d)[iy](?:s|sh|z)?';
/** «Jarvis, abre» se pega y se oye «Arbi sabe». */
const GLUED = /^((?:[jygckh]|ch|ll)?[ae]r[bv][iy]s?) sabe(?= )/;

/**
 * Separa la llamada del resto. "oye Jarvis, abre las notas" → "abre las notas".
 * También vale al final: "abre las notas, Jarvis".
 * @returns {{ called: boolean, first: boolean, rest: string }} `first`: la frase empieza por él
 */
export function splitWake(text) {
  const clean = normalize(text).replace(/^(?:y|la|que|ya|a|eh) (?=(?:[jygckh]|ch|ll)?[ae]r[bv][iy])/, '').replace(GLUED, '$1 abre');
  const match = new RegExp(`(?:^|\\s)(?:${WAKE.join('|')}|${SOUNDS_LIKE})(?=\\s|$)`).exec(clean);
  if (!match) return { called: false, first: false, rest: clean };
  const before = clean.slice(0, match.index).replace(/^(oye|hey|ey|eh|ok|okey|hola)\b/, '').trim();
  const after = clean.slice(match.index + match[0].length).trim();
  return { called: true, first: !before, rest: after || before };
}
