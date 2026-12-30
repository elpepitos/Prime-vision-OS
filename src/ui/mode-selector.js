import { MODES } from '../config/modes.js';
import { button, h, icon, setIcon } from './dom.js';

const COLLAPSE_AFTER_MS = 6000;

/** Selector de modos: una ficha arriba a la izquierda que despliega la lista. */
export function createModeSelector({ settings, onSelect }) {
  let current = null;
  let open = !settings.get('selectorAutoCollapse');
  let timer = null;

  const chip = button({ label: 'Modos', iconName: 'camera', showLabel: true, className: 'selector-chip', onClick: () => setOpen(!open) });
  chip.append(icon('chevron'));
  chip.setAttribute('aria-expanded', 'false');
  const list = h('div', { class: 'selector-list', role: 'group', 'aria-label': 'Modos' });
  const element = h('nav', { class: 'selector', 'aria-label': 'Modos del sistema' }, chip, list);

  function arm() {
    clearTimeout(timer);
    if (open && settings.get('selectorAutoCollapse')) timer = setTimeout(() => setOpen(false), COLLAPSE_AFTER_MS);
  }

  function setOpen(value) {
    open = value;
    // Aunque el selector esté oculto en Ajustes, pedirlo por voz o con la palma lo enseña.
    element.hidden = settings.get('selectorHidden') && !open;
    element.classList.toggle('is-open', open);
    chip.setAttribute('aria-expanded', String(open));
    arm();
  }

  function render() {
    const visible = settings.get('visibleModes');
    list.replaceChildren(
      ...MODES.filter((mode) => visible.includes(mode.id) || mode.id === current).map((mode) => {
        const item = button({
          label: mode.name,
          iconName: mode.icon,
          showLabel: true,
          className: 'selector-item',
          pressed: mode.id === current,
          onClick: () => {
            // Se pliega en el momento, sin esperar a que cargue el modo.
            if (settings.get('selectorAutoCollapse')) setOpen(false);
            onSelect(mode.id);
          },
        });
        item.dataset.mode = mode.id;
        if (mode.level === 'básico') item.append(h('small', { text: 'básico' }));
        return item;
      }),
    );
    const mode = MODES.find((candidate) => candidate.id === current);
    if (mode) {
      setIcon(chip, mode.icon);
      chip.querySelector('.btn-label').textContent = mode.name;
    }
    element.hidden = settings.get('selectorHidden') && !open;
  }

  settings.on('change:visibleModes', render);
  settings.on('change:selectorHidden', render);
  settings.on('change:selectorAutoCollapse', (auto) => setOpen(!auto));
  // Mientras el cursor ronda la lista, no se pliega.
  element.addEventListener('pointerdown', arm);
  element.addEventListener('pointermove', arm);
  setOpen(open);

  return {
    element,
    setOpen,
    get isOpen() {
      return open;
    },
    setCurrent(id) {
      current = id;
      render();
      if (settings.get('selectorAutoCollapse')) setOpen(false);
    },
  };
}
