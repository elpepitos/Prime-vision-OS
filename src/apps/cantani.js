import { button, h, icon, setText } from '../ui/dom.js';
import { showCode, tidyCode } from './cantani/bridge.js';
import { COLORS } from './cantani/conductor.js';

const SAYS = {
  idle: 'No suena nada todavía.',
  waiting: 'Escuchando qué suena',
  searching: 'Buscando la letra',
  none: 'Nadie ha publicado la letra de esta con sus tiempos.',
  offline: 'No llego a lrclib.net. Lo intento otra vez en un momento.',
};
const STEP_MS = 300;

/** Cantani en las gafas: el mando de las letras. Las letras van por la habitación, no aquí. */
export function mount(host, { settings, toast, cantani, desk }) {
  let page = 'main';
  const act = (work) => {
    try {
      return work();
    } catch (error) {
      toast(error.message, { duration: 4500 });
      return null;
    }
  };
  const go = (next) => {
    page = next;
    render();
  };

  const title = h('strong', { class: 'cantani-title' });
  const artist = h('span', { class: 'cantani-artist' });
  const status = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const power = h('button', { type: 'button', class: 'cantani-power', role: 'switch', 'aria-label': 'Letras en el aire', on: { click: () => settings.set('lyrics', !settings.get('lyrics')) } }, h('i', { 'aria-hidden': 'true' }));

  const later = button({ label: 'Atrasar la letra', iconName: 'minus', onClick: () => act(() => cantani.nudge(-STEP_MS)) });
  const sooner = button({ label: 'Adelantar la letra', iconName: 'plus', onClick: () => act(() => cantani.nudge(STEP_MS)) });
  const shift = h('span', { class: 'cantani-shift' });
  const now = button({ label: 'Empieza ahora', iconName: 'play', showLabel: true, onClick: () => act(() => cantani.sync()) });
  const tuning = h('div', { class: 'cantani-row', role: 'group', 'aria-label': 'Ajustar el tiempo de la letra' }, later, shift, sooner, now);

  const colors = h('div', { class: 'cantani-colors', role: 'group', 'aria-label': 'Color de lo cantado' }, ...Object.entries(COLORS).map(([id, [name, value]]) => {
    const dot = h('button', { type: 'button', class: 'cantani-color', 'aria-label': name, data: { color: id }, on: { click: () => { settings.set('lyricsColor', id); render(); } } });
    dot.style.setProperty('--dot', value);
    return dot;
  }));
  const toLaptop = button({ label: 'Conectar con la laptop', iconName: 'laptop', onClick: () => go('laptop') });
  const toOther = button({ label: 'Otra canción', iconName: 'search', onClick: () => go('other') });
  const release = button({ label: 'Dejar esta canción', iconName: 'close', onClick: () => cantani.release() });
  const main = h('div', { class: 'cantani-page' }, h('div', { class: 'cantani-head' }, h('div', { class: 'cantani-song' }, title, artist), power), status, tuning, h('div', { class: 'cantani-foot' }, colors, release, toOther, toLaptop));

  const back = () => button({ label: 'Volver', iconName: 'left', onClick: () => go('main') });
  const code = h('input', { type: 'text', class: 'cantani-field is-code', placeholder: 'XXXXX-XXXXX', 'aria-label': 'Código que enseña Cantani en la laptop', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxLength: 14 });
  code.dataset.touch = 'Para escribir el código toca con el dedo';
  code.addEventListener('input', () => {
    const clean = tidyCode(code.value);
    if (!clean) return;
    settings.set('laptopCode', clean);
    code.value = '';
    code.blur();
    render();
  });
  const linked = h('p', { class: 'cantani-status', 'aria-live': 'polite' });
  const unlink = button({ label: 'Desconectar', showLabel: true, onClick: () => { settings.set('laptopCode', ''); render(); } });
  const laptop = h('div', { class: 'cantani-page' }, h('div', { class: 'cantani-head' }, back(), h('strong', { text: 'Conectar con la laptop' })), code, linked, unlink);

  const query = h('input', { type: 'text', class: 'cantani-field', placeholder: 'Artista - Canción', 'aria-label': 'Canción que suena fuera de las gafas', autocomplete: 'off', spellcheck: 'false', maxLength: 120 });
  query.dataset.touch = 'Para escribir toca con el dedo, o di «Jarvis, pon la letra de…»';
  const other = h('form', { class: 'cantani-page', on: { submit: (event) => {
    event.preventDefault();
    if (!query.value.trim()) return;
    settings.set('lyrics', true);
    cantani.follow(query.value.trim());
    query.blur();
    go('main');
  } } }, h('div', { class: 'cantani-head' }, back(), h('strong', { text: 'Una canción que suena por ahí' })), h('p', { class: 'cantani-status', text: 'Escribe cuál es. Cuando entre la voz, pulsa «Empieza ahora».' }), h('div', { class: 'cantani-row' }, query, button({ label: 'Buscar la letra', iconName: 'search', type: 'submit' })));

  const consent = h('div', { class: 'cantani-page is-consent' }, icon('lyrics'), h('p', { text: 'Las letras vienen de lrclib.net, una biblioteca abierta y gratuita. Verá tu dirección de internet y el título de lo que suena. Nada más.' }), button({ label: 'Usar Cantani', showLabel: true, className: 'btn-primary', onClick: () => {
    settings.set('lyrics', true);
    settings.set('lyricsAllowed', true);
    render();
  } }));

  function saying(state) {
    if (!state.on) return 'Las letras están apagadas.';
    if (state.status === 'ready') {
      if (state.unstarted) return 'Pulsa «Empieza ahora» cuando entre la voz.';
      return state.approx ? 'Letra de otra versión: puede ir desfasada.' : state.words ? 'Letra con el tiempo de cada palabra.' : 'Letra encontrada.';
    }
    if (state.status === 'idle') return settings.get('laptopCode') ? 'Pon música en la laptop y la letra sale sola.' : 'Pon una canción en YouTube o en Música, o conecta la laptop para usar Spotify.';
    return SAYS[state.status];
  }

  function render() {
    const allowed = settings.get('lyricsAllowed');
    const { state } = cantani;
    const shown = allowed ? page : 'consent';
    for (const [name, element] of Object.entries({ main, laptop, other, consent })) element.hidden = name !== shown;
    setText(title, state.title || 'Cantani');
    setText(artist, state.artist ?? '');
    setText(status, saying(state));
    power.setAttribute('aria-checked', String(state.on));
    tuning.hidden = !state.on || state.status !== 'ready';
    release.hidden = !state.manual;
    toOther.hidden = state.manual;
    setText(shift, state.offset ? `${state.offset > 0 ? '+' : '−'}${Math.abs(state.offset / 1000).toFixed(1).replace('.', ',')} s` : 'A tiempo');
    for (const dot of colors.children) dot.setAttribute('aria-pressed', String(dot.dataset.color === settings.get('lyricsColor')));
    const saved = settings.get('laptopCode');
    unlink.hidden = !saved;
    code.hidden = Boolean(saved);
    setText(linked, !saved ? 'En Cantani de la laptop entra en Ajustes, enciende «Enviar a las gafas» y copia aquí su código. Los avisos viajan cifrados por ntfy.sh, un servicio público.'
      : `Código ${showCode(saved)}. ${state.laptop !== 'listening' ? 'Conectando.' : state.heard ? 'Conectada: la laptop responde.' : 'Esperando a que la laptop diga algo. Pon una canción allí.'}`);
    toLaptop.classList.toggle('is-linked', Boolean(saved) && state.laptop === 'listening');
  }

  host.classList.add('app-cantani');
  host.append(main, laptop, other, consent);
  desk.cantani = { open: go };
  const off = cantani.on(render);
  render();
  return () => {
    off();
    delete desk.cantani;
  };
}
