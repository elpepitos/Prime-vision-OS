import { button, h, readoutList, setText } from './dom.js';

const EVERY_MS = 300;
const decimal = (value) => value.toFixed(1).replace('.', ',');

/** Qué le pasa al oído, en una frase y con lo que hay que hacer. */
export function earVerdict({ supported, state, progress, error, mic, flowing, db, heard }) {
  if (!supported) return 'Este navegador no deja usar el oído propio.';
  if (state === 'off' || state === undefined) return 'El oído está apagado. Pulsa «Empezar de nuevo».';
  if (state === 'loading') return `Preparándose, ${Math.round((progress ?? 0) * 100)} %. Puede tardar un minuto la primera vez.`;
  if (state === 'failed') return `No arrancó: ${error ?? 'motivo desconocido'}. Pulsa «Empezar de nuevo».`;
  if (!mic) return 'El micrófono está cerrado. Pulsa «Empezar de nuevo».';
  if (!flowing) return 'El micrófono está abierto, pero no llega sonido. Pulsa «Empezar de nuevo».';
  if (heard) return heard.text ? `Entendí: «${heard.text}»` : 'Te oí, pero no entendí ninguna palabra. Habla un poco más alto.';
  return db !== null && db > -45 ? 'Te oigo. Calla un segundo y lo entenderé.' : 'Listo. Di «Jarvis, ¿qué hora es?».';
}

/** Prueba del oído, paso a paso: enseña dónde se corta. Se actualiza sola mientras se ve. */
export function createEarCheck({ read, restart }) {
  const says = h('p', { class: 'ear-says', 'aria-live': 'polite' });
  const bar = h('i', { 'aria-hidden': 'true' });
  const rows = readoutList([['mic', 'Micrófono'], ['engine', 'Reconocedor'], ['last', 'Tardó en entender'], ['count', 'Frases oídas']]);
  const element = h('div', { class: 'ear-check' }, says, h('div', { class: 'ear-meter' }, bar), rows.list, button({ label: 'Empezar de nuevo', showLabel: true, className: 'btn-line', onClick: restart }));
  let frames = -1;
  let still = 0;
  const show = () => {
    const now = read();
    still = now.stats.frames === frames ? still + 1 : 0;
    frames = now.stats.frames;
    const flowing = still < 4;
    const { mic, state, stats, db } = now;
    setText(says, earVerdict({ ...now, flowing }));
    bar.style.transform = `scaleX(${mic && db !== null ? Math.max(0, Math.min(1, (db + 70) / 55)).toFixed(2) : 0})`;
    rows.set('mic', !mic ? 'Cerrado' : !flowing ? 'Abierto, sin sonido' : db !== null ? `Abierto, ${Math.round(db)} dB` : 'Abierto');
    rows.set('engine', { off: 'Apagado', loading: 'Cargando', ready: 'Listo', failed: 'No arrancó', asking: 'Pidiendo permiso' }[state] ?? '–');
    rows.set('last', stats.ms === null ? '–' : `${decimal(stats.ms / 1000)} s, frase de ${decimal(stats.seconds ?? 0)} s`);
    rows.set('count', `${stats.count}${stats.noise ? `, y ${stats.noise} ratos de ruido` : ''}`);
  };
  show();
  const timer = setInterval(() => (element.isConnected ? show() : clearInterval(timer)), EVERY_MS);
  return element;
}
