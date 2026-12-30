/**
 * Gestos sobre la imagen de la cámara: pellizcar para el zoom y tocar para
 * recuperar la interfaz en modo limpio. También anula los gestos de Safari que
 * ampliarían la página entera.
 */
export function attachStageGestures(stage, { getZoom, onZoom, onTap }) {
  const points = new Map();
  let base = null;
  let moved = false;

  const distance = () => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const down = (event) => {
    points.set(event.pointerId, { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY });
    if (points.size === 1) moved = false;
    if (points.size === 2) {
      base = { distance: Math.max(24, distance()), zoom: getZoom() };
      moved = true;
    }
  };
  const move = (event) => {
    const point = points.get(event.pointerId);
    if (!point) return;
    point.x = event.clientX;
    point.y = event.clientY;
    if (Math.hypot(point.x - point.x0, point.y - point.y0) > 10) moved = true;
    if (points.size === 2 && base) onZoom((base.zoom * distance()) / base.distance);
  };
  const end = (event) => {
    if (!points.delete(event.pointerId)) return;
    if (points.size < 2) base = null;
    if (points.size === 0 && !moved && event.type === 'pointerup') onTap();
  };
  const block = (event) => event.preventDefault();

  stage.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
}

/**
 * Teclado físico o mando Bluetooth que se presente como teclado. Dentro del
 * visor no se puede tocar la pantalla: es la alternativa a la mano y a la voz.
 */
export function attachKeyboard(run) {
  const keys = {
    1: ['mode.set', { mode: 'reality' }],
    2: ['mode.set', { mode: 'spatial' }],
    3: ['mode.set', { mode: 'stark' }],
    4: ['mode.set', { mode: 'cinema' }],
    5: ['mode.set', { mode: 'immersive' }],
    '+': ['camera.zoom_step', { direction: 'in' }],
    '-': ['camera.zoom_step', { direction: 'out' }],
    c: ['camera.switch_lens', {}],
    h: ['ui.toggle_clean', {}],
    a: ['ui.open_settings', {}],
    j: ['voice.toggle', {}],
    m: ['ui.toggle_menu', {}],
    Escape: ['camera.stop', {}],
  };
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const command = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!command) return;
    event.preventDefault();
    run(...command);
  });
}
