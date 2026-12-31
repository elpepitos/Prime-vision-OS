import { clamp } from '../core/geometry.js';
import { CONTROLS_PX, room } from '../spatial/room.js';
import { button, h } from '../ui/dom.js';

const MIN = { w: 210, h: 130 };
const MAX_WINDOWS = 5;
/** Alto de la barra que cuelga bajo cada ventana. */
const BAR = 54;
/** Separación entre ventanas vecinas, en píxeles a tamaño natural. */
const GAP = 26;
/** Alto que se permite cuando la vista puede ir a buscarlo. */
const ROOMY = 250;
/** La barra de una ventana estrecha sobresale por los lados. */
const BAR_WIDTH = 360;
/** Qué parte de una fijada tiene que estar tapada para que se apague. */
const COVERED = 0.2;
const SCALE = { min: 0.6, max: 1.9 };
/** Apuntando con la cabeza se puede mirar por partes: ahí caben de pared. */
const WALL = 3.2;
/** Tamaños por los que pasa el botón. */
const STEPS = [0.75, 1, 1.35, 1.8];
const WALL_STEPS = [...STEPS, 2.4, WALL];
/** De pie, como un teléfono. Más alta que la pantalla no: se tiene que ver entera al girarla. */
const TALL = { w: 256, h: 456 };
/** Lo que hay que mover la mano o el dedo para que deje de ser una pulsación. */
const GRAB_PX = 12;
const NUDGE = { left: [-20, 0], right: [20, 0], up: [0, 10], down: [0, -10] };
const MAX_PITCH = 48;
/** Lejos y cerca: 1 es a la distancia normal, 2 el doble de lejos. */
const DISTANCE = { min: 0.6, max: 4 };
const DISTANCE_STEP = 1.45;
/** Lo que tiene que cambiar el tamaño de la mano para que cuente como empujar o tirar. */
const PUSH_FREE = 0.13;
const PUSH_POWER = 1.5;

const RAD = Math.PI / 180;

/**
 * Ventanas en el espacio. Cada una tiene una dirección, no unas coordenadas: si giras
 * la cabeza se quedan en su sitio, y al arrastrarlas siguen a la mano aunque gires.
 *
 * Una ventana fijada no se deja mover ni reordenar, y `places` recuerda su sitio.
 *
 * Escucha PointerEvent en `window` y no captura el puntero: funcionan igual con el
 * dedo, el ratón y la mano.
 */
export class WindowManager {
  #space;
  #getStage;
  #getScale;
  #roomy;
  #tray;
  #log;
  #onChange;
  #windows = new Map();
  #top = 1;
  #grab = null;
  #scaling = null;
  #pending = null;
  #veiled = false;
  #leaving = false;
  #onUse;
  #places;

  /**
   * @param roomy () => boolean, si se puede salir de la pantalla: apuntando con la cabeza basta
   *   con mirar un poco más abajo, y a cambio todo es más grande
   * @param places memoria de sitios: { recall(id), keep(id, sitio), forget(id) } */
  constructor({ space, getStage, getScale = () => 1, roomy = () => false, tray = null, log, onChange = () => {}, onUse = () => {}, places = null }) {
    this.#space = space;
    this.#getStage = getStage;
    this.#getScale = getScale;
    this.#roomy = roomy;
    this.#tray = tray;
    this.#log = log;
    this.#onChange = onChange;
    this.#onUse = onUse;
    this.#places = places;
    window.addEventListener('pointermove', this.#onMove);
    window.addEventListener('pointerup', this.#onEnd);
    window.addEventListener('pointercancel', this.#onEnd);
  }

  get openIds() {
    return [...this.#windows.keys()];
  }

  get minimizedIds() {
    return [...this.#windows.values()].filter((entry) => entry.minimized).map((entry) => entry.id);
  }

  get pinnedIds() {
    return [...this.#windows.values()].filter((entry) => entry.pinned).map((entry) => entry.id);
  }

  /** Las que se ven ahora, para saber sobre qué pasa la mano. */
  get visible() {
    return [...this.#windows.values()].filter((entry) => !entry.minimized && entry.item.shown && (!this.#veiled || entry.pinned)).map((entry) => entry.element);
  }

  /** La ventana a la que van los gestos: la última que se tocó y sigue a la vista. */
  get #active() {
    const shown = [...this.#windows.values()].filter((entry) => !entry.minimized);
    return shown.reduce((top, entry) => (!top || entry.order > top.order ? entry : top), null);
  }

  get activeId() {
    return this.#active?.id ?? null;
  }

  /** @param at sitio guardado: la abre fijada ahí, sin traerla delante */
  async open(app, context, at = null) {
    if (this.#windows.has(app.id)) {
      this.restore(app.id);
      return this.#windows.get(app.id);
    }
    if (this.#windows.size >= MAX_WINDOWS) throw new Error(`Hay ${MAX_WINDOWS} ventanas abiertas. Cierra una antes.`);

    const body = h('div', { class: 'window-body' });
    const bar = h(
      'div',
      { class: 'window-bar' },
      button({ label: `Cerrar ${app.name}`, iconName: 'close', onClick: () => this.close(app.id) }),
      h('span', { class: 'window-handle', text: app.name }),
      button({ label: `Cambiar el tamaño de ${app.name}`, iconName: 'resize', onClick: () => this.stepScale(app.id) }),
      button({ label: `Poner ${app.name} en vertical`, iconName: 'rotate', className: 'window-turn', onClick: () => this.turn(app.id) }),
      button({ label: `Fijar ${app.name} aquí`, iconName: 'pin', pressed: false, className: 'window-pin', onClick: () => this.pin(app.id) }),
      button({ label: `Minimizar ${app.name}`, iconName: 'minus', onClick: () => this.minimize(app.id) }),
    );
    const grip = h('div', { class: 'window-grip', 'aria-hidden': 'true' });
    const glass = h('div', { class: 'window-glass' }, body);
    const element = h('section', { class: 'window', 'aria-label': app.name, data: { app: app.id } }, glass, bar, grip);

    const stage = this.#getStage();
    const scale = this.#getScale();
    const free = Math.max(room(stage).height / scale - BAR, this.#roomy() ? app.roomy ?? ROOMY : 0);
    const wanted = app.compact && app.size.h > free ? app.compact : app.size;
    const flat = { w: Math.min(wanted.w, (stage.width * 0.9) / scale), h: clamp(wanted.h, MIN.h, Math.max(MIN.h, free)) };
    // Una calculadora ya nace de pie: girarla es tumbarla.
    const born = flat.h > flat.w ? 'tall' : 'wide';
    const shape = at?.shape ?? born;
    const entry = { id: app.id, minWidth: app.minWidth ?? MIN.w, name: app.name, icon: app.icon, element, flat, born, other: app.turned ?? null, shape, size: null, item: null, zoom: at?.zoom ?? app.zoom ?? 1, distance: at?.distance ?? 1, pinned: Boolean(at), minimized: false, moved: Boolean(at), order: 0, dispose: null };
    this.#form(entry);
    const place = at ? { yaw: at.yaw, pitch: at.pitch } : this.#gaze();
    entry.item = this.#space.add(element, { ...place, scale: scale * entry.zoom, distance: entry.distance });
    this.#windows.set(app.id, entry);
    this.#showPin(entry);
    if (this.#veiled && !entry.pinned) element.classList.add('is-veiled');
    this.#arrange(entry);
    this.#focus(entry);
    this.#changed(at ? 'recall' : 'open');

    // Se agarra por cualquier parte que no sea un botón. En el cristal espera a que se
    // mueva: podría ser una pulsación o querer escribir.
    element.addEventListener('pointerdown', (event) => {
      this.#focus(entry);
      // Dentro de una web, arrastrar es bajar la página: la ventana se mueve por su barra.
      if (event.target.closest('button, input, select, a, .window-grip, .site-hole')) return;
      if (entry.pinned) {
        if (event.target.closest('.window-bar')) this.#onUse('pinned');
        return;
      }
      if (event.target.closest('.window-bar')) this.#start(entry, 'move', event);
      else if (!this.#grab && !(event.button > 0)) this.#pending = { entry, id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    grip.addEventListener('pointerdown', (event) => !entry.pinned && this.#start(entry, 'resize', event));

    try {
      const { mount } = await app.load();
      if (!this.#windows.has(app.id)) return null;
      entry.dispose = mount(body, context) ?? null;
    } catch (error) {
      this.close(app.id);
      this.#log?.error('ventanas', `No se pudo abrir ${app.name}`, error?.message);
      throw new Error(`No se pudo abrir ${app.name}`);
    }
    return entry;
  }

  close(id) {
    const entry = this.#windows.get(id);
    if (!entry) return false;
    if (this.#pending?.entry === entry) this.#pending = null;
    this.#windows.delete(id);
    if (this.#grab?.entry === entry) this.#grab = null;
    if (this.#scaling?.entry === entry) this.#scaling = null;
    try {
      entry.dispose?.();
    } catch (error) {
      this.#log?.warn('ventanas', `Fallo al cerrar "${id}"`, error?.message);
    }
    this.#space.remove(entry.item);
    // Al salir del escritorio se cierran todas: eso no es quitarla de su sitio.
    if (entry.pinned && !this.#leaving) this.#places?.forget(id);
    this.#changed();
    return true;
  }

  closeAll() {
    for (const id of this.openIds) this.close(id);
  }

  /** @param id si falta, la ventana activa */
  minimize(id = this.activeId) {
    const entry = this.#windows.get(id);
    if (!entry || entry.minimized) return null;
    if (this.#grab?.entry === entry) this.#grab = null;
    entry.minimized = true;
    entry.element.hidden = true;
    this.#changed();
    return id;
  }

  restore(id) {
    const entry = this.#windows.get(id);
    if (!entry) return false;
    entry.minimized = false;
    entry.element.hidden = false;
    this.#focus(entry);
    // Si quedó a la espalda, vuelve a donde se mira. Una fijada sigue en su sitio.
    if (entry.pinned) {
      this.#changed();
      return true;
    }
    if (!entry.moved) this.#arrange(entry);
    else if (!entry.item.shown || !this.#inSight(entry)) this.#space.move(entry.item, this.#gaze());
    this.#changed();
    return true;
  }

  minimizeAll() {
    for (const id of this.openIds) this.minimize(id);
  }

  restoreAll() {
    for (const id of this.minimizedIds) this.restore(id);
  }

  /** Trae todas delante, una al lado de otra, también las que se movieron a mano. */
  gather() {
    const shown = [...this.#windows.values()].filter((entry) => !entry.minimized && !entry.pinned);
    for (const entry of shown) {
      entry.moved = false;
      this.#setDistance(entry, 1);
    }
    this.#arrange(this.#active);
    return shown.length;
  }

  /** Dos manos: acerca o aleja la ventana activa, con todo lo que lleva dentro. */
  startScale() {
    const entry = this.#active?.pinned ? null : this.#active;
    this.#scaling = entry ? { entry, zoom: entry.zoom } : null;
    return entry?.id ?? null;
  }

  get #most() {
    return this.#roomy() ? WALL : SCALE.max;
  }

  scaleTo(factor) {
    if (!this.#scaling) return;
    const { entry, zoom } = this.#scaling;
    entry.zoom = clamp(zoom * factor, SCALE.min, this.#most);
    this.#space.move(entry.item, { scale: entry.zoom * this.#getScale() });
  }

  endScale() {
    if (this.#scaling) this.#keepBar(this.#scaling.entry);
    this.#scaling = null;
  }

  /** El botón de tamaño: al siguiente más grande y, del mayor, al más pequeño. */
  stepScale(id = this.activeId) {
    const entry = this.#windows.get(id);
    if (!entry) return null;
    const steps = this.#roomy() ? WALL_STEPS : STEPS;
    entry.zoom = steps.find((step) => step > entry.zoom + 0.04) ?? steps[0];
    this.#space.move(entry.item, { scale: entry.zoom * this.#getScale() });
    if (!entry.moved) this.#arrange(entry);
    this.#keepBar(entry);
    this.#onUse('resize');
    return entry.zoom;
  }

  /**
   * De horizontal a vertical, o al revés, sin moverse de su sitio.
   * @param shape 'tall' o 'wide'; si falta, la otra
   * @returns { app, shape, changed }, o null si no hay ventana
   */
  turn(id = this.activeId, shape = null) {
    const entry = this.#windows.get(id);
    if (!entry) return null;
    const next = shape ?? (entry.shape === 'tall' ? 'wide' : 'tall');
    if (next === entry.shape) return { app: entry.id, shape: next, changed: false };
    entry.shape = next;
    this.#form(entry);
    const scale = this.#getScale();
    const free = (room(this.#getStage()).height + 40) / ((entry.size.h + BAR) * scale);
    // Pudiendo mirar arriba y abajo no hace falta que quepa de una vez: mejor grande.
    entry.zoom = clamp(next === 'tall' ? Math.min(1, Math.max(free, this.#roomy() ? 0.82 : 0)) : 1, SCALE.min, this.#most);
    this.#space.move(entry.item, { scale: entry.zoom * scale });
    if (!entry.moved) this.#arrange(entry);
    this.#keepBar(entry);
    if (entry.pinned) this.#places?.keep(entry.id, this.placeOf(entry.id));
    this.#onUse('turn');
    return { app: entry.id, shape: next, changed: true };
  }

  /** Un paso más lejos o más cerca. */
  stepDistance(direction) {
    const entry = this.#active;
    if (!entry || entry.pinned) return null;
    const before = entry.distance;
    this.#setDistance(entry, before * (direction === 'farther' ? DISTANCE_STEP : 1 / DISTANCE_STEP));
    entry.moved = true;
    return { id: entry.id, distance: entry.distance, changed: Math.abs(entry.distance - before) > 0.02 };
  }

  /**
   * Con la ventana agarrada, estirar el brazo la aleja y recogerlo la acerca.
   * @param factor tamaño de la mano ahora respecto al que tenía al agarrar
   */
  push(factor) {
    const grab = this.#grab;
    if (grab?.kind !== 'move' || !(factor > 0)) return;
    const away = Math.log(1 / factor);
    const free = Math.log(1 + PUSH_FREE);
    const real = Math.sign(away) * Math.max(0, Math.abs(away) - free);
    this.#setDistance(grab.entry, grab.distance * Math.exp(real * PUSH_POWER));
  }

  /**
   * Clava una ventana donde está, o la suelta.
   * @returns el identificador, o null si no hay ninguna
   */
  pin(id = this.activeId, on = null) {
    const entry = this.#windows.get(id);
    if (!entry) return null;
    const next = on ?? !entry.pinned;
    if (next === entry.pinned) return id;
    entry.pinned = next;
    entry.moved = true;
    if (this.#grab?.entry === entry) this.#drop();
    this.#showPin(entry);
    entry.element.classList.toggle('is-veiled', this.#veiled && !next);
    if (!next) entry.element.classList.remove('is-shaded');
    if (next) this.#places?.keep(id, this.placeOf(id));
    else this.#places?.forget(id);
    this.#onUse(next ? 'pin' : 'unpin');
    this.#changed('pin');
    return id;
  }

  /**
   * Las fijadas que quedan detrás de `front`, o de la ventana en uso, se apagan: si no, no se
   * lee ninguna de las dos.
   */
  shade(front) {
    const shown = [...this.#windows.values()].filter((entry) => !entry.minimized);
    if (!shown.some((entry) => entry.pinned)) return;
    const active = this.#active;
    const area = (front ?? (active && !active.pinned ? active.element : null))?.getBoundingClientRect();
    for (const { element, pinned } of shown) {
      if (!pinned) continue;
      const box = element.getBoundingClientRect();
      const across = area ? Math.min(box.right, area.right) - Math.max(box.left, area.left) : 0;
      const down = area ? Math.min(box.bottom, area.bottom) - Math.max(box.top, area.top) : 0;
      const covered = across > 0 && down > 0 ? (across * down) / (box.width * box.height) : 0;
      const under = covered > COVERED;
      if (element.classList.contains('is-shaded') !== under) element.classList.toggle('is-shaded', under);
    }
  }

  placeOf(id) {
    const entry = this.#windows.get(id);
    if (!entry) return null;
    const { yaw, pitch } = entry.item.target;
    return { yaw, pitch, distance: entry.distance, zoom: entry.zoom, shape: entry.shape };
  }

  /** Corrige hacia dónde queda una fijada, cuando la referencia de giro ha cambiado. */
  replace(id, { yaw, pitch }) {
    const entry = this.#windows.get(id);
    if (entry?.pinned) this.#space.move(entry.item, { yaw, pitch });
  }

  /** Un paso en una dirección, para quien lo pide con la voz. */
  nudge(direction) {
    const entry = this.#active;
    if (!entry || entry.pinned) return null;
    const [yaw, pitch] = NUDGE[direction];
    entry.moved = true;
    const { target } = entry.item;
    this.#space.move(entry.item, { yaw: target.yaw + yaw, pitch: clamp(target.pitch + pitch, -MAX_PITCH, MAX_PITCH) });
    return entry.id;
  }

  /** Con Inicio delante, las ventanas se apartan; al cerrarlo vuelven donde estaban. */
  veil(on) {
    this.#veiled = on;
    // Las fijadas son parte de la habitación: se quedan a la vista.
    for (const { element, pinned } of this.#windows.values()) element.classList.toggle('is-veiled', on && !pinned);
  }

  /** Tras girar el teléfono o cambiar la escala, nada queda más grande que la pantalla. */
  refit() {
    const stage = this.#getStage();
    const scale = this.#getScale();
    for (const entry of this.#windows.values()) {
      // Una puesta de pie se sale por arriba y por abajo a propósito, si se puede mirar allí.
      const tall = entry.shape !== entry.born || this.#roomy() ? entry.size.h : 0;
      entry.size.w = clamp(entry.size.w, entry.minWidth, Math.max(entry.minWidth, (stage.width * 0.94) / scale));
      entry.size.h = clamp(entry.size.h, MIN.h, Math.max(MIN.h, (stage.height - 90) / scale, tall));
      this.#measure(entry);
      this.#space.move(entry.item, { scale: entry.zoom * scale });
    }
  }

  /** Una vez por fotograma, antes de dibujar: lo agarrado sigue a la mano. */
  frame() {
    const grab = this.#grab;
    if (!grab) return;
    const { entry, kind, x, y } = grab;
    if (kind === 'move') {
      const at = this.#space.directionAt(x, y);
      this.#space.move(entry.item, { yaw: at.yaw + grab.yaw, pitch: clamp(at.pitch + grab.pitch, -MAX_PITCH, MAX_PITCH) });
      return;
    }
    // El centro no se mueve y la esquina va con el dedo: crece todo, letra incluida.
    const center = this.#centerOf(entry);
    const reach = Math.hypot(x - center.x, y - center.y);
    entry.zoom = clamp((grab.zoom * reach) / grab.reach, SCALE.min, this.#most);
    this.#space.move(entry.item, { scale: entry.zoom * this.#getScale() });
  }

  destroy() {
    this.#leaving = true;
    this.closeAll();
    window.removeEventListener('pointermove', this.#onMove);
    window.removeEventListener('pointerup', this.#onEnd);
    window.removeEventListener('pointercancel', this.#onEnd);
  }

  // ---------------------------------------------------------------- interno

  /** Hacia dónde se mira, un poco más arriba: el centro del hueco que dejan los controles. */
  #gaze() {
    const { cx, cy } = room(this.#getStage());
    const { yaw, pitch } = this.#space.directionAt(cx, cy);
    return { yaw, pitch: clamp(pitch, -30, 30) };
  }

  /** Al crecer, sube lo justo para que su barra no quede debajo de los controles. */
  #keepBar(entry) {
    const { width, height } = this.#getStage();
    const { target } = entry.item;
    const seen = this.#space.pointOf(target.yaw, target.pitch);
    if (!seen || Math.abs(seen.x - width / 2) > width / 2) return;
    const half = (((entry.size.h + BAR) / 2) * entry.zoom * this.#getScale()) / entry.distance;
    const over = Math.min(seen.y + half - (height - CONTROLS_PX), half * 0.8);
    if (over <= 0) return;
    const lifted = this.#space.directionAt(seen.x, seen.y - over);
    this.#space.move(entry.item, { yaw: target.yaw, pitch: clamp(lifted.pitch, -MAX_PITCH, MAX_PITCH) });
  }

  #centerOf(entry) {
    const box = entry.element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  #inSight(entry) {
    const gaze = this.#gaze();
    const half = Math.atan(this.#getStage().width / 2 / this.#space.focal) / RAD;
    return Math.abs(((entry.item.target.yaw - gaze.yaw + 540) % 360) - 180) < half * 0.8;
  }

  /**
   * En fila, como páginas abiertas en arco a tu alrededor. Lo que la persona ha
   * colocado a mano no se toca.
   * @param front la que tiene que quedar delante si la fila no cabe
   */
  #arrange(front) {
    const row = [...this.#windows.values()].filter((entry) => !entry.minimized && !entry.moved);
    if (!row.length) return;
    const gaze = this.#gaze();
    const view = this.#getStage().width;
    const angle = (px) => Math.atan(px / this.#space.focal) / RAD;
    const wide = row.map((entry) => (Math.max(entry.size.w, BAR_WIDTH) * entry.zoom * this.#getScale()) / entry.distance + GAP);
    const total = wide.reduce((sum, value) => sum + value, 0);
    const fits = total <= view + GAP;

    if (!fits && !this.#space.anchored) {
      // Sin giroscopio no se puede mirar a un lado: en abanico, para que asomen todas.
      const order = [...row].sort((a, b) => a.order - b.order);
      order.forEach((entry, i) => {
        const free = Math.max(0, view - wide[row.indexOf(entry)]);
        const step = order.length > 1 ? i / (order.length - 1) - 0.5 : 0;
        this.#space.move(entry.item, { yaw: gaze.yaw + angle(step * free), pitch: gaze.pitch });
      });
      return;
    }
    let at = -total / 2;
    const centers = wide.map((value) => {
      at += value;
      return at - value / 2;
    });
    const shift = fits ? 0 : centers[Math.max(0, row.indexOf(front))];
    row.forEach((entry, i) => this.#space.move(entry.item, { yaw: gaze.yaw + angle(centers[i] - shift), pitch: gaze.pitch }));
  }

  /** Las medidas que tocan según esté de pie o tumbada. */
  #form(entry) {
    const { shape, born, flat, other } = entry;
    entry.size = shape === born ? { ...flat } : { ...(other ?? (shape === 'tall' ? TALL : { w: Math.max(flat.h, 420), h: 240 })) };
    entry.element.classList.toggle('is-tall', shape === 'tall');
    const turn = entry.element.querySelector('.window-turn');
    turn?.setAttribute('aria-label', `Poner ${entry.name} en ${shape === 'tall' ? 'horizontal' : 'vertical'}`);
    this.#measure(entry);
  }

  #measure({ element, size }) {
    element.style.width = `${Math.round(size.w)}px`;
    element.style.height = `${Math.round(size.h) + BAR}px`;
  }

  #setDistance(entry, value) {
    entry.distance = clamp(value, DISTANCE.min, DISTANCE.max);
    this.#space.move(entry.item, { distance: entry.distance });
    this.#stack();
    // Lo lejano se apaga un poco, como en una habitación.
    entry.element.style.setProperty('--far', clamp((entry.distance - 1) / 3, 0, 1).toFixed(2));
  }

  /** Delante, lo que está más cerca; a la misma distancia, lo último que se tocó. */
  #stack() {
    const near = [...this.#windows.values()].sort((a, b) => Math.round((b.distance - a.distance) * 4) || a.order - b.order);
    near.forEach((entry, i) => { entry.element.style.zIndex = i + 1; });
  }

  #showPin(entry) {
    const pin = entry.element.querySelector('.window-pin');
    entry.element.classList.toggle('is-pinned', entry.pinned);
    pin.setAttribute('aria-pressed', String(entry.pinned));
    pin.setAttribute('aria-label', entry.pinned ? `Soltar ${entry.name}` : `Fijar ${entry.name} aquí`);
  }

  #focus(entry) {
    this.#top += 1;
    entry.order = this.#top;
    this.#stack();
    for (const other of this.#windows.values()) other.element.classList.toggle('is-focused', other === entry);
  }

  /** Bandeja: una ficha por ventana minimizada, para devolverla a la vista. */
  #changed(why = 'list') {
    this.#tray?.replaceChildren(
      ...[...this.#windows.values()].filter((entry) => entry.minimized).map((entry) => {
        const chip = button({ label: entry.name, iconName: entry.icon, showLabel: true, className: 'tray-chip', onClick: () => this.restore(entry.id) });
        chip.setAttribute('aria-label', `Recuperar ${entry.name}`);
        return chip;
      }),
    );
    this.#onChange(this.openIds, this.minimizedIds, { why, pinned: this.pinnedIds });
  }

  /** @param from dónde empezó el gesto, si no es donde está ahora */
  #start(entry, kind, event, from = event) {
    if (this.#grab || event.button > 0) return;
    event.preventDefault();
    const [x, y] = [from.clientX ?? from.x, from.clientY ?? from.y];
    const grab = { entry, kind, id: event.pointerId, x, y, distance: entry.distance };
    if (kind === 'move') {
      const at = this.#space.directionAt(x, y);
      grab.yaw = entry.item.now.yaw - at.yaw;
      grab.pitch = entry.item.now.pitch - at.pitch;
    } else {
      const center = this.#centerOf(entry);
      grab.zoom = entry.zoom;
      grab.reach = Math.max(40, Math.hypot(x - center.x, y - center.y));
    }
    this.#pending = null;
    this.#grab = grab;
    entry.moved = true;
    entry.item.held = true;
    entry.element.classList.add('is-grabbed');
  }

  #onMove = (event) => {
    const wait = this.#pending;
    if (wait && event.pointerId === wait.id && Math.hypot(event.clientX - wait.x, event.clientY - wait.y) > GRAB_PX) {
      this.#start(wait.entry, 'move', event, wait);
    }
    if (!this.#grab || event.pointerId !== this.#grab.id) return;
    this.#grab.x = event.clientX;
    this.#grab.y = event.clientY;
  };

  #onEnd = (event) => {
    if (event.pointerId === this.#pending?.id) this.#pending = null;
    if (!this.#grab || event.pointerId !== this.#grab.id) return;
    // El último movimiento puede no haber tenido aún su fotograma.
    if (event.type === 'pointerup') {
      this.#grab.x = event.clientX;
      this.#grab.y = event.clientY;
      this.frame();
    }
    const { entry, kind } = this.#grab;
    this.#drop();
    if (kind === 'resize') this.#keepBar(entry);
    this.#onUse(kind);
  };

  #drop() {
    this.#grab.entry.item.held = false;
    this.#grab.entry.element.classList.remove('is-grabbed');
    this.#grab = null;
  }
}
