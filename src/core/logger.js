/**
 * Registro circular en memoria. No guarda imágenes, no se envía a ningún sitio
 * y desaparece al cerrar la app, salvo que la persona exporte el diagnóstico.
 */
export function createLogger({ capacity = 200, now = () => Date.now(), mirror = false } = {}) {
  const entries = [];
  const listeners = new Set();

  function push(level, area, message, detail) {
    const entry = Object.freeze({
      time: now(),
      level,
      area,
      message,
      detail: detail === undefined ? null : String(detail).slice(0, 300),
    });
    entries.push(entry);
    if (entries.length > capacity) entries.shift();
    if (mirror) console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info'](`[${area}] ${message}`, detail ?? '');
    for (const fn of [...listeners]) fn(entry);
    return entry;
  }

  return {
    info: (area, message, detail) => push('info', area, message, detail),
    warn: (area, message, detail) => push('warn', area, message, detail),
    error: (area, message, detail) => push('error', area, message, detail),
    entries: () => [...entries],
    onEntry(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
