import { clamp } from '../core/geometry.js';
import { DwellTimer } from './dwell.js';

/**
 * Puntero que no viene del dedo: lo mueve la mano.
 *
 * Emite los mismos PointerEvent que un toque, así que botones y ventanas no
 * saben quién los maneja. Lo que un navegador no permite simular con eventos
 * (deslizadores, listas y desplazamiento) lo resuelve aquí.
 *
 * Marcas que entiende en los elementos:
 *  - data-hold="900"   hay que mantener la pinza esos milisegundos
 *  - data-no-dwell     nunca se pulsa por permanencia
 *  - data-touch="..."  el navegador exige un dedo de verdad; el texto lo explica
 */
export const VIRTUAL_POINTER_ID = 9001;

/** Estados visibles del cursor, en el orden en que suelen darse. */
export const CURSOR_STATES = Object.freeze(['point', 'target', 'pinch', 'click', 'drag', 'lost']);

const CONTROLS = 'button, [role="button"], a[href], input, select, textarea, summary, label';
const SURFACES = '.window-bar, .window-grip, .immersive-canvas, .site-hole';
/** Un dedo en el aire no acierta como sobre el cristal: cerca de un botón, vale. */
const MAGNET_PX = 26;
/** Y una vez elegido, cuesta un poco más soltarlo que cogerlo. */
const STICKY_PX = 12;
/** Entre dos botones pegados, manda el elegido hasta entrar de verdad en el otro. */
const BORDER_PX = 7;
/** Menos que esto es pulso, no intención de arrastrar. */
const TAP_SLACK_PX = 16;
/** Una pinza más larga que esto sobre una lista ya no es una pulsación. */
const TAP_MAX_MS = 1200;
const CLICK_SHOWN_MS = 420;

function scrollerOf(element) {
  for (let node = element; node && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

const nameOf = (element) =>
  (element?.getAttribute('aria-label') || element?.querySelector?.('.btn-label')?.textContent || element?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);

export class VirtualPointer {
  #cursor;
  #label;
  #doc;
  #now;
  #onEvent;
  #x = 0;
  #y = 0;
  #shown = null;
  #press = null;
  #aimed = null;
  #dwell = new DwellTimer();
  #options = { dwell: false, scroll: true, label: true, airHold: 0 };
  #lost = false;
  #pinch = 0;
  #flash = null;
  #glide = null;
  #state = null;
  #text = null;
  #counts = { clicks: 0, dwellClicks: 0, holds: 0, drags: 0, slipped: 0, savedByLoss: 0, cancelledByLoss: 0 };

  /** @param onEvent (nombre, texto) => void con "click", "dwell", "drag", "cancel", "touch" y "air" */
  constructor({ cursor = null, doc = document, now = () => performance.now(), onEvent = () => {} } = {}) {
    this.#cursor = cursor;
    this.#label = cursor?.querySelector('.cursor-label') ?? null;
    this.#doc = doc;
    this.#now = now;
    this.#onEvent = onEvent;
  }

  get position() {
    return { x: this.#x, y: this.#y };
  }

  get counts() {
    return { ...this.#counts };
  }

  get state() {
    return this.#state;
  }

  /** Nombre de lo que tiene debajo, para el diagnóstico. */
  get targetName() {
    return this.#aimed ? nameOf(this.#aimed) : null;
  }

  get aiming() {
    return this.#aimed !== null;
  }

  /** Ni un botón ni una ventana debajo: solo la habitación. */
  get overNothing() {
    return !this.#aimed && !this.#under()?.closest('.space-item, .btn, button, a, input, textarea, iframe');
  }

  get busy() {
    return this.#press !== null;
  }

  get dragging() {
    return Boolean(this.#press?.moved);
  }

  configure({ dwellMs, ...options }) {
    this.#options = { ...this.#options, ...options };
    if (dwellMs) this.#dwell.setTime(dwellMs);
    if (!this.#options.dwell) this.#dwell.cancel();
  }

  move(x, y) {
    this.#x = x;
    this.#y = y;
    if (!this.#shown) {
      this.#shown = { x, y };
      if (this.#cursor) {
        this.#cursor.hidden = false;
        this.#paint();
      }
    }
    if (this.#press) this.#drag();
    else {
      this.#aim(this.#control());
      this.#light();
      this.#dispatch(this.#under(), 'pointermove', 0);
    }
    this.#reflect();
  }

  /** Cada fotograma: el dibujo alcanza al punto, corre la permanencia y la inercia. */
  animate(dt) {
    if (this.#glide) this.#slideOn(dt);
    if (!this.#shown) return;
    if (this.#options.dwell && !this.#press) this.#watchDwell(dt);
    this.#reflect();
    if (!this.#cursor) return;
    const k = 1 - Math.exp(-dt / 24);
    this.#shown.x += (this.#x - this.#shown.x) * k;
    this.#shown.y += (this.#y - this.#shown.y) * k;
    this.#paint();
  }

  /** @param amount de 0, mano abierta, a 1, pinza cerrada */
  setPinch(amount) {
    this.#pinch = amount;
    this.#cursor?.style.setProperty('--pinch', amount.toFixed(2));
  }

  /** La mano no se ve ahora mismo, pero aún se la espera. */
  setLost(lost) {
    if (this.#lost === lost) return;
    this.#lost = lost;
    this.#reflect();
  }

  /**
   * Se cierra la pinza. Un botón corriente se pulsa AQUÍ, no al soltar: esperar a
   * que se abran los dedos daba tiempo a perder la mano o a que se moviera, y el
   * clic desaparecía. Solo se espera donde el gesto puede ser otra cosa.
   */
  down({ slack = TAP_SLACK_PX, drag = true } = {}) {
    if (this.#press) return;
    this.#glide = null;
    this.#aim(this.#control());
    const under = this.#under();
    if (!under) return;
    const control = this.#aimed;
    const target = control ?? under;
    const press = { target, slack, drag, x: this.#x, y: this.#y, t: this.#now(), kind: 'press', moved: false, path: [] };
    this.#press = press;
    this.#dwell.cancel();
    this.#cursor?.style.setProperty('--dwell', '0');

    // Mantener la pinza en el aire también es un gesto: sirve para salir sin apuntar a nada.
    const air = !control && this.#options.airHold > 0 && this.overNothing;
    const hold = air ? this.#options.airHold : Number(control?.dataset.hold);
    if (hold > 0) {
      press.kind = 'hold';
      this.#cursor?.style.setProperty('--hold', `${hold}ms`);
      this.#cursor?.classList.add('is-holding');
      press.timer = setTimeout(() => {
        press.kind = 'done';
        this.#cursor?.classList.remove('is-holding');
        this.#counts.holds += 1;
        if (air) this.#onEvent('air');
        else this.#click(control);
        this.#reflect();
      }, hold);
      return;
    }
    if (!under.closest(SURFACES)) {
      press.scroller = this.#options.scroll ? scrollerOf(under) : null;
      press.scrollTop = press.scroller?.scrollTop;
    }
    if (control?.matches('input[type="range"]')) {
      // Todavía no se sabe si quiere mover el deslizador o la lista que lo contiene.
      press.kind = 'slider';
      return;
    }
    this.#dispatch(target, 'pointerdown', 1);
    if (control && !press.scroller) {
      press.kind = 'done';
      this.#dispatch(target, 'pointerup', 0);
      this.#click(target);
    }
    this.#reflect();
  }

  up() {
    const press = this.#end();
    if (!press) return;
    this.#dwell.block(this.position);
    if (press.kind === 'slider') {
      this.#slide(press.target);
      press.target.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (press.kind === 'press') {
      this.#dispatch(press.moved ? this.#under() ?? press.target : press.target, 'pointerup', 0);
      if (!press.moved) this.#click(press.target);
      else if (press.scroller) this.#startGlide(press);
    }
    this.#reflect();
  }

  /**
   * Suelta sin terminar el gesto.
   * @param lost la mano desapareció. Si era una pulsación corta y quieta, la
   *   intención ya estaba clara y se completa.
   */
  cancel({ lost = false } = {}) {
    const press = this.#end();
    if (!press) return;
    if (press.kind === 'press') {
      const control = press.target.closest(CONTROLS);
      if (lost && control && !press.moved && this.#now() - press.t < TAP_MAX_MS) {
        this.#counts.savedByLoss += 1;
        this.#dispatch(press.target, 'pointerup', 0);
        this.#click(press.target);
      } else {
        if (lost) this.#counts.cancelledByLoss += 1;
        this.#dispatch(press.target, 'pointercancel', 0);
        this.#onEvent('cancel', lost ? 'mano perdida' : 'otro gesto');
      }
    }
    this.#reflect();
  }

  hide() {
    if (this.#cursor) this.#cursor.hidden = true;
    this.#shown = null;
    this.#dwell.cancel();
    this.#aim(null);
    this.#setState(null);
  }

  // ---------------------------------------------------------------- interno

  #end() {
    const press = this.#press;
    this.#press = null;
    clearTimeout(press?.timer);
    this.#cursor?.classList.remove('is-holding');
    return press;
  }

  #drag() {
    const press = this.#press;
    if (!['press', 'slider'].includes(press.kind)) return;
    const dx = this.#x - press.x;
    const dy = this.#y - press.y;
    if (!press.moved) {
      if (Math.hypot(dx, dy) <= press.slack) return;
      // Sin arrastre, pasarse de la holgura no cambia nada: sigue siendo un clic.
      if (!press.drag && !press.scroller && press.kind !== 'slider') return;
      press.moved = true;
      // La holgura se descuenta; lo que pase de ella ya cuenta, aunque llegue de golpe.
      press.from = dy * Math.min(1, press.slack / Math.hypot(dx, dy));
      this.#counts.drags += 1;
      if (press.target.closest(CONTROLS)) this.#counts.slipped += 1;
      if (press.kind === 'slider' && press.scroller && Math.abs(dy) > Math.abs(dx)) press.kind = 'press';
      this.#onEvent('drag', nameOf(press.target.closest('[aria-label]')));
    }
    if (press.kind === 'slider') {
      this.#slide(press.target);
      return;
    }
    if (press.scroller) {
      press.scroller.scrollTop = press.scrollTop - (dy - press.from);
      press.path.push({ t: this.#now(), y: this.#y });
      if (press.path.length > 6) press.path.shift();
      return;
    }
    if (press.drag) this.#dispatch(press.target, 'pointermove', 1);
  }

  /** Al soltar con impulso, la lista sigue un poco. */
  #startGlide({ scroller, path }) {
    if (path.length < 2) return;
    const [first, last] = [path[0], path.at(-1)];
    if (this.#now() - last.t > 160) return;
    const speed = clamp((first.y - last.y) / Math.max(1, last.t - first.t), -2.4, 2.4);
    if (Math.abs(speed) > 0.15) this.#glide = { scroller, speed };
  }

  #slideOn(dt) {
    const glide = this.#glide;
    glide.scroller.scrollTop += glide.speed * dt;
    glide.speed *= Math.exp(-dt / 320);
    if (Math.abs(glide.speed) < 0.03 || !glide.scroller.isConnected) this.#glide = null;
  }

  #slide(input) {
    const rect = input.getBoundingClientRect();
    const [min, max, step] = [Number(input.min), Number(input.max), Number(input.step) || 1];
    const share = clamp((this.#x - rect.left - 10) / Math.max(1, rect.width - 20), 0, 1);
    const value = Math.round((share * (max - min)) / step) * step + min;
    if (Number(input.value) === value) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  #watchDwell(dt) {
    const aimed = this.#aimed;
    // Un destello de pinza casi cerrada también detiene la cuenta: va a pulsar así.
    const paused = this.#lost || this.#pinch > 0.8;
    const chosen = this.#dwell.update(this.#canDwell(aimed) ? aimed : null, this.position, dt, paused);
    this.#cursor?.style.setProperty('--dwell', this.#dwell.progress.toFixed(3));
    if (!chosen || !this.#canDwell(chosen)) return;
    this.#counts.dwellClicks += 1;
    this.#onEvent('dwell', nameOf(chosen));
    this.#dispatch(chosen, 'pointerdown', 1);
    this.#dispatch(chosen, 'pointerup', 0);
    this.#click(chosen);
  }

  /** Ni ocultos, ni deshabilitados, ni nada que corte, borre o arrastre. */
  #canDwell(element) {
    if (!element?.isConnected || element.disabled || element.closest('[data-hold], [data-no-dwell]')) return false;
    if (element.matches('input[type="range"], textarea')) return false;
    return element.checkVisibility ? element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  }

  #click(target) {
    // Una pinza en el vacío no es una pulsación y no se anuncia como tal.
    const control = target.closest(CONTROLS);
    if (!control || control.disabled) return;
    const needsTouch = target.closest('[data-touch]');
    if (needsTouch) {
      this.#onEvent('touch', needsTouch.dataset.touch);
      return;
    }
    this.#counts.clicks += 1;
    this.#onEvent('click', nameOf(control));
    this.#flash = this.#now() + CLICK_SHOWN_MS;
    const select = target.closest('select') ?? target.closest('label')?.querySelector('select');
    if (select) {
      // Un evento no puede abrir la lista del sistema: cada pinza pasa a la siguiente.
      select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    target.click?.();
  }

  #under() {
    return this.#doc.elementFromPoint(this.#x, this.#y);
  }

  /** Control bajo el cursor o, si no hay ninguno, el más cercano dentro del imán. */
  #control() {
    const usable = (element) => (element && !element.disabled ? element : null);
    const under = this.#under();
    const direct = usable(under?.closest(CONTROLS));
    const held = this.#aimed;
    if (direct && held && held !== direct && usable(held) && held.isConnected && !direct.contains(held) && !held.contains(direct)) {
      const rect = held.getBoundingClientRect();
      const beside = rect.width && this.#x > rect.left - BORDER_PX && this.#x < rect.right + BORDER_PX && this.#y > rect.top - BORDER_PX && this.#y < rect.bottom + BORDER_PX;
      if (beside && !this.#isCovered(held, rect)) return held;
    }
    if (direct) return direct;
    if (under?.closest(SURFACES)) return null;

    let best = null;
    let nearest = Infinity;
    for (const element of this.#doc.querySelectorAll(CONTROLS)) {
      if (element.disabled) continue;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const x = clamp(this.#x, rect.left + 1, rect.right - 1);
      const y = clamp(this.#y, rect.top + 1, rect.bottom - 1);
      const bonus = element === this.#aimed ? STICKY_PX : 0;
      const gap = Math.hypot(this.#x - x, this.#y - y) - bonus;
      // Lo tapado por otra ventana no cuenta.
      if (gap < MAGNET_PX && gap < nearest && element.contains(this.#doc.elementFromPoint(x, y))) {
        nearest = gap;
        best = element;
      }
    }
    return best;
  }

  /** El brillo del objetivo nace justo bajo el cursor. */
  #light() {
    if (!this.#aimed?.style) return;
    const rect = this.#aimed.getBoundingClientRect();
    if (!rect.width) return;
    this.#aimed.style.setProperty('--mx', `${Math.round(((this.#x - rect.left) / rect.width) * 100)}%`);
    this.#aimed.style.setProperty('--my', `${Math.round(((this.#y - rect.top) / rect.height) * 100)}%`);
  }

  /** ¿Hay otra cosa encima de este control en el punto más cercano al cursor? */
  #isCovered(element, rect) {
    const x = clamp(this.#x, rect.left + 1, rect.right - 1);
    const y = clamp(this.#y, rect.top + 1, rect.bottom - 1);
    return !element.contains(this.#doc.elementFromPoint(x, y));
  }

  #aim(element) {
    if (element === this.#aimed) return;
    this.#aimed?.classList.remove('is-aimed');
    element?.classList.add('is-aimed');
    this.#aimed = element;
  }

  // ---------------------------------------------------------------- aspecto

  #reflect() {
    if (!this.#shown) return;
    const flashing = this.#flash !== null && this.#now() < this.#flash;
    if (!flashing) this.#flash = null;
    if (this.#lost) this.#setState('lost', 'Mano perdida');
    else if (flashing) this.#setState('click');
    else if (this.#press?.moved) this.#setState('drag');
    else if (this.#press?.kind === 'hold') this.#setState('pinch', 'Mantén la pinza');
    else if (this.#press) this.#setState('pinch');
    // Un icono sin letrero dice su nombre; lo que ya lo lleva escrito no lo repite.
    else if (this.#aimed) this.#setState('target', this.#aimed.textContent?.trim() ? '' : nameOf(this.#aimed));
    else this.#setState('point', '');
  }

  #setState(state, text = '') {
    if (state !== this.#state) {
      this.#state = state;
      if (this.#cursor) this.#cursor.dataset.state = state ?? '';
    }
    const shown = this.#options.label ? text : '';
    if (this.#label && shown !== this.#text) {
      this.#text = shown;
      this.#label.textContent = shown;
    }
  }

  #paint() {
    this.#cursor.style.transform = `translate3d(${this.#shown.x}px, ${this.#shown.y}px, 0)`;
    // Cerca de un borde el nombre se pasa al otro lado para no salirse.
    this.#cursor.classList.toggle('is-low', this.#shown.y > this.#doc.documentElement.clientHeight - 64);
  }

  #dispatch(target, type, buttons) {
    target?.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: VIRTUAL_POINTER_ID,
        pointerType: 'touch',
        isPrimary: true,
        clientX: this.#x,
        clientY: this.#y,
        button: type === 'pointermove' ? -1 : 0,
        buttons,
      }),
    );
  }
}
