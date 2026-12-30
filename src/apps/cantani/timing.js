/**
 * Reparto del tiempo dentro de una línea. Sin DOM, sin red.
 *
 * Adaptado de Cantani (`overlay/timing.js`), el programa del fundador. Licencia MIT,
 * © 2026 Cantani contributors. Se queda con el modelo que él midió sobre 495 líneas reales:
 * lo cantado ocupa el 90 % del hueco hasta la línea siguiente, repartido por sílabas.
 */
const VOWELS = /[aeiouyáéíóúüàèìòùâêîôûäëïö]+/gi;
const PACE = { min: 140, max: 420, tight: 460 };
const GAP_SHARE = 0.9;
/** Con un instrumental detrás, el relleno acaba con la voz en vez de arrastrarse. */
const STRETCH = 1.8;
const LEAST_MS = 350;

const middle = (sorted, share = 0.5) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function syllables(word) {
  const letters = String(word).replace(/[^\p{L}]/gu, '');
  return Math.max(1, letters.match(VOWELS)?.length ?? 1);
}

/** Lo que se respira tras una palabra, en sílabas. */
export function pauseUnits(token) {
  const word = String(token).replace(/[)"'»”’\]]+$/u, '');
  if (/[.!?…]$/.test(word)) return 1.8;
  if (/[,;:]$/.test(word)) return 0.9;
  return /[—–-]$/.test(word) ? 0.6 : 0;
}

/** Cada palabra con su tramo, en sílabas. */
export function lineModel(text) {
  const parts = String(text ?? '').split(/\s+/).filter(Boolean);
  let total = 0;
  const tokens = parts.map((part, i) => {
    const token = { text: part, start: total, len: syllables(part) };
    total += token.len + (i < parts.length - 1 ? pauseUnits(part) : 0);
    return token;
  });
  return { tokens, total };
}

/**
 * Velocidad de canto, en ms por sílaba. Se mide solo en las líneas seguidas: si entran las que
 * tienen un instrumental detrás, las pausas la falsean.
 */
export function songPace(lines, models) {
  const ratios = (longest, least) => lines.slice(0, -1).flatMap((line, i) => {
    const gap = lines[i + 1].t - line.t;
    return models[i]?.total >= least && gap > 0 && gap <= longest ? [gap / models[i].total] : [];
  }).sort((a, b) => a - b);
  const tight = ratios(3200, 1);
  if (tight.length >= 3) return clamp(middle(tight), PACE.min, PACE.tight);
  const all = ratios(7000, 3);
  return all.length >= 3 ? clamp(middle(all, 0.45), PACE.min, PACE.max) : 260;
}

/** Lo que dura cantada una línea. */
export function fillDuration(gapMs, units, paceMs) {
  return Math.max(LEAST_MS, Math.min(gapMs * GAP_SHARE, units * paceMs * STRETCH));
}

/**
 * Avance de una palabra con tiempos estimados. Se llena en la primera parte de su tiempo y se
 * queda llena: así un error de una o dos décimas no se nota.
 */
export function wordProgress(token, sung, ramp = 0.35) {
  return clamp((sung - token.start) / token.len / Math.max(0.05, ramp), 0, 1);
}

/** Avance de una palabra cuando la letra trae su tiempo. */
export function realWordProgress(words, i, position, lineEnd) {
  const { t, d } = words[i];
  const end = d > 0 ? t + d : words[i + 1]?.t ?? Math.min(lineEnd, t + 800);
  return clamp((position - t) / Math.max(80, end - t), 0, 1);
}

/** Quita lo que no se canta: acotaciones entre paréntesis y el silencio del principio. */
export function cleanIntro(lines) {
  const aside = (text) => /^[([].*[)\]]$/.test(text);
  const silent = (text) => !text || /^[♪♫♬\s.\-–—]+$/.test(text) || aside(text);
  const out = lines.filter((line) => !aside((line.text ?? '').trim()));
  const first = out.findIndex((line) => !silent((line.text ?? '').trim()));
  return first < 0 ? [] : out.slice(first);
}

/** La línea con texto que empieza más cerca de `position`, o -1. */
export function nearestLine(lines, position, farthest = 15_000) {
  let best = -1;
  let gap = Infinity;
  lines.forEach((line, i) => {
    const away = Math.abs(line.t - position);
    if (line.text && away < gap) [best, gap] = [i, away];
  });
  return gap <= farthest ? best : -1;
}

/**
 * Deja la letra lista para dibujar: cada línea con sus palabras y cuánto dura cantada.
 * @returns {Array<{ t, end, text, words: Array<{ text, at?, start?, len? }>, total }>}
 */
export function plan(raw) {
  const lines = cleanIntro(raw).filter((line) => Number.isFinite(line.t));
  const models = lines.map((line) => lineModel(line.text));
  const pace = songPace(lines, models);
  return lines.map((line, i) => {
    const gap = (lines[i + 1]?.t ?? line.t + 4000) - line.t;
    if (line.words?.length) {
      const last = line.words.at(-1);
      return { t: line.t, end: last.d > 0 ? last.t + last.d : line.t + gap, text: line.text, words: line.words, real: true };
    }
    return { t: line.t, end: line.t + fillDuration(gap, models[i].total, pace), text: line.text, words: models[i].tokens, total: models[i].total, real: false };
  });
}

/** Cuánto se ha cantado de cada palabra de una línea de `plan`, de 0 a 1. */
export function progressOf(line, position) {
  if (line.real) return line.words.map((_, i) => realWordProgress(line.words, i, position, line.end));
  const sung = clamp((position - line.t) / Math.max(1, line.end - line.t), 0, 1) * line.total;
  return line.words.map((token) => wordProgress(token, sung));
}

/** La línea que toca: la última que ya ha empezado. Búsqueda binaria. */
export function lineAt(lines, position) {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].t <= position) [found, low] = [mid, mid + 1];
    else high = mid - 1;
  }
  return found;
}
