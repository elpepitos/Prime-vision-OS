/** Crea elementos sin innerHTML: ningún texto puede convertirse en código. */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') element.className = value;
    else if (key === 'text') element.textContent = value;
    else if (key === 'on') for (const [type, fn] of Object.entries(value)) element.addEventListener(type, fn);
    else if (key === 'data') Object.assign(element.dataset, value);
    else if (key in element && typeof value !== 'string') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Iconos propios en una rejilla de 24, solo trazo. */
const ICONS = {
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
  layers: 'M12 4 3 9l9 5 9-5zM3 14l9 5 9-5',
  reticle: 'M12 2v5M12 17v5M2 12h5M17 12h5M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10',
  film: 'M3 6h18v12H3zM7 6v12M17 6v12M3 10h4M3 14h4M17 10h4M17 14h4',
  horizon: 'M3 15h18M6 19h12M7 15a5 5 0 0 1 10 0M12 4v3M4.5 7.5l2 2M19.5 7.5l-2 2',
  lens: 'M4 12a8 8 0 0 1 13.5-5.8L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 0 1-13.500 5.800L4 15.500M4 20v-4.500h4.500',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  hide: 'M4 4l16 16M9.500 6A10 10 0 0 1 21 12a14 14 0 0 1-2.500 3M6 8a14 14 0 0 0-3 4 10 10 0 0 0 12 5.500',
  stop: 'M6 6h12v12H6z',
  power: 'M12 3v9M7 6.500a8 8 0 1 0 10 0',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M15.500 8.500l-2 5-5 2 2-5z',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4',
  calculator: 'M6 3h12v18H6zM9 6.500h6M9 11h.01M12 11h.01M15 11h.01M9 14.500h.01M12 14.500h.01M15 14.500h.01M9 18h.01M12 18h3',
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  video: 'M3 6h18v12H3zM10 9.500v5l4.500-2.500z',
  short: 'M7 3h10v18H7zM10.500 9.500v5l4-2.500z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  music: 'M9 18V6l10-2v12M6.500 15.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M16.500 13.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.500 8.500h.01',
  translate: 'M4 6h9M8.500 4v2M11 6c-1 4-4 7-7 8M6 9c1 2 3 4 5 5M13 20l4-10 4 10M14.500 17h5',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  close: 'M6 6l12 12M18 6 6 18',
  hand: 'M8 13V6.500a1.500 1.500 0 0 1 3 0V11M11 10.500V5a1.500 1.500 0 0 1 3 0v5.500M14 11V6.500a1.500 1.500 0 0 1 3 0V14c0 3.700-2 6.500-5.500 6.500-3 0-4.500-1.500-6-4.500l-1.300-2.600a1.400 1.400 0 0 1 2.400-1.400L8 13.500',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  needle: 'M12 3l4.500 9h-9zM12 21l-4.500-9h9z',
  recenter: 'M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  chevron: 'M7 10l5 5 5-5',
  play: 'M8 5v14l11-7z',
  previous: 'M18 5v14l-9-7zM6 5v14',
  undo: 'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2',
  radio: 'M4 9h16v11H4zM7 9l10-5M8 14.500a2 2 0 1 0 .01 0M14 13h3M14 16h3',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 20c1-4 4-6 8-6s7 2 8 6',
  disc: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5',
  ear: 'M7 10a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5 2M10 10a2 2 0 0 1 4 0c0 2-2 2-2 4',
  pause: 'M8 5v14M16 5v14',
  folder: 'M3 6h6l2 2h10v11H3z',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  center: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  resize: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6',
  torch: 'M8 3h8v4l-2 4v10h-4V11L8 7zM12 14v2',
  spark: 'M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z',
  next: 'M6 5v14l9-7zM18 5v14',
  mute: 'M4 9.500h4l5-4.500v14l-5-4.500H4zM17 9.500l5 5M22 9.500l-5 5',
  sound: 'M4 9.500h4l5-4.500v14l-5-4.500H4zM16.500 9a4.500 4.500 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM9 13h6M12 10v6',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  rotate: 'M8 3h8v18H8zM3 9V6h3M21 15v3h-3',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 21 21',
  lyrics: 'M4 6h7M4 11h11M4 16h5M18 5v11M15.500 14a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M18 5c0 2 3 2 3 4.500',
  chat: 'M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12h5',
  headset: 'M5 14v-2a7 7 0 0 1 14 0v2M5 13h3v6H5zM16 13h3v6h-3M19 19c0 2-2 2-5 2',
  laptop: 'M6 5h12v10H6zM3 19h18l-3-4H6z',
};

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name] ?? ICONS.center);
  svg.append(path);
  return svg;
}

export function setIcon(button, name) {
  button.querySelector('.icon')?.replaceWith(icon(name));
}

/** Botón con icono. Sin etiqueta visible, el texto queda para lectores de pantalla. */
export function button({ label, iconName, showLabel = false, className = '', onClick, pressed, type = 'button' }) {
  const element = h('button', { type, class: `btn ${className}`.trim(), on: onClick ? { click: onClick } : {} });
  if (iconName) element.append(icon(iconName));
  if (showLabel) element.append(h('span', { class: 'btn-label', text: label }));
  else element.setAttribute('aria-label', label);
  if (pressed !== undefined) element.setAttribute('aria-pressed', String(pressed));
  return element;
}

/** Cambia el texto solo si es distinto: evita recalcular la página 60 veces. */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** Lista de lecturas "nombre: valor". */
export function readoutList(rows) {
  const values = {};
  const list = h('dl', { class: 'readouts' });
  for (const [key, name] of rows) {
    values[key] = h('dd', { text: '–' });
    list.append(h('div', {}, h('dt', { text: name }), values[key]));
  }
  return { list, values, set: (key, text) => setText(values[key], text ?? '–') };
}

export function formatNumber(value, digits = 0) {
  return value.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).replace('-', '−');
}
