const turn = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
/** Lo que se tarda en dar por hecho que se está mirando algo, y con cuánto temblor. */
const STILL_DEG = 4;
const STILL_MS = 900;
/** A esta distancia se están mirando los controles; hasta esta otra, estorban. */
const NEAR_DEG = 6;
const CLEAR_DEG = 12;

/**
 * Con la mirada solo se llega a lo que está en la habitación: lo pegado a la pantalla se
 * mueve con la cabeza y nunca queda en el centro. Aquí los controles y los paneles bajan
 * de la pantalla al espacio mientras se apunta así, y vuelven a su sitio al dejar de hacerlo.
 */
export function createDockTether({ space, element, home, getStage, getScale, side = 24 }) {
  let item = null;
  /** Hacia dónde se lleva un rato mirando. */
  let still = { yaw: 0, pitch: 0, since: 0 };
  /** Asoma por el borde de abajo: no tapa nada y se ve que está ahí. */
  const PEEK_PX = 8;
  const drop = () => (Math.atan((getStage().height / 2 - PEEK_PX) / space.focal) * 180) / Math.PI;
  const look = () => {
    const { width, height } = getStage();
    return space.directionAt(width / 2, height / 2);
  };
  return {
    get attached() {
      return item !== null;
    },
    setAttached(on) {
      if (on === (item !== null)) return;
      if (on) {
        const { yaw, pitch } = look();
        item = space.add(element, { yaw, pitch: pitch - drop(), scale: getScale() });
      } else {
        space.remove(item);
        element.classList.remove('space-item', 'is-far', 'is-behind');
        element.style.transform = '';
        home.append(element);
        item = null;
      }
    },
    /**
     * Cada fotograma: se queda quieto mientras lo tienes cerca y te sigue si te alejas, como
     * algo atado con una cuerda. Al bajar la vista está justo ahí. Si te paras a mirar otra
     * cosa, vuelve despacio a su sitio, por debajo de lo que miras, y no estorba.
     */
    frame(t) {
      if (!item) return;
      const now = look();
      const { target } = item;
      const below = drop();
      if (Math.hypot(turn(now.yaw - still.yaw), now.pitch - still.pitch) > STILL_DEG) still = { ...now, since: t };
      const gap = Math.abs(target.pitch - now.pitch);
      const aimed = gap < NEAR_DEG && Math.abs(turn(target.yaw - now.yaw)) < side;
      // Solo si se ha quedado en medio: si bajas la vista a por él, no se escapa.
      if (t - still.since > STILL_MS && !aimed && (gap < CLEAR_DEG || target.pitch > now.pitch)) {
        space.move(item, { yaw: target.yaw + turn(now.yaw - target.yaw), pitch: now.pitch - below });
      }
      const yaw = now.yaw + clamp(turn(target.yaw - now.yaw), -side, side);
      const pitch = clamp(target.pitch, now.pitch - below - 6, now.pitch + 4);
      if (Math.abs(turn(yaw - target.yaw)) > 0.01 || Math.abs(pitch - target.pitch) > 0.01) space.move(item, { yaw: target.yaw + turn(yaw - target.yaw), pitch });
      const far = now.pitch - target.pitch > below * 0.7;
      if (element.classList.contains('is-far') !== far) element.classList.toggle('is-far', far);
    },
    layout() {
      if (item) space.move(item, { scale: getScale() });
    },
  };
}

/** Un panel que, con la mirada, se abre delante de donde estás mirando. */
export function createFloating({ space, element, home, getStage, getScale = () => 1 }) {
  let item = null;
  function set(on) {
    if (on === (item !== null)) return;
    if (on) {
      const { width, height } = getStage();
      const { yaw, pitch } = space.directionAt(width / 2, height / 2);
      item = space.add(element, { yaw, pitch: clamp(pitch, -30, 30), scale: getScale() });
    } else {
      space.remove(item);
      element.classList.remove('space-item', 'is-behind');
      element.style.transform = '';
      home.append(element);
      item = null;
    }
  }
  return { set, get inSpace() { return item !== null; } };
}

/** Cuánto hay que quedarse mirando «Salir». */
const EXIT_MS = 1100;
/** Lo que ocupa el botón a la vista, en grados desde su centro. */
const EXIT_HALF = { yaw: 12, pitch: 7 };

/**
 * Salir de Stark sin manos y sin voz.
 *
 * El botón pegado a una esquina no se puede mirar: se va con la cabeza. Con la mirada baja a
 * la habitación, justo por debajo de lo que se ve, y te sigue. Bajas la vista, te quedas
 * mirándolo mientras se llena y sales. Pellizcar al aire lo sube hasta donde miras.
 */
export function createExitTether({ space, element, home, getStage, onExit }) {
  let item = null;
  let progress = 0;
  let armed = true;
  let raisedUntil = 0;
  let still = { yaw: 0, pitch: 0, since: 0 };
  let clock = 0;
  const look = () => {
    const { width, height } = getStage();
    return space.directionAt(width / 2, height / 2);
  };
  /** Del centro de la vista a justo por debajo del borde. */
  const below = () => (Math.atan((getStage().height / 2 + 34) / space.focal) * 180) / Math.PI;
  function paint(value) {
    if (value === progress) return;
    progress = value;
    element.style.setProperty('--fill', value.toFixed(3));
    element.classList.toggle('is-filling', value > 0);
  }
  return {
    get attached() {
      return item !== null;
    },
    get progress() {
      return progress;
    },
    setAttached(on) {
      if (on === (item !== null)) return;
      paint(0);
      if (on) {
        const { yaw, pitch } = look();
        item = space.add(element, { yaw, pitch: Math.max(-80, pitch - below()), scale: 1.15 });
        // Se entra mirando a cualquier parte: hasta que no se aparta la vista, no cuenta.
        armed = false;
        raisedUntil = 0;
      } else {
        space.remove(item);
        element.classList.remove('space-item', 'is-behind');
        element.style.transform = '';
        home.append(element);
        item = null;
      }
    },
    /** Lo pone delante, un poco por debajo del centro, unos segundos. */
    raise() {
      if (!item) return;
      const { yaw, pitch } = look();
      space.move(item, { yaw, pitch: pitch - 11 });
      raisedUntil = clock + 6000;
      armed = true;
    },
    frame(t, dt) {
      clock = t;
      if (!item) return;
      const now = look();
      const away = { yaw: Math.abs(turn(item.now.yaw - now.yaw)), pitch: Math.abs(item.now.pitch - now.pitch) };
      const aimed = away.yaw < EXIT_HALF.yaw && away.pitch < EXIT_HALF.pitch;
      if (!aimed) armed = true;
      if (aimed && armed) {
        const next = Math.min(1, progress + Math.min(dt, 60) / EXIT_MS);
        paint(next);
        if (next < 1) return;
        paint(0);
        armed = false;
        onExit();
        return;
      }
      paint(Math.max(0, progress - dt / 300));
      if (t < raisedUntil) return;
      // Quieto mientras se baja la vista a por él; si se levanta, sube detrás, siempre por
      // debajo de lo que se ve. Y si se ha quedado en medio de otra cosa, se aparta.
      const { target } = item;
      const depth = below();
      if (Math.hypot(turn(now.yaw - still.yaw), now.pitch - still.pitch) > STILL_DEG) still = { ...now, since: t };
      const inTheWay = !aimed && t - still.since > 2500 && now.pitch - target.pitch < depth * 0.8;
      const pitch = inTheWay ? now.pitch - depth : clamp(target.pitch, now.pitch - depth - 5, now.pitch + 8);
      const yaw = now.yaw + clamp(turn(target.yaw - now.yaw), -10, 10);
      if (Math.abs(turn(yaw - target.yaw)) > 0.01 || Math.abs(pitch - target.pitch) > 0.01) space.move(item, { yaw: target.yaw + turn(yaw - target.yaw), pitch });
    },
  };
}
