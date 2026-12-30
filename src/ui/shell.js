import { BRAND } from '../config/brand.js';
import { getMode } from '../config/modes.js';
import { availableViews, viewFactor, viewLabel, VIEWS } from '../camera/view.js';
import { button, formatNumber, h, icon, setIcon, setText } from './dom.js';

const CAPTURING = ['requesting', 'live', 'interrupted'];

/** Controles de abajo. Solo los que sirven en el modo en que estás. */
export function createDock({ store, settings, run }) {
  const home = button({ label: 'Inicio', iconName: 'grid', onClick: () => run('ui.home') });
  const views = h('div', { class: 'dock-views', role: 'group', 'aria-label': 'Cámara' });
  const pills = VIEWS.map((factor) => {
    const pill = h('button', { type: 'button', class: 'dock-view', 'aria-label': `Cámara a ${viewLabel(factor)}`, on: { click: () => run('camera.set_view', { factor }) } });
    views.append(pill);
    return pill;
  });
  const hand = button({
    label: 'Control con la mano',
    iconName: 'hand',
    pressed: settings.get('hands'),
    onClick: () => run('hands.set', { enabled: !settings.get('hands') }),
  });
  // Por accidente dejaría sin manos a quien lleva el visor: hay que mantenerlo.
  hand.dataset.hold = '900';
  const torch = button({ label: 'Linterna', iconName: 'torch', pressed: false, onClick: () => run('camera.set_torch', { on: !store.get().camera.torch }) });
  const options = button({ label: 'Ajustes', iconName: 'sliders', onClick: () => run('ui.open_settings') });
  const clean = button({ label: 'Modo limpio', iconName: 'hide', onClick: () => run('ui.toggle_clean') });
  const element = h('div', { class: 'dock', role: 'toolbar', 'aria-label': 'Controles' }, home, views, torch, hand, options, clean);

  store.watch(
    ['mode', 'camera', 'zoom'],
    ({ mode, camera, zoom }) => {
      views.hidden = camera.state !== 'live' || !getMode(mode)?.usesCamera;
      torch.hidden = views.hidden;
      torch.setAttribute('aria-pressed', String(Boolean(camera.torch)));
      const factor = viewFactor(camera, zoom.value);
      const offered = availableViews(camera.cameras);
      // Entre dos pasos se marca el de abajo, con el aumento exacto escrito.
      const current = [...offered].reverse().find((view) => view <= factor + 0.001) ?? offered[0];
      VIEWS.forEach((view, i) => {
        pills[i].hidden = !offered.includes(view);
        pills[i].setAttribute('aria-pressed', String(view === current));
        setText(pills[i], view === current ? viewLabel(factor) : String(view).replace('.', ','));
      });
    },
    { immediate: true },
  );
  store.watch(['launcher', 'mode'], ({ launcher, mode }) => home.setAttribute('aria-pressed', String(mode === 'spatial' && launcher)), { immediate: true });
  settings.on('change:hands', (on) => hand.setAttribute('aria-pressed', String(on)));
  // Punto lleno: te veo la mano. Aro: la busco.
  store.watch(['hands'], ({ hands }) => {
    if (hands.status === 'ready') hand.dataset.seen = String(hands.present);
    else delete hand.dataset.seen;
  }, { immediate: true });
  return element;
}

/** Estados en los que no hay nada que contar: la isla se queda en la hora. */
const QUIET = ['active', 'analyzing', 'saving'];
const QUIET_AFTER_MS = 2600;

/**
 * La isla de arriba: el asistente, lo que tenga que decir y la hora. Se encoge cuando
 * todo va bien. Pulsarla abre el micrófono; otra vez, lo cierra.
 */
export function createIsland({ store, settings, onOpen, canListen = false }) {
  const canvas = h('canvas', { class: 'sphere', 'aria-hidden': 'true' });
  const message = h('span', { class: 'island-message', 'aria-live': 'polite' });
  const time = h('time', { class: 'clock' });
  const video = h('b', { text: '–' });
  const render = h('b', { text: '–' });
  const fps = h('span', { class: 'fps' }, h('span', {}, 'Vídeo ', video), h('span', {}, 'Interfaz ', render));
  const element = h(
    'button',
    { type: 'button', class: 'island', 'aria-label': canListen ? `Hablar con ${BRAND.assistant}` : `${BRAND.assistant}, estado del sistema`, on: { click: onOpen } },
    canvas,
    h('span', { class: 'island-text' }, message),
    fps,
    time,
    canListen && icon('mic'),
  );

  const tickClock = () => {
    const now = new Date();
    setText(time, now.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }));
    setTimeout(tickClock, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  };
  tickClock();
  const visibility = () => {
    time.hidden = !settings.get('showClock');
    fps.hidden = !settings.get('showFps');
  };
  settings.on('change:showClock', visibility);
  settings.on('change:showFps', visibility);
  visibility();

  let timer = null;
  let guide = null;
  const speak = () => {
    const { sphere } = store.get();
    // Un problema va antes que una indicación.
    const line = sphere.state === 'error' ? null : guide;
    setText(message, line ?? sphere.message);
    element.classList.toggle('is-guiding', line !== null);
    element.classList.remove('is-quiet');
    clearTimeout(timer);
    const brief = QUIET.includes(sphere.state) || sphere.brief;
    if (line === null && brief && !sphere.keep) timer = setTimeout(() => element.classList.add('is-quiet'), QUIET_AFTER_MS);
  };
  store.watch(['sphere'], speak, { immediate: true });
  store.watch(['fpsVideo', 'fpsRender'], ({ fpsVideo, fpsRender }) => {
    setText(video, fpsVideo === null ? '–' : formatNumber(fpsVideo));
    setText(render, fpsRender === null ? '–' : formatNumber(fpsRender));
  });
  return {
    element,
    canvas,
    /** @param line qué hacer con la mano ahora, o null */
    setGuide(line) {
      if (line === guide) return;
      guide = line;
      speak();
    },
  };
}

/**
 * Brújula. No está nunca en pantalla salvo que se pida. Dice el rumbo con palabras,
 * que es lo que se quiere saber; sin una lectura del sensor lo reconoce.
 */
export function createCompass({ settings, read, cardinalName }) {
  const needle = icon('needle');
  const text = h('span', { text: 'Buscando el norte' });
  const element = h('div', { class: 'compass', role: 'status', 'aria-label': 'Brújula', hidden: !settings.get('compass') }, needle, text);
  settings.on('change:compass', (on) => { element.hidden = !on; });
  let last = -Infinity;
  return {
    element,
    update(t) {
      if (element.hidden || t - last < 120) return;
      last = t;
      const pose = read();
      if (pose?.heading == null) {
        setText(text, 'Buscando el norte');
        return;
      }
      // La aguja señala al norte de verdad: si giras a la derecha, ella a la izquierda.
      needle.style.transform = `rotate(${-pose.heading}deg)`;
      const margin = pose.accuracy > 0 ? `, ±${Math.round(pose.accuracy)}°` : '';
      setText(text, `${cardinalName(pose.heading)}, ${Math.round(pose.heading) % 360}°${margin}`);
    },
  };
}

/**
 * Botón de corte. Está fuera de la capa escalada y del modo limpio: siempre
 * visible y siempre en el mismo sitio mientras la cámara captura.
 */
/** Salir del modo, con el dedo. Con la mano no hace falta apuntarle: basta con mantener la pinza. */
export function createExitButton({ store, run }) {
  const element = button({ label: 'Salir', iconName: 'close', showLabel: true, className: 'mode-exit', onClick: () => run('mode.exit') });
  store.watch(['mode', 'started', 'clean', 'playing'], ({ mode, started, clean, playing }) => {
    element.hidden = !started || !mode || mode === 'spatial' || clean || playing;
  }, { immediate: true });
  return element;
}

export function createCameraSwitch({ store, camera, run }) {
  const element = button({ label: 'Detener', iconName: 'stop', showLabel: true, className: 'camera-switch' });
  const label = element.querySelector('.btn-label');
  // Con la mano hay que mantener la pinza: sin cámara no hay mano que la encienda.
  element.dataset.hold = '900';

  // El corte responde al apoyar el dedo, sin esperar a que se levante.
  element.addEventListener('pointerdown', () => {
    // Si el dedo anterior se levantó fuera, el aviso de "ya detenida" sobra.
    delete element.dataset.stopped;
    if (!CAPTURING.includes(camera.state)) return;
    camera.stop('botón');
    element.dataset.stopped = 'true';
  });
  element.addEventListener('click', () => {
    if (element.dataset.stopped) {
      delete element.dataset.stopped;
      return;
    }
    run(CAPTURING.includes(camera.state) ? 'camera.stop' : 'camera.start');
  });

  store.watch(
    ['camera', 'mode', 'started'],
    ({ camera: info, mode, started }) => {
      const capturing = CAPTURING.includes(info.state);
      element.hidden = !capturing && (!started || !getMode(mode)?.usesCamera || info.state === 'error');
      element.classList.toggle('is-stop', capturing);
      setText(label, capturing ? 'Detener' : 'Encender');
      element.setAttribute('aria-label', capturing ? 'Detener la cámara' : 'Encender la cámara');
      const name = capturing ? 'stop' : 'power';
      if (element.dataset.icon !== name) {
        element.dataset.icon = name;
        setIcon(element, name);
      }
    },
    { immediate: true },
  );
  return element;
}

/** Tarjeta de fallo de cámara: qué pasa y qué hacer. */
export function createCameraNotice({ store, run }) {
  const title = h('h2');
  const detail = h('p');
  const action = button({ label: 'Reintentar', showLabel: true, className: 'btn-primary', onClick: () => run('camera.start') });
  const element = h('section', { class: 'notice', role: 'alert', hidden: true }, title, detail, action);
  store.watch(
    ['camera', 'mode', 'started'],
    ({ camera, mode, started }) => {
      const show = started && camera.state === 'error' && Boolean(getMode(mode)?.usesCamera);
      element.hidden = !show;
      if (!show) return;
      setText(title, camera.error.title);
      setText(detail, camera.error.detail);
      action.hidden = camera.error.action === null;
      setText(action.querySelector('.btn-label'), camera.error.action === 'tap' ? 'Encender cámara' : 'Reintentar');
    },
    { immediate: true },
  );
  return element;
}

export function createRotateNotice() {
  return h(
    'section',
    { class: 'rotate' },
    icon('rotate'),
    h('h2', { text: 'Gira el teléfono en horizontal' }),
    h('p', { text: 'Si no gira, quita el bloqueo de orientación en el Centro de control.' }),
  );
}
